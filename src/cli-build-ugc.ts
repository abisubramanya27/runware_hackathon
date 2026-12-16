/** Hevy-style UGC ad: VO-led, real Jefit screens over blurred footage, word-synced captions. Script = verified claims only. */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { speak } from "./agents/voice";
import { PUBLIC_DIR } from "./lib/paths";
import type { Scene, VideoSpec } from "./video/types";

const VOICE = process.argv[2] ?? "Abby";
const BG = "generated/vid-06ee8ea7f43908.mp4"; // bench 9:16 (v2: clear air, proud smile)
const WR = "brands/jefit/home_page__workout-recommendation.png", WRs = { w: 545, h: 962 };
const F6 = "brands/jefit/home_page__feature6.png", F6s = { w: 772, h: 800 };
const TO = "brands/jefit/home_page__training-overview.png", TOs = { w: 541, h: 800 };

const lines: { text: string; scene: (dur: number) => Omit<Scene, "durationSec" | "captions"> }[] = [
  { text: "POV: you finish a set and forget what you lifted last time.", scene: () => ({ id: "u1-pov", type: "footage", beat: "Creator-style opener: lifter checks phone between sets.", media: BG, mediaKind: "video", zoom: [1.06, 1.12], focus: { x: 0.5, y: 0.45 }, copyRole: "viewer-voice" }) as any },
  { text: "Jefit already has it. Last time's weight and reps fill in on every set.", scene: () => ({ id: "u2-prefill", type: "phoneDemo", beat: "Real set-log screen; ring around pre-filled rows, tap Log Set, next row checks.", claims: ["prefill-last-time"], bgMedia: BG, bgStartFrom: 1, asset: WR, assetSize: WRs, crop: { x: 72, y: 40, w: 402, h: 815 },
      overlays: [{ kind: "ring", at: 0.9, rect: { x: 100, y: 365, w: 345, h: 210 } }, { kind: "tap", at: 2.6, x: 327, y: 791 }, { kind: "check", at: 2.85, x: 421, y: 452 }] }) as any },
  { text: "Log it in one tap, and the rest timer starts on its own.", scene: () => ({ id: "u3-rest", type: "phoneDemo", beat: "Real logging screen: tap LOG SET, rest timer counts down live.", claims: ["one-tap-sets", "rest-timer-auto"], bgMedia: BG, bgStartFrom: 2.5, asset: F6, assetSize: F6s, crop: { x: 238, y: 92, w: 342, h: 708 },
      overlays: [{ kind: "tap", at: 0.5, x: 455, y: 524 }, { kind: "countdown", at: 0.7, rect: { x: 358, y: 616, w: 104, h: 46 }, color: "#FFFFFF", from: 90, size: 36 }] }) as any },
  { text: "Hit a new best? It flags the record, right there.", scene: () => ({ id: "u4-pr", type: "phoneDemo", beat: "Same screen; the real 1RM record toast lifts off the phone.", claims: ["pr-auto"], bgMedia: BG, bgStartFrom: 4.5, asset: F6, assetSize: F6s, crop: { x: 238, y: 92, w: 534, h: 708 }, phoneHeight: 0.56,
      pops: [{ at: 0.5, rect: { x: 419, y: 196, w: 350, h: 84 }, lift: 0.18 }] }) as any },
  { text: "And your calendar fills up, week after week.", scene: () => ({ id: "u5-streak", type: "phoneDemo", beat: "Real progress screen; ring the calendar, then the streak.", claims: ["streaks-calendar"], demoData: true, bgMedia: BG, bgStartFrom: 5.5, asset: TO, assetSize: TOs, crop: { x: 2, y: 168, w: 300, h: 632 },
      overlays: [{ kind: "ring", at: 0.5, until: 1.7, rect: { x: 18, y: 438, w: 268, h: 225 } }, { kind: "ring", at: 1.8, rect: { x: 150, y: 668, w: 125, h: 44 } }] }) as any },
  { text: "Jefit. Free to log, on iPhone and Android.", scene: () => ({ id: "u6-end", type: "footage", beat: "Back to the lifter, smiling. Wordmark + line.", claims: ["free-logging"], media: BG, mediaKind: "video", startFrom: 5, zoom: [1.04, 1.0], focus: { x: 0.5, y: 0.4 }, dim: 0.25,
      headline: [{ text: "Log workouts. Train smarter.", weight: 600, at: 0.2, size: 0.62 }], headlinePos: { default: "top" }, wordmark: { at: 0.1, color: "#FFFFFF", under: true }, aiCredit: "Footage & voice AI-generated (Runware). UI: real Jefit app." }) as any },
];

(async () => {
  const fps = 30; const scenes: Scene[] = []; const voParts: { file: string; at: number }[] = [];
  let acc = 0;
  for (const [i, l] of lines.entries()) {
    const vo = await speak(l.text, VOICE);
    const lead = 0.15; const tail = i === lines.length - 1 ? 1.4 : 0.3;
    const dur = Math.round((lead + vo.duration + tail) * fps) / fps;
    // captions: distribute words over the spoken span proportional to length
    const words = l.text.split(" "); const tot = words.reduce((a, w) => a + w.length + 1, 0);
    let t = lead + 0.05; const span = vo.duration - 0.15;
    const captions = words.map((w) => { const d = span * (w.length + 1) / tot; const c = { w, t: +t.toFixed(3), d: +d.toFixed(3) }; t += d; return c; });
    scenes.push({ ...(l.scene(dur) as any), durationSec: dur, captions });
    voParts.push({ file: vo.file, at: acc + lead });
    acc += dur;
  }
  const voOut = path.join(PUBLIC_DIR, "generated", "vo", `jefit-ugc-${VOICE}.wav`);
  const inputs = voParts.flatMap((p) => ["-i", p.file]);
  const filt = voParts.map((p, i) => `[${i}]aresample=48000,adelay=${Math.round(p.at * 1000)}|${Math.round(p.at * 1000)}[d${i}]`).join(";") + ";" + voParts.map((_, i) => `[d${i}]`).join("") + `amix=inputs=${voParts.length}:normalize=0,apad=whole_dur=${acc.toFixed(2)}[o]`;
  execFileSync("ffmpeg", ["-v", "error", "-y", ...inputs, "-filter_complex", filt, "-map", "[o]", "-t", acc.toFixed(3), voOut]);
  const spec: VideoSpec = {
    id: "jefit-ugc", version: 1, brand: "jefit", conceptId: "c1-the-next-set", title: "POV: forgot last time — UGC voiceover ad (Hevy format)", fps, formats: ["9:16"],
    theme: { bg: "#000000", fg: "#FFFFFF", accent: "#3179FF", muted: "#9AA0AA", success: "#31CC37", headingFont: "Barlow", bodyFont: "Inter", textMotion: "blurIn" },
    audio: { src: "generated:data", volume: 0.9, bpm: 100, license: "original procedural score (synth.ts)", voiceover: { src: path.relative(PUBLIC_DIR, voOut), volume: 1.0, voice: VOICE, model: "inworld:tts@2" } },
    disclaimer: "Footage and voice AI-generated. Calendar data illustrative.",
    scenes,
  };
  fs.mkdirSync("data/projects/jefit-ugc", { recursive: true });
  fs.writeFileSync("data/projects/jefit-ugc/spec.json", JSON.stringify(spec, null, 2));
  console.log("total", acc.toFixed(2), "s", scenes.map((s) => `${s.id}:${s.durationSec.toFixed(2)}`).join(" "));
})().catch((e) => { console.error(String(e).slice(0, 600)); process.exit(1); });
