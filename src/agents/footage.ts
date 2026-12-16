/**
 * Footage/imagery provider (Runware). Generative media is an *input* to the Remotion compositor,
 * never the final ad: type, UI and brand stay programmatic and editable.
 * Every asset is cached by (model, prompt, size, seed, firstFrame) and recorded with provenance:
 * prompt, model, taskUUID, cost, createdAt, aiGenerated=true. Same interface fits Runway/Veo/etc.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { runwareCall, runAsync, uuid } from "../lib/runware";
import { PUBLIC_DIR } from "../lib/paths";
import { log } from "../lib/ledger";

export type GenMeta = { file: string; publicPath: string; kind: "image" | "video"; model: string; prompt: string; width: number; height: number; seed: number; durationSec?: number; firstFrame?: string; taskUUID: string; costUSD?: number; createdAt: string; aiGenerated: true; provider: "runware" };

const DIR = path.join(PUBLIC_DIR, "generated");
const key = (o: object) => crypto.createHash("sha1").update(JSON.stringify(o)).digest("hex").slice(0, 14);
async function download(url: string, file: string) { const r = await fetch(url); fs.writeFileSync(file, Buffer.from(await r.arrayBuffer())); }

export async function generateImage(o: { prompt: string; width: number; height: number; seed?: number; model?: string; negativePrompt?: string; project?: string }): Promise<GenMeta> {
  fs.mkdirSync(DIR, { recursive: true });
  const model = o.model ?? "krea:krea@2-raw"; const seed = o.seed ?? 7;
  const id = key({ model, p: o.prompt, n: o.negativePrompt, w: o.width, h: o.height, seed });
  const file = path.join(DIR, `img-${id}.jpg`), metaF = file + ".json";
  if (fs.existsSync(metaF)) return JSON.parse(fs.readFileSync(metaF, "utf8"));
  const taskUUID = uuid();
  const d = await runwareCall([{ taskType: "imageInference", taskUUID, model, positivePrompt: o.prompt, ...(o.negativePrompt ? { negativePrompt: o.negativePrompt } : {}), width: o.width, height: o.height, seed, numberResults: 1, outputFormat: "JPG", includeCost: true }]);
  await download(d[0].imageURL, file);
  const meta: GenMeta = { file, publicPath: path.relative(PUBLIC_DIR, file), kind: "image", model, prompt: o.prompt, width: o.width, height: o.height, seed, taskUUID, costUSD: d[0].cost, createdAt: new Date().toISOString(), aiGenerated: true, provider: "runware" };
  fs.writeFileSync(metaF, JSON.stringify(meta, null, 2));
  if (o.project) log(o.project, "spec_version", "agent:generator", { generatedAsset: meta });
  return meta;
}

/** Image-to-video: animates an approved still so footage and posters share one world. */
export async function generateVideo(o: { prompt: string; firstFrame: GenMeta; durationSec: 4 | 6 | 8; model?: string; project?: string; onPoll?: (s: string) => void }): Promise<GenMeta> {
  fs.mkdirSync(DIR, { recursive: true });
  const model = o.model ?? "google:veo@3.1-lite";
  const id = key({ model, p: o.prompt, f: o.firstFrame.taskUUID, d: o.durationSec });
  const file = path.join(DIR, `vid-${id}.mp4`), metaF = file + ".json";
  if (fs.existsSync(metaF)) return JSON.parse(fs.readFileSync(metaF, "utf8"));
  const b64 = "data:image/jpeg;base64," + fs.readFileSync(o.firstFrame.file).toString("base64");
  const taskUUID = uuid();
  const row = await runAsync({ taskType: "videoInference", taskUUID, model, positivePrompt: o.prompt, duration: o.durationSec, resolution: "1080p", inputs: { frameImages: [{ image: b64, frame: "first" }] }, providerSettings: { google: { generateAudio: false } }, includeCost: true }, { onPoll: o.onPoll });
  await download(row.videoURL, file);
  const meta: GenMeta = { file, publicPath: path.relative(PUBLIC_DIR, file), kind: "video", model, prompt: o.prompt, width: o.firstFrame.width, height: o.firstFrame.height, seed: o.firstFrame.seed, durationSec: o.durationSec, firstFrame: o.firstFrame.publicPath, taskUUID, costUSD: row.cost, createdAt: new Date().toISOString(), aiGenerated: true, provider: "runware" };
  fs.writeFileSync(metaF, JSON.stringify(meta, null, 2));
  if (o.project) log(o.project, "spec_version", "agent:generator", { generatedAsset: meta });
  return meta;
}

export { uuid };
