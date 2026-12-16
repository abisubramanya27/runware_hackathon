import { loadSpec } from "./video/pipeline";
import { generateWithCritic } from "./agents/iterate";
import type { Format } from "./video/types";
(async () => {
  const [id, fmt] = process.argv.slice(2);
  const { history } = await generateWithCritic(loadSpec(id), (fmt ?? "9:16") as Format);
  for (const h of history) {
    console.log(`\n== ${id} v${h.version} ${fmt}: ${h.critique.verdict}`);
    console.log(Object.entries(h.critique.scores).map(([k, v]) => `${k}=${v.score}`).join("  "));
    for (const i of h.critique.issues) console.log(` [${i.severity}] ${i.dimension} ${i.sceneId ?? ""}: ${i.finding}${i.autoPatch ? "  (auto-fix)" : ""}`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
