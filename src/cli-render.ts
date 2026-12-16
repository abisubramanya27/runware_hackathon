import { loadSpec, renderVideo, extractKeyframes, contactSheet } from "./video/pipeline";
import path from "node:path";
import type { Format } from "./video/types";
(async () => {
  const [id, ...fmts] = process.argv.slice(2);
  const spec = loadSpec(id);
  for (const f of (fmts.length ? fmts : spec.formats) as Format[]) {
    const r = await renderVideo(spec, f);
    const kf = extractKeyframes(spec, r.file, path.join(path.dirname(r.file), "frames-" + f.replace(":", "x")));
    console.log("sheet", contactSheet(kf, r.file.replace(".mp4", "-sheet.jpg"), f === "9:16" ? 8 : 4, f === "9:16" ? 220 : 400));
  }
})().catch((e) => { console.error(e); process.exit(1); });
