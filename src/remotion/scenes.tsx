import React from "react";
import { AbsoluteFill, Img, OffthreadVideo, interpolate, staticFile, useCurrentFrame } from "remotion";
import type { PhoneDemoScene, Anchor, Format, FootageScene, UiPop, CalendarScene, ChartScene, EndCardScene, KineticScene, Overlay, Rect, Scene, StatsScene, Theme, UiFocusScene, VideoSpec } from "../video/types";
import { SAFE, DISCLAIMER_PX } from "../video/layout";
import { BACK_OUT, clamp, DemoBadge, EXPO_IN, EXPO_OUT, FONT, KineticLines, QUART_IN_OUT, sec, TransitionIn, useLayout, Wordmark } from "./primitives";

/* ------------------------------------------------------------------ kinetic */
const Kinetic: React.FC<{ s: KineticScene; theme: Theme }> = ({ s, theme }) => {
  const { u, vertical, width, height } = useLayout();
  const frame = useCurrentFrame();
  const center = s.align === "center";
  // very slow push-in on type: keeps a static frame alive without decoration
  const drift = interpolate(frame, [0, sec(s.durationSec, 30)], [1, 1.035]);
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: center ? "center" : "flex-start", padding: vertical ? `${height * 0.14}px ${72 * u}px` : `${96 * u}px ${width > height ? 140 * u : 96 * u}px` }}>
      <div style={{ transform: `scale(${drift})`, transformOrigin: center ? "50% 50%" : "0% 50%", width: "100%", display: "flex", flexDirection: "column", alignItems: center ? "center" : "flex-start" }}>
        {s.eyebrow && (
          <div style={{ fontFamily: FONT["JetBrains Mono"], fontSize: 26 * u, letterSpacing: "0.14em", color: theme.muted, marginBottom: 36 * u, opacity: interpolate(frame, [0, 8], [0, 1], clamp) }}>{s.eyebrow}</div>
        )}
        <div style={{ position: "relative", width: "100%", display: "flex", justifyContent: center ? "center" : "flex-start" }}>
          <KineticLines lines={s.lines} theme={theme} align={s.align} animation={s.animation} />
        </div>
      </div>
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ uiFocus (camera rig over a real screenshot) */
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const OverlayView: React.FC<{ o: Overlay; s: number; theme: Theme; asset: string; assetSize: { w: number; h: number } }> = ({ o, s, theme, asset, assetSize }) => {
  const frame = useCurrentFrame();
  const { u, fps } = useLayout();
  const at = sec(o.at, fps);
  const p = interpolate(frame, [at, at + 16], [0, 1], { ...clamp, easing: EXPO_OUT });
  if (frame < at) return null;
  const px = (n: number) => n / s; // screen px → image px
  if (o.kind === "tap") {
    const press = interpolate(frame, [at, at + 4, at + 10], [0, 1, 0], clamp);
    const ring = interpolate(frame, [at + 2, at + 22], [0, 1], { ...clamp, easing: EXPO_OUT });
    return (
      <>
        <div style={{ position: "absolute", left: o.x, top: o.y, width: px(70 * u), height: px(70 * u), marginLeft: -px(35 * u), marginTop: -px(35 * u), borderRadius: "50%", background: "rgba(255,255,255,0.55)", transform: `scale(${0.6 + press * 0.4})`, opacity: press }} />
        <div style={{ position: "absolute", left: o.x, top: o.y, width: px(70 * u), height: px(70 * u), marginLeft: -px(35 * u), marginTop: -px(35 * u), borderRadius: "50%", border: `${px(3 * u)}px solid white`, transform: `scale(${1 + ring * 1.6})`, opacity: 1 - ring }} />
      </>
    );
  }
  if (o.kind === "ring") {
    const until = o.until != null ? sec(o.until, fps) : null;
    const fade = until ? interpolate(frame, [until, until + 6], [1, 0], clamp) : 1;
    const pad = px(10 * u);
    return (
      <svg style={{ position: "absolute", left: o.rect.x - pad, top: o.rect.y - pad, overflow: "visible", opacity: fade }} width={o.rect.w + pad * 2} height={o.rect.h + pad * 2}>
        <rect x={0} y={0} width={o.rect.w + pad * 2} height={o.rect.h + pad * 2} rx={o.radius ?? px(18 * u)} fill="none" stroke={theme.accent} strokeWidth={px(4 * u)} pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
      </svg>
    );
  }
  if (o.kind === "check") {
    const r = px(22 * u);
    return (
      <svg style={{ position: "absolute", left: o.x - r, top: o.y - r, overflow: "visible" }} width={r * 2} height={r * 2} viewBox="0 0 44 44">
        <circle cx={22} cy={22} r={20} fill={theme.success} transform={`scale(${interpolate(p, [0, 1], [0.3, 1])})`} style={{ transformOrigin: "22px 22px" }} opacity={Math.min(1, p * 2)} />
        <path d="M13 22.5 L19.5 29 L31 16" stroke="white" strokeWidth={4.5} fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - interpolate(frame, [at + 4, at + 14], [0, 1], clamp)} />
      </svg>
    );
  }
  if (o.kind === "pop") {
    const lift = interpolate(frame, [at, at + 18], [0, 1], { ...clamp, easing: BACK_OUT });
    return (
      <div style={{ position: "absolute", left: o.rect.x, top: o.rect.y, width: o.rect.w, height: o.rect.h, overflow: "hidden", borderRadius: px(18 * u),
        transform: `translateY(${-lift * px(14 * u)}px) scale(${1 + lift * 0.1})`, boxShadow: `0 ${px(30 * u) * lift}px ${px(60 * u) * lift}px rgba(0,0,0,${0.35 * lift})` }}>
        <Img src={staticFile(o.asset ?? asset)} style={{ position: "absolute", left: -o.rect.x, top: -o.rect.y, width: assetSize.w, height: assetSize.h }} />
      </div>
    );
  }
  if (o.kind === "cover") {
    return (
      <div style={{ position: "absolute", left: o.rect.x, top: o.rect.y, width: o.rect.w, height: o.rect.h, background: o.color, display: "flex", alignItems: "center", fontFamily: FONT.Inter, fontWeight: o.fontWeight ?? 600, fontSize: o.size, color: o.textColor ?? "#303030", opacity: p }}>{o.text}</div>
    );
  }
  if (o.kind === "countdown") {
    const left = Math.max(0, o.from - Math.floor((frame - at) / fps));
    const mm = String(Math.floor(left / 60)).padStart(2, "0"), ss = String(left % 60).padStart(2, "0");
    return (
      <div style={{ position: "absolute", left: o.rect.x, top: o.rect.y, width: o.rect.w, height: o.rect.h, background: o.color, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: FONT.Inter, fontWeight: o.fontWeight ?? 400, fontSize: o.size, color: o.textColor ?? "#1a1a1a", fontVariantNumeric: "tabular-nums" }}>{mm}:{ss}</div>
    );
  }
  return null;
};

const UiFocus: React.FC<{ s: UiFocusScene; theme: Theme }> = ({ s, theme }) => {
  const frame = useCurrentFrame();
  const { width, height, u, vertical, wide, fps } = useLayout();
  const t = frame / fps;
  const hasCap = !!s.caption?.length;
  const pos = s.captionPosition ?? (wide ? "side" : vertical ? "top" : "bottom");

  // Viewport box that the camera frames the focus rect into
  let box = { x: width * 0.06, y: height * 0.06, w: width * 0.88, h: height * 0.88 };
  if (hasCap && pos === "side") box = { x: width * 0.52, y: height * 0.05, w: width * 0.44, h: height * 0.9 };
  if (hasCap && pos === "top") box = vertical ? { x: width * 0.05, y: height * 0.34, w: width * 0.9, h: height * 0.52 } : { x: width * 0.06, y: height * 0.3, w: width * 0.88, h: height * 0.66 };
  if (hasCap && pos === "bottom") box = vertical ? { x: width * 0.05, y: height * 0.1, w: width * 0.9, h: height * 0.55 } : { x: width * 0.06, y: height * 0.05, w: width * 0.88, h: height * 0.6 };

  // camera interpolation (log-space zoom, eased position)
  const keys = s.camera;
  let k0 = keys[0], k1 = keys[0], lt = 0;
  for (let i = 0; i < keys.length - 1; i++) {
    if (t >= keys[i].t) { k0 = keys[i]; k1 = keys[i + 1]; lt = Math.min(1, (t - keys[i].t) / Math.max(0.001, keys[i + 1].t - keys[i].t)); }
  }
  if (t >= keys[keys.length - 1].t) { k0 = k1 = keys[keys.length - 1]; lt = 0; }
  const e = QUART_IN_OUT(lt);
  const sc = (r: Rect) => Math.min(box.w / r.w, box.h / r.h);
  const s0 = sc(k0.focus), s1 = sc(k1.focus);
  const scale = Math.exp(lerp(Math.log(s0), Math.log(s1), e));
  const cx = lerp(k0.focus.x + k0.focus.w / 2, k1.focus.x + k1.focus.w / 2, e);
  const cy = lerp(k0.focus.y + k0.focus.h / 2, k1.focus.y + k1.focus.h / 2, e);
  const rotY = lerp(k0.rotateY ?? 0, k1.rotateY ?? 0, e);
  const rotX = lerp(k0.rotateX ?? 0, k1.rotateX ?? 0, e);
  const bx = box.x + box.w / 2, by = box.y + box.h / 2;
  const enter = interpolate(frame, [0, 18], [0, 1], { ...clamp, easing: EXPO_OUT });
  // Keep the screenshot out of the caption's territory: alpha mask (not a visible gradient) feathering the box edge.
  const fe = 40 * u;
  const imageMask: React.CSSProperties = !hasCap ? {} : pos === "side"
    ? { WebkitMaskImage: `linear-gradient(to right, transparent ${box.x - fe * 2}px, black ${box.x - fe}px)` }
    : pos === "top"
    ? { WebkitMaskImage: `linear-gradient(to bottom, transparent ${box.y - fe * 1.5}px, black ${box.y - fe * 0.5}px)` }
    : { WebkitMaskImage: `linear-gradient(to top, transparent ${height - box.y - box.h - fe * 1.5}px, black ${height - box.y - box.h - fe * 0.5}px)` };

  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ perspective: 2400 * u, perspectiveOrigin: `${bx}px ${by}px`, ...imageMask }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: s.assetSize.w, height: s.assetSize.h, transformOrigin: "0 0",
          transform: `translate(${bx - cx * scale}px, ${by - cy * scale + (1 - enter) * 60 * u}px) scale(${scale})`, opacity: enter }}>
          <div style={{ position: "absolute", inset: 0, transformOrigin: `${cx}px ${cy}px`, transform: `rotateY(${rotY}deg) rotateX(${rotX}deg)` }}>
            <Img src={staticFile(s.asset)} style={{ width: s.assetSize.w, height: s.assetSize.h, filter: s.shadow ? `drop-shadow(0 ${30 / scale}px ${60 / scale}px rgba(0,0,0,0.45))` : undefined }} />
            {s.overlays?.map((o, i) => <OverlayView key={i} o={o} s={scale} theme={theme} asset={s.asset} assetSize={s.assetSize} />)}
          </div>
        </div>
      </AbsoluteFill>
      {hasCap && (
        <AbsoluteFill style={{
          justifyContent: pos === "side" ? "center" : pos === "top" ? "flex-start" : "flex-end",
          padding: pos === "side" ? `0 0 0 ${110 * u}px` : vertical ? `${height * (pos === "top" ? 0.11 : 0.16)}px ${72 * u}px` : `${64 * u}px ${80 * u}px`,
        }}>
          <div style={{ width: pos === "side" ? width * 0.44 : "100%" }}>
            <KineticLines lines={s.caption!} theme={theme} align={pos === "side" ? "left" : "left"} baseSize={(vertical ? 100 : wide ? 108 : 86) * u} maxWidth={pos === "side" ? width * 0.44 : undefined} />
          </div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ calendar (re-drawn in Jefit's UI language) */
const Calendar: React.FC<{ s: CalendarScene; theme: Theme }> = ({ s, theme }) => {
  const frame = useCurrentFrame();
  const { u, vertical, wide, width, height, fps } = useLayout();
  const cell = (vertical ? 118 : wide ? 96 : 92) * u;
  const fillStart = sec(0.5, fps), fillEnd = sec(s.durationSec - 1.0, fps);
  const per = (fillEnd - fillStart) / Math.max(1, s.filled.length);
  const filledAt = new Map(s.filled.map((d, i) => [d, fillStart + i * per]));
  const countP = interpolate(frame, [fillStart, fillEnd], [0, 1], clamp);
  const cardIn = interpolate(frame, [0, 16], [0, 1], { ...clamp, easing: EXPO_OUT });
  const cells: (number | null)[] = [...Array(s.startWeekday).fill(null), ...Array.from({ length: s.days }, (_, i) => i + 1)];
  const card = (
    <div style={{ background: "#FFFFFF", borderRadius: 40 * u, padding: 44 * u, boxShadow: "0 30px 80px rgba(16,24,40,0.12)", transform: `translateY(${(1 - cardIn) * 80 * u}px)`, opacity: cardIn }}>
      <div style={{ fontFamily: FONT.Inter, fontWeight: 600, fontSize: 34 * u, color: "#303030", marginBottom: 24 * u }}>{s.month}</div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(7, ${cell}px)`, gap: 12 * u }}>
        {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => <div key={i} style={{ textAlign: "center", fontFamily: FONT.Inter, fontSize: 24 * u, color: "#8A8A8F", fontWeight: 500 }}>{d}</div>)}
        {cells.map((d, i) => {
          if (d == null) return <div key={i} />;
          const fa = filledAt.get(d);
          const fp = fa != null ? interpolate(frame, [fa, fa + 8], [0, 1], { ...clamp, easing: BACK_OUT }) : 0;
          return (
            <div key={i} style={{ width: cell, height: cell, borderRadius: "50%", position: "relative", display: "flex", alignItems: "center", justifyContent: "center", background: "#F2F3F7" }}>
              <div style={{ position: "absolute", inset: 0, borderRadius: "50%", background: theme.accent, transform: `scale(${fp})` }} />
              <span style={{ position: "relative", fontFamily: FONT.Inter, fontWeight: 600, fontSize: cell * 0.32, color: fp > 0.5 ? "white" : "#303030" }}>{d}</span>
            </div>
          );
        })}
      </div>
      {s.counter && (
        <div style={{ marginTop: 36 * u, display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
          <span style={{ fontFamily: FONT.Inter, fontSize: 28 * u, color: "#8A8A8F" }}>{s.counter.label}</span>
          <span style={{ fontFamily: FONT.Barlow, fontWeight: 700, fontSize: 64 * u, color: "#303030", fontVariantNumeric: "tabular-nums" }}>{Math.round(lerp(s.counter.from, s.counter.to, countP))}{s.counter.suffix ?? ""}</span>
        </div>
      )}
    </div>
  );
  return (
    <AbsoluteFill style={{ flexDirection: wide ? "row" : "column", alignItems: "center", justifyContent: "center", gap: (wide ? 120 : 64) * u, padding: vertical ? `${height * 0.1}px ${60 * u}px` : 80 * u }}>
      {s.headline && <div style={{ width: wide ? width * 0.36 : "100%" }}><KineticLines lines={s.headline} theme={theme} baseSize={(vertical ? 104 : 84) * u} /></div>}
      {card}
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ chart (line draws, PRs pop) */
const Chart: React.FC<{ s: ChartScene; theme: Theme }> = ({ s, theme }) => {
  const frame = useCurrentFrame();
  const { u, vertical, wide, width, height, fps } = useLayout();
  const W = wide ? width * 0.5 : width - 2 * (vertical ? 64 : 90) * u;
  const H = vertical ? height * 0.34 : wide ? height * 0.5 : height * 0.42;
  const min = Math.min(...s.points), max = Math.max(...s.points);
  const pad = (max - min) * 0.15;
  const X = (i: number) => (i / (s.points.length - 1)) * W;
  const Y = (v: number) => H - ((v - (min - pad)) / (max + pad - (min - pad))) * H;
  const d = s.points.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const drawStart = sec(0.4, fps), drawEnd = sec(Math.min(s.durationSec - 1.2, 3.4), fps);
  const p = interpolate(frame, [drawStart, drawEnd], [0, 1], { ...clamp, easing: QUART_IN_OUT });
  const idxF = p * (s.points.length - 1);
  const cur = lerp(s.points[Math.floor(idxF)], s.points[Math.min(s.points.length - 1, Math.ceil(idxF))], idxF % 1);
  const delta = s.points[s.points.length - 1] - s.points[0];
  const doneP = interpolate(frame, [drawEnd, drawEnd + 12], [0, 1], { ...clamp, easing: BACK_OUT });
  const area = `${d} L${W},${H} L0,${H} Z`;

  const chart = (
    <div style={{ width: W }}>
      <div style={{ fontFamily: FONT["JetBrains Mono"], fontSize: 24 * u, letterSpacing: "0.1em", color: theme.muted, textTransform: "uppercase" }}>{s.title}</div>
      {s.subtitle && <div style={{ fontFamily: FONT.Inter, fontSize: 26 * u, color: theme.muted, marginTop: 6 * u }}>{s.subtitle}</div>}
      <div style={{ display: "flex", alignItems: "baseline", gap: 22 * u, marginTop: 18 * u, marginBottom: 30 * u }}>
        <span style={{ fontFamily: FONT.Barlow, fontWeight: 700, fontSize: 168 * u, lineHeight: 0.9, color: theme.fg, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.03em" }}>{Math.round(cur)}</span>
        <span style={{ fontFamily: FONT.Barlow, fontWeight: 600, fontSize: 52 * u, color: theme.muted }}>{s.unit}</span>
        <span style={{ marginLeft: "auto", fontFamily: FONT.Barlow, fontWeight: 700, fontSize: 52 * u, color: theme.success, transform: `scale(${doneP})`, display: "inline-block", transformOrigin: "100% 50%" }}>+{Math.round(delta)} {s.unit}</span>
      </div>
      <svg width={W} height={H + 50 * u} style={{ overflow: "visible" }}>
        {[0, 0.5, 1].map((g) => <line key={g} x1={0} x2={W} y1={H * g} y2={H * g} stroke={theme.muted} strokeOpacity={0.25} strokeWidth={1.5 * u} />)}
        <clipPath id="reveal"><rect x={0} y={-50} width={W * p + 2} height={H + 100} /></clipPath>
        <path d={area} fill={theme.accent} fillOpacity={0.12} clipPath="url(#reveal)" />
        <path d={d} fill="none" stroke={theme.accent} strokeWidth={7 * u} strokeLinejoin="round" strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
        {s.points.map((v, i) => {
          const isPR = s.prIndices?.includes(i);
          const reach = interpolate(idxF, [i - 0.05, i + 0.4], [0, 1], { ...clamp });
          if (reach <= 0) return null;
          const pp = BACK_OUT(Math.min(1, reach));
          return (
            <g key={i} transform={`translate(${X(i)},${Y(v)})`}>
              <circle r={(isPR ? 13 : 7) * u * pp} fill={isPR ? theme.accent : theme.bg} stroke={theme.accent} strokeWidth={4 * u} />
              {isPR && <text y={-28 * u} textAnchor="middle" fontFamily={FONT["JetBrains Mono"]} fontWeight={700} fontSize={22 * u} fill={theme.accent} opacity={pp}>PR</text>}
            </g>
          );
        })}
        {s.xLabels?.map((l, i) => <text key={i} x={X(i)} y={H + 44 * u} textAnchor="middle" fontFamily={FONT.Inter} fontSize={22 * u} fill={theme.muted}>{l}</text>)}
      </svg>
    </div>
  );
  return (
    <AbsoluteFill style={{ flexDirection: wide ? "row" : "column", alignItems: "center", justifyContent: "center", gap: (wide ? 110 : 70) * u, padding: vertical ? `${height * 0.1}px ${64 * u}px` : 90 * u }}>
      {s.headline && <div style={{ width: wide ? width * 0.32 : "100%" }}><KineticLines lines={s.headline} theme={theme} swap={s.headline.some((l) => l.out != null)} baseSize={(vertical ? 100 : wide ? 88 : 76) * u} /></div>}
      {chart}
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ stats (Wrapped-style, one number at a time) */
const Stats: React.FC<{ s: StatsScene; theme: Theme }> = ({ s, theme }) => {
  const frame = useCurrentFrame();
  const { u, vertical, wide, fps, height } = useLayout();
  const fmt = (v: number, dec = 0) => v.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
  if (s.mode === "sequence") {
    const per = sec(s.durationSec, fps) / s.stats.length;
    return (
      <AbsoluteFill style={{ justifyContent: "center", padding: vertical ? `${height * 0.14}px ${72 * u}px` : `0 ${140 * u}px` }}>
        {s.stats.map((st, i) => {
          const a = Math.round(i * per), b = Math.round((i + 1) * per);
          if (frame < a || frame >= b) return null;
          const lf = frame - a;
          const cp = interpolate(lf, [0, per * 0.55], [0, 1], { ...clamp, easing: EXPO_OUT });
          const inP = interpolate(lf, [0, 10], [0, 1], { ...clamp, easing: EXPO_OUT });
          const outP = i < s.stats.length - 1 ? interpolate(lf, [per - 6, per], [0, 1], { ...clamp, easing: QUART_IN_OUT }) : 0;
          return (
            <div key={i} style={{ position: "absolute", left: vertical ? 72 * u : 140 * u, right: vertical ? 72 * u : 140 * u, transform: `translateY(${(1 - inP) * 80 * u - outP * 140 * u}px)`, opacity: inP * (1 - outP) }}>
              <div style={{ fontFamily: FONT.Barlow, fontWeight: 800, fontSize: (vertical ? 250 : wide ? 300 : 260) * u, lineHeight: 0.86, letterSpacing: "-0.04em", color: theme.fg, fontVariantNumeric: "tabular-nums" }}>
                {st.prefix}{fmt(st.value * cp, st.decimals)}<span style={{ color: theme.accent }}>{st.suffix}</span>
              </div>
              <div style={{ fontFamily: FONT.Barlow, fontWeight: 600, fontSize: (vertical ? 64 : 60) * u, color: theme.fg, marginTop: 24 * u, opacity: interpolate(lf, [6, 16], [0, 1], clamp) }}>{st.label}</div>
            </div>
          );
        })}
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", padding: 90 * u }}>
      {s.headline && <div style={{ marginBottom: 60 * u, width: "100%" }}><KineticLines lines={s.headline} theme={theme} baseSize={84 * u} /></div>}
      <div style={{ display: "grid", gridTemplateColumns: vertical ? "1fr" : "1fr 1fr", gap: `${50 * u}px ${80 * u}px`, width: "100%" }}>
        {s.stats.map((st, i) => {
          const a = sec(0.2 + i * 0.25, fps);
          const cp = interpolate(frame, [a, a + sec(1.4, fps)], [0, 1], { ...clamp, easing: EXPO_OUT });
          const inP = interpolate(frame, [a, a + 12], [0, 1], { ...clamp, easing: EXPO_OUT });
          return (
            <div key={i} style={{ borderTop: `${3 * u}px solid ${theme.fg}`, paddingTop: 22 * u, opacity: inP, transform: `translateY(${(1 - inP) * 40 * u}px)` }}>
              <div style={{ fontFamily: FONT.Barlow, fontWeight: 800, fontSize: 150 * u, lineHeight: 0.9, letterSpacing: "-0.03em", color: theme.fg, fontVariantNumeric: "tabular-nums" }}>{st.prefix}{fmt(st.value * cp, st.decimals)}<span style={{ color: theme.accent }}>{st.suffix}</span></div>
              <div style={{ fontFamily: FONT.Inter, fontWeight: 500, fontSize: 32 * u, color: theme.muted, marginTop: 10 * u }}>{st.label}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/* ------------------------------------------------------------------ end card */
const EndCard: React.FC<{ s: EndCardScene; theme: Theme; disclaimer?: string }> = ({ s, theme, disclaimer }) => {
  const frame = useCurrentFrame();
  const { u, vertical, wide, height, fps } = useLayout();
  const rev = interpolate(frame, [sec(0.15, fps), sec(0.75, fps)], [0, 1], { ...clamp, easing: QUART_IN_OUT });
  const ctaP = interpolate(frame, [sec(1.1, fps), sec(1.5, fps)], [0, 1], { ...clamp, easing: EXPO_OUT });
  const subP = interpolate(frame, [sec(1.4, fps), sec(1.8, fps)], [0, 1], clamp);
  const lw = (vertical ? 560 : wide ? 520 : 480) * u;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 46 * u, transform: `translateY(${vertical ? -height * 0.05 : 0}px)` }}>
        <Wordmark width={lw} color={s.logoColor ?? theme.accent} reveal={rev} />
        <KineticLines lines={s.tagline.map((l, i) => ({ ...l, at: l.at ?? 0.55 + i * 0.18 }))} theme={theme} align="center" baseSize={(vertical ? 84 : 80) * u} />
        <div style={{ marginTop: 18 * u, background: theme.accent, color: theme.accent.toUpperCase() === "#FFFFFF" ? "#3179FF" : "white", fontFamily: FONT.Inter, fontWeight: 700, fontSize: 36 * u, padding: `${24 * u}px ${56 * u}px`, borderRadius: 999, opacity: ctaP, transform: `scale(${0.9 + ctaP * 0.1})` }}>{s.cta}</div>
        {s.subline && <div style={{ fontFamily: FONT.Inter, fontWeight: 500, fontSize: 28 * u, color: theme.muted, opacity: subP }}>{s.subline}</div>}
      </div>
      {disclaimer && <div style={{ position: "absolute", bottom: vertical ? height * SAFE.verticalBottom - 40 * u : SAFE.otherBottomPx * u, left: 80 * u, right: 80 * u, textAlign: "center", fontFamily: FONT.Inter, fontWeight: 500, fontSize: DISCLAIMER_PX * u, color: theme.fg, opacity: subP * 0.9 }}>{disclaimer}</div>}
    </AbsoluteFill>
  );
};


/* ------------------------------------------------------------------ footage: AI footage + real Jefit UI lifted on top */
const fmtKey = (w: number, h: number): Format => (h / w > 1.3 ? "9:16" : w / h > 1.3 ? "16:9" : h > w ? "4:5" : "1:1");
const pick = <T,>(v: T | Partial<Record<Format, T>>, f: Format, fallback?: T): T => {
  if (v && typeof v === "object" && !("x" in (v as any)) && !Array.isArray(v)) { const r = v as any; return r[f] ?? r["16:9"] ?? r["9:16"] ?? Object.values(r)[0] ?? fallback; }
  return v as T;
};
const PopView: React.FC<{ p: UiPop; theme: Theme }> = ({ p, theme }) => {
  const frame = useCurrentFrame();
  const { width, height, u, fps } = useLayout();
  const f = fmtKey(width, height);
  const a = pick<{ x: number; y: number }>(p.anchor as Anchor as any, f);
  const w = pick<number>(p.width as any, f) * u;
  const s = w / p.crop.w; const h = p.crop.h * s;
  const at = sec(p.at, fps); const out = p.out != null ? sec(p.out, fps) : null;
  const inP = interpolate(frame, [at, at + 20], [0, 1], { ...clamp, easing: EXPO_OUT });
  const outP = out != null ? interpolate(frame, [out, out + 10], [0, 1], { ...clamp, easing: EXPO_IN }) : 0;
  if (frame < at || inP <= 0) return null;
  const drift = interpolate(frame, [at, at + 240], [0, -10 * u]);
  return (
    <div style={{ position: "absolute", left: a.x * width - w / 2, top: a.y * height - h / 2, width: w, height: h, borderRadius: (p.radius ?? 22) * s, overflow: "hidden",
      transform: `translateY(${(1 - inP) * 50 * u + drift + outP * 20 * u}px) scale(${0.96 + inP * 0.04})`, opacity: inP * (1 - outP),
      boxShadow: `0 ${30 * u}px ${80 * u}px rgba(0,0,0,0.38), 0 ${4 * u}px ${12 * u}px rgba(0,0,0,0.2)` }}>
      <div style={{ position: "absolute", left: 0, top: 0, width: p.assetSize.w, height: p.assetSize.h, transformOrigin: "0 0", transform: `scale(${s}) translate(${-p.crop.x}px, ${-p.crop.y}px)` }}>
        <Img src={staticFile(p.asset)} style={{ width: p.assetSize.w, height: p.assetSize.h }} />
        {p.overlays?.map((o, i) => <OverlayView key={i} o={o} s={s} theme={theme} asset={p.asset} assetSize={p.assetSize} />)}
      </div>
    </div>
  );
};
const Corners: React.FC<{ labels: [string, string, string, string]; color: string }> = ({ labels, color }) => {
  const frame = useCurrentFrame(); const { u, vertical, height } = useLayout();
  const o = interpolate(frame, [4, 16], [0, 1], clamp);
  const pad = 48 * u; const top = vertical ? height * 0.07 : pad; const bot = vertical ? height * 0.2 : pad;
  const st: React.CSSProperties = { position: "absolute", fontFamily: FONT["JetBrains Mono"], fontWeight: 500, fontSize: 20 * u, letterSpacing: "0.06em", color, opacity: o * 0.92, textTransform: "uppercase" };
  return <>
    <div style={{ ...st, left: pad, top }}>{labels[0]}</div><div style={{ ...st, right: pad, top }}>{labels[1]}</div>
    <div style={{ ...st, left: pad, bottom: bot }}>{labels[2]}</div><div style={{ ...st, right: pad, bottom: bot }}>{labels[3]}</div>
  </>;
};
const Footage: React.FC<{ s: FootageScene; theme: Theme }> = ({ s, theme }) => {
  const frame = useCurrentFrame();
  const { width, height, u, fps, h1, vertical } = useLayout();
  const f = fmtKey(width, height);
  const media = s.mediaByFormat?.[f] ?? s.media;
  const total = sec(s.durationSec, fps);
  const z = s.zoom ?? [1, 1.06];
  const scale = interpolate(frame, [0, total], z);
  const pos = s.headlinePos ? (s.headlinePos as any)[f] ?? s.headlinePos.default : "center";
  const objPos = `${(s.focus?.x ?? 0.5) * 100}% ${(s.focus?.y ?? 0.5) * 100}%`;
  const wm = s.wordmark; const wmP = wm ? interpolate(frame, [sec(wm.at, fps), sec(wm.at + 0.6, fps)], [0, 1], { ...clamp, easing: QUART_IN_OUT }) : 0;
  const headSize = (vertical ? 104 : pos === "left" ? 112 : 128) * u;
  const box: React.CSSProperties = pos === "left" ? { left: 120 * u, top: 0, bottom: 0, width: width * 0.42, justifyContent: "center", alignItems: "flex-start" }
    : pos === "top" ? { left: 0, right: 0, top: vertical ? height * 0.14 : 110 * u, alignItems: "center" }
    : pos === "bottom" ? { left: 0, right: 0, bottom: vertical ? height * 0.24 : 130 * u, alignItems: "center" }
    : { left: 0, right: 0, top: 0, bottom: 0, justifyContent: "center", alignItems: "center" };
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <AbsoluteFill style={{ transform: `scale(${scale})`, transformOrigin: objPos }}>
        {s.mediaKind === "video"
          ? <OffthreadVideo src={staticFile(media)} muted startFrom={Math.round((s.startFrom ?? 0) * fps)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: objPos }} />
          : <Img src={staticFile(media)} style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: objPos }} />}
      </AbsoluteFill>
      {s.dim ? <AbsoluteFill style={{ background: `rgba(0,0,0,${s.dim})` }} /> : null}
      {s.uiPops?.map((p, i) => <PopView key={i} p={p} theme={theme} />)}
      {s.headline && (
        <div style={{ position: "absolute", display: "flex", flexDirection: "column", gap: 28 * u, ...box }}>
          <KineticLines lines={s.headline} theme={{ ...theme, fg: "#FFFFFF" }} align={pos === "left" ? "left" : "center"} animation={s.headlineAnimation === "swap" ? undefined : s.headlineAnimation} swap={s.headlineAnimation === "swap"} baseSize={headSize} maxWidth={pos === "left" ? width * 0.42 : width * 0.86} />
          {wm?.under && <div style={{ opacity: wmP }}><Wordmark width={(vertical ? 260 : 230) * u} color={wm.color ?? "#FFFFFF"} reveal={wmP} /></div>}
        </div>
      )}
      {wm && !wm.under && <div style={{ position: "absolute", left: 0, right: 0, bottom: vertical ? height * 0.26 : 120 * u, display: "flex", justifyContent: "center" }}><Wordmark width={(vertical ? 300 : 260) * u} color={wm.color ?? "#FFFFFF"} reveal={wmP} /></div>}
      {s.corners && <Corners labels={s.corners} color="#FFFFFF" />}
      {s.aiCredit && <div style={{ position: "absolute", right: 48 * u, bottom: vertical ? height * 0.17 : 20 * u, fontFamily: FONT.Inter, fontSize: 15 * u, color: "rgba(255,255,255,0.6)" }}>{s.aiCredit}</div>}
    </AbsoluteFill>
  );
};


/* ------------------------------------------------------------------ phoneDemo: real Jefit screen over blurred footage (UGC / Hevy format) */
const PhoneDemo: React.FC<{ s: PhoneDemoScene; theme: Theme }> = ({ s, theme }) => {
  const frame = useCurrentFrame();
  const { width, height, u, fps } = useLayout();
  const ph = height * (s.phoneHeight ?? 0.64);
  const sc = ph / s.crop.h; const pw = s.crop.w * sc;
  const enter = interpolate(frame, [0, 16], [0, 1], { ...clamp, easing: EXPO_OUT });
  const float = Math.sin(frame / fps * 1.3) * 6 * u;
  const tilt = interpolate(frame, [0, sec(s.durationSec, fps)], [-2, 2]);
  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <AbsoluteFill style={{ filter: `blur(${(s.bgBlur ?? 28) * u}px)`, transform: "scale(1.15)" }}>
        <OffthreadVideo src={staticFile(s.bgMedia)} muted startFrom={Math.round((s.bgStartFrom ?? 0) * fps)} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: `rgba(0,0,0,${s.bgDim ?? 0.45})` }} />
      <div style={{ position: "absolute", left: (width - pw) / 2, top: height * 0.1 + (1 - enter) * 80 * u + float, width: pw, height: ph, opacity: enter,
        transform: `perspective(${2400 * u}px) rotateY(${tilt}deg)`, filter: `drop-shadow(0 ${40 * u}px ${70 * u}px rgba(0,0,0,0.55))` }}>
        <div style={{ position: "absolute", inset: 0, overflow: "hidden" }}>
          <div style={{ position: "absolute", left: 0, top: 0, width: s.assetSize.w, height: s.assetSize.h, transformOrigin: "0 0", transform: `scale(${sc}) translate(${-s.crop.x}px, ${-s.crop.y}px)` }}>
            <Img src={staticFile(s.asset)} style={{ width: s.assetSize.w, height: s.assetSize.h }} />
            {s.overlays?.map((o, i) => <OverlayView key={i} o={o} s={sc} theme={theme} asset={s.asset} assetSize={s.assetSize} />)}
          </div>
        </div>
        {s.pops?.map((p, i) => {
          const a = sec(p.at, fps); const lp = interpolate(frame, [a, a + 18], [0, 1], { ...clamp, easing: BACK_OUT });
          if (frame < a) return null;
          return (
            <div key={i} style={{ position: "absolute", left: (p.rect.x - s.crop.x) * sc, top: (p.rect.y - s.crop.y) * sc, width: p.rect.w * sc, height: p.rect.h * sc, overflow: "hidden", borderRadius: 16 * sc,
              transform: `translateY(${-lp * 18 * u}px) scale(${1 + lp * (p.lift ?? 0.22)})`, boxShadow: `0 ${24 * u * lp}px ${60 * u * lp}px rgba(0,0,0,${0.45 * lp})` }}>
              <Img src={staticFile(s.asset)} style={{ position: "absolute", left: -p.rect.x * sc, top: -p.rect.y * sc, width: s.assetSize.w * sc, height: s.assetSize.h * sc }} />
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** TikTok-style captions: 3-word chunks, active word in brand blue. */
const Captions: React.FC<{ words: { w: string; t: number; d: number }[] }> = ({ words }) => {
  const frame = useCurrentFrame(); const { u, height, fps, vertical } = useLayout();
  const t = frame / fps;
  const chunks: typeof words[] = []; for (let i = 0; i < words.length; i += 3) chunks.push(words.slice(i, i + 3));
  const cur = chunks.find((c) => t >= c[0].t - 0.05 && t < c[c.length - 1].t + c[c.length - 1].d + 0.15);
  if (!cur) return null;
  return (
    <div style={{ position: "absolute", left: 60 * u, right: 60 * u, top: height * (vertical ? 0.78 : 0.8), display: "flex", justifyContent: "center", flexWrap: "wrap", columnGap: 18 * u }}>
      {cur.map((w, i) => {
        const on = t >= w.t && t < w.t + w.d + 0.02;
        const p = interpolate(frame, [w.t * fps, w.t * fps + 4], [0, 1], clamp);
        return <span key={i} style={{ fontFamily: FONT.Barlow, fontWeight: 800, fontSize: (vertical ? 66 : 52) * u, letterSpacing: "-0.01em", color: on ? "#83AFFF" : "#FFFFFF", opacity: t < w.t ? 0.0 : 1,
          transform: `scale(${on ? 1 + 0.06 * p : 1})`, display: "inline-block", textShadow: `0 ${3 * u}px ${14 * u}px rgba(0,0,0,0.65)` }}>{w.w}</span>;
      })}
    </div>
  );
};

/* ------------------------------------------------------------------ dispatcher */
export const SceneView: React.FC<{ scene: Scene; spec: VideoSpec }> = ({ scene, spec }) => {
  const theme = spec.theme;
  const sceneTheme: Theme = scene.bg ? themeFor(scene.bg, theme) : theme;
  let inner: React.ReactNode = null;
  switch (scene.type) {
    case "kinetic": inner = <Kinetic s={scene} theme={sceneTheme} />; break;
    case "uiFocus": inner = <UiFocus s={scene} theme={sceneTheme} />; break;
    case "calendar": inner = <Calendar s={scene} theme={sceneTheme} />; break;
    case "chart": inner = <Chart s={scene} theme={sceneTheme} />; break;
    case "stats": inner = <Stats s={scene} theme={sceneTheme} />; break;
    case "endCard": inner = <EndCard s={scene} theme={sceneTheme} disclaimer={spec.disclaimer} />; break;
    case "footage": inner = <Footage s={scene} theme={sceneTheme} />; break;
    case "phoneDemo": inner = <PhoneDemo s={scene} theme={sceneTheme} />; break;
  }
  return (
    <AbsoluteFill style={{ background: scene.bg ?? theme.bg }}>
      <TransitionIn t={scene.transitionIn}>
        <AbsoluteFill style={{ background: scene.bg ?? theme.bg }}>
          {inner}
          {scene.demoData && <DemoBadge theme={sceneTheme} position={scene.type === "uiFocus" || scene.type === "phoneDemo" ? "tr" : "bl"} />}
          {scene.captions?.length ? <Captions words={scene.captions} /> : null}
        </AbsoluteFill>
      </TransitionIn>
    </AbsoluteFill>
  );
};

/** Auto-derive readable fg/muted for a scene background override (keeps brand accent). */
export function themeFor(bg: string, base: Theme): Theme {
  const hex = bg.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const isBlue = bg.toLowerCase() === base.accent.toLowerCase();
  if (isBlue) return { ...base, fg: "#FFFFFF", muted: "rgba(255,255,255,0.72)", accent: "#FFFFFF" };
  return L > 0.5 ? { ...base, fg: "#111318", muted: "#6B7280" } : { ...base, fg: "#F6F6F6", muted: "#9AA0AA" };
}
