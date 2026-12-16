/** Regenerate bench footage after human feedback: no dust/particles, proud smile on the look-up, same person in both formats. */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { generateVideo, type GenMeta } from "./agents/footage";
import { PUBLIC_DIR } from "./lib/paths";
import { log } from "./lib/ledger";
const photos = JSON.parse(fs.readFileSync("data/brands/jefit/generated/photos.json", "utf8"));
const src: GenMeta = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, photos["bench-16x9"].file + ".json"), "utf8"));
// 9:16 still cut from the SAME 16:9 photo so both formats show the same person (local crop, no new generation)
const vfile = path.join(PUBLIC_DIR, "generated", "img-bench-16x9-crop-9x16.jpg");
execFileSync("ffmpeg", ["-v", "error", "-y", "-i", src.file, "-vf", "crop=864:1536:(iw-864)/2+40:0,scale=1080:1920:flags=lanczos", "-q:v", "2", vfile]);
const vert: GenMeta = { ...src, file: vfile, publicPath: "generated/img-bench-16x9-crop-9x16.jpg", width: 1080, height: 1920, taskUUID: src.taskUUID + "-crop9x16" };
fs.writeFileSync(vfile + ".json", JSON.stringify({ ...vert, derivedFrom: src.publicPath, edit: "center crop 9:16 + lanczos upscale" }, null, 2));
const PROMPT = "The lifter rests between sets, calm and focused. She glances down at the phone in her hand and reads it for a moment, then lifts her head and breaks into a small, proud smile, eyes bright, clearly pleased. The air in the room is still and perfectly clear: no dust, no particles, no smoke, no haze, nothing floating. Soft warm window light. Camera locked off with a very slow push in. Natural real-time motion, 35mm film look.";
log("jefit-demo-bench", "human_feedback", "human", { text: "why is there so much dust flying around… and why is she upset", sceneId: "b1-between-sets", target: "footage" });
(async () => {
  const out: Record<string, unknown> = {};
  await Promise.all([["16:9", src], ["9:16", vert]].map(async ([f, frame]: any) => {
    const m = await generateVideo({ prompt: PROMPT, firstFrame: frame, durationSec: 8, project: "jefit-demo-bench", onPoll: (s) => process.stdout.write(`${f}:${s} `) });
    out[f] = m.publicPath; console.log("\n", f, m.publicPath, m.costUSD);
  }));
  fs.writeFileSync("data/brands/jefit/generated/bench-v2.json", JSON.stringify(out, null, 2));
})().catch((e) => { console.error(String(e).slice(0, 800)); process.exit(1); });
void crypto;
