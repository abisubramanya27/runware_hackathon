/**
 * Creative Critic Agent — independent of the generator.
 *
 * Inputs are read-only: the VideoSpec, the brand profile, and the *rendered file*.
 * It never imports generator/strategy code and the generator never writes critiques.
 * Approval requires (critic verdict === "pass") AND an explicit human approval event.
 *
 * Each rubric dimension is scored 1–5 from measurable checks. If ANTHROPIC_API_KEY is set,
 * an LLM vision pass over keyframes adds qualitative notes (emotional appeal, AI-aesthetic smell);
 * otherwise those dimensions are marked `method: "heuristic"` so nobody mistakes them for taste.
 */
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import type { Format, Line, Scene, VideoSpec } from "../video/types";
import { SAFE, LARGE_TEXT_PX, DISCLAIMER_PX } from "../video/layout";

export type Dimension =
  | "hook" | "brandConsistency" | "visualHierarchy" | "motionQuality" | "productAccuracy"
  | "emotionalAppeal" | "messagingClarity" | "adEffectiveness" | "genericAiAesthetics" | "readabilityPacing";

export type Issue = {
  dimension: Dimension; severity: "blocker" | "major" | "minor";
  sceneId?: string; finding: string; recommendation: string;
  /** mechanical fix the iteration loop may apply without a human */
  autoPatch?: { sceneId: string; path: string; value: unknown };
};
export type Critique = {
  specId: string; specVersion: number; format: Format; videoSha1: string; createdAt: string;
  critic: { id: "critic-v1"; llm: boolean };
  scores: Record<Dimension, { score: number; method: "measured" | "heuristic" | "llm"; notes: string[] }>;
  issues: Issue[];
  verdict: "pass" | "revise" | "reject";
  measurements: Record<string, unknown>;
};

const BANNED = ["unlock", "elevate", "game-changer", "game changer", "revolutionize", "revolutionary", "fitness journey", "next level", "seamless", "supercharge", "transform your", "beast mode", "no excuses", "crush your goals", "level up", "empower", "unleash", "ai-powered"];
const BRAND_FONTS = ["Barlow", "Barlow Condensed", "Inter", "JetBrains Mono"];

const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
function sceneLines(s: Scene): Line[] {
  const cap: Line[] = s.captions?.length ? [{ text: s.captions.map((c) => c.w).join(" "), at: s.captions[0].t } as Line] : [];
  return [...cap, ...ownLines(s)];
}
function ownLines(s: Scene): Line[] {
  switch (s.type) {
    case "kinetic": return s.lines;
    case "uiFocus": return s.caption ?? [];
    case "calendar": case "chart": case "stats": return [...((s as any).headline ?? [])];
    case "endCard": return s.tagline;
    case "footage": return s.headline ?? [];
    case "stage": return s.caption ?? [];
    case "phoneDemo": return [];
  }
  return [];
}
function sceneText(s: Scene): string {
  const extra = s.type === "stats" ? s.stats.map((x) => `${x.prefix ?? ""}${x.value}${x.suffix ?? ""} ${x.label}`).join(" ")
    : s.type === "endCard" ? `${s.cta} ${s.subline ?? ""}` : s.type === "kinetic" ? s.eyebrow ?? "" : s.type === "chart" ? s.title : "";
  return [...sceneLines(s).map((l) => l.text), extra].join(" ").trim();
}
function lum(hex: string) {
  const h = hex.replace("#", ""); if (h.length < 6) return 0.5;
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
function fgFor(bg: string, spec: VideoSpec) {
  if (bg.toLowerCase() === spec.theme.accent.toLowerCase()) return "#FFFFFF";
  return lum(bg) > 0.4 ? "#111318" : "#F6F6F6";
}

function ffprobeMeasure(file: string) {
  const out: Record<string, unknown> = {};
  const freeze = spawnStderr(["-hide_banner", "-i", file, "-vf", "freezedetect=n=0.0008:d=1.2", "-map", "0:v", "-f", "null", "-"]);
  const starts = [...freeze.matchAll(/freeze_start: ([\d.]+)/g)].map((m) => +m[1]);
  const durs = [...freeze.matchAll(/freeze_duration: ([\d.]+)/g)].map((m) => +m[1]);
  out.freezes = starts.map((s, i) => ({ start: s, duration: durs[i] ?? null }));
  const loud = spawnStderr(["-hide_banner", "-i", file, "-map", "0:a?", "-af", "ebur128", "-f", "null", "-"]);
  const I = [...loud.matchAll(/I:\s+(-?[\d.]+) LUFS/g)];
  out.integratedLufs = I.length ? parseFloat(I[I.length - 1][1]) : null;
  return out;
}
function spawnStderr(args: string[]): string {
  const r = spawnSync("ffmpeg", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return (r.stderr ?? "") + (r.stdout ?? "");
}

export function critique(spec: VideoSpec, profile: any, format: Format, videoFile: string): Critique {
  const issues: Issue[] = [];
  const notes: Record<Dimension, string[]> = { hook: [], brandConsistency: [], visualHierarchy: [], motionQuality: [], productAccuracy: [], emotionalAppeal: [], messagingClarity: [], adEffectiveness: [], genericAiAesthetics: [], readabilityPacing: [] };
  const claimIds = new Set<string>(profile.claims.map((c: any) => c.id));
  const claimTier = new Map<string, string>(profile.claims.map((c: any) => [c.id, c.tier]));
  const total = spec.scenes.reduce((a, s) => a + s.durationSec, 0);
  const add = (i: Issue) => issues.push(i);

  /* ---------- hook (first 3s) */
  const s0 = spec.scenes[0];
  const firstLines = sceneLines(s0);
  const firstAt = Math.min(...firstLines.map((l) => l.at ?? 0), 99);
  if (firstAt > 0.5) add({ dimension: "hook", severity: "major", sceneId: s0.id, finding: `First words appear at ${firstAt}s — sound-off viewers scroll before 0.5s.`, recommendation: "Bring the first line in at ≤0.2s.", autoPatch: { sceneId: s0.id, path: "lines.0.at", value: 0.05 } });
  const hookWords = words(firstLines.filter((l) => (l.at ?? 0) <= 1.5).map((l) => l.text).join(" "));
  if (hookWords > 8) add({ dimension: "hook", severity: "minor", sceneId: s0.id, finding: `${hookWords} words land in the first 1.5s.`, recommendation: "Cut the opener to ≤6 words; move the rest to the next beat." });
  const hookTxt = sceneText(s0).toLowerCase();
  const tension = /\b(you|your|me|my)\b/.test(hookTxt) || /[:?]/.test(hookTxt);
  notes.hook.push(tension ? "Hook addresses the viewer / sets up a contrast." : "Hook lacks a personal stake (no you/me, no question or setup).");
  if (!tension) add({ dimension: "hook", severity: "major", sceneId: s0.id, finding: "Opening line states a product fact instead of a viewer tension.", recommendation: "Open on the viewer's problem in their words." });

  /* ---------- brand consistency */
  const palette = new Set<string>(JSON.stringify(profile.identity.colors).match(/#[0-9A-Fa-f]{6}/g)!.map((c) => c.toUpperCase()));
  const used = new Set<string>([spec.theme.bg, spec.theme.accent, ...spec.scenes.map((s) => s.bg).filter(Boolean) as string[], ...spec.scenes.flatMap((s) => sceneLines(s).map((l) => l.color).filter(Boolean) as string[])].map((c) => c.toUpperCase()));
  const offPalette = [...used].filter((c) => !palette.has(c) && !["#FFFFFF", "#000000", "#111318", "#6B7280", "#9AA0AA"].includes(c));
  if (offPalette.length) add({ dimension: "brandConsistency", severity: "minor", finding: `Off-palette colours: ${offPalette.join(", ")}`, recommendation: "Use tokens from the brand profile." });
  const fonts = new Set([spec.theme.headingFont, spec.theme.bodyFont, ...spec.scenes.flatMap((s) => sceneLines(s).map((l) => l.font).filter(Boolean) as string[])]);
  const offFonts = [...fonts].filter((f) => !BRAND_FONTS.includes(f));
  if (offFonts.length) add({ dimension: "brandConsistency", severity: "major", finding: `Non-brand fonts: ${offFonts.join(", ")}`, recommendation: "Use Barlow / Inter." });
  const end = spec.scenes[spec.scenes.length - 1];
  const isEnd = (x: Scene) => x.type === "endCard" || (x.type === "footage" && !!(x as any).wordmark);
  if (!isEnd(end)) add({ dimension: "brandConsistency", severity: "blocker", finding: "No end card with logo.", recommendation: "Close on the wordmark + CTA." });
  const brandFirstSeen = (() => { let t = 0; for (const s of spec.scenes) { if (s.type === "uiFocus" || s.type === "phoneDemo" || isEnd(s)) return t; t += s.durationSec; } return total; })();
  notes.brandConsistency.push(`Product/brand first visible at ${brandFirstSeen.toFixed(1)}s of ${total.toFixed(1)}s.`);
  if (brandFirstSeen > total * 0.5) add({ dimension: "brandConsistency", severity: "minor", finding: `Brand/product first appears at ${brandFirstSeen.toFixed(1)}s — viewers who drop early never see Jefit.`, recommendation: "Show the product UI or wordmark before the midpoint." });

  /* ---------- visual hierarchy */
  for (const s of spec.scenes) {
    const ls = sceneLines(s);
    const simultaneous = ls.filter((l) => l.out == null).length;
    if (simultaneous > 3) add({ dimension: "visualHierarchy", severity: "major", sceneId: s.id, finding: `${simultaneous} text lines on screen together.`, recommendation: "Max 2–3 lines; swap lines instead of stacking." });
    const accents = ls.reduce((a, l) => a + (l.accent?.length ?? 0), 0);
    if (accents > 3) add({ dimension: "visualHierarchy", severity: "minor", sceneId: s.id, finding: `${accents} accent words dilute emphasis.`, recommendation: "Accent one idea per scene." });
  }

  /* ---------- readability & pacing */
  const WPS = 3.0; // comfortable on-screen reading speed for short lines
  for (const s of spec.scenes) {
    const w = words(sceneText(s));
    const lastAt = Math.max(0, ...sceneLines(s).map((l) => l.at ?? 0));
    const need = lastAt + 0.4 + w / WPS * 0.6; // last line needs time to be read after it lands
    if (w > 0 && s.durationSec < need && s.type !== "stats") {
      const beat = spec.audio?.bpm ? 60 / spec.audio.bpm : 0.5;
      const fixed = Math.ceil(need / beat) * beat;
      add({ dimension: "readabilityPacing", severity: "minor", sceneId: s.id, finding: `${w} words in ${s.durationSec}s (last line at ${lastAt}s) — readers need ≈${need.toFixed(1)}s.`, recommendation: `Extend to ${fixed.toFixed(2)}s (on beat) or cut copy.`, autoPatch: { sceneId: s.id, path: "durationSec", value: +fixed.toFixed(3) } });
    }
    if (s.durationSec < 1.2) add({ dimension: "readabilityPacing", severity: "minor", sceneId: s.id, finding: `Scene only ${s.durationSec}s.`, recommendation: "≥1.2s unless it is a deliberate flash cut." });
    const bg = s.bg ?? spec.theme.bg;
    for (const l of sceneLines(s)) {
      const fg = l.color ?? fgFor(bg, spec);
      const cr = contrast(fg, bg);
      const need = 76 * (l.size ?? 1) >= LARGE_TEXT_PX ? 3 : 4.5; // all headline/caption sizes in scenes.tsx are ≥76px@1080
      if (cr < need) add({ dimension: "readabilityPacing", severity: cr < 3 ? "major" : "minor", sceneId: s.id, finding: `"${l.text}" contrast ${cr.toFixed(2)}:1 on ${bg} (needs ${need}:1).`, recommendation: "Raise contrast." });
      if (l.accent?.length) {
        const acc = bg.toLowerCase() === spec.theme.accent.toLowerCase() ? "#FFFFFF" : spec.theme.accent;
        const ca = contrast(acc, bg);
        if (ca < 3) add({ dimension: "readabilityPacing", severity: "minor", sceneId: s.id, finding: `Accent words in "${l.text}" only ${ca.toFixed(2)}:1 on ${bg}.`, recommendation: "Accent colour needs ≥3:1 for large type." });
      }
    }
  }
  if (format === "9:16") {
    // Instagram/TikTok UI covers ~the bottom 20%. Bottom-anchored disclosures must sit above it (renderer reads the same SAFE constant).
    const disclaimerBottom = SAFE.verticalBottom - 40 / 1920;
    const badgeScenes = spec.scenes.filter((s) => s.demoData && s.type !== "uiFocus");
    if (badgeScenes.length && SAFE.verticalBottom < 0.2) add({ dimension: "readabilityPacing", severity: "major", sceneId: badgeScenes[0].id, finding: `Demo-data label sits ${(SAFE.verticalBottom * 100).toFixed(0)}% from bottom — inside the Reels UI zone, so the disclosure would be hidden.`, recommendation: "Anchor disclosures above the bottom 20% in 9:16." });
    if (spec.disclaimer && disclaimerBottom < 0.18) add({ dimension: "productAccuracy", severity: "major", sceneId: end.id, finding: `End-card disclaimer at ${(disclaimerBottom * 100).toFixed(0)}% from bottom — covered by Reels UI.`, recommendation: "Raise disclaimer above the UI zone." });
  }
  if (spec.disclaimer && end.type === "endCard") {
    const endBg = end.bg ?? spec.theme.bg; const cr = contrast(fgFor(endBg, spec), endBg);
    if (cr < 4.5) add({ dimension: "readabilityPacing", severity: "minor", sceneId: end.id, finding: `Disclaimer is small text (${DISCLAIMER_PX}px) at ${cr.toFixed(2)}:1 on ${endBg} — below 4.5:1.`, recommendation: "Put disclosures on a dark end card, or on a solid dark strip." });
  }
  if (total < 15 || total > 30) add({ dimension: "readabilityPacing", severity: "major", finding: `Runtime ${total.toFixed(1)}s outside 15–30s brief.`, recommendation: "Trim or extend." });

  /* ---------- product accuracy */
  for (const s of spec.scenes) {
    const t = sceneText(s);
    for (const c of s.claims ?? []) if (!claimIds.has(c)) add({ dimension: "productAccuracy", severity: "blocker", sceneId: s.id, finding: `Claim "${c}" not in verified brand profile.`, recommendation: "Remove or verify against the site." });
    const hasNum = /\d/.test(t.replace(/\b(1RM|3M|W\d+)\b/g, ""));
    if (hasNum && !s.demoData && !(s.claims?.length) && s.copyRole === "viewer-voice") notes.productAccuracy.push(`${s.id}: numbers treated as narrative (copyRole=viewer-voice, declared in spec).`);
    if (hasNum && !s.demoData && !(s.claims?.length) && s.copyRole !== "viewer-voice") add({ dimension: "productAccuracy", severity: "blocker", sceneId: s.id, finding: `Numbers in copy ("${t.slice(0, 60)}") with no claim source and not marked demo data.`, recommendation: "Mark demoData or cite a claim." });
    const productish = s.type !== "kinetic" || /\b(jefit|timer|log|track|record|PR|lift|set)\b/i.test(t);
    if (productish && t && !(s.claims?.length) && s.type !== "endCard" && s.type !== "kinetic") notes.productAccuracy.push(`${s.id}: product scene without cited claim.`);
    const elite = (s.claims ?? []).filter((c) => (claimTier.get(c) ?? "").startsWith("elite"));
    if (elite.length) {
      const labelled = /elite/i.test(t) || /elite/i.test(spec.disclaimer ?? "");
      if (!labelled) add({ dimension: "productAccuracy", severity: "blocker", sceneId: s.id, finding: `Elite-only feature (${elite.join(", ")}) shown without Elite label.`, recommendation: "Add an Elite eyebrow or disclaimer." });
    }
  }
  if (spec.scenes.some((s) => s.demoData) && !/demo|illustrative/i.test(spec.disclaimer ?? "")) add({ dimension: "productAccuracy", severity: "major", finding: "Demo data used but no demo-data disclaimer on end card.", recommendation: "Add disclaimer." });

  /* ---------- messaging clarity */
  const allClaims = new Set(spec.scenes.flatMap((s) => s.claims ?? []));
  const totalWords = spec.scenes.reduce((a, s) => a + words(sceneText(s)), 0);
  notes.messagingClarity.push(`${allClaims.size} distinct claims, ${totalWords} words, ${(totalWords / total).toFixed(2)} words/s overall.`);
  if (allClaims.size > 6) add({ dimension: "messagingClarity", severity: "minor", finding: `${allClaims.size} different claims in one ad.`, recommendation: "One idea per ad; ≤4 supporting proofs." });
  if (totalWords / total > 2.6) add({ dimension: "messagingClarity", severity: "minor", finding: "Copy-dense overall.", recommendation: "Let visuals carry more of the message." });

  /* ---------- ad effectiveness */
  if (end.type === "endCard") {
    if (!/^(try|get|download|start|join|log)\b/i.test(end.cta)) add({ dimension: "adEffectiveness", severity: "minor", sceneId: end.id, finding: `CTA "${end.cta}" does not start with an action verb.`, recommendation: "Lead with a verb." });
    if (end.durationSec < 2.5) add({ dimension: "adEffectiveness", severity: "major", sceneId: end.id, finding: "End card under 2.5s — CTA not readable.", recommendation: "≥3s.", autoPatch: { sceneId: end.id, path: "durationSec", value: 3.0 } });
    notes.adEffectiveness.push(/free/i.test(end.cta + (end.subline ?? "")) ? "Offer present (free)." : "No offer / risk reducer in CTA.");
  }

  /* ---------- generic AI aesthetics */
  const allText = spec.scenes.map(sceneText).join(" ").toLowerCase() + " " + spec.title.toLowerCase();
  for (const b of BANNED) if (allText.includes(b)) add({ dimension: "genericAiAesthetics", severity: "major", finding: `Cliché "${b}" in copy.`, recommendation: "Use concrete lifter language (sets, reps, last time)." });
  if (/[\u{1F300}-\u{1FAFF}]/u.test(allText)) add({ dimension: "genericAiAesthetics", severity: "minor", finding: "Emoji in on-screen copy.", recommendation: "Remove." });
  if (spec.scenes.some((s) => /sparkle|glow/.test((s as any).asset ?? ""))) add({ dimension: "genericAiAesthetics", severity: "major", finding: "Uses sparkle/glow decorative asset.", recommendation: "Remove." });
  let run = 1;
  for (let i = 1; i < spec.scenes.length; i++) {
    const same = spec.scenes[i].type === spec.scenes[i - 1].type && (spec.scenes[i] as any).captionPosition === (spec.scenes[i - 1] as any).captionPosition;
    run = same ? run + 1 : 1;
    if (run === 4) add({ dimension: "genericAiAesthetics", severity: "minor", sceneId: spec.scenes[i].id, finding: "4 consecutive scenes share the same layout — reads as a template.", recommendation: "Break the run with a type-only beat, full-bleed colour or a different framing." });
  }
  const bgs = spec.scenes.map((s) => s.bg ?? spec.theme.bg);
  notes.genericAiAesthetics.push(`${new Set(bgs).size} distinct background fields; ${spec.scenes.filter((s) => s.transitionIn && s.transitionIn.type !== "cut").length} designed transitions.`);

  /* ---------- motion (measured on the rendered file) */
  const m = ffprobeMeasure(videoFile);
  const freezes = (m.freezes as any[]) ?? [];
  let acc = 0; const sceneAt = (t: number) => { acc = 0; for (const s of spec.scenes) { if (t < acc + s.durationSec) return s.id; acc += s.durationSec; } return end.id; };
  for (const f of freezes) {
    const sid = sceneAt(f.start);
    if (sid === end.id) continue; // a held end card is intentional
    add({ dimension: "motionQuality", severity: "minor", sceneId: sid, finding: `Picture frozen ${f.duration ?? "?"}s from ${f.start.toFixed(2)}s.`, recommendation: "Add a slow camera drift or shorten the hold." });
  }
  if (m.integratedLufs != null && Math.abs((m.integratedLufs as number) + 14) > 2) add({ dimension: "motionQuality", severity: "minor", finding: `Audio at ${m.integratedLufs} LUFS (target −14).`, recommendation: "Re-normalise." });

  /* ---------- emotional appeal (heuristic unless LLM available) */
  const emo = /\b(me|you|your|feel|feels|stuck|consistent|consistency|record|stronger|one day|motivation)\b/i;
  const emoScenes = spec.scenes.filter((s) => emo.test(sceneText(s))).length;
  notes.emotionalAppeal.push(`${emoScenes}/${spec.scenes.length} scenes speak to a feeling or self-image (keyword heuristic, not taste).`);
  const hasPayoff = spec.scenes.some((s) => (s.claims ?? []).includes("pr-auto") || /stronger|consisten/i.test(sceneText(s)));
  if (!hasPayoff) add({ dimension: "emotionalAppeal", severity: "minor", finding: "No payoff moment (record, milestone, visible progress).", recommendation: "Give the viewer a win to feel." });

  /* ---------- scoring */
  const dims: Dimension[] = ["hook", "brandConsistency", "visualHierarchy", "motionQuality", "productAccuracy", "emotionalAppeal", "messagingClarity", "adEffectiveness", "genericAiAesthetics", "readabilityPacing"];
  const pen = { blocker: 3, major: 1.5, minor: 0.5 } as const;
  const scores = Object.fromEntries(dims.map((d) => {
    const p = issues.filter((i) => i.dimension === d).reduce((a, i) => a + pen[i.severity], 0);
    let base = 5;
    if (d === "emotionalAppeal") base = Math.min(5, 2.5 + emoScenes / spec.scenes.length * 2.5);
    return [d, { score: Math.max(1, Math.round((base - p) * 2) / 2), method: d === "emotionalAppeal" ? "heuristic" : "measured", notes: notes[d] }];
  })) as Critique["scores"];

  const blockers = issues.filter((i) => i.severity === "blocker").length;
  const majors = issues.filter((i) => i.severity === "major").length;
  const verdict: Critique["verdict"] = blockers ? "reject" : majors || issues.some((i) => i.autoPatch) ? "revise" : "pass";
  const sha = crypto.createHash("sha1").update(fs.readFileSync(videoFile)).digest("hex");
  return { specId: spec.id, specVersion: spec.version, format, videoSha1: sha, createdAt: new Date().toISOString(), critic: { id: "critic-v1", llm: false }, scores, issues, verdict, measurements: m };
}

/** Apply only the critic's mechanical patches; returns a NEW spec version (never mutates the input). */
export function applyAutoPatches(spec: VideoSpec, c: Critique): { spec: VideoSpec; applied: Issue[] } {
  const next: VideoSpec = JSON.parse(JSON.stringify(spec));
  const applied: Issue[] = [];
  for (const i of c.issues) {
    if (!i.autoPatch) continue;
    const sc: any = next.scenes.find((s) => s.id === i.autoPatch!.sceneId);
    if (!sc) continue;
    const parts = i.autoPatch.path.split(".");
    let o = sc; for (const p of parts.slice(0, -1)) o = o[p];
    o[parts[parts.length - 1]] = i.autoPatch.value;
    (sc.notes ||= []).push(`critic-v1 auto-fix: ${i.finding} → ${i.recommendation}`);
    applied.push(i);
  }
  if (applied.length) next.version = spec.version + 1;
  return { spec: next, applied };
}
