/**
 * VideoSpec — the single editable source of truth for an ad.
 * Every scene is independently editable (timing, text, assets, animation) and
 * independently renderable (see pipeline.ts: per-scene clip cache).
 */
export type Format = "9:16" | "1:1" | "16:9" | "4:5";
export const FORMAT_SIZE: Record<Format, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "1:1": { width: 1080, height: 1080 },
  "16:9": { width: 1920, height: 1080 },
  "4:5": { width: 1080, height: 1350 },
};

export type Theme = {
  bg: string; fg: string; accent: string; muted: string; success: string;
  headingFont: "Barlow" | "Barlow Condensed" | "Inter";
  bodyFont: "Inter" | "Barlow";
  /** default type motion for this ad — each art direction gets its own */
  textMotion?: TextMotion;
};
export type TextMotion = "maskUp" | "slam" | "blurIn" | "typeOn" | "scramble" | "wipe";

/** Region of a screenshot in source-image pixels. */
export type Rect = { x: number; y: number; w: number; h: number };

export type Line = {
  text: string;
  /** words (exact match) rendered in accent colour */
  accent?: string[];
  size?: number; // relative size multiplier (1 = base headline)
  weight?: 400 | 500 | 600 | 700 | 800 | 900;
  font?: Theme["headingFont"] | "JetBrains Mono";
  color?: string;
  /** seconds after scene start when this line appears */
  at?: number;
  /** seconds after scene start when this line leaves (default: stays) */
  out?: number;
  italic?: boolean;
  upper?: boolean;
};

export type Transition =
  | { type: "cut" }
  | { type: "wipe"; from: string; direction?: "up" | "down" | "left" | "right" } // previous scene colour panel wipes off
  | { type: "iris"; from: string } // circle mask reveal
  | { type: "fade"; from: string };

type Base = {
  id: string;
  durationSec: number;
  bg?: string;
  /** storyboard description for humans / critic */
  beat: string;
  /** claim ids from brand profile that this scene's copy relies on */
  claims?: string[];
  /** true if scene shows illustrative numbers — renders a visible label */
  demoData?: boolean;
  transitionIn?: Transition;
  /** "viewer-voice": copy is the audience speaking (numbers are narrative, not product claims). Default "brand". */
  copyRole?: "brand" | "viewer-voice";
  /** voiceover captions for this scene (seconds, scene-relative) */
  captions?: { w: string; t: number; d: number }[];
  /** user / critic notes kept with the scene */
  notes?: string[];
};

export type KineticScene = Base & {
  type: "kinetic";
  lines: Line[];
  align?: "left" | "center";
  animation?: TextMotion | "swap";
  /** optional small label above (eyebrow) */
  eyebrow?: string;
};

export type CameraKey = { t: number; focus: Rect; rotateY?: number; rotateX?: number };
export type Overlay =
  | { kind: "tap"; at: number; x: number; y: number }
  | { kind: "ring"; at: number; until?: number; rect: Rect; radius?: number }
  | { kind: "check"; at: number; x: number; y: number }
  | { kind: "pop"; at: number; rect: Rect; asset?: string } // lift a crop of the screenshot toward the camera
  | { kind: "cover"; at: number; rect: Rect; color: string; text: string; size: number; fontWeight?: number; textColor?: string } // replace a UI value
  | { kind: "countdown"; at: number; rect: Rect; color: string; from: number; size: number; fontWeight?: number; textColor?: string }; // live mm:ss timer in UI

export type UiFocusScene = Base & {
  type: "uiFocus";
  asset: string; // path under public/
  assetSize: { w: number; h: number };
  camera: CameraKey[];
  overlays?: Overlay[];
  caption?: Line[];
  captionPosition?: "top" | "bottom" | "side";
  shadow?: boolean;
};

export type CalendarScene = Base & {
  type: "calendar";
  month: string;
  /** day numbers (1-based) that get filled, in order */
  filled: number[];
  startWeekday: number; // 0 = Sunday
  days: number;
  headline?: Line[];
  counter?: { label: string; from: number; to: number; suffix?: string };
};

export type ChartScene = Base & {
  type: "chart";
  title: string;
  subtitle?: string;
  unit: string;
  points: number[]; // weekly values
  xLabels?: string[];
  prIndices?: number[];
  headline?: Line[];
};

export type StatsScene = Base & {
  type: "stats";
  stats: { value: number; prefix?: string; suffix?: string; label: string; decimals?: number }[];
  mode: "sequence" | "grid";
  headline?: Line[];
};

export type EndCardScene = Base & {
  type: "endCard";
  tagline: Line[];
  cta: string;
  subline?: string;
  logoColor?: string;
  showAppIcon?: boolean;
};

/** Point in frame as fractions (0–1). May be given per format. */
export type Anchor = { x: number; y: number } | Partial<Record<Format, { x: number; y: number }>>;

export type FloatCard = {
  at: number; out?: number; anchor: Anchor; width?: number;
  title: string;
  kind?: "metric" | "timer";
  rows?: { label: string; from?: number; to?: number; value?: string; unit?: string; accent?: boolean; decimals?: number }[];
  timerFrom?: number; // seconds, for kind "timer"
};
export type Annotation = { at: number; out?: number; rect: Partial<Record<Format, Rect>> & { default: Rect }; label: string };
export type UiPop = { at: number; out?: number; asset: string; assetSize: { w: number; h: number }; crop: Rect; anchor: Anchor; width: number | Partial<Record<Format, number>>; radius?: number; overlays?: Overlay[] };

export type FootageScene = Base & {
  type: "footage";
  media: string; // public path; per-format override via mediaByFormat
  mediaByFormat?: Partial<Record<Format, string>>;
  mediaKind: "video" | "image";
  startFrom?: number; // seconds into source clip
  focus?: { x: number; y: number }; // object-position fractions
  zoom?: [number, number]; // scale over scene
  dim?: number; // flat black overlay 0–1 for legibility (no gradients)
  corners?: [string, string, string, string]; // TL, TR, BL, BR mono labels
  headline?: Line[];
  headlinePos?: Partial<Record<Format, "center" | "top" | "left" | "bottom">> & { default: "center" | "top" | "left" | "bottom" };
  headlineAnimation?: TextMotion | "swap";
  wordmark?: { at: number; color?: string; under?: boolean };
  cards?: FloatCard[];
  annotations?: Annotation[];
  uiPops?: UiPop[];
  aiCredit?: string; // provenance line drawn small
};

export type StageScene = Base & {
  type: "stage";
  stageColor?: string;
  phones: { asset: string; assetSize: { w: number; h: number } }[];
  /** camera keys: which phone index to centre and zoom level (1 = all phones fit) */
  glide: { t: number; center: number; zoom: number }[];
  flip?: { at: number; from: number; to: number; every: number; label: string; anchor: Anchor };
  caption?: Line[];
};

export type PhoneDemoScene = Base & {
  type: "phoneDemo";
  bgMedia: string; bgStartFrom?: number; bgBlur?: number; bgDim?: number;
  asset: string; assetSize: { w: number; h: number }; crop: Rect; // phone region in source px
  phoneHeight?: number; // fraction of frame height
  overlays?: Overlay[];
  pops?: { at: number; rect: Rect; lift?: number }[];
};

export type Scene = PhoneDemoScene | KineticScene | UiFocusScene | CalendarScene | ChartScene | StatsScene | EndCardScene | FootageScene | StageScene;

export type VideoSpec = {
  id: string;
  version: number;
  brand: string;
  conceptId: string;
  title: string;
  fps: number;
  formats: Format[];
  theme: Theme;
  audio?: { src: string; volume: number; bpm?: number; license: string; voiceover?: { src: string; volume: number; voice: string; model: string } };
  scenes: Scene[];
  /** persistent legal line(s), e.g. "Demo data. Elite features require subscription." */
  disclaimer?: string;
};

export const totalFrames = (s: VideoSpec) => s.scenes.reduce((a, sc) => a + Math.round(sc.durationSec * s.fps), 0);
