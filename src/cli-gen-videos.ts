import fs from "node:fs";
import path from "node:path";
import { generateVideo, type GenMeta } from "./agents/footage";
import { PUBLIC_DIR } from "./lib/paths";
const photos = JSON.parse(fs.readFileSync("data/brands/jefit/generated/photos.json", "utf8"));
const meta = (id: string): GenMeta => JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, photos[id].file + ".json"), "utf8"));
const BENCH = "The lifter breathes slowly between sets, thumb taps the phone screen once, then lifts their head and looks toward the window light. Dust drifts through the light beam. Camera locked off with a very slow push in. Subtle, natural, real-time motion. Film grain.";
const ROOF = "The athlete performs one slow, controlled deadlift: grips the barbell, stands up tall, pauses at the top, then lowers it back to the ground. Camera locked off. Warm low sun, gentle breeze. Real-time natural motion. Film grain.";
const jobs = [["bench-16x9", BENCH], ["bench-9x16", BENCH], ["roof-16x9", ROOF], ["roof-9x16", ROOF]] as const;
(async () => {
  const out: Record<string, unknown> = {};
  await Promise.all(jobs.map(async ([id, prompt]) => {
    const m = await generateVideo({ prompt, firstFrame: meta(id), durationSec: 8, project: "jefit-brand", onPoll: (s) => process.stdout.write(`${id}:${s} `) });
    out[id] = { file: m.publicPath, cost: m.costUSD }; console.log("\n", id, m.publicPath, m.costUSD);
  }));
  fs.writeFileSync("data/brands/jefit/generated/videos.json", JSON.stringify(out, null, 2));
})().catch((e) => { console.error(String(e).slice(0, 800)); process.exit(1); });
