// HOMOLOGAÇÃO da família "Produtos e moda" — CMKV, quiz "De qual camiseta é esse traço?" (~12 s).
// Só composições da família + parâmetros: detalhe → comparação → estampa → encerramento.
import React from "react";
import { AbsoluteFill } from "remotion";
import { SCENE_TIMES, DURATION_SECONDS } from "../lib/vorix/timing";
import { Shot } from "../lib/vorix/recipes";
import { ModaComparar, ModaDetalhe, ModaEstampa, ModaFechamento } from "../lib/vorix/families/moda";

export const DURATION_IN_FRAMES = Math.round(DURATION_SECONDS * 30);
const T = (i: number) => SCENE_TIMES[Math.min(i, SCENE_TIMES.length - 1)]!;

export const Video: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: "#0A0A0A" }}>
    <Shot start={T(0).start} end={T(0).end} exit="push-up">
      <ModaDetalhe src="M1.png" eyebrow="Quiz CMKV" title={"De qual camiseta\né esse traço?"} zoom={5} focusIn={{ x: 0.84, y: 0.38 }} intensity={1.4} />
    </Shot>
    <Shot start={T(1).start} end={T(1).end} enter="push-up" exit="zoom-through">
      <ModaComparar a="M1.png" b="M3.png" title={"Olha as duas."} />
    </Shot>
    <Shot start={T(2).start} end={T(2).end} enter="zoom-through" exit="zoom-through">
      <ModaEstampa cutout="estampa-e1-M1.png" texture="M1-close.jpg" eyebrow="Resposta" caption={"Era a estampa A."} />
    </Shot>
    <Shot start={T(3).start} end={T(3).end} enter="zoom-through">
      <ModaFechamento logo="logo.png" product="M1.png" eyebrow="Acertou?" cta={"Conta nos\ncomentários."} action="Veja as estampas no catálogo" />
    </Shot>
  </AbsoluteFill>
);
