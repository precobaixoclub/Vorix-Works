// CATÁLOGO VISUAL das receitas verticais (renderizado UMA vez: 3 quadros por receita → prancha que a IA vê).
// Materiais genéricos (catalog/public): foto de produto com estampa, estampa recortada, interface e logo.
import React from "react";
import { AbsoluteFill } from "remotion";
import { SCENE_TIMES } from "../lib/vorix/timing";
import { Backdrop, CameraMove, Compare, CursorTap, DetailZoom, FocusRing, LogoLockup, NumberRoll, PrintReveal, Shot, Spot, TextWindow, Title, COLORS } from "../lib/vorix/recipes";

export const DEMOS = [
  "CameraMove (push-in de impacto)", "DetailZoom (todo → estampa)", "PrintReveal (estampa desenhada)", "Compare (A/B + foco)",
  "Title stagger", "Title mask", "Title highlight", "Title lead-zoom", "TextWindow (foto nas letras)", "NumberRoll (valor real)",
  "CameraMove + CursorTap + FocusRing (interface)", "LogoLockup (assinatura)", "Shot enter=push-up", "Shot enter=zoom-through", "Spot (holofote)",
] as const;
export const SECONDS_PER_DEMO = 1.6;
export const DURATION_IN_FRAMES = Math.round(DEMOS.length * SECONDS_PER_DEMO * 30);

const Label: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ position: "absolute", left: 40, right: 40, bottom: 60, fontFamily: '"Space Grotesk"', fontSize: 44, fontWeight: 700, color: "#fff", background: "rgba(0,0,0,.6)", padding: "10px 18px" }}>{text}</div>
);

export const Video: React.FC = () => {
  const s = (i: number) => i * SECONDS_PER_DEMO, e = (i: number) => (i + 1) * SECONDS_PER_DEMO;
  void SCENE_TIMES;
  return (
    <AbsoluteFill style={{ backgroundColor: "#111" }}>
      <Shot start={s(0)} end={e(0)}><CameraMove src="foto.png" keys={[{ t: 0, x: 0.5, y: 0.5, zoom: 1 }, { t: 0.5, x: 0.5, y: 0.36, zoom: 1.9 }]} /><Label text={DEMOS[0]} /></Shot>
      <Shot start={s(1)} end={e(1)}><DetailZoom src="foto.png" at={0.2} dur={1} /><Label text={DEMOS[1]} /></Shot>
      <Shot start={s(2)} end={e(2)}><Backdrop /><PrintReveal src="estampa.png" at={0.1} dur={1} /><Label text={DEMOS[2]} /></Shot>
      <Shot start={s(3)} end={e(3)}><Backdrop color={COLORS.paper} grain={false} /><Compare a={{ src: "foto.png", label: "A" }} b={{ src: "foto2.png", label: "B" }} focus={1} focusAt={0.8} /><Label text={DEMOS[3]} /></Shot>
      <Shot start={s(4)} end={e(4)}><Backdrop /><Title text="Seu estilo em cada traço" mode="stagger" size={110} top={600} /><Label text={DEMOS[4]} /></Shot>
      <Shot start={s(5)} end={e(5)}><Backdrop /><Title text="Feita para ser vista" mode="mask" size={110} top={600} /><Label text={DEMOS[5]} /></Shot>
      <Shot start={s(6)} end={e(6)}><Backdrop /><Title text="Edição limitada" mode="highlight" size={110} top={600} color="#fff" /><Label text={DEMOS[6]} /></Shot>
      <Shot start={s(7)} end={e(7)}><Backdrop /><Title text="Nova coleção chegou" mode="lead-zoom" size={110} top={600} /><Label text={DEMOS[7]} /></Shot>
      <Shot start={s(8)} end={e(8)}><Backdrop /><TextWindow text="ESTILO" src="foto.png" at={0} size={250} top={720} /><Label text={DEMOS[8]} /></Shot>
      <Shot start={s(9)} end={e(9)}><Backdrop /><Title text="pedidos entregues" size={64} top={520} /><NumberRoll value="1250" at={0.1} top={640} /><Label text={DEMOS[9]} /></Shot>
      <Shot start={s(10)} end={e(10)}><CameraMove src="interface.png" keys={[{ t: 0, x: 0.5, y: 0.5, zoom: 1 }, { t: 0.6, x: 0.5, y: 0.3, zoom: 1.5 }]} /><FocusRing box={{ x: 140, y: 820, w: 800, h: 200 }} at={0.7} /><CursorTap to={{ x: 520, y: 920 }} at={0.5} travel={0.5} /><Label text={DEMOS[10]} /></Shot>
      <Shot start={s(11)} end={e(11)}><Backdrop /><LogoLockup logo="logo.png" cta="Escolha a sua na loja" at={0.1} plate /><Label text={DEMOS[11]} /></Shot>
      <Shot start={s(12)} end={s(12) + 0.6} exit="push-up"><Backdrop color={COLORS.paper} grain={false} /><Title text="Plano anterior" size={100} top={700} color="#111" shadow={false} /></Shot>
      <Shot start={s(12) + 0.6} end={e(12)} enter="push-up"><DetailZoom src="foto.png" at={0} dur={0.9} /><Label text={DEMOS[12]} /></Shot>
      <Shot start={s(13)} end={s(13) + 0.6} exit="zoom-through"><Backdrop /><PrintReveal src="estampa.png" at={0} dur={0.3} /></Shot>
      <Shot start={s(13) + 0.6} end={e(13)} enter="zoom-through"><CameraMove src="foto.png" keys={[{ t: 0, x: 0.5, y: 0.45, zoom: 1.2 }, { t: 1, x: 0.5, y: 0.45, zoom: 1 }]} /><Label text={DEMOS[13]} /></Shot>
      <Shot start={s(14)} end={e(14)}><CameraMove src="foto.png" keys={[{ t: 0, x: 0.5, y: 0.5, zoom: 1 }]} /><Spot x={0.5} y={0.36} at={0} /><Label text={DEMOS[14]} /></Shot>
    </AbsoluteFill>
  );
};
