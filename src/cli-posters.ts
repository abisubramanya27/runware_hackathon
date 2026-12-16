/** Brand posters: same footage components as the videos, rendered as stills (last frame). */
import fs from "node:fs";
import path from "node:path";
import type { Format, VideoSpec, FootageScene } from "./video/types";
import { OUT_DIR } from "./lib/paths";
const photos = JSON.parse(fs.readFileSync("data/brands/jefit/generated/photos.json", "utf8"));
const theme = { bg: "#000000", fg: "#FFFFFF", accent: "#3179FF", muted: "#9AA0AA", success: "#31CC37", headingFont: "Barlow", bodyFont: "Inter" } as const;
const CREDIT = "Photo AI-generated (Runware · Krea 3)";
type P = { id: string; format: Format; photo: string; headline: string[]; accent?: string[]; pos: "center" | "top" | "left"; corners: [string, string, string, string]; focus?: { x: number; y: number }; size?: number };
const posters: P[] = [
  { id: "poster-beat-last-time", format: "4:5", photo: "roof-4x5", headline: ["Beat last time."], accent: [], pos: "center", corners: ["Log every set", "Train smarter", "iOS · Android · Web", "jefit.com"] },
  { id: "poster-consistency", format: "9:16", photo: "roof-9x16", headline: ["This is what", "consistency looks like."], pos: "center", corners: ["Jefit", "Workout tracker", "Free to log", "jefit.com"] },
  { id: "poster-every-set", format: "16:9", photo: "roof-16x9", headline: ["Every set, in a tap."], pos: "center", corners: ["Jefit", "Log workouts", "iOS · Android · Web", "Train smarter"], focus: { x: 0.5, y: 0.6 } },
  { id: "poster-last-time", format: "4:5", photo: "hands-4x5", headline: ["You can’t beat last time", "if you don’t know what it was."], pos: "top", size: 0.56, corners: ["Jefit", "Every set, remembered", "iOS · Android · Web", "jefit.com"] },
];
(async () => {
  const { bundle } = await import("@remotion/bundler");
  const { renderStill, selectComposition } = await import("@remotion/renderer");
  const serveUrl = await bundle({ entryPoint: path.resolve("src/remotion/index.ts"), publicDir: path.resolve("public") });
  const dir = path.join(OUT_DIR, "posters"); fs.mkdirSync(dir, { recursive: true });
  for (const p of posters) {
    const scene: FootageScene = { id: p.id, type: "footage", durationSec: 2, beat: "poster", media: photos[p.photo].file, mediaKind: "image", zoom: [1, 1], focus: p.focus,
      headline: p.headline.map((t, i) => ({ text: t, weight: 600, at: 0, size: p.size ?? (p.headline.length > 1 ? 0.82 : 1.05), accent: i === p.headline.length - 1 ? p.accent : [] })),
      headlinePos: { default: p.pos }, wordmark: { at: 0, color: "#FFFFFF", under: true }, corners: p.corners, aiCredit: CREDIT };
    const spec: VideoSpec = { id: p.id, version: 1, brand: "jefit", conceptId: "brand-posters", title: p.id, fps: 30, formats: [p.format], theme: theme as any, scenes: [scene] };
    const inputProps = { spec, format: p.format, sceneIndex: 0 };
    const composition = await selectComposition({ serveUrl, id: "Scene", inputProps });
    const output = path.join(dir, `${p.id}-${p.format.replace(":", "x")}.png`);
    await renderStill({ serveUrl, composition, inputProps, output, frame: 59, imageFormat: "png" });
    console.log(output);
  }
})().catch((e) => { console.error(e); process.exit(1); });
