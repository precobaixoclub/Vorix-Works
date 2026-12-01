// CATÁLOGO VISUAL (código da Vorix, não da IA): cada componente do Onda em tela cheia, 30 quadros, com materiais e textos
// reais — renderizado em quadros para a IA VER o resultado de cada componente antes de escolher.
import React from "react";
import { AbsoluteFill, Img, Sequence, staticFile } from "remotion";
import { WordStagger, wordStaggerSchema } from "../lib/onda/registry/components/word-stagger/WordStagger";
import { BlurReveal, blurRevealSchema } from "../lib/onda/registry/components/blur-reveal/BlurReveal";
import { MaskReveal, maskRevealSchema } from "../lib/onda/registry/components/mask-reveal/MaskReveal";
import { Highlight, highlightSchema } from "../lib/onda/registry/components/highlight/Highlight";
import { Spotlight, spotlightSchema } from "../lib/onda/registry/components/spotlight/Spotlight";
import { Callout, calloutSchema } from "../lib/onda/registry/components/callout/Callout";
import { LogoSting, logoStingSchema } from "../lib/onda/registry/components/logo-sting/LogoSting";
import { DeviceFrame, deviceFrameSchema } from "../lib/onda/registry/components/device-frame/DeviceFrame";
import { BrowserFrame, browserFrameSchema } from "../lib/onda/registry/components/browser-frame/BrowserFrame";
import { KenBurns, kenBurnsSchema } from "../lib/onda/registry/components/ken-burns/KenBurns";

export const CATALOG = ["word-stagger", "blur-reveal", "mask-reveal", "highlight", "spotlight", "callout", "logo-sting", "device-frame", "browser-frame", "ken-burns"];
export const DURATION_IN_FRAMES = CATALOG.length * 30;
const bg = { background: "#080E23" };
const T = { color: "#FFFFFF", fontFamily: "Inter" };

export const Video: React.FC = () => (
  <AbsoluteFill style={bg}>
    <Sequence from={0} durationInFrames={30}><AbsoluteFill style={bg}><WordStagger {...wordStaggerSchema.parse({ kind: "word-stagger", text: "Tá barato de verdade?", fontSize: 120, ...T })} /></AbsoluteFill></Sequence>
    <Sequence from={30} durationInFrames={30}><AbsoluteFill style={bg}><BlurReveal {...blurRevealSchema.parse({ kind: "blur-reveal", text: "Bom momento para comprar", fontSize: 96, ...T })} /></AbsoluteFill></Sequence>
    <Sequence from={60} durationInFrames={30}><AbsoluteFill style={bg}><MaskReveal {...maskRevealSchema.parse({ kind: "mask-reveal", text: "O preço está bom?", fontSize: 110, ...T })} /></AbsoluteFill></Sequence>
    <Sequence from={90} durationInFrames={30}><AbsoluteFill style={bg}><Highlight {...highlightSchema.parse({ kind: "highlight", text: "barato de verdade", fontSize: 110, ...T })} /></AbsoluteFill></Sequence>
    <Sequence from={120} durationInFrames={30}><AbsoluteFill style={bg}><Spotlight {...spotlightSchema.parse({ kind: "spotlight", text: "49/100" })} /></AbsoluteFill></Sequence>
    <Sequence from={150} durationInFrames={30}><AbsoluteFill style={bg}><Callout {...calloutSchema.parse({ kind: "callout", label: "Preço Baixo Score", text: "uma nota de 0 a 100" })} /></AbsoluteFill></Sequence>
    <Sequence from={180} durationInFrames={30}><AbsoluteFill style={bg}><LogoSting {...logoStingSchema.parse({ kind: "logo-sting", text: "Preço Baixo Club" })} /></AbsoluteFill></Sequence>
    <Sequence from={210} durationInFrames={30}><AbsoluteFill style={bg}><DeviceFrame {...deviceFrameSchema.parse({ kind: "device-frame", src: staticFile("nota.png") })} /></AbsoluteFill></Sequence>
    <Sequence from={240} durationInFrames={30}><AbsoluteFill style={bg}><BrowserFrame {...browserFrameSchema.parse({ kind: "browser-frame", src: staticFile("historico.png") })} /></AbsoluteFill></Sequence>
    <Sequence from={270} durationInFrames={30}><AbsoluteFill style={bg}><KenBurns {...kenBurnsSchema.parse({ kind: "ken-burns", src: staticFile("produto-recortado.png") })} /></AbsoluteFill></Sequence>
    <AbsoluteFill style={{ pointerEvents: "none" }}><Img src={staticFile("logo.png")} style={{ display: "none" }} /></AbsoluteFill>
  </AbsoluteFill>
);
