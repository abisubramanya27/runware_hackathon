/** Voiceover via Runware TTS (Inworld TTS 2). Cached by (voice, text). */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { runwareCall, uuid } from "../lib/runware";
import { PUBLIC_DIR } from "../lib/paths";

export async function speak(text: string, voice = "Abby", model = "inworld:tts@2") {
  const dir = path.join(PUBLIC_DIR, "generated", "vo"); fs.mkdirSync(dir, { recursive: true });
  const id = crypto.createHash("sha1").update(JSON.stringify({ text, voice, model })).digest("hex").slice(0, 12);
  const file = path.join(dir, `vo-${id}.wav`);
  if (!fs.existsSync(file)) {
    const d = await runwareCall([{ taskType: "audioInference", taskUUID: uuid(), model, speech: { text, voice }, outputFormat: "WAV", includeCost: true }]);
    const url = d[0].audioURL ?? d[0].audioURL ?? d[0].url;
    if (!url) throw new Error("TTS: no audioURL in " + JSON.stringify(d[0]).slice(0, 300));
    fs.writeFileSync(file, Buffer.from(await (await fetch(url)).arrayBuffer()));
    fs.writeFileSync(file + ".json", JSON.stringify({ text, voice, model, cost: d[0].cost, aiGenerated: true, provider: "runware" }, null, 2));
  }
  const dur = parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString());
  return { file, publicPath: path.relative(PUBLIC_DIR, file), duration: dur };
}
