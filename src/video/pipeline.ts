/**
 * Render pipeline: spec → per-scene clips (content-hash cached) → concat → scored audio → export.
 * Regenerating one scene only re-renders that scene's clip; the rest come from cache.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import type { Format, VideoSpec } from "./types";
import { providerFor, ensureDir } from "./provider";
import { scoreToEdit } from "../audio/synth";
import { ROOT, OUT_DIR, PUBLIC_DIR, DATA_DIR } from "../lib/paths";

const RENDERER_VERSION = "r7"; // bump to invalidate cache when scene components change
const ff = (args: string[]) => execFileSync("ffmpeg", ["-v", "error", "-y", ...args], { stdio: ["ignore", "inherit", "inherit"] });

export const sceneHash = (spec: VideoSpec, i: number, format: Format) =>
  crypto.createHash("sha1").update(JSON.stringify({ s: spec.scenes[i], th: spec.theme, fps: spec.fps, d: spec.scenes[i].type === "endCard" ? spec.disclaimer : null, format, RENDERER_VERSION, src: componentsHash() })).digest("hex").slice(0, 16);

let _ch: string | null = null;
function componentsHash() {
  if (_ch) return _ch;
  const h = crypto.createHash("sha1");
  for (const f of ["scenes.tsx", "primitives.tsx", "Root.tsx"]) h.update(fs.readFileSync(path.join(ROOT, "src/remotion", f)));
  return (_ch = h.digest("hex").slice(0, 8));
}

export type RenderReport = { file: string; format: Format; scenes: { id: string; cached: boolean; ms: number; clip: string }[]; audio?: string; ms: number };

export async function renderVideo(spec: VideoSpec, format: Format, opts: { log?: (m: string) => void } = {}): Promise<RenderReport> {
  const log = opts.log ?? console.log;
  const t0 = Date.now();
  const cacheDir = path.join(OUT_DIR, "cache"); ensureDir(cacheDir);
  const outDir = path.join(OUT_DIR, spec.id, `v${spec.version}`); ensureDir(outDir);
  const scenes: RenderReport["scenes"] = [];

  for (let i = 0; i < spec.scenes.length; i++) {
    const clip = path.join(cacheDir, `${sceneHash(spec, i, format)}.mp4`);
    if (fs.existsSync(clip)) { scenes.push({ id: spec.scenes[i].id, cached: true, ms: 0, clip }); continue; }
    const p = providerFor(spec.scenes[i]);
    log(`render ${spec.id} ${format} scene ${spec.scenes[i].id} via ${p.id}`);
    const tmp = clip.replace(".mp4", ".tmp.mp4");
    const r = await p.renderScene({ spec, sceneIndex: i, format, outFile: tmp });
    fs.renameSync(tmp, clip);
    scenes.push({ id: spec.scenes[i].id, cached: false, ms: r.ms, clip });
  }

  // concat (identical encoder params → stream copy)
  const list = path.join(outDir, `concat-${format.replace(":", "x")}.txt`);
  fs.writeFileSync(list, scenes.map((s) => `file '${s.clip.replace(/'/g, "'\\''")}'`).join("\n"));
  const silent = path.join(outDir, `silent-${format.replace(":", "x")}.mp4`);
  ff(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", silent]);

  // audio — scored to the edit
  const duration = spec.scenes.reduce((a, s) => a + Math.round(s.durationSec * spec.fps), 0) / spec.fps;
  let audioFile: string | undefined;
  if (spec.audio) {
    if (spec.audio.src.startsWith("generated:")) {
      const style = spec.audio.src.split(":")[1] as any;
      let acc = 0; const cues = spec.scenes.map((s) => { const c = acc; acc += Math.round(s.durationSec * spec.fps) / spec.fps; return c; });
      audioFile = path.join(outDir, "score.wav");
      scoreToEdit(audioFile, style, spec.audio.bpm ?? 100, duration, cues);
    } else audioFile = path.join(PUBLIC_DIR, spec.audio.src);
  }
  const fname = `${spec.id}-v${spec.version}-${format.replace(":", "x")}.mp4`;
  const file = path.join(outDir, fname);
  if (audioFile) {
    const fadeStart = Math.max(0, duration - 1.2).toFixed(2);
    const vo = spec.audio!.voiceover;
    if (vo) {
      ff(["-i", silent, "-i", audioFile, "-i", path.join(PUBLIC_DIR, vo.src), "-map", "0:v", "-map", "[a]", "-c:v", "copy",
        "-filter_complex", `[1:a]volume=${spec.audio!.volume * 0.22},afade=t=in:d=0.05,afade=t=out:st=${fadeStart}:d=1.2[m];[2:a]aresample=48000,volume=${vo.volume}[v];[m]aresample=48000[m2];[m2][v]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[a]`,
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", duration.toFixed(3), "-movflags", "+faststart", file]);
    } else
    ff(["-i", silent, "-i", audioFile, "-map", "0:v", "-map", "1:a", "-c:v", "copy",
      "-af", `volume=${spec.audio!.volume},afade=t=in:d=0.05,afade=t=out:st=${fadeStart}:d=1.2,loudnorm=I=-14:TP=-1.5:LRA=11`,
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", duration.toFixed(3), "-movflags", "+faststart", file]);
  } else fs.copyFileSync(silent, file);
  fs.rmSync(silent);
  log(`done ${file} (${((Date.now() - t0) / 1000).toFixed(1)}s, ${scenes.filter((s) => !s.cached).length} scenes rendered)`);
  return { file, format, scenes, audio: audioFile, ms: Date.now() - t0 };
}

/** Frames at each scene's key moments → contact sheet (used by critic + UI). */
export function extractKeyframes(spec: VideoSpec, videoFile: string, outDir: string) {
  ensureDir(outDir);
  let acc = 0; const frames: { sceneId: string; t: number; file: string }[] = [];
  for (const s of spec.scenes) {
    const d = Math.round(s.durationSec * spec.fps) / spec.fps;
    for (const [k, frac] of [["a", 0.12], ["b", 0.85]] as const) {
      const t = acc + d * frac; const file = path.join(outDir, `${s.id}-${k}.jpg`);
      ff(["-ss", t.toFixed(3), "-i", videoFile, "-frames:v", "1", "-q:v", "3", file]);
      frames.push({ sceneId: s.id, t, file });
    }
    acc += d;
  }
  return frames;
}

export function contactSheet(frames: { file: string }[], out: string, cols = 6, w = 320) {
  const inputs = frames.flatMap((f) => ["-i", f.file]);
  const n = frames.length; const rows = Math.ceil(n / cols);
  const scaled = frames.map((_, i) => `[${i}]scale=${w}:-2[s${i}]`).join(";");
  const layout = frames.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols)}*h0`).join("|").replace(/\*h0/g, "");
  // use xstack with computed heights
  const probe = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", frames[0].file]).toString().trim().split(",").map(Number);
  const h = Math.round((probe[1] / probe[0]) * w / 2) * 2;
  const lay = frames.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols) * h}`).join("|");
  void layout; void rows;
  ff([...inputs, "-filter_complex", `${scaled};${frames.map((_, i) => `[s${i}]`).join("")}xstack=inputs=${n}:layout=${lay}:fill=gray`, "-frames:v", "1", out]);
  return out;
}

export const loadSpec = (projectId: string): VideoSpec => JSON.parse(fs.readFileSync(path.join(DATA_DIR, "projects", projectId, "spec.json"), "utf8"));
export const saveSpec = (spec: VideoSpec) => fs.writeFileSync(path.join(DATA_DIR, "projects", spec.id, "spec.json"), JSON.stringify(spec, null, 2));
