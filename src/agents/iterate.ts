/**
 * Generate → critique → (auto-patch) → re-render loop.
 * The critic is a separate module with read-only inputs; this loop only *applies* the critic's
 * mechanical patches. Anything needing judgement (copy, concept) is left for a human.
 * Final approval is never set here — only a human "approved" event marks an output as final.
 */
import fs from "node:fs";
import path from "node:path";
import type { Format, VideoSpec } from "../video/types";
import { renderVideo, saveSpec } from "../video/pipeline";
import { critique, applyAutoPatches, type Critique } from "./critic";
import { log } from "../lib/ledger";
import { DATA_DIR } from "../lib/paths";

export async function generateWithCritic(spec0: VideoSpec, format: Format, maxIters = 3) {
  const profile = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "brands", spec0.brand, "profile.json"), "utf8"));
  let spec = spec0;
  const history: { version: number; file: string; critique: Critique }[] = [];
  for (let i = 0; i < maxIters; i++) {
    log(spec.id, "spec_version", "agent:generator", { version: spec.version, spec });
    const r = await renderVideo(spec, format);
    log(spec.id, "render", "agent:generator", { version: spec.version, format, file: r.file, scenes: r.scenes.map((s) => ({ id: s.id, cached: s.cached })) });
    const c = critique(spec, profile, format, r.file);
    fs.writeFileSync(r.file.replace(".mp4", ".critique.json"), JSON.stringify(c, null, 2));
    log(spec.id, "critique", "agent:critic", c as any);
    history.push({ version: spec.version, file: r.file, critique: c });
    if (c.verdict === "pass") break;
    const { spec: next, applied } = applyAutoPatches(spec, c);
    if (!applied.length) break; // remaining issues need a human
    log(spec.id, "auto_patch", "agent:critic", { from: spec.version, to: next.version, applied });
    spec = next;
    saveSpec(spec);
  }
  return { spec, history };
}
