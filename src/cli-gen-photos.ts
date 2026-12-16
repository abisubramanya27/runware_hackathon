/** Art-directed photo set for JEFIT brand assets + video first frames (Runware · Krea 3). */
import fs from "node:fs";
import { generateImage } from "./agents/footage";
const FILM = "Shot on 35mm film, Kodak Portra 400, natural fine grain, slightly soft, documentary, unposed, true-to-life colour. No text, no logos, no watermarks.";
const ROOF = "Wide film photograph. A deep, saturated cobalt-blue late-afternoon sky fills the upper two thirds of the frame, completely clear and empty. Below, the flat concrete roof of an old building with a single squat rack and a loaded barbell; one athlete in a plain black t-shirt is mid-deadlift, small in the frame, lower center. Warm low sun from the left casting long shadows. Out-of-focus chain-link fence in the extreme foreground at the bottom edge. " + FILM;
const BENCH = "Film still, quiet strength gym just after sunrise. A lifter in a grey t-shirt sits on a flat bench between sets, forearms on knees, catching their breath, looking down at a phone in one hand. A single shaft of warm window light cuts across the dark room, dust in the air, plates and a barbell rack softly out of focus behind. Large calm empty dark area on the left third of the frame. Moody, low-key, deep shadows, warm highlights. " + FILM;
const HANDS = "Close-up film photograph of two chalked hands gripping a knurled steel barbell, shallow depth of field, chalk dust floating in warm side light, dark background, tactile texture. " + FILM;
const set = [
  { id: "roof-4x5", prompt: ROOF, width: 1824, height: 2288, seed: 11 },
  { id: "roof-9x16", prompt: ROOF, width: 1536, height: 2736, seed: 11 },
  { id: "roof-16x9", prompt: ROOF.replace("upper two thirds", "upper three quarters").replace("lower center", "lower right third"), width: 2736, height: 1536, seed: 11 },
  { id: "bench-16x9", prompt: BENCH, width: 2736, height: 1536, seed: 21 },
  { id: "bench-9x16", prompt: BENCH.replace("left third", "upper half"), width: 1536, height: 2736, seed: 21 },
  { id: "hands-4x5", prompt: HANDS, width: 1824, height: 2288, seed: 31 },
];
(async () => {
  const out: Record<string, unknown> = {};
  await Promise.all(set.map(async (s) => { const m = await generateImage({ ...s, model: "krea:krea@3", project: "jefit-brand" }); out[s.id] = { file: m.publicPath, cost: m.costUSD }; console.log(s.id, m.publicPath, m.costUSD); }));
  fs.writeFileSync("data/brands/jefit/generated/photos.json", JSON.stringify(out, null, 2));
})().catch((e) => { console.error(String(e).slice(0, 600)); process.exit(1); });
