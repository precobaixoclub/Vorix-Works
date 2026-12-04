// Ponto de partida (o designer reescreve este arquivo inteiro). Cada quadro é uma TELA da peça: a tela atual vem de
// useCurrentFrame() (0 = capa). Textos, cores, logo e materiais em ../brief (gerado por job).
import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { BRIEF } from "../brief";

export const Art: React.FC = () => {
  const s = BRIEF.screens[useCurrentFrame()] ?? BRIEF.screens[0];
  return (
    <AbsoluteFill style={{ background: BRIEF.palette[0]?.hex ?? "#111", color: "#fff", padding: 90, fontFamily: "Inter" }}>
      <div style={{ fontSize: 72, fontWeight: 800, lineHeight: 1.05 }}>{s.headline}</div>
      {s.body ? <div style={{ fontSize: 34, marginTop: 24 }}>{s.body}</div> : null}
      {s.cta ? <div style={{ fontSize: 30, marginTop: 24 }}>{s.cta}</div> : null}
      {BRIEF.logo ? <Img data-protect="logo" src={staticFile(BRIEF.logo)} style={{ position: "absolute", right: 72, bottom: 64, width: 220 }} /> : null}
    </AbsoluteFill>
  );
};
