import React from "react";
import { AbsoluteFill, Easing, interpolate, random, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont as loadBarlow } from "@remotion/google-fonts/Barlow";
import { loadFont as loadBarlowCond } from "@remotion/google-fonts/BarlowCondensed";
import { loadFont as loadInter } from "@remotion/google-fonts/Inter";
import { loadFont as loadMono } from "@remotion/google-fonts/JetBrainsMono";
import type { Line, TextMotion, Theme, Transition } from "../video/types";
import { SAFE } from "../video/layout";

loadBarlow("normal", { weights: ["500", "600", "700", "800", "900"], subsets: ["latin"] });
loadBarlow("italic", { weights: ["700", "800"], subsets: ["latin"] });
loadBarlowCond("normal", { weights: ["600", "700", "800"], subsets: ["latin"] });
loadInter("normal", { weights: ["400", "500", "600", "700"], subsets: ["latin"] });
loadMono("normal", { weights: ["500", "700"], subsets: ["latin"] });

export const FONT: Record<string, string> = {
  Barlow: "Barlow, sans-serif",
  "Barlow Condensed": "'Barlow Condensed', sans-serif",
  Inter: "Inter, sans-serif",
  "JetBrains Mono": "'JetBrains Mono', monospace",
};

// Motion vocabulary — a small set of curves used everywhere keeps the piece coherent.
export const EXPO_OUT = Easing.bezier(0.16, 1, 0.3, 1);
export const QUART_IN_OUT = Easing.bezier(0.76, 0, 0.24, 1);
export const EXPO_IN = Easing.bezier(0.7, 0, 0.84, 0);
export const BACK_OUT = Easing.bezier(0.34, 1.4, 0.64, 1);

export const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Layout helper: unit u = 1px at 1080 short side, plus aspect flags */
export const useLayout = () => {
  const { width, height, fps } = useVideoConfig();
  const u = Math.min(width, height) / 1080;
  const vertical = height / width > 1.3;
  const wide = width / height > 1.3;
  // headline base size per format (px)
  const h1 = (vertical ? 124 : wide ? 156 : 118) * u;
  return { width, height, fps, u, vertical, wide, square: !vertical && !wide, h1 };
};

export const sec = (s: number, fps: number) => Math.round(s * fps);

const GLYPHS = "0123456789#%+-/ABCDEFGHJKLMNPRSTUVWXYZ";
/**
 * Kinetic type. Motion styles (one per art direction so ads don't feel templated):
 *  maskUp  – words rise from behind a baseline mask (default)
 *  slam    – line scales down hard into place (Reels jokes)
 *  blurIn  – blur→focus while letter-spacing settles (premium / Apple)
 *  typeOn  – characters typed with a cursor (punchlines)
 *  scramble– characters decode like a ticker (data)
 *  wipe    – line revealed by a soft left→right wipe (calm / editorial)
 * `swap` is a layout mode: lines replace each other in one grid cell.
 */
export const KineticLines: React.FC<{
  lines: Line[]; theme: Theme; align?: "left" | "center"; animation?: TextMotion | "swap"; swap?: boolean; maxWidth?: number; baseSize?: number;
}> = ({ lines, theme, align = "left", animation, swap, maxWidth, baseSize }) => {
  const frame = useCurrentFrame();
  const { fps, h1, width, u } = useLayout();
  const size0 = baseSize ?? h1;
  const isSwap = swap || animation === "swap";
  const motion: TextMotion = (animation && animation !== "swap" ? animation : theme.textMotion) ?? "maskUp";

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: align === "center" ? "center" : "flex-start", gap: size0 * 0.08, maxWidth: maxWidth ?? width * 0.86, position: "relative", ...(isSwap ? { display: "grid", width: "100%" } : {}) }}>
      {lines.map((ln, li) => {
        const at = sec(ln.at ?? li * 0.35, fps);
        const out = ln.out != null ? sec(ln.out, fps) : null;
        const size = size0 * (ln.size ?? 1);
        const font = FONT[ln.font ?? theme.headingFont];
        const words = ln.text.split(" ");
        const exitP = out != null ? interpolate(frame, [out, out + 8], [0, 1], { ...clamp, easing: EXPO_IN }) : 0;
        const hidden = isSwap && ((out != null && frame > out + 8) || frame < at);
        const m: TextMotion = ln.font === "Barlow Condensed" && motion !== "slam" && motion !== "scramble" ? motion : motion;
        const lineP = interpolate(frame, [at, at + (m === "blurIn" ? 24 : m === "wipe" ? 20 : 10)], [0, 1], { ...clamp, easing: m === "wipe" ? QUART_IN_OUT : EXPO_OUT });
        let lineStyle: React.CSSProperties = {};
        if (m === "slam") lineStyle = { transform: `scale(${interpolate(lineP, [0, 1], [1.18, 1])})`, opacity: lineP };
        if (m === "blurIn") lineStyle = { filter: `blur(${(1 - lineP) * 14 * u}px)`, opacity: lineP, letterSpacing: `${-0.02 + (1 - lineP) * 0.14}em` };
        if (m === "wipe") lineStyle = { clipPath: `inset(-20% ${(1 - lineP) * 100}% -20% 0)`, transform: `translateX(${(1 - lineP) * 24 * u}px)` };
        // char-level timing for typeOn / scramble
        const totalChars = ln.text.length;
        const typed = m === "typeOn" ? Math.floor(Math.max(0, frame - at) * 1.1) : totalChars;
        let charIdx = 0;
        return (
          <div key={li} style={{
            position: "relative", gridArea: isSwap ? "1 / 1" : undefined, visibility: hidden ? "hidden" : "visible", alignSelf: isSwap ? "start" : undefined,
            fontFamily: font, fontWeight: ln.weight ?? 700, fontSize: size, lineHeight: 1.0,
            letterSpacing: ln.font === "JetBrains Mono" ? 0 : `${-0.02 * (ln.size ?? 1)}em`,
            color: ln.color ?? theme.fg, fontStyle: ln.italic ? "italic" : "normal",
            textTransform: ln.upper ? "uppercase" : "none", textAlign: align,
            display: "flex", flexWrap: "wrap", justifyContent: align === "center" ? "center" : "flex-start",
            columnGap: size * 0.24, transformOrigin: align === "center" ? "50% 50%" : "0% 50%",
            opacity: 1 - exitP, ...lineStyle,
            ...(m === "maskUp" || m === "typeOn" || m === "scramble" ? { transform: `translateY(${-exitP * size * 0.4}px)` } : {}),
            ...(m === "slam" || m === "blurIn" ? { opacity: (lineStyle.opacity as number) * (1 - exitP) } : {}),
          }}>
            {words.map((w, wi) => {
              const clean = w.replace(/[.,!?:;'"’”“]+$/g, "");
              const isAccent = ln.accent?.some((a) => a === clean || a === w);
              const color = isAccent ? theme.accent : undefined;
              if (m === "maskUp") {
                const start = at + wi * 2;
                const p = interpolate(frame, [start, start + 14], [0, 1], { ...clamp, easing: EXPO_OUT });
                return (
                  <span key={wi} style={{ display: "inline-block", overflow: "hidden", paddingBottom: size * 0.12, marginBottom: -size * 0.12, paddingRight: size * 0.03 }}>
                    <span style={{ display: "inline-block", transform: `translateY(${(1 - p) * 105}%)`, color }}>{w}</span>
                  </span>
                );
              }
              if (m === "typeOn" || m === "scramble") {
                const chars = [...w].map((ch, ci) => {
                  const gi = charIdx++;
                  if (m === "typeOn") return <span key={ci} style={{ visibility: gi < typed ? "visible" : "hidden" }}>{ch}</span>;
                  const settle = at + 4 + gi * 1.1;
                  const shown = frame >= settle || ch === " " ? ch : frame < at ? " " : GLYPHS[Math.floor(random(`${li}-${gi}-${Math.floor(frame / 2)}`) * GLYPHS.length)];
                  return <span key={ci} style={{ opacity: frame < at ? 0 : frame >= settle ? 1 : 0.55, color: frame >= settle ? color : theme.muted }}>{shown}</span>;
                });
                charIdx++; // the space
                const cursorHere = m === "typeOn" && typed >= charIdx - w.length - 1 && typed < charIdx && frame >= at && frame < at + totalChars / 1.1 + 12;
                return <span key={wi} style={{ display: "inline-block", color: m === "typeOn" ? color : undefined, fontVariantNumeric: "tabular-nums", position: "relative" }}>{chars}{cursorHere && <span style={{ position: "absolute", left: `${Math.min(w.length, Math.max(0, typed - (charIdx - w.length - 1))) * 0.52}em`, top: "0.08em", width: "0.06em", height: "0.86em", background: theme.accent }} />}</span>;
              }
              return <span key={wi} style={{ display: "inline-block", color }}>{w}</span>;
            })}
          </div>
        );
      })}
    </div>
  );
};

/** Small label that marks illustrative numbers — required by the critic for any demoData scene */
export const DemoBadge: React.FC<{ theme: Theme; text?: string; position?: "tl" | "bl" | "tr" }> = ({ theme, text = "DEMO DATA · ILLUSTRATIVE", position = "bl" }) => {
  const { u, vertical, height } = useLayout();
  const pos: React.CSSProperties =
    position === "tl" ? { top: (vertical ? height * 0.1 : 48 * u), left: 56 * u } : position === "tr" ? { top: 48 * u, right: 56 * u } : { bottom: vertical ? height * SAFE.verticalBottom : SAFE.otherBottomPx * u, left: 56 * u };
  return (
    <div style={{ position: "absolute", ...pos, fontFamily: FONT["JetBrains Mono"], fontSize: 20 * u, letterSpacing: "0.08em", color: theme.muted, border: `${1.5 * u}px solid ${theme.muted}`, borderRadius: 6 * u, padding: `${6 * u}px ${12 * u}px`, opacity: 0.9 }}>
      {text}
    </div>
  );
};

export const WORDMARK_PATH =
  "M44.43 68.634c-3.773 4.697-9.537 7.382-15.88 7.391l-8.438.002c-12.43 0-22.447-12.252-19.635-24.012L3.005 41.44h20.096L18.17 62.075c-1.01 4.239 2.6 8.648 7.078 8.648h7.42c4.251 0 7.75-2.698 8.713-6.722l7.406-30.966H38.115L46.01 0h20.102l-7.895 33.035h14.794zM132.753 76.021h14.561l7.393-30.865h27.567l3.442-14.372h-27.567l3.903-16.295h34.622L200.144 0H150.96zM190.763 76.021h14.57L223.54.001h-14.57zM292 0h-58.802l-3.469 14.489h22.139L237.131 76.02h14.502L266.37 14.49h22.16zM138.664 14.487 142.132.005h-53.15L70.777 76.024v.002h53.149l3.468-14.482H88.716l3.9-16.288h38.678l3.468-14.481H96.085l3.901-16.288z";

/** Official Jefit wordmark (verbatim path from jefit.com header). */
export const Wordmark: React.FC<{ width: number; color: string; reveal?: number }> = ({ width, color, reveal = 1 }) => (
  <svg viewBox="0 0 292 77" width={width} height={(width * 77) / 292} style={{ clipPath: `inset(-5% ${(1 - reveal) * 100}% -5% 0)`, overflow: "visible" }}>
    <path d={WORDMARK_PATH} fill={color} />
  </svg>
);

/** Self-contained scene entrance — lets every scene render in isolation and still "transition". */
export const TransitionIn: React.FC<{ t?: Transition; children: React.ReactNode }> = ({ t, children }) => {
  const frame = useCurrentFrame();
  const { width, height } = useLayout();
  if (!t || t.type === "cut") return <>{children}</>;
  const p = interpolate(frame, [0, 13], [0, 1], { ...clamp, easing: QUART_IN_OUT });
  if (t.type === "fade") {
    return <>{children}<AbsoluteFill style={{ background: t.from, opacity: 1 - p }} /></>;
  }
  if (t.type === "iris") {
    const r = Math.hypot(width, height) * 0.55 * p;
    return <AbsoluteFill style={{ background: t.from }}><AbsoluteFill style={{ clipPath: `circle(${r}px at 50% 50%)` }}>{children}</AbsoluteFill></AbsoluteFill>;
  }
  const dir = t.direction ?? "up";
  const tr = dir === "up" ? `translateY(${-p * 100}%)` : dir === "down" ? `translateY(${p * 100}%)` : dir === "left" ? `translateX(${-p * 100}%)` : `translateX(${p * 100}%)`;
  const contentShift = (1 - p) * (dir === "up" ? 8 : dir === "down" ? -8 : 0);
  return (
    <>
      <AbsoluteFill style={{ transform: `translateY(${contentShift}%)` }}>{children}</AbsoluteFill>
      <AbsoluteFill style={{ background: t.from, transform: tr }} />
    </>
  );
};
