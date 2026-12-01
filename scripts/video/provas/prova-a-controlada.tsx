// PROVA A — composição DIRIGIDA explicitamente (capacidade técnica das receitas), mesmo trecho das provas B e C:
// "De qual camiseta é esse traço?" / "Olha as duas estampas." / "Qual é o seu palpite?" — CMKV Wears, fotos oficiais.
// Materiais preparados: M1.png (estampa A), M2.png (estampa B), estampa-A-M1.png / estampa-B-M2.png (recortes), M3.png (logo).
import React from "react";
import { AbsoluteFill, Easing, interpolate } from "remotion";
import { SCENE_TIMES, DURATION_SECONDS } from "../lib/vorix/timing";
import { Backdrop, CameraMove, COLORS, Compare, FONT, PrintReveal, Shot, Spot, Title, material, useShot } from "../lib/vorix/recipes";

export const DURATION_IN_FRAMES = Math.round(DURATION_SECONDS * 30);
const T = (i: number) => SCENE_TIMES[Math.min(i, SCENE_TIMES.length - 1)]!;

/** Plano 1 — gancho: câmera MUITO perto do traço (sem mostrar a peça), recuando devagar enquanto a pergunta sobe. */
const Hook: React.FC = () => {
  const pr = material("M1.png").print ?? { x: 0.34, y: 0.25, w: 0.38, h: 0.23 };
  const cx = pr.x + pr.w * 0.32, cy = pr.y + pr.h * 0.45;
  return (
    <>
      <CameraMove src="M1.png" ease={Easing.bezier(0.33, 0, 0.15, 1)} keys={[{ t: 0, x: cx, y: cy, zoom: 5.2, rot: -2 }, { t: 2.6, x: cx + 0.03, y: cy + 0.02, zoom: 3.6, rot: 0 }]} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, rgba(10,10,10,0) 55%, rgba(10,10,10,.82) 100%)" }} />
      <Title text={"De qual camiseta\né esse traço?"} mode="mask" at={0.15} size={98} top={1220} />
    </>
  );
};

/** Plano 2 — as duas estampas lado a lado, enquadradas pela estampa, com um holofote passando de A para B. */
const Pair: React.FC = () => {
  const { t } = useShot();
  const sweep = interpolate(t, [0.6, 2.2], [0.27, 0.73], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.inOut(Easing.cubic) });
  return (
    <>
      <Backdrop />
      <Title text="Olha as duas" mode="stagger" at={0} size={92} top={230} />
      <Compare a={{ src: "M1.png", label: "A" }} b={{ src: "M2.png", label: "B" }} at={-0.25} top={400} height={1150} />
      <Spot x={sweep} y={0.43} at={0.5} radius={26} color={COLORS.accent} />
    </>
  );
};

/** Plano 3 — os dois traços isolados (recortes oficiais) se desenham frente a frente; pergunta com destaque. */
const Question: React.FC = () => (
  <>
    <Backdrop glowAt={{ x: 0.5, y: 0.4 }} />
    <PrintReveal src="estampa-A-M1.png" at={0.05} dur={0.8} width={820} top={300} />
    <div style={{ position: "absolute", left: 0, right: 0, top: 860, textAlign: "center", fontFamily: `"${FONT}"`, fontWeight: 900, fontSize: 120, color: COLORS.accent }}>ou</div>
    <PrintReveal src="estampa-B-M2.png" at={0.45} dur={0.8} width={900} top={1040} direction="left" />
    <Title text="Qual é o seu palpite?" mode="highlight" at={1.1} size={84} top={1330} align="center" color="#fff" />
  </>
);

export const Video: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: COLORS.ink }}>
    <Shot start={T(0).start} end={T(0).end} exit="push-up"><Hook /></Shot>
    <Shot start={T(1).start} end={T(1).end} enter="push-up" exit="zoom-through"><Pair /></Shot>
    <Shot start={T(2).start} end={T(2).end} enter="zoom-through"><Question /></Shot>
  </AbsoluteFill>
);
