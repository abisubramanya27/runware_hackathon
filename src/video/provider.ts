/**
 * VideoProvider — the seam between "what a scene should be" (VideoSpec scene) and
 * "how its pixels get made". Remotion is the default, deterministic provider.
 * Generative providers (Runway Gen-4, Veo, Kling, Luma…) implement the same interface
 * and are selected per scene via `scene.provider` (or by capability). Their output clip is
 * conformed to the target format by the pipeline, then cached and concatenated like any other.
 */
import path from "node:path";
import fs from "node:fs";
import type { Format, Scene, VideoSpec } from "./types";
import { FORMAT_SIZE } from "./types";

export type SceneRenderRequest = { spec: VideoSpec; sceneIndex: number; format: Format; outFile: string };
export type SceneRenderResult = { file: string; provider: string; ms: number };

export interface VideoProvider {
  id: string;
  /** deterministic providers can be cached by content hash; generative ones by (prompt, seed) */
  deterministic: boolean;
  canRender(scene: Scene): boolean;
  renderScene(req: SceneRenderRequest): Promise<SceneRenderResult>;
}

/* ------------------------------------------------------------------ Remotion (default) */
let bundlePromise: Promise<string> | null = null;
const ROOT = path.resolve(__dirname, "..", "..");

export class RemotionProvider implements VideoProvider {
  id = "remotion";
  deterministic = true;
  canRender() { return true; }

  private async serveUrl() {
    if (!bundlePromise) {
      const { bundle } = await import("@remotion/bundler");
      bundlePromise = bundle({ entryPoint: path.join(ROOT, "src/remotion/index.ts"), publicDir: path.join(ROOT, "public") });
    }
    return bundlePromise;
  }

  async renderScene({ spec, sceneIndex, format, outFile }: SceneRenderRequest): Promise<SceneRenderResult> {
    const t0 = Date.now();
    const { renderMedia, selectComposition } = await import("@remotion/renderer");
    const serveUrl = await this.serveUrl();
    const inputProps = { spec, format, sceneIndex };
    const composition = await selectComposition({ serveUrl, id: "Scene", inputProps });
    await renderMedia({
      serveUrl, composition, inputProps, codec: "h264", outputLocation: outFile, crf: 16,
      imageFormat: "jpeg", jpegQuality: 95, pixelFormat: "yuv420p", muted: true, concurrency: 6,
      chromiumOptions: { gl: "angle" }, logLevel: "error",
    });
    return { file: outFile, provider: this.id, ms: Date.now() - t0 };
  }
}

/* ------------------------------------------------------------------ Runway (stub, not wired to paid API) */
export class RunwayProvider implements VideoProvider {
  id = "runway";
  deterministic = false;
  canRender(scene: Scene) { return (scene as any).type === "generative"; }
  async renderScene({ spec, sceneIndex, format }: SceneRenderRequest): Promise<SceneRenderResult> {
    if (!process.env.RUNWAY_API_KEY) throw new Error("RunwayProvider: RUNWAY_API_KEY not configured (intentionally disabled for milestone 1)");
    // Sketch: POST /v1/image_to_video { promptImage: brand asset, promptText: scene.prompt, ratio: FORMAT_SIZE[format], duration }
    // poll task → download mp4 → ffmpeg conform to FORMAT_SIZE[format] @ spec.fps → return file.
    void spec; void sceneIndex; void FORMAT_SIZE;
    throw new Error("RunwayProvider not implemented yet");
  }
}

export const providers: VideoProvider[] = [new RunwayProvider(), new RemotionProvider()];
export const providerFor = (scene: Scene) => {
  const named = (scene as any).provider as string | undefined;
  return providers.find((p) => (named ? p.id === named : p.canRender(scene)))!;
};

export const ensureDir = (p: string) => fs.mkdirSync(p, { recursive: true });
