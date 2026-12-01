// TESTE VISUAL das receitas com materiais REAIS de produto (fotos oficiais preparadas, recortes, close e logo).
// Cada bloco de 2 s testa um defeito já visto: título com acento/2 linhas cortado, painel mostrando cabelo/ombro,
// logo fora da área segura, estampa e close. Renderizar quadros no fim de cada bloco (estado final) e no meio.
import React from "react";
import { AbsoluteFill } from "remotion";
import { Backdrop, CameraMove, COLORS, Compare, DetailZoom, LogoLockup, PrintReveal, Shot, Title } from "../lib/vorix/recipes";

export const DURATION_IN_FRAMES = 6 * 60;
export const Video: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: "#000" }}>
    <Shot start={0} end={2}><DetailZoom src="M1.png" at={0.1} dur={1.2} /><Title text={"De qual camiseta\né esse traço?"} mode="mask" at={0.1} size={96} top={1240} /></Shot>
    <Shot start={2} end={4} enter="push-up"><Backdrop /><Title text="A ou B?" mode="mask" at={0.1} size={110} top={240} /><Compare a={{ src: "M1.png", label: "A" }} b={{ src: "M3.png", label: "B" }} at={0.2} top={420} height={1080} /></Shot>
    <Shot start={4} end={6} enter="push-up"><Backdrop /><PrintReveal src="estampa-e2-M3.png" at={0.1} dur={0.8} width={900} top={520} /><Title text="Ação, emoção e estilo" mode="stagger" at={0.6} size={84} top={900} /></Shot>
    <Shot start={6} end={8} enter="zoom-through"><CameraMove src="M1-close.jpg" keys={[{ t: 0, x: 0.5, y: 0.5, zoom: 1.25 }, { t: 1.8, x: 0.5, y: 0.5, zoom: 1 }]} /><Title text={"Traço contínuo,\nfé à mostra"} mode="blur" at={0.3} size={88} top={1280} /></Shot>
    <Shot start={8} end={10} enter="push-left"><Backdrop /><LogoLockup logo="logo.png" cta="Conta se você foi de A ou de B." at={0.1} logoWidth={196} /></Shot>
    <Shot start={10} end={12} enter="mask-up"><Backdrop color={COLORS.paper} grain={false} /><Title text="Escolha a sua" mode="lead-zoom" at={0.1} size={120} top={760} color="#111" shadow={false} /></Shot>
  </AbsoluteFill>
);
