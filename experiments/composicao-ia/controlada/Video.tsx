// PROVA CONTROLADA (referência técnica — escrita pela IA desenvolvedora, NÃO é evidência de autonomia).
// Mesmo motor (Remotion no contêiner isolado), mesmos materiais da prova autônoma. 9 s, 1080×1920, 30 fps.
// Direção: produto real grande com luz → a pergunta → o site responde (veredito em destaque, nota atrás, profundidade)
// → o histórico real se desenha → a marca fecha. Quadro sempre ocupado; movimento contínuo e motivado.
import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";

const C = { bg: "#080E23", neon: "#00E86F", lime: "#A8E82B", white: "#FFFFFF", ink: "#0C100C" };
export const DURATION_IN_FRAMES = 270;
const ease = Easing.bezier(0.16, 1, 0.3, 1);
const io = Easing.bezier(0.65, 0, 0.35, 1);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const lerp = (f: number, a: number, b: number, from: number, to: number, e = ease) => interpolate(f, [a, b], [from, to], { ...clamp, easing: e });

const Words: React.FC<{ text: string; at: number; size: number; color: string; weight?: number; accent?: string[]; center?: boolean }> = ({ text, at, size, color, weight = 800, accent = [], center = false }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: center ? "center" : "flex-start", gap: `0 ${size * 0.24}px`, fontFamily: "Inter", fontWeight: weight, fontSize: size, lineHeight: 1.02, letterSpacing: "-0.03em" }}>
      {text.split(" ").map((w, i) => {
        const s = spring({ frame: f - at - i * 3, fps, config: { damping: 16, stiffness: 170 } });
        return (
          <span key={i} style={{ display: "inline-block", overflow: "hidden", paddingBottom: size * 0.08 }}>
            <span style={{ display: "inline-block", color: accent.includes(w) ? C.lime : color, transform: `translateY(${(1 - s) * 110}%)`, opacity: Math.min(1, s * 1.6) }}>{w}</span>
          </span>
        );
      })}
    </div>
  );
};

const Glow: React.FC<{ x: number; y: number; r: number; color: string; o: number }> = ({ x, y, r, color, o }) => (
  <div style={{ position: "absolute", left: x - r, top: y - r, width: r * 2, height: r * 2, borderRadius: "50%", background: `radial-gradient(circle, ${color}55 0%, ${color}00 70%)`, opacity: o }} />
);

const Card: React.FC<{ src: string; w: number; x: number; y: number; scale?: number; o?: number; glow?: number; rot?: number }> = ({ src, w, x, y, scale = 1, o = 1, glow = 0, rot = 0 }) => (
  <div style={{ position: "absolute", left: x, top: y, width: w, transform: `scale(${scale}) rotate(${rot}deg)`, transformOrigin: "50% 50%", opacity: o, borderRadius: 28, overflow: "hidden",
    boxShadow: `0 40px 90px rgba(0,0,0,0.55), 0 0 0 ${2 + glow * 2}px ${C.neon}${Math.round(40 + glow * 160).toString(16).padStart(2, "0")}, 0 0 ${glow * 80}px ${C.neon}66` }}>
    <Img src={staticFile(src)} style={{ display: "block", width: "100%" }} />
  </div>
);

export const Video: React.FC = () => {
  const f = useCurrentFrame();
  // Fundo vivo: duas luzes da marca que respiram e derivam (o quadro nunca é chapado).
  const drift = Math.sin(f / 40) * 40;
  // CENA 1 (0–75): produto real grande, com luz; pergunta entra palavra a palavra.
  const pIn = lerp(f, 0, 22, 0, 1);
  const pPush = lerp(f, 0, 75, 1.0, 1.08, io);
  const pOut = lerp(f, 62, 84, 0, 1, io); // produto sobe e encolhe para dar lugar à prova
  const pScale = pPush * 0.86, pY = 1210 + pOut * 1100, pX = 540;
  const q1o = 1 - lerp(f, 66, 80, 0, 1);
  // CENA 2 (70–150): "O site responde." — veredito voa da base e assume o quadro; nota entra por trás (profundidade).
  const vIn = lerp(f, 72, 96, 0, 1);
  const vOut = lerp(f, 142, 160, 0, 1, io);
  const nIn = lerp(f, 92, 116, 0, 1);
  const q2o = lerp(f, 74, 86, 0, 1) * (1 - lerp(f, 142, 152, 0, 1));
  // CENA 3 (146–212): histórico real ocupa o quadro e se "desenha" da esquerda para a direita.
  const hIn = lerp(f, 146, 168, 0, 1);
  const wipe = lerp(f, 156, 200, 0, 100, io);
  const hOut = lerp(f, 204, 220, 0, 1, io);
  const q3o = lerp(f, 150, 162, 0, 1) * (1 - lerp(f, 204, 214, 0, 1));
  // CENA 4 (210–270): marca grande com encaixe e chamada.
  const lIn = spring({ frame: f - 212, fps: 30, config: { damping: 12, stiffness: 140 } });
  return (
    <AbsoluteFill style={{ background: C.bg, overflow: "hidden" }}>
      <Glow x={300 + drift} y={1250} r={720} color={C.neon} o={0.55} />
      <Glow x={860 - drift} y={420} r={560} color={C.lime} o={0.35} />
      {/* CENA 1 */}
      {f < 90 && (
        <>
          <div style={{ position: "absolute", left: pX - 440 * pScale, top: pY - 540 * pScale, width: 880 * pScale, height: 1085 * pScale, opacity: pIn * (1 - pOut), filter: `drop-shadow(0 50px 70px rgba(0,0,0,0.6)) drop-shadow(0 0 40px ${C.neon}40)`, transform: `translateY(${(1 - pIn) * 120}px)` }}>
            <Img src={staticFile("produto-recortado.png")} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
          </div>
          <div style={{ position: "absolute", left: 72, top: 150, width: 936, opacity: q1o }}>
            <div style={{ fontFamily: "Inter", fontWeight: 600, fontSize: 52, color: "#FFFFFFB0", marginBottom: 16, opacity: lerp(f, 4, 16, 0, 1) }}>Tá em oferta.</div>
            <Words text="Mas tá barato de verdade?" at={10} size={132} color={C.white} accent={["verdade?"]} />
          </div>
        </>
      )}
      {/* CENA 2 */}
      {f >= 70 && f < 165 && (
        <>
          <div style={{ position: "absolute", left: 72, top: 150, width: 936, opacity: q2o }}>
            <Words text="O site responde." at={76} size={120} color={C.white} accent={["responde."]} />
          </div>
          <Card src="nota.png" w={940} x={70} y={1010 + (1 - nIn) * 300} scale={1} o={nIn * (1 - vOut)} rot={-1 * nIn} />
          <div style={{ position: "absolute", left: 72, top: 1520, width: 936, fontFamily: "Inter", fontWeight: 700, fontSize: 50, color: C.white, opacity: lerp(f, 118, 130, 0, 1) * (1 - vOut) }}>Uma nota de <span style={{ color: C.lime }}>0 a 100</span> para cada oferta.</div>
          <Card src="veredito.png" w={990} x={45} y={640 + (1 - vIn) * 700 - vOut * 200} scale={1 + 0.02 * Math.sin(f / 18)} o={1 - vOut} glow={lerp(f, 100, 124, 0, 1)} />
        </>
      )}
      {/* CENA 3 */}
      {f >= 146 && f < 222 && (
        <>
          <div style={{ position: "absolute", left: 72, top: 150, width: 936, opacity: q3o }}>
            <Words text="Com o histórico real." at={150} size={120} color={C.white} accent={["real."]} />
          </div>
          <div style={{ position: "absolute", left: 45, top: 520 + (1 - hIn) * 400 - hOut * 160, width: 990, opacity: hIn * (1 - hOut), borderRadius: 28, overflow: "hidden", boxShadow: `0 40px 90px rgba(0,0,0,0.55), 0 0 0 2px ${C.neon}55` }}>
            <Img src={staticFile("historico.png")} style={{ display: "block", width: "100%", clipPath: `inset(0 ${100 - wipe}% 0 0)` }} />
            <div style={{ position: "absolute", top: 0, bottom: 0, left: `${wipe}%`, width: 4, background: C.lime, boxShadow: `0 0 24px ${C.lime}`, opacity: wipe < 99 ? 1 : 0 }} />
          </div>
          <div style={{ position: "absolute", left: 72, top: 1650, fontFamily: "Inter", fontWeight: 700, fontSize: 46, color: C.white, opacity: lerp(f, 186, 198, 0, 1) * (1 - hOut) }}>
            <span style={{ color: C.lime }}>227</span> verificações de preço
          </div>
        </>
      )}
      {/* CENA 4 */}
      {f >= 206 && (
        <AbsoluteFill style={{ background: `radial-gradient(circle at 50% 42%, #0F2A22 0%, ${C.bg} 62%)`, opacity: lerp(f, 206, 220, 0, 1) }}>
          <div style={{ position: "absolute", left: 540 - 330, top: 470, width: 660, height: 660, transform: `scale(${1.25 - 0.25 * lIn})`, opacity: Math.min(1, lIn * 1.4), filter: `drop-shadow(0 0 60px ${C.neon}55)` }}>
            <Img src={staticFile("logo.png")} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
          </div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 1200, display: "flex", justifyContent: "center" }}>
            <Words text="Compare antes de comprar" at={226} size={96} color={C.white} accent={["comprar"]} center />
          </div>
          <div style={{ position: "absolute", left: 0, right: 0, top: 1420, textAlign: "center", fontFamily: "Inter", fontWeight: 600, fontSize: 44, color: C.lime, opacity: lerp(f, 240, 252, 0, 1) }}>precobaixoclub.com.br</div>
        </AbsoluteFill>
      )}
    </AbsoluteFill>
  );
};
