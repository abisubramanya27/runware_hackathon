import { runwareCall, uuid } from "./lib/runware";
(async () => {
  for (const search of [process.argv[2] ?? "video"]) {
    const d = await runwareCall([{ taskType: "modelSearch", taskUUID: uuid(), search, source: "official", limit: 40 }]);
    const res = d[0]?.results ?? d;
    for (const m of res) console.log([m.air, m.name, m.category, m.architecture, (m.capabilities ?? m.tags ?? []).join?.("/")].filter(Boolean).join(" | "));
  }
})().catch((e) => { console.error(String(e).slice(0, 500)); process.exit(1); });
