// Ponto de partida (o designer reescreve este arquivo inteiro). Textos e materiais da peça em ../brief (gerado por job).
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";
import { BRIEF } from "../brief";

export const Art: React.FC = () => (
  <AbsoluteFill style={{ background: BRIEF.palette[0]?.hex ?? "#111", color: "#fff", padding: 90, fontFamily: "Inter" }}>
    <div style={{ fontSize: 72, fontWeight: 800, lineHeight: 1.05 }}>{BRIEF.text.headline}</div>
    {BRIEF.text.body ? <div style={{ fontSize: 34, marginTop: 24 }}>{BRIEF.text.body}</div> : null}
    {BRIEF.logo ? <Img data-protect="logo" src={staticFile(BRIEF.logo)} style={{ position: "absolute", right: 72, bottom: 64, width: 220 }} /> : null}
  </AbsoluteFill>
);
