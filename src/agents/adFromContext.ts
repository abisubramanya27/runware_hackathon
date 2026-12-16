/**
 * Decision context → ad. Consumes one GENERATE_AD opportunity from the decision layer
 * ({title, description, gap, claim_ids, source posts}) and produces an editable VideoSpec:
 *   script (Runware LLM, constrained to approved claims + the decision's guardrails; template fallback)
 *   → voiceover per line (Runware TTS) → real-JEFIT-screen beats → spec → render.
 * The script is stored on the spec, so a human edit of one line rebuilds only that scene.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { speak } from "./voice";
import { ROOT, PUBLIC_DIR, DATA_DIR } from "../lib/paths";
import type { Scene, VideoSpec } from "../video/types";

export type AdContext = { action_id: string; title: string; description: string; gap?: string; claim_ids: string[]; posts?: { text: string; platform: string; url?: string }[] };
export type Script = { hook: string; beats: { claim_id: string; line: string }[]; end: string; by: string };

const catalog = () => JSON.parse(fs.readFileSync(path.join(ROOT, "fixtures", "brand.json"), "utf8")).documents as { claim_id: string; approved_claim: string; url: string }[];

/** Real JEFIT screen + light motion for each claim. Only claims with a beat can appear in an ad. */
const B = (asset: string, w: number, h: number) => ({ asset: `brands/jefit/${asset}`, assetSize: { w, h } });
const BEATS: Record<string, { elite?: boolean; build: (d: number) => any; fallback: string }> = {
  "CLAIM-HISTORY": { fallback: "Jefit shows what you lifted last time, right on every set.",
    build: () => ({ ...B("home_page__workout-recommendation.png", 545, 962), crop: { x: 72, y: 40, w: 402, h: 815 },
      overlays: [{ kind: "ring", at: 0.8, rect: { x: 100, y: 365, w: 345, h: 210 } }, { kind: "tap", at: 2.4, x: 327, y: 791 }, { kind: "check", at: 2.65, x: 421, y: 452 }] }) },
  "CLAIM-LOG": { fallback: "Log your sets, reps and weight as you go.",
    build: () => ({ ...B("home_page__feature6.png", 772, 800), crop: { x: 238, y: 288, w: 342, h: 512 }, phoneHeight: 0.56,
      overlays: [{ kind: "tap", at: 0.5, x: 455, y: 524 }, { kind: "countdown", at: 0.7, rect: { x: 358, y: 616, w: 104, h: 46 }, color: "#FFFFFF", from: 90, size: 36 }] }) },
  "CLAIM-PLAN": { fallback: "Plan your routine before you walk in, then just follow it.",
    build: () => ({ ...B("home_page__feature5.png", 800, 772), crop: { x: 170, y: 15, w: 540, h: 745 }, phoneHeight: 0.6 }) },
  "CLAIM-LIBRARY": { fallback: "Filter plans by your equipment, goals, days and level.",
    build: () => ({ ...B("home_page__feature8.png", 604, 800), crop: { x: 0, y: 0, w: 604, h: 800 }, phoneHeight: 0.6 }) },
  "CLAIM-ADAPTIVE": { elite: true, fallback: "With Elite, a 12-week Adaptive Plan adjusts each week to what you log.",
    build: () => ({ ...B("home_page__adaptive_plan.png", 1027, 1027), crop: { x: 185, y: 120, w: 690, h: 840 }, phoneHeight: 0.6 }) },
};
const FOOTAGE = ["generated/vid-06ee8ea7f43908.mp4", "generated/vid-ab4285d2d6fc04.mp4"];
const BANNED = /unlock|game.?changer|revolution|elevate|next level|seamless|journey|transform|guarantee|best app|#1/i;

function guardrails(ctx: AdContext) {
  const g = (ctx.gap ?? "").toLowerCase();
  const forbid: RegExp[] = [BANNED];
  if (/price|free|afford|cost/.test(g)) forbid.push(/free|price|\$|cheap|afford|cost/i);
  if (/competitor|comparison/.test(g)) forbid.push(/hevy|strong app|fitbod|better than|unlike other/i);
  if (/guarantee|gains|results/.test(g)) forbid.push(/gains|results|guarantee|stronger in/i);
  if (/chart|export|gemini|recap/.test(g)) forbid.push(/chart|export|gemini|wrapped|recap/i);
  return forbid;
}
const ok = (s: string, forbid: RegExp[]) => !!s && s.split(/\s+/).length <= 18 && !forbid.some((r) => r.test(s)) && !/\d{3,}/.test(s.replace(/12-week/, ""));

export async function writeScript(ctx: AdContext): Promise<Script> {
  const claims = catalog().filter((c) => ctx.claim_ids.includes(c.claim_id) && BEATS[c.claim_id]);
  if (!claims.length) throw new Error(`No producible claims in ${ctx.claim_ids.join(",")} — ad blocked`);
  const forbid = guardrails(ctx);
  const fallback: Script = { hook: hookFallback(ctx), beats: claims.map((c) => ({ claim_id: c.claim_id, line: BEATS[c.claim_id].fallback })), end: "Jefit. Log workouts. Train smarter.", by: "template" };
  const key = process.env.RUNWARE_API_KEY; if (!key) return fallback;
  try {
    const sys = `You write voiceover for a 20-second vertical ad for JEFIT (workout tracker), spoken by a lifter, casual and specific.
Return ONLY JSON: {"hook": string, "beats": [{"claim_id": string, "line": string}], "end": string}.
hook: one line (max 14 words) voicing the real moment from the people's posts — no brand name, no feature.
beats: exactly one line per claim given, same order, max 14 words each, stating ONLY what that claim says (plain words, no new features, numbers or promises).${claims.some((c) => BEATS[c.claim_id].elite) ? " Elite-only claims must say 'with Elite'." : ""}
end: max 8 words, must start with "Jefit." Do not quote or name the posters. No hype words, no emojis, no hashtags.
Guardrails from the decision layer: ${ctx.gap ?? "none"}`;
    const user = JSON.stringify({ opportunity: ctx.title, why: ctx.description, claims: claims.map((c) => ({ claim_id: c.claim_id, text: c.approved_claim })), posts: (ctx.posts ?? []).slice(0, 4).map((p) => p.text.slice(0, 500)) });
    const r = await fetch("https://api.runware.ai/v1/chat/completions", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.RUNWARE_MODEL ?? "minimax:m3@0", messages: [{ role: "user", content: sys + "\n\nINPUT:\n" + user + "\n\nReturn ONLY the JSON object." }] }) });
    const j: any = await r.json();
    let t: string = (j.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "");
    if (!t.includes("{")) throw new Error("no JSON: " + JSON.stringify(j).slice(0, 300));
    const s = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
    const beats = claims.map((c) => { const b = (s.beats ?? []).find((x: any) => x.claim_id === c.claim_id); return { claim_id: c.claim_id, line: b && ok(b.line, forbid) && (!BEATS[c.claim_id].elite || /elite/i.test(b.line)) ? b.line : BEATS[c.claim_id].fallback }; });
    const words = (x: string) => x.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
    const quotes = (x: string) => { const w = words(x); return (ctx.posts ?? []).some((p) => { const pw = " " + words(p.text).join(" ") + " "; return w.some((_, i) => i + 4 <= w.length && pw.includes(" " + w.slice(i, i + 4).join(" ") + " ")); }); };
    return { hook: ok(s.hook, forbid) && !/jefit/i.test(s.hook) && !quotes(s.hook) ? s.hook : fallback.hook, beats, end: ok(s.end, forbid) && /^jefit/i.test(s.end) ? s.end : fallback.end, by: "runware:" + (process.env.RUNWARE_MODEL ?? "minimax:m3@0") + " + guardrails" };
  } catch (e) { console.warn("[writeScript] LLM failed, template used:", String(e).slice(0, 300)); return fallback; }
}
function hookFallback(ctx: AdContext) {
  const t = (ctx.title + " " + ctx.description).toLowerCase();
  if (/last session|prior session|reference/.test(t)) return "POV: you can't remember what you lifted last week.";
  if (/plan the week|planning|routine/.test(t)) return "POV: you walk into the gym with no plan.";
  if (/variety|refresh|familiar/.test(t)) return "Same workout for the third month in a row?";
  if (/switch|comparing trackers/.test(t)) return "Thinking about switching workout trackers?";
  return "POV: you finish a set and forget what's next.";
}

/** Script → spec. Deterministic, so unchanged lines keep identical scenes (render cache hits). */
export async function buildSpec(id: string, ctx: AdContext, script: Script, voice = "Abby"): Promise<VideoSpec> {
  const fps = 30, bg = FOOTAGE[[...ctx.action_id].reduce((a, c) => a + c.charCodeAt(0), 0) % FOOTAGE.length];
  const lines: { text: string; scene: any }[] = [
    { text: script.hook, scene: { id: "hook", type: "footage", beat: "Creator-style opener: the moment from the source posts.", media: bg, mediaKind: "video", zoom: [1.06, 1.12], focus: { x: 0.5, y: 0.45 }, copyRole: "viewer-voice" } },
    ...script.beats.map((b, i) => ({ text: b.line, scene: { id: `beat-${i + 1}-${b.claim_id.toLowerCase()}`, type: "phoneDemo", beat: `Real JEFIT screen proving ${b.claim_id}.`, claims: [b.claim_id], bgMedia: bg, bgStartFrom: 1 + i * 1.5, ...BEATS[b.claim_id].build(0),
      ...(BEATS[b.claim_id].elite ? { notes: ["Elite-only feature — said in VO"] } : {}) } })),
    { text: script.end, scene: { id: "end", type: "footage", beat: "Back to the lifter. Wordmark + tagline.", media: bg, mediaKind: "video", startFrom: 5, zoom: [1.04, 1.0], focus: { x: 0.5, y: 0.4 }, dim: 0.25,
      headline: [{ text: "Log workouts. Train smarter.", weight: 600, at: 0.2, size: 0.62 }], headlinePos: { default: "top" }, wordmark: { at: 0.1, color: "#FFFFFF", under: true }, aiCredit: "Footage & voice AI-generated (Runware). UI: real JEFIT app." } },
  ];
  const scenes: Scene[] = []; const parts: { file: string; at: number }[] = []; let acc = 0;
  for (const [i, l] of lines.entries()) {
    const vo = await speak(l.text, voice);
    const lead = 0.15, tail = i === lines.length - 1 ? 1.4 : 0.3;
    const dur = Math.round((lead + vo.duration + tail) * fps) / fps;
    const words = l.text.split(" "), tot = words.reduce((a, w) => a + w.length + 1, 0); let t = lead + 0.05; const span = vo.duration - 0.15;
    const captions = words.map((w) => { const d = span * (w.length + 1) / tot; const c = { w, t: +t.toFixed(3), d: +d.toFixed(3) }; t += d; return c; });
    scenes.push({ ...l.scene, durationSec: dur, captions });
    parts.push({ file: vo.file, at: acc + lead }); acc += dur;
  }
  const voOut = path.join(PUBLIC_DIR, "generated", "vo", `${id}.wav`);
  const filt = parts.map((p, i) => `[${i}]aresample=48000,adelay=${Math.round(p.at * 1000)}|${Math.round(p.at * 1000)}[d${i}]`).join(";") + ";" + parts.map((_, i) => `[d${i}]`).join("") + `amix=inputs=${parts.length}:normalize=0,apad=whole_dur=${acc.toFixed(2)}[o]`;
  execFileSync("ffmpeg", ["-v", "error", "-y", ...parts.flatMap((p) => ["-i", p.file]), "-filter_complex", filt, "-map", "[o]", "-t", acc.toFixed(3), voOut]);
  const prev = fs.existsSync(path.join(DATA_DIR, "projects", id, "spec.json")) ? JSON.parse(fs.readFileSync(path.join(DATA_DIR, "projects", id, "spec.json"), "utf8")) : null;
  return {
    id, version: (prev?.version ?? 0) + 1, brand: "jefit", conceptId: ctx.action_id, title: ctx.title, fps, formats: ["9:16"],
    theme: { bg: "#000000", fg: "#FFFFFF", accent: "#3179FF", muted: "#9AA0AA", success: "#31CC37", headingFont: "Barlow", bodyFont: "Inter", textMotion: "blurIn" },
    audio: { src: "generated:data", volume: 0.9, bpm: 100, license: "original procedural score (synth.ts)", voiceover: { src: path.relative(PUBLIC_DIR, voOut), volume: 1.0, voice, model: "inworld:tts@2" } },
    disclaimer: "Footage and voice AI-generated.",
    scenes, ...( { context: ctx, script } as any),
  } as VideoSpec;
}
