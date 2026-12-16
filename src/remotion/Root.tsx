import React from "react";
import { AbsoluteFill, Audio, Composition, Sequence, staticFile, interpolate, useVideoConfig } from "remotion";
import type { Format, VideoSpec } from "../video/types";
import { FORMAT_SIZE, totalFrames } from "../video/types";
import { SceneView } from "./scenes";
import defaultSpec from "../../data/projects/jefit-cinematic/spec.json";

type AdProps = { spec: VideoSpec; format: Format; withAudio?: boolean };
type SceneProps = { spec: VideoSpec; format: Format; sceneIndex: number };

/** Full ad — used for Studio preview and single-pass renders. */
export const Ad: React.FC<AdProps> = ({ spec, withAudio = true }) => {
  const { durationInFrames, fps } = useVideoConfig();
  let from = 0;
  return (
    <AbsoluteFill style={{ background: spec.theme.bg }}>
      {spec.scenes.map((sc) => {
        const d = Math.round(sc.durationSec * spec.fps);
        const el = <Sequence key={sc.id} from={from} durationInFrames={d} name={`${sc.id} · ${sc.type}`}><SceneView scene={sc} spec={spec} /></Sequence>;
        from += d;
        return el;
      })}
      {withAudio && spec.audio && (
        <Audio src={staticFile(spec.audio.src)} volume={(f) => spec.audio!.volume * interpolate(f, [0, 6, durationInFrames - fps * 1.2, durationInFrames], [0, 1, 1, 0], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })} />
      )}
    </AbsoluteFill>
  );
};

/** One scene in isolation — the unit of caching / regeneration. */
export const SingleScene: React.FC<SceneProps> = ({ spec, sceneIndex }) => <SceneView scene={spec.scenes[sceneIndex]} spec={spec} />;

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="Ad" component={Ad as any} fps={30} width={1080} height={1920} durationInFrames={300}
      defaultProps={{ spec: defaultSpec as unknown as VideoSpec, format: "16:9" as Format, withAudio: true }}
      calculateMetadata={({ props }: any) => ({ ...FORMAT_SIZE[props.format as Format], fps: props.spec.fps, durationInFrames: totalFrames(props.spec) })} />
    <Composition id="Scene" component={SingleScene as any} fps={30} width={1080} height={1920} durationInFrames={60}
      defaultProps={{ spec: defaultSpec as unknown as VideoSpec, format: "16:9" as Format, sceneIndex: 0 }}
      calculateMetadata={({ props }: any) => ({ ...FORMAT_SIZE[props.format as Format], fps: props.spec.fps, durationInFrames: Math.round(props.spec.scenes[props.sceneIndex].durationSec * props.spec.fps) })} />
  </>
);
