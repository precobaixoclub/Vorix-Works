// PROVA DAS CAPACIDADES da imagem do worker de vídeo (12/12/2026): só passa se cada pacote liberado RENDERIZA de verdade no
// contêiner isolado (swangle, sem GPU, sem rede). Usado pelo teste de homologação da imagem — não vai para o agente.
import React from "react";
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { TransitionSeries, linearTiming } from "@remotion/transitions";
import { slide } from "@remotion/transitions/slide";
import { fade } from "@remotion/transitions/fade";
import { CameraMotionBlur } from "@remotion/motion-blur";
import { ThreeCanvas } from "@remotion/three";
import { useLoader } from "@react-three/fiber";
import { SRGBColorSpace, TextureLoader } from "three";
import { evolvePath } from "@remotion/paths";
import { makeStar } from "@remotion/shapes";
import { noise2D } from "@remotion/noise";

export const DURATION_IN_FRAMES = 90;

const Plane: React.FC = () => {
  const frame = useCurrentFrame();
  const texture = useLoader(TextureLoader, staticFile("teste.png"));
  texture.colorSpace = SRGBColorSpace;
  // Fidelidade de cor: material SEM iluminação e sem tone mapping = os pixels da foto como estão.
  return (
    <mesh rotation={[0.2, interpolate(frame, [0, 30], [-0.6, 0.6]), 0]}>
      <planeGeometry args={[2, 2.6]} />
      <meshBasicMaterial map={texture} toneMapped={false} transparent />
    </mesh>
  );
};

const Tres: React.FC = () => {
  const { width, height } = useVideoConfig();
  return (
    <AbsoluteFill style={{ background: "#1d2b44" }}>
      <ThreeCanvas linear width={width} height={height} camera={{ fov: 40, position: [0, 0, 6] }}>
        <ambientLight intensity={1.2} />
        <directionalLight position={[2, 3, 4]} intensity={1.5} />
        <Plane />
      </ThreeCanvas>
    </AbsoluteFill>
  );
};

const Vetor: React.FC = () => {
  const frame = useCurrentFrame();
  const star = makeStar({ innerRadius: 120, outerRadius: 260, points: 5 });
  const p = evolvePath(interpolate(frame, [0, 25], [0, 1], { extrapolateRight: "clamp" }), star.path);
  const dx = noise2D("x", frame / 30, 0) * 40;
  return (
    <AbsoluteFill style={{ background: "#f4efe6", alignItems: "center", justifyContent: "center" }}>
      <svg width={600} height={600} viewBox={`0 0 ${star.width} ${star.height}`} style={{ transform: `translateX(${dx}px)` }}>
        <path d={star.path} fill="none" stroke="#c9a227" strokeWidth={10} strokeDasharray={p.strokeDasharray} strokeDashoffset={p.strokeDashoffset} />
      </svg>
    </AbsoluteFill>
  );
};

const Blur: React.FC = () => {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ background: "#111" }}>
      <CameraMotionBlur shutterAngle={180} samples={6}>
        <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
          <Img src={staticFile("teste.png")} style={{ width: 500, transform: `translateX(${interpolate(frame, [0, 30], [-500, 500])}px)` }} />
        </AbsoluteFill>
      </CameraMotionBlur>
    </AbsoluteFill>
  );
};

export const Video: React.FC = () => (
  <TransitionSeries>
    <TransitionSeries.Sequence durationInFrames={36}><Tres /></TransitionSeries.Sequence>
    <TransitionSeries.Transition presentation={slide({ direction: "from-right" })} timing={linearTiming({ durationInFrames: 10 })} />
    <TransitionSeries.Sequence durationInFrames={34}><Vetor /></TransitionSeries.Sequence>
    <TransitionSeries.Transition presentation={fade()} timing={linearTiming({ durationInFrames: 8 })} />
    <TransitionSeries.Sequence durationInFrames={38}><Blur /></TransitionSeries.Sequence>
  </TransitionSeries>
);
