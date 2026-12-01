// GERADO PELO SISTEMA a partir do PLANO DE CENAS da IA (biblioteca homologada "Produtos e moda"). Conceito: A camiseta Be Yourself abre a campanha em verde-militar, revela de perto a borboleta rosa da estampa autoral e reúne as três cores antes do convite para o site.
import React from "react";
import { AbsoluteFill } from "remotion";
import { SCENE_TIMES, DURATION_SECONDS } from "../lib/vorix/timing";
import { Shot } from "../lib/vorix/recipes";
import { ModaHero, ModaEstampa, ModaColecao, ModaFechamento } from "../lib/vorix/families/moda";

export const DURATION_IN_FRAMES = Math.round(DURATION_SECONDS * 30);
const T = (i: number) => SCENE_TIMES[Math.min(i, SCENE_TIMES.length - 1)]!;

export const Video: React.FC = () => (
  <AbsoluteFill style={{ backgroundColor: "#0A0A0A" }}>
    {/* cena 1 — ModaHero: M2.png dá o protagonismo inicial ao verde-militar. A escala 1,04 valoriza a borboleta e preserva o caimento visível no retrato. O alinhament */}
    <Shot start={T(0).start} end={T(0).end} exit="zoom-through">
      <ModaHero src="M2.png" eyebrow={"CMKV Wears"} title={"Uma estampa,\nvárias cores"} side={"left"} scale={1.04} intensity={0.8} />
    </Shot>
    {/* cena 2 — ModaEstampa: O recorte oficial isola a borboleta e a frase. O close da mesma foto fornece a textura marrom de fundo e mantém a correspondência entre teci */}
    <Shot start={T(1).start} end={T(1).end} enter="zoom-through" exit="push-left">
      <ModaEstampa cutout="estampa-E1-M1.png" texture={"M1-close.jpg"} eyebrow={"Estampa autoral"} caption={"Be Yourself"} intensity={0.65} />
    </Shot>
    {/* cena 3 — ModaColecao: As três fotos oficiais permitem comparar a mesma estampa nas três cores. O índice 2 coloca o bege em primeiro plano no pouso. O verde-milita */}
    <Shot start={T(2).start} end={T(2).end} enter="push-left" exit="push-left">
      <ModaColecao items={["M1.png","M2.png","M3.png"]} labels={["marrom","verde-militar","bege"]} active={2} eyebrow={"As três cores"} title={"Be Yourself"} intensity={0.9} />
    </Shot>
    {/* cena 4 — ModaFechamento: A foto marrom M1.png assume a vitrine final depois do pouso no bege. A placa clara recebe M4.png, o logo oficial fornecido em items. A faixa */}
    <Shot start={T(3).start} end={T(3).end} enter="slide-over">
      <ModaFechamento logo="M4.png" product={"M1.png"} products={["M1.png","M2.png","M3.png"]} cta={"Veja todas as\ncores no site"} action={"Link na bio"} />
    </Shot>
  </AbsoluteFill>
);
