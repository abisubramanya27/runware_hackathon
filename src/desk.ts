/** Sentiment-to-Ad desk API: Signal Desk posts + decision layer + creative studio, one surface. */
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import type { Express } from "express";
import { ROOT, DATA_DIR, OUT_DIR } from "./lib/paths";
import { writeScript, buildSpec, type AdContext, type Script } from "./agents/adFromContext";
import { saveSpec, renderVideo } from "./video/pipeline";
import { critique } from "./agents/critic";
import { log } from "./lib/ledger";

const H = (f: string) => path.join(ROOT, "handoffs", f);
const STATE = path.join(DATA_DIR, "actions", "state.json");
const readJ = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
type Art = { status: string; kind: string; projectId?: string; video?: string; script?: Script; text?: string; by?: string; critique?: any; log?: string[]; error?: string; approvedAt?: string; edited?: string[] };
const state: Record<string, Art> = fs.existsSync(STATE) ? readJ(STATE) : {};
const save = () => { fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(state, null, 2)); };
for (const a of Object.values(state)) if (a.status === "generating") a.status = a.video ? "ready" : "idle";

let glasserOk = { v: false, at: 0 };
const glasserReady = () => {
  if (process.env.GLASSER_API_KEY) return true;
  if (Date.now() - glasserOk.at > 15000) glasserOk = { v: spawnSync("glasser", ["balance", "--json"], { timeout: 8000 }).status === 0, at: Date.now() };
  return glasserOk.v;
};
export function mountDesk(app: Express) {
function snapshot() {
  const f = fs.existsSync(H("live.html")) ? H("live.html") : path.join(ROOT, "index.html");
  const html = fs.readFileSync(f, "utf8"); const i = html.search(/\bconst\s+data\s*=\s*/); const start = html.indexOf("{", i);
  let depth = 0, inStr = false, esc = false, end = start;
  for (let k = start; k < html.length; k++) { const c = html[k];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true; else if (c === "{") depth++; else if (c === "}" && --depth === 0) { end = k; break; } }
  return JSON.parse(html.slice(start, end + 1));
}
const catalog = () => readJ(path.join(ROOT, "fixtures", "brand.json")).documents as any[];

function desk() {
  const data = snapshot();
  const cov = fs.existsSync(H("coverage.json")) ? readJ(H("coverage.json")) : { posts: [] };
  const review = readJ(path.join(ROOT, "fixtures", "review-26dce20.json"));
  const ops: Record<string, any> = {};
  for (const p of cov.posts) for (const a of [...p.selected, ...p.deferred.map((d: any) => ({ ...d, deferred: true }))]) {
    const o = (ops[a.action_id] ??= { action_id: a.action_id, type: a.action_type, reason: a.reason, deferred: !!a.deferred, post_ids: [] });
    o.post_ids.push(p.post_id);
    const rv = review.items.find((it: any) => it.opportunity.description === a.reason);
    if (rv) Object.assign(o, { title: rv.opportunity.title, gap: rv.opportunity.gap, claim_ids: rv.opportunity.claim_ids, requirements: rv.opportunity.requirements_status });
    o.title ??= a.reason.split(". ")[0]; o.claim_ids ??= []; o.artifact = state[a.action_id] ?? null;
  }
  const decisions = Object.fromEntries(cov.posts.map((p: any) => [p.post_id, p]));
  const posts = data.posts.map((p: any) => { const plat = p.platform ?? "reddit"; const pid = String(p.id).startsWith(plat + ":") ? String(p.id) : `${plat}:${p.id}`; const d = decisions[pid];
    return { ...p, pid, outcome: d?.outcome ?? "pending", actions: [...(d?.selected ?? []), ...(d?.deferred ?? []).map((x: any) => ({ ...x, deferred: true }))].map((a: any) => a.action_id), noActionReason: d?.reason ?? review.no_action_reasons?.[pid] }; })
    .sort((a: any, b: any) => b.date - a.date);
  return { brand: data.brand, captured: data.captured, runId: cov.run_id, decisionSource: cov.decision_source, posts, ops, claims: catalog().map((c) => ({ id: c.claim_id, text: c.approved_claim, url: c.url })),
    glasser: glasserReady(), refresh: refreshState };
}
app.get("/api/desk", (_q, r) => { try { r.json(desk()); } catch (e: any) { r.status(500).json({ error: String(e.message ?? e) }); } });

/* ------------------------------------------------------------------ refresh (Glasser → classify → decisions) */
let refreshState: { running: boolean; lines: any[]; at?: string } = { running: false, lines: [] };
app.post("/api/refresh", (q, r) => {
  if (refreshState.running) return r.json(refreshState);
  refreshState = { running: true, lines: [], at: new Date().toISOString() };
  const args = ["refresh.py", "--query", q.body.query ?? "JEFIT", ...(q.body.decideOnly ? ["--decide-only"] : [])];
  const p = spawn("python3", args, { cwd: ROOT, env: process.env });
  const eat = (b: Buffer) => b.toString().split("\n").filter(Boolean).forEach((l) => { try { refreshState.lines.push(JSON.parse(l)); } catch { if (!/Traceback|^\s/.test(l)) refreshState.lines.push({ stage: "log", message: l.slice(0, 200) }); } });
  p.stdout.on("data", eat); p.stderr.on("data", eat);
  p.on("close", (code) => { refreshState.running = false; if (code && !refreshState.lines.some((l) => l.stage === "error")) refreshState.lines.push({ stage: "error", message: `refresh exited ${code}` }); });
  r.json(refreshState);
});
app.get("/api/refresh", (_q, r) => r.json(refreshState));

/* ------------------------------------------------------------------ creative generation per decision */
function ctxFor(aid: string): AdContext & { type: string } {
  const d = desk(); const o = d.ops[aid]; if (!o) throw new Error("unknown action " + aid);
  const posts = d.posts.filter((p: any) => o.post_ids.includes(p.pid)).map((p: any) => ({ text: `${p.title}\n${p.body}`.trim(), platform: p.platform ?? "reddit", url: p.url }));
  return { action_id: aid, title: o.title, description: o.reason, gap: o.gap, claim_ids: o.claim_ids, posts, type: o.type };
}
const criticProfile = () => {
  const p = readJ(path.join(DATA_DIR, "brands", "jefit", "profile.json"));
  return { ...p, claims: [...p.claims, ...catalog().map((c) => ({ id: c.claim_id, text: c.approved_claim, source: c.url, tier: /ADAPTIVE|SWAP/.test(c.claim_id) ? "elite" : "free" }))] };
};
let chain = Promise.resolve();
async function produceAd(aid: string, ctx: AdContext, script?: Script) {
  const a = state[aid]; const push = (m: string) => { a.log = [...(a.log ?? []).slice(-30), m]; };
  try {
    push("Writing script from decision context…"); script ??= await writeScript(ctx); a.script = script; a.by = script.by; save();
    push("Voicing lines (Runware TTS) + building scenes…");
    const id = `ad-${aid.toLowerCase()}`; const spec = await buildSpec(id, ctx, script); fs.mkdirSync(path.join(DATA_DIR, "projects", id), { recursive: true }); saveSpec(spec); a.projectId = id;
    push(`Rendering v${spec.version} (only changed scenes re-render)…`);
    const rep = await renderVideo(spec, "9:16", { log: (m) => push(m.replace(/^.*\/out\//, "out/")) });
    const c = critique(spec, criticProfile(), "9:16", rep.file);
    fs.writeFileSync(rep.file.replace(".mp4", ".critique.json"), JSON.stringify(c, null, 2));
    log(id, "render", "agent:generator", { version: spec.version, action: aid, rendered: rep.scenes.filter((s) => !s.cached).map((s) => s.id) });
    log(id, "critique", "agent:critic", c as any);
    Object.assign(a, { status: "ready", video: "/out/" + path.relative(OUT_DIR, rep.file) + "?v=" + spec.version, critique: { verdict: c.verdict, scores: (c as any).scores, issues: c.issues.slice(0, 8) } });
    push(`Done — critic: ${c.verdict}`);
  } catch (e: any) { a.status = "error"; a.error = String(e.message ?? e).slice(0, 400); }
  save();
}
const BANNED = /unlock|game.?changer|revolution|elevate|next level|seamless|journey|transform/i;
async function draftText(ctx: AdContext & { type: string }) {
  const claims = catalog().filter((c) => ctx.claim_ids.includes(c.claim_id));
  const kind = ctx.type === "REPLY" ? "a Reddit/X reply to the post(s)" : ctx.type === "POST" ? "an official JEFIT educational social post (not a reply)" : "a Jira ticket: title line, then problem, evidence (post links), repro/info needed, and what NOT to assume";
  const fallback = ctx.type === "CREATE_JIRA" ? `${ctx.title}\n\nProblem: ${ctx.description}\n\nNeeded: ${ctx.gap ?? "repro steps, app + OS version"}\n\nEvidence:\n${(ctx.posts ?? []).map((p) => "- " + p.url).join("\n")}`
    : `Hi from the JEFIT team. ${ctx.description} ${claims.map((c) => c.approved_claim).join(" ")}`.trim();
  const key = process.env.RUNWARE_API_KEY; if (!key) return { text: fallback, by: "template" };
  const sys = `Write ${kind} for JEFIT. Peer tone, specific, 40–110 words. ${ctx.type !== "CREATE_JIRA" ? "Disclose it comes from the JEFIT team. " : ""}State facts ONLY from APPROVED_CLAIMS; never invent features, numbers, prices, timelines or fixes. Respect GUARDRAILS. No hype words, no emojis, no hashtags. Output only the text.`;
  try {
    const res = await fetch("https://api.runware.ai/v1/chat/completions", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.RUNWARE_MODEL ?? "minimax:m3@0", messages: [{ role: "user", content: sys + "\n\nINPUT:\n" + JSON.stringify({ opportunity: ctx.title, decision_reason: ctx.description, GUARDRAILS: ctx.gap, APPROVED_CLAIMS: claims.map((c) => c.approved_claim), posts: (ctx.posts ?? []).map((p) => ({ url: p.url, text: p.text.slice(0, 900) })) }) + "\n\nOutput only the final text." }] }) });
    const j: any = await res.json(); const t = (j.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    if (!t || BANNED.test(t) || t.split(/\s+/).length > 200) return { text: fallback, by: "template (model draft failed guardrails)" };
    return { text: t, by: "runware:" + (process.env.RUNWARE_MODEL ?? "minimax:m3@0") };
  } catch (e) { return { text: fallback, by: "template (" + String(e).slice(0, 60) + ")" }; }
}
app.post("/api/actions/:aid/generate", async (q, r) => {
  const aid = q.params.aid;
  try {
    const ctx = ctxFor(aid);
    if (ctx.type === "GENERATE_AD") {
      state[aid] = { ...(state[aid] ?? {}), kind: "ad", status: "generating", log: [], error: undefined }; save();
      chain = chain.then(() => produceAd(aid, ctx)); return r.json(state[aid]);
    }
    state[aid] = { kind: ctx.type, status: "generating" }; save();
    const d = await draftText(ctx); state[aid] = { kind: ctx.type, status: "ready", text: d.text, by: d.by }; save();
    log("jefit-desk", "concepts", "agent:strategy", { action: aid, type: ctx.type, by: d.by }); r.json(state[aid]);
  } catch (e: any) { r.status(400).json({ error: String(e.message ?? e) }); }
});
/** Edit one script line → only that scene is re-voiced and re-rendered. */
app.put("/api/actions/:aid/script", (q, r) => {
  const aid = q.params.aid; const a = state[aid]; if (!a?.script) return r.status(400).json({ error: "generate first" });
  const next: Script = { ...a.script, ...q.body, by: a.script.by + " + human edit" };
  const edited = ["hook", "end"].filter((k) => (q.body as any)[k] && (q.body as any)[k] !== (a.script as any)[k]).concat((q.body.beats ?? []).filter((b: any, i: number) => b.line !== a.script!.beats[i]?.line).map((b: any) => b.claim_id));
  log(`ad-${aid.toLowerCase()}`, "human_edit", "human", { before: a.script, after: next, edited });
  Object.assign(a, { status: "generating", edited, log: [] }); save();
  chain = chain.then(() => produceAd(aid, ctxFor(aid), next)); r.json(a);
});
app.put("/api/actions/:aid/text", (q, r) => { const a = state[q.params.aid]; if (!a) return r.status(404).end(); log("jefit-desk", "human_edit", "human", { action: q.params.aid, before: a.text, after: q.body.text }); a.text = q.body.text; save(); r.json(a); });
app.post("/api/actions/:aid/:decision", (q, r) => {
  if (!["approve", "reject"].includes(q.params.decision)) return r.status(404).end();
  const aid = q.params.aid; const a = state[aid]; if (!a) return r.status(400).json({ error: "nothing generated yet" });
  if (q.params.decision === "approve" && a.critique?.verdict === "reject") return r.status(409).json({ error: "Critic rejected this ad — fix blockers first" });
  a.status = q.params.decision === "approve" ? "approved" : "rejected"; a.approvedAt = new Date().toISOString(); save();
  log(a.projectId ?? "jefit-desk", q.params.decision === "approve" ? "approved" : "rejected", "human", { action: aid, kind: a.kind, video: a.video, text: a.text, feedback: q.body.feedback });
  r.json(a);
});
app.get("/api/actions/:aid", (q, r) => r.json(state[q.params.aid] ?? null));

}
