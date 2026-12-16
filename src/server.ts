/**
 * Growth Studio server — one dashboard for the whole loop:
 *   Listen (Reddit) → Map (issue → content) → Create (videos) → Critique → Approve → Respond.
 * Run: npx tsx src/server.ts   →  http://127.0.0.1:8777
 */
import "./lib/env";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { ROOT, DATA_DIR, OUT_DIR, PUBLIC_DIR } from "./lib/paths";
import { loadSpec, saveSpec, renderVideo } from "./video/pipeline";
import { critique } from "./agents/critic";
import { generateConcepts } from "./agents/strategy";
import { log, read, exportDataset } from "./lib/ledger";
import { mountDesk } from "./desk";
import type { Format, VideoSpec } from "./video/types";

export const app = express();
app.use(express.json({ limit: "2mb" }));
app.use("/showcase", express.static(path.join(ROOT, "showcase")));
app.use("/out", express.static(OUT_DIR));
app.use("/public", express.static(PUBLIC_DIR));
app.get("/", (_q, r) => r.sendFile(path.join(ROOT, "web", "landing.html")));
app.get("/desk", (_q, r) => r.sendFile(path.join(ROOT, "web", "desk.html")));
app.use("/assets", express.static(path.join(ROOT, "web", "assets")));
app.get("/legacy", (_q, r) => r.sendFile(path.join(ROOT, "web", "dashboard.html")));

const brandFile = (slug: string, f: string) => path.join(DATA_DIR, "brands", slug, f);
const readJson = (f: string) => JSON.parse(fs.readFileSync(f, "utf8"));
const profile = () => readJson(brandFile("jefit", "profile.json"));
const mapping = () => readJson(path.join(DATA_DIR, "mapping", "jefit-issue-content.json"));

/* ------------------------------------------------------------------ brand + strategy */
app.get("/api/brand/:slug", (q, r) => {
  const slug = q.params.slug;
  r.json({ profile: readJson(brandFile(slug, "profile.json")), assets: readJson(brandFile(slug, "assets/manifest.json")),
    generated: fs.existsSync(brandFile(slug, "generated/photos.json")) ? readJson(brandFile(slug, "generated/photos.json")) : {} });
});
app.post("/api/discover", async (q, r) => {
  const { discoverBrand } = await import("./agents/brandDiscovery");
  try { r.json(await discoverBrand(q.body.url, { maxPages: 12 })); } catch (e: any) { r.status(500).json({ error: String(e) }); }
});
app.post("/api/concepts", async (q, r) => {
  const brief = { objective: q.body.objective ?? "awareness", audience: q.body.audience ?? "consistency-seeker", notes: q.body.notes };
  const out = await generateConcepts("jefit", brief as any);
  log("jefit-brand", "brief", "human", brief);
  log("jefit-brand", "concepts", "agent:strategy", { brief, ids: out.concepts.map((c: any) => c.id), source: out.source });
  r.json(out);
});
app.get("/api/mapping", (_q, r) => r.json(mapping()));

/* ------------------------------------------------------------------ projects / studio */
const latestRenders = (id: string) => {
  const dir = path.join(OUT_DIR, id); if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((v) => /^v\d+$/.test(v)).sort((a, b) => +b.slice(1) - +a.slice(1)).flatMap((v) =>
    fs.readdirSync(path.join(dir, v)).filter((f) => f.endsWith(".mp4") && !f.startsWith("silent")).map((f) => {
      const c = path.join(dir, v, f.replace(".mp4", ".critique.json"));
      return { version: +v.slice(1), file: `/out/${id}/${v}/${f}`, format: f.match(/-(\d+x\d+)\.mp4$/)?.[1]?.replace("x", ":"), critique: fs.existsSync(c) ? readJson(c) : null };
    }));
};
app.get("/api/projects", (_q, r) => {
  const ids = fs.readdirSync(path.join(DATA_DIR, "projects")).filter((d) => fs.existsSync(path.join(DATA_DIR, "projects", d, "spec.json")));
  r.json(ids.map((id) => { const s = loadSpec(id); const rs = latestRenders(id); return { id, title: s.title, version: s.version, formats: s.formats, scenes: s.scenes.length, duration: +s.scenes.reduce((a, x) => a + x.durationSec, 0).toFixed(1), latest: rs[0] ?? null, approved: read(id).some((e) => e.type === "approved") }; }));
});
app.get("/api/projects/:id", (q, r) => r.json({ spec: loadSpec(q.params.id), renders: latestRenders(q.params.id), ledger: read(q.params.id).slice(-60) }));

/** Edit one scene (text lines, duration, beat). Creates a new spec version and logs the human edit with before/after. */
app.put("/api/projects/:id/scenes/:sceneId", (q, r) => {
  const spec = loadSpec(q.params.id);
  const i = spec.scenes.findIndex((s) => s.id === q.params.sceneId);
  if (i < 0) return r.status(404).json({ error: "scene not found" });
  const before = JSON.parse(JSON.stringify(spec.scenes[i]));
  Object.assign(spec.scenes[i], q.body.patch);
  spec.version += 1; saveSpec(spec);
  log(spec.id, "human_edit", "human", { sceneId: q.params.sceneId, before, after: spec.scenes[i], version: spec.version });
  r.json({ version: spec.version, scene: spec.scenes[i] });
});

/* render jobs (sequential queue; scene cache means only edited scenes re-render) */
type Job = { id: string; project: string; format: Format; status: "queued" | "running" | "done" | "error"; log: string[]; result?: any };
const jobs = new Map<string, Job>(); let chain = Promise.resolve();
app.post("/api/projects/:id/render", (q, r) => {
  const job: Job = { id: crypto.randomUUID().slice(0, 8), project: q.params.id, format: (q.body.format ?? "9:16") as Format, status: "queued", log: [] };
  jobs.set(job.id, job);
  chain = chain.then(async () => {
    job.status = "running";
    try {
      const spec = loadSpec(job.project);
      const rep = await renderVideo(spec, job.format, { log: (m) => job.log.push(m) });
      const c = critique(spec, profile(), job.format, rep.file);
      fs.writeFileSync(rep.file.replace(".mp4", ".critique.json"), JSON.stringify(c, null, 2));
      log(spec.id, "render", "agent:generator", { version: spec.version, format: job.format, scenes: rep.scenes.map((s) => ({ id: s.id, cached: s.cached })) });
      log(spec.id, "critique", "agent:critic", c as any);
      job.result = { file: "/out/" + path.relative(OUT_DIR, rep.file), rendered: rep.scenes.filter((s) => !s.cached).map((s) => s.id), cached: rep.scenes.filter((s) => s.cached).length, critique: c };
      job.status = "done";
    } catch (e: any) { job.status = "error"; job.log.push(String(e?.stack ?? e)); }
  });
  r.json(job);
});
app.get("/api/jobs/:id", (q, r) => r.json(jobs.get(q.params.id) ?? { status: "missing" }));

app.post("/api/projects/:id/feedback", (q, r) => {
  const e = log(q.params.id, "human_feedback", "human", q.body); r.json(e);
});
app.post("/api/projects/:id/approve", (q, r) => {
  const rs = latestRenders(q.params.id).find((x) => x.format === q.body.format) ?? latestRenders(q.params.id)[0];
  if (!rs) return r.status(400).json({ error: "render first" });
  if (rs.critique && rs.critique.verdict === "reject") return r.status(409).json({ error: "critic rejected this version — fix blockers before approval", issues: rs.critique.issues.filter((i: any) => i.severity === "blocker") });
  r.json(log(q.params.id, "approved", "human", { file: rs.file, version: rs.version, format: rs.format, criticVerdict: rs.critique?.verdict ?? "not-run" }));
});
app.get("/api/projects/:id/dataset", (q, r) => { r.setHeader("Content-Disposition", `attachment; filename=${q.params.id}-dataset.json`); r.json(exportDataset(q.params.id)); });

/* ------------------------------------------------------------------ listening → response */
type Signal = { id: string; source: "reddit" | "paste"; sub?: string; url?: string; author?: string; title: string; body: string; created: number; topic?: string; tone?: string; match?: any; draft?: string; status: "new" | "approved" | "rejected" | "posted"; postedUrl?: string };
const SIG_FILE = path.join(DATA_DIR, "listening", "signals.json");
const signals: Signal[] = fs.existsSync(SIG_FILE) ? readJson(SIG_FILE) : [];
const saveSignals = () => { fs.mkdirSync(path.dirname(SIG_FILE), { recursive: true }); fs.writeFileSync(SIG_FILE, JSON.stringify(signals, null, 2)); };

const TOPIC_RULES: [string, RegExp][] = [
  ["App performance", /crash|laggy|bug|freez|unusable/i],
  ["Device sync & workout tracking", /apple watch|wear ?os|strava|sync|health ?kit/i],
  ["Moving workout history", /export|import|transfer|move my (data|history)/i],
  ["Choosing a workout app", /keep track|what (app|do you (guys )?use)|which app|tracker|log(ging)? (my )?workouts|notebook|spreadsheet|notes app|hevy|strong app|fitbod/i],
  ["Training plans & progression", /progressive overload|what (weight|to lift)|plateau|program|routine|deload|next weight/i],
  ["Progress insights", /progress|1rm|one rep max|pr\b|personal record|wrapped|stats|chart/i],
  ["Consistency / motivation (r/fitness general)", /consisten|motivat|streak|fell off|keep going|habit|routine stick|forget/i],
  ["Choosing a workout app", /app|tracker|log(ging)? (my )?workouts|notebook|spreadsheet|hevy|strong app|fitbod/i],
];
function classify(text: string) {
  const m = mapping();
  for (const [topic, re] of TOPIC_RULES) if (re.test(text)) return m.topics.find((t: any) => t.topic === topic) ?? { topic };
  return null;
}

const BANNED = /unlock|game.?changer|revolution|elevate|next level|seamless|journey|transform/i;
async function draftReply(sig: Signal, match: any) {
  const claims = profile().claims.filter((c: any) => (match.claims ?? []).includes(c.id));
  const fallback = match.response === "content" || match.response === "content+reply"
    ? `Not sure what you've tried, but the thing that helped me most was logging every set so I always knew what I did last time. (Disclosure: I work on Jefit.) Jefit pre-fills last session's weight and reps and starts the rest timer on its own, and logging is free. Happy to answer questions either way.`
    : match.response === "bug" || match.response === "support"
    ? `Sorry you're running into this. (I work on Jefit.) Could you share your device, OS and app version, and the steps right before it happened? We'll pass it to the team.`
    : `Thanks for raising this. (I work on Jefit.) Which app or file format would you want to move your history to or from?`;
  const key = process.env.RUNWARE_API_KEY;
  if (!key) return { text: fallback, by: "template" };
  try {
    const sys = `You draft a Reddit reply on behalf of Jefit staff for a human to approve. Rules: answer the person's actual question first, in a peer tone; 40–90 words; include "(Disclosure: I work on Jefit.)"; only state facts from VERIFIED_CLAIMS; never invent features, numbers or testimonials; no hype words (unlock, game-changer, journey, seamless, elevate); no links; no emojis. If the post is a bug or complaint, do not advertise — ask for details. Output only the reply text.`;
    const user = JSON.stringify({ post: { sub: sig.sub, title: sig.title, body: sig.body.slice(0, 2000) }, topic: match.topic, response_type: match.response, VERIFIED_CLAIMS: claims.map((c: any) => c.text) });
    const res = await fetch("https://api.runware.ai/v1/chat/completions", { method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.RUNWARE_MODEL ?? "minimax:m3@0", messages: [{ role: "system", content: sys }, { role: "user", content: user }] }) });
    const j: any = await res.json();
    let text: string = j.choices?.[0]?.message?.content?.trim() ?? "";
    text = text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    // guardrails — independent of the model
    if (!text || BANNED.test(text) || !/work on jefit/i.test(text) || text.split(/\s+/).length > 130) return { text: fallback, by: "template (model draft failed guardrails)" };
    return { text, by: "runware:" + (process.env.RUNWARE_MODEL ?? "minimax:m3@0") };
  } catch { return { text: fallback, by: "template" }; }
}

async function ingest(sig: Signal) {
  if (signals.some((s) => s.id === sig.id)) return signals.find((s) => s.id === sig.id)!;
  const match = classify(`${sig.title} ${sig.body}`);
  sig.match = match; sig.topic = match?.topic;
  if (match) { const d = await draftReply(sig, match); sig.draft = d.text; (sig as any).draftBy = d.by; }
  signals.unshift(sig); saveSignals();
  log("jefit-listening", "concepts", "agent:strategy", { signal: sig.id, topic: sig.topic, response: match?.response, content: match?.content });
  return sig;
}

/** Reddit read: OAuth app-only token (REDDIT_CLIENT_ID/SECRET). Anonymous JSON is blocked (403). */
let token: { v: string; exp: number } | null = null;
async function redditToken() {
  if (token && token.exp > Date.now()) return token.v;
  const id = process.env.REDDIT_CLIENT_ID, secret = process.env.REDDIT_CLIENT_SECRET;
  if (!id || !secret) throw new Error("Set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET in .env for live Reddit listening");
  const body = process.env.REDDIT_USERNAME ? new URLSearchParams({ grant_type: "password", username: process.env.REDDIT_USERNAME!, password: process.env.REDDIT_PASSWORD ?? "" }) : new URLSearchParams({ grant_type: "client_credentials" });
  const r = await fetch("https://www.reddit.com/api/v1/access_token", { method: "POST", headers: { Authorization: "Basic " + Buffer.from(`${id}:${secret}`).toString("base64"), "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" }, body });
  const j: any = await r.json(); if (!j.access_token) throw new Error("Reddit auth failed: " + JSON.stringify(j));
  token = { v: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 }; return token.v;
}
const UA = "web:jefit-growth-studio:0.1 (hackathon demo; human-approved replies)";
app.post("/api/listen/poll", async (q, r) => {
  const sub = (q.body.sub ?? "fitness").replace(/^r\//, "");
  try {
    const t = await redditToken();
    const res = await fetch(`https://oauth.reddit.com/r/${sub}/new?limit=${q.body.limit ?? 25}`, { headers: { Authorization: "Bearer " + t, "User-Agent": UA } });
    const j: any = await res.json();
    const added = [];
    for (const c of j.data?.children ?? []) {
      const d = c.data;
      if (q.body.keyword && !new RegExp(q.body.keyword, "i").test(d.title + " " + d.selftext)) continue;
      added.push(await ingest({ id: "t3_" + d.id, source: "reddit", sub: d.subreddit, url: "https://www.reddit.com" + d.permalink, author: d.author, title: d.title, body: d.selftext ?? "", created: d.created_utc, status: "new" }));
    }
    r.json({ ok: true, live: true, count: added.length });
  } catch (e: any) { r.status(400).json({ ok: false, live: false, error: String(e.message ?? e) }); }
});
app.post("/api/listen/paste", async (q, r) => {
  const sig = await ingest({ id: "paste_" + crypto.randomUUID().slice(0, 8), source: "paste", sub: q.body.sub ?? "fitness", url: q.body.url, author: q.body.author ?? "u/demo", title: q.body.title ?? "", body: q.body.body ?? "", created: Date.now() / 1000, status: "new" });
  r.json(sig);
});
app.get("/api/listen/signals", (_q, r) => r.json({ signals, live: !!(process.env.REDDIT_CLIENT_ID && process.env.REDDIT_CLIENT_SECRET), canPost: !!(process.env.REDDIT_USERNAME && process.env.REDDIT_TEST_SUBREDDIT) }));
app.post("/api/listen/:id/decision", async (q, r) => {
  const s = signals.find((x) => x.id === q.params.id); if (!s) return r.status(404).end();
  if (q.body.draft) s.draft = q.body.draft;
  if (q.body.action === "reject") { s.status = "rejected"; saveSignals(); log("jefit-listening", "rejected", "human", { signal: s.id, topic: s.topic }); return r.json(s); }
  s.status = "approved";
  log("jefit-listening", "approved", "human", { signal: s.id, topic: s.topic, reply: s.draft, content: s.match?.content });
  // Posting only to a subreddit the team owns (demo) — never auto-posts into third-party communities.
  const testSub = process.env.REDDIT_TEST_SUBREDDIT;
  if (q.body.action === "post" && testSub && process.env.REDDIT_USERNAME) {
    try {
      const t = await redditToken();
      const text = `**Replying to r/${s.sub}: "${s.title}"**\n\n${s.draft}\n\n---\n*Drafted by Jefit Growth Studio, approved by a human. Original: ${s.url ?? "(pasted)"}*`;
      const res = await fetch("https://oauth.reddit.com/api/submit", { method: "POST", headers: { Authorization: "Bearer " + t, "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ sr: testSub, kind: "self", title: `[Response draft] ${s.title}`.slice(0, 290), text, api_type: "json" }) });
      const j: any = await res.json();
      s.postedUrl = j.json?.data?.url; s.status = s.postedUrl ? "posted" : "approved";
      if (!s.postedUrl) (s as any).postError = JSON.stringify(j.json?.errors ?? j).slice(0, 300);
      log("jefit-listening", "export", "human", { signal: s.id, postedTo: testSub, url: s.postedUrl });
    } catch (e: any) { (s as any).postError = String(e.message ?? e); }
  }
  saveSignals(); r.json(s);
});

mountDesk(app);
const PORT = +(process.env.DESK_PORT ?? 8777);
app.listen(PORT, "127.0.0.1", () => console.log(`Growth Studio → http://127.0.0.1:${PORT}`));
