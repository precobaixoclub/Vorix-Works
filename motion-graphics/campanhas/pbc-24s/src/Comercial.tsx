// "O MESMO PRODUTO. POR QUE PAGAR MAIS?" — Preço Baixo Club, 24 s, 1080×1920, 30 fps. Direção e código: Claude.
// Todos os quadros são ABSOLUTOS (30 fps) e ancorados nas palavras da locução (palavras.json) e em cues.json.
import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { C, Celular, Clarao, Emoji, Etiqueta, FONT, Fonte, Fundo, Palavras, Tela, Titulo, Toque, clamp, ease, lin, shake } from "./kit";
import dados from "./dados.json";

const brl = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ML = dados.lojas[0]!, KB = dados.lojas[1]!;
const DIF = +(KB.preco - ML.preco).toFixed(2); // diferença calculada dos preços reais

// ============================================================================================== CENA 1 — GANCHO (0–3 s)
const Cena1: React.FC = () => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const p = spring({ frame, fps, config: { damping: 11, stiffness: 120, mass: 0.9 } });
  const saida = lin(frame, 84, 98, 0, 1, ease.in);
  const ry = interpolate(p, [0, 1], [55, -14]) + Math.sin(frame / 22) * 5;
  const sc = interpolate(p, [0, 1], [0.18, 1]) * (1 + saida * 1.6);
  const bob = Math.sin(frame / 16) * 14;
  const prod = (f: number) => { const pp = spring({ frame: f, fps, config: { damping: 11, stiffness: 120, mass: 0.9 } }); return `translate(-50%, -50%) translateY(${bob}px) perspective(1400px) rotateY(${interpolate(pp, [0, 1], [55, -14])}deg) rotateX(${(1 - pp) * 18}deg) scale(${interpolate(pp, [0, 1], [0.18, 1]) * (1 + saida * 1.6)})`; };
  const beat = Math.exp(-((frame % 15) / 5));
  return (
    <AbsoluteFill style={{ opacity: 1 - saida * 0.95, filter: saida > 0 ? `blur(${saida * 18}px)` : undefined }}>
      {/* luz de contorno verde atrás do produto (pulsa na batida) */}
      <div style={{ position: "absolute", left: 540 - 420, top: 1010 - 420, width: 840, height: 840, borderRadius: "50%", background: `radial-gradient(circle, rgba(0,232,111,${0.42 + beat * 0.18}) 0%, rgba(0,232,111,0.08) 45%, rgba(0,232,111,0) 70%)`, transform: `scale(${p})` }} />
      <div style={{ position: "absolute", left: 540 - 300, top: 1395, width: 600, height: 70, borderRadius: "50%", background: "radial-gradient(ellipse, rgba(0,0,0,0.65), rgba(0,0,0,0) 70%)", transform: `scale(${p}) scaleX(${1 + bob / 200})` }} />
      {/* produto real com rastro de movimento na entrada */}
      {[3, 2, 1].map((k) => frame < 12 && (
        <div key={k} style={{ position: "absolute", left: 540, top: 1010, width: 600, transform: prod(frame - k * 1.2), opacity: 0.18, filter: "blur(6px)" }}><Img src={staticFile("iphone-recorte.png")} style={{ width: "100%" }} /></div>
      ))}
      <div style={{ position: "absolute", left: 540, top: 1010, width: 600, transform: prod(frame), filter: "drop-shadow(0 40px 60px rgba(0,0,0,0.6)) drop-shadow(-14px 0 30px rgba(0,232,111,0.35))" }}>
        <Img src={staticFile("iphone-recorte.png")} style={{ width: "100%" }} />
      </div>
      {/* etiquetas de preço REAIS (capturadas no PBC em 02/12/2026) */}
      <Etiqueta loja={ML.loja} cor="#FFE600" preco={brl(ML.preco)} at={35} x={30} y={1150} rot={-7} lado={-1} />
      <Etiqueta loja={KB.loja} cor="#FF6500" preco={brl(KB.preco)} at={46} x={455} y={1330} rot={6} lado={1} nota={`+${brl(DIF)}`} notaAt={74} />
      {/* títulos: troca na palavra "diferentes" */}
      <div style={{ position: "absolute", left: 40, right: 40, top: 250 }}>
        <Palavras size={150} modo="slam" sai={54} itens={[{ t: "O", at: 0 }, { t: "MESMO", at: 5 }, { t: "PRODUTO?!", at: 11, cor: C.lima, glow: true }]} />
      </div>
      <div style={{ position: "absolute", left: 30, right: 30, top: 250 }}>
        <Palavras size={122} modo="mola" itens={[{ t: "PREÇOS", at: 58 }, { t: "DIFERENTES!", at: 63, cor: C.ouro, glow: true }]} />
      </div>
      <Emoji nome="surpresa" at={64} x={890} y={700} size={250} />
      <div style={{ position: "absolute", left: 60, right: 60, top: 1610, textAlign: "center", fontFamily: FONT, fontSize: 25, lineHeight: 1.3, color: "rgba(255,255,255,0.6)", opacity: lin(frame, 40, 52, 0, 1) }}>
        iPhone 16e 128 GB Branco · preços no Preço Baixo Club em 02/12/2026
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================================== CENA 2 — O PROBLEMA (3–7 s)
const Janela: React.FC<{ loja: string; dominio: string; cor: string; preco?: string; at: number; de: [number, number]; para: [number, number]; rot: number; z: number; colapso: number }> = ({ loja, dominio, cor, preco, at, de, para, rot, z, colapso }) => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const p = spring({ frame: frame - at, fps, config: { damping: 13, stiffness: 140, mass: 0.8 } });
  if (frame < at) return null;
  const agitado = lin(frame, 120, 186, 0, 1, ease.inOut);
  const jx = Math.sin((frame + z) / 3.1) * 6 * agitado, jy = Math.cos((frame + z) / 2.7) * 5 * agitado;
  const x = interpolate(p, [0, 1], [de[0], para[0]]), y = interpolate(p, [0, 1], [de[1], para[1]]);
  const cx = interpolate(colapso, [0, 1], [x, 540 - 300]), cy = interpolate(colapso, [0, 1], [y, 960 - 210]);
  const digitado = "iphone 16e".slice(0, Math.max(0, Math.floor((frame - at - 6) / 2.2)));
  const carregando = (frame - at) < 22 || !preco;
  return (
    <div style={{ position: "absolute", left: cx + jx, top: cy + jy, width: 560, transform: `perspective(1600px) translateZ(${z}px) rotateZ(${rot * (1 - colapso)}deg) rotateY(${(1 - p) * 30}deg) scale(${(0.7 + p * 0.3) * (1 - colapso * 0.75)})`, opacity: Math.min(1, p * 1.5) * (1 - colapso), borderRadius: 26, overflow: "hidden", boxShadow: "0 40px 90px rgba(0,0,0,0.6), 0 0 0 2px rgba(255,255,255,0.12)" }}>
      <div style={{ background: "#1C2438", padding: "18px 22px", display: "flex", alignItems: "center", gap: 12 }}>
        {["#FF5F57", "#FEBC2E", "#28C840"].map((c) => <span key={c} style={{ width: 18, height: 18, borderRadius: 9, background: c }} />)}
        <span style={{ marginLeft: 10, flex: 1, background: "#0E1424", borderRadius: 30, padding: "8px 20px", fontFamily: FONT, fontSize: 26, color: "#9FB0D0" }}>{dominio}</span>
      </div>
      <div style={{ background: "#FFFFFF", padding: "22px 26px 26px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ width: 26, height: 26, borderRadius: 13, background: cor }} />
          <span style={{ fontFamily: FONT, fontWeight: 800, fontSize: 34, color: "#1B2235" }}>{loja}</span>
        </div>
        <div style={{ marginTop: 14, border: "3px solid #DCE2EE", borderRadius: 16, padding: "12px 18px", fontFamily: FONT, fontSize: 32, color: "#1B2235", display: "flex", justifyContent: "space-between" }}>
          <span>🔎︎ {digitado}<span style={{ opacity: frame % 16 < 8 ? 1 : 0 }}>|</span></span>
        </div>
        <div style={{ marginTop: 18, display: "flex", gap: 18, alignItems: "center", minHeight: 120 }}>
          <div style={{ width: 110, height: 120, borderRadius: 14, background: "#F1F4F9", display: "flex", alignItems: "center", justifyContent: "center" }}>
            {!carregando && <Img src={staticFile("iphone-recorte.png")} style={{ height: 104 }} />}
          </div>
          {carregando
            ? <div style={{ flex: 1 }}>{[0.9, 0.6, 0.75].map((w, i) => <div key={i} style={{ height: 22, width: `${w * 100}%`, marginBottom: 12, borderRadius: 11, background: `linear-gradient(90deg, #E8ECF3 ${((frame * 4 + i * 30) % 200) - 100}%, #F7F9FC ${((frame * 4 + i * 30) % 200) - 60}%, #E8ECF3 ${((frame * 4 + i * 30) % 200) - 20}%)` }} />)}
                <div style={{ fontFamily: FONT, fontSize: 26, color: "#8A96AD" }}>buscando…</div></div>
            : <div style={{ flex: 1 }}><div style={{ fontFamily: FONT, fontSize: 28, color: "#4A5470" }}>iPhone 16e 128 GB Branco</div><div style={{ fontFamily: FONT, fontWeight: 900, fontSize: 56, color: "#1B2235" }}>{preco}</div></div>}
        </div>
      </div>
    </div>
  );
};
const Notif: React.FC<{ at: number; x: number; y: number }> = ({ at, x, y }) => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const p = spring({ frame: frame - at, fps, config: { damping: 8, stiffness: 260, mass: 0.4 } });
  if (frame < at || frame > 190) return null;
  return <div style={{ position: "absolute", left: x, top: y, width: 76, height: 76, borderRadius: 38, background: "#FF3B4A", color: "#fff", fontFamily: FONT, fontWeight: 900, fontSize: 42, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${p})`, boxShadow: "0 10px 24px rgba(255,59,74,0.55)" }}>!</div>;
};
const Aba: React.FC<{ at: number; t: string; de: [number, number]; para: [number, number] }> = ({ at, t, de, para }) => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const p = spring({ frame: frame - at, fps, config: { damping: 12, stiffness: 160 } });
  if (frame < at || frame > 192) return null;
  return <div style={{ position: "absolute", left: interpolate(p, [0, 1], [de[0], para[0]]), top: interpolate(p, [0, 1], [de[1], para[1]]), padding: "12px 22px", borderRadius: 16, background: "rgba(28,36,56,0.92)", border: "2px solid rgba(255,255,255,0.15)", fontFamily: FONT, fontSize: 28, color: "#C9D4EA", display: "flex", gap: 10, alignItems: "center", opacity: p, boxShadow: "0 16px 30px rgba(0,0,0,0.5)" }}>
    <span style={{ width: 22, height: 22, borderRadius: 11, border: "4px solid #9FB0D0", borderTopColor: "transparent", transform: `rotate(${frame * 24}deg)` }} />{t}</div>;
};
const Cena2: React.FC = () => {
  const frame = useCurrentFrame();
  const nunca = frame >= 187;
  const colapso = lin(frame, 196, 210, 0, 1, ease.in);
  const turvo = lin(frame, 186, 192, 0, 1);
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ filter: turvo ? `blur(${turvo * 6}px) brightness(${1 - turvo * 0.45})` : undefined }}>
        <Janela loja="Shopee" dominio="shopee.com.br" cor="#EE4D2D" at={92} de={[-700, 690]} para={[34, 690]} rot={-7} z={-120} colapso={colapso} />
        <Janela loja={ML.loja} dominio="mercadolivre.com.br" cor="#FFE600" preco={brl(ML.preco)} at={102} de={[1200, 800]} para={[490, 790]} rot={5} z={0} colapso={colapso} />
        <Janela loja={KB.loja} dominio="kabum.com.br" cor="#FF6500" preco={brl(KB.preco)} at={114} de={[200, 2100]} para={[110, 1225]} rot={-3} z={90} colapso={colapso} />
        <Aba at={124} t="Nova aba" de={[1100, 680]} para={[560, 700]} />
        <Aba at={134} t="Comparando…" de={[-400, 1180]} para={[40, 1170]} />
        <Aba at={146} t="Mais uma loja?" de={[1100, 1260]} para={[640, 1250]} />
        <Aba at={158} t="Aba 7" de={[-300, 620]} para={[60, 600]} />
        <Notif at={96} x={990} y={755} /><Notif at={107} x={980} y={850} /><Notif at={119} x={420} y={1150} /><Notif at={129} x={40} y={1050} /><Notif at={152} x={960} y={1300} /><Notif at={162} x={690} y={1580} />
        <Emoji nome="cronometro" at={122} x={170} y={600} size={150} sai={190} />
      </AbsoluteFill>
      <div style={{ position: "absolute", left: 30, right: 30, top: 240 }}>
        <Palavras size={128} modo="slam" sai={184} saiModo="zoom" itens={[{ t: "PESQUISAR", at: 131 }, { t: "EM", at: 145 }, { t: "CADA", at: 151 }, { t: "LOJA?", at: 165, cor: C.ouro, glow: true }]} />
      </div>
      <Emoji nome="explodiu" at={140} x={880} y={570} size={230} sai={188} />
      {nunca && (
        <div style={{ position: "absolute", left: 0, right: 0, top: 820, textAlign: "center", transform: `rotate(${-4 + lin(frame, 187, 200, 6, 0)}deg) scale(${1 + colapso * 0.5})`, opacity: 1 - lin(frame, 204, 212, 0, 1) }}>
          <Palavras size={200} modo="slam" itens={[{ t: "NUNCA", at: 187, cor: C.lima, glow: true }, { t: "MAIS!", at: 191, cor: C.lima, glow: true }]} />
        </div>
      )}
    </AbsoluteFill>
  );
};

const Raios: React.FC<{ at: number; x: number; y: number; op?: number }> = ({ at, x, y, op = 1 }) => {
  const frame = useCurrentFrame(); const d = frame - at;
  return <div style={{ position: "absolute", left: x - 900, top: y - 900, width: 1800, height: 1800, borderRadius: "50%", opacity: Math.min(1, d / 6) * op * 0.55,
    background: `repeating-conic-gradient(from ${d * 1.6}deg, rgba(0,232,111,0.5) 0deg 6deg, rgba(0,232,111,0) 6deg 18deg)`, maskImage: "radial-gradient(circle, black 0%, transparent 62%)", WebkitMaskImage: "radial-gradient(circle, black 0%, transparent 62%)" }} />;
};

// ============================================================================================== CENA 3 — A SOLUÇÃO (7–12 s)
const Recorte: React.FC<{ src: string; at: number; de: [number, number, number]; para: [number, number, number]; w: number; rot?: number; ry?: number; sai?: number }> = ({ src, at, de, para, w, rot = 0, ry = 0, sai }) => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const p = spring({ frame: frame - at, fps, config: { damping: 12, stiffness: 150, mass: 0.7 } });
  if (frame < at) return null;
  const out = sai !== undefined ? lin(frame, sai, sai + 8, 0, 1, ease.in) : 0;
  const x = interpolate(p, [0, 1], [de[0], para[0]]), y = interpolate(p, [0, 1], [de[1], para[1]]), s = interpolate(p, [0, 1], [de[2], para[2]]);
  return (
    <div style={{ position: "absolute", left: x, top: y, width: w, transform: `perspective(1600px) rotateY(${ry * p + Math.sin((frame - at) / 18) * 3}deg) rotateZ(${rot * p}deg) scale(${s * (1 - out * 0.3)}) translateZ(${p * 60}px)`, transformOrigin: "0 0", opacity: 1 - out, borderRadius: 22, overflow: "hidden", boxShadow: `0 40px 80px rgba(0,0,0,0.55), 0 0 ${30 + 30 * p}px rgba(0,232,111,${0.35 * p})` }}>
      <Img src={staticFile(src)} style={{ width: "100%", display: "block" }} />
    </div>
  );
};
const Cena3: React.FC = () => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  // logo oficial: entrada na palavra "Club", depois sobe e sai para liberar o título
  const pl = spring({ frame: frame - 211, fps, config: { damping: 10, stiffness: 130, mass: 0.8 } });
  const lo = lin(frame, 248, 266, 0, 1, ease.inOut);
  // destino: o ícone do cabeçalho do site no celular (x≈9%, y≈2,7% da tela; celular em x 640−235, y 1040−484)
  const logoSize = interpolate(lo, [0, 1], [560, 50]); const logoX = interpolate(lo, [0, 1], [540, 405 + 13 + 0.092 * 444]); const logoY = interpolate(lo, [0, 1], [700, 556 + 13 + 0.027 * 916 + 12]);
  const logoOp = 1 - lin(frame, 264, 268, 0, 1);
  const varre = lin(frame, 216, 236, -40, 140);
  // celular: entra de baixo, gira devagar; depois recua para a esquerda quando as ofertas saltam
  const pf = spring({ frame: frame - 238, fps, config: { damping: 14, stiffness: 110, mass: 0.9 } });
  const recua = lin(frame, 292, 306, 0, 1, ease.inOut);
  const empurra = lin(frame, 350, 366, 0, 1, ease.in);
  const phX = interpolate(recua, [0, 1], [640, 400]), phY = interpolate(pf, [0, 1], [2000, 1040]);
  const tela = frame < 266 ? "ui/02-busca-digitada.png" : "ui/03-resultados.png";
  const desliza = frame < 266 ? 0 : lin(frame, 266, 274, 100, 0, ease.out);
  const revela = lin(frame, 240, 258, 0, 1, (t) => t); // digitação do "iphone 16e" no campo real
  const anel = lin(frame, 280, 290, 0, 1);
  return (
    <AbsoluteFill style={{ transform: `scale(${1 + empurra * 1.8})`, transformOrigin: "40% 55%", opacity: 1 - lin(frame, 360, 366, 0, 1) }}>
      {/* anel de luz da revelação */}
      {frame >= 210 && frame < 266 && <Raios at={210} x={540} y={700} op={1 - lo} />}
      {frame >= 210 && frame < 250 && <div style={{ position: "absolute", left: 540 - 500, top: 700 - 500, width: 1000, height: 1000, borderRadius: "50%", border: `10px solid ${C.neon}`, opacity: 1 - lin(frame, 211, 236, 0, 1), transform: `scale(${lin(frame, 211, 236, 0.2, 1.4)})` }} />}
      {/* celular com a interface REAL */}
      {frame >= 238 && (
        <div style={{ position: "absolute", left: phX - 235, top: phY - 484 }}>
          <Celular w={470} ry={interpolate(recua, [0, 1], [-14, 12]) + Math.sin(frame / 30) * 3} rx={4} brilho={lin(frame, 250, 290, 0, 1)}>
            {frame >= 266 && frame < 276 && <div style={{ position: "absolute", inset: 0, transform: `translateX(${desliza - 100}%)` }}><Tela src="ui/02-busca-digitada.png" /></div>}
            <div style={{ position: "absolute", inset: 0, transform: `translateX(${desliza}%)` }}>
              <Tela src={tela} />
              {frame < 266 && <div style={{ position: "absolute", left: `${(75 + 230 * revela) / 10.8}%`, top: `${180 / 23.4}%`, width: `${(270 - 230 * revela) / 10.8}%`, height: `${58 / 23.4}%`, background: "#FFFFFF" }} />}
              {frame >= 280 && <div style={{ position: "absolute", left: "50.6%", top: "36.8%", width: "45.6%", height: "43%", borderRadius: 14, boxShadow: `0 0 0 ${6 * anel}px ${C.neon}, 0 0 ${40 * anel}px ${C.neon}` }} />}
            </div>
            <Toque at={262} x={0.905} y={0.089} />
            <Toque at={283} x={0.74} y={0.76} />
          </Celular>
        </div>
      )}
      {frame >= 210 && (
        <div style={{ position: "absolute", left: logoX - logoSize / 2, top: logoY - logoSize / 2, width: logoSize, height: logoSize, transform: `scale(${pl}) rotate(${(1 - pl) * -14}deg)`, opacity: logoOp, filter: `drop-shadow(0 0 ${40 * (1 - lo)}px rgba(0,232,111,0.65)) drop-shadow(0 30px 40px rgba(0,0,0,0.5))` }}>
          <Img src={staticFile("logo-pbc.png")} style={{ width: "100%", height: "100%" }} />
          <div style={{ position: "absolute", inset: 0, background: `linear-gradient(110deg, transparent ${varre - 12}%, rgba(255,255,255,0.65) ${varre}%, transparent ${varre + 12}%)`, mixBlendMode: "overlay", WebkitMaskImage: `url(${staticFile("logo-pbc.png")})`, WebkitMaskSize: "100% 100%", maskImage: `url(${staticFile("logo-pbc.png")})`, maskSize: "100% 100%" }} />
        </div>
      )}
      <Emoji nome="lupa" at={258} x={880} y={620} size={160} sai={292} />
      {/* elementos da interface saltam para fora da tela do celular */}
      <Recorte src="ui/card-resultado.png" at={284} de={[600, 820, 0.5]} para={[40, 700, 1]} w={330} rot={-8} ry={14} sai={300} />
      <Recorte src="ui/oferta-ml.png" at={297} de={[420, 1000, 0.45]} para={[480, 720, 1]} w={560} rot={-3} ry={-12} />
      <Recorte src="ui/oferta-kabum.png" at={304} de={[420, 1150, 0.45]} para={[480, 980, 1]} w={560} rot={2} ry={-12} />
      <Emoji nome="balanca" at={300} x={960} y={690} size={170} />
      <div style={{ position: "absolute", left: 30, right: 30, top: 240 }}>
        <Palavras size={92} modo="sobe" itens={[{ t: "TODAS", at: 279 }, { t: "AS", at: 283 }, { t: "OFERTAS", at: 287 }]} />
      </div>
      <div style={{ position: "absolute", left: 30, right: 30, top: 350 }}>
        <Palavras size={108} modo="slam" itens={[{ t: "EM", at: 320 }, { t: "UM", at: 324, cor: C.lima, glow: true }, { t: "SÓ", at: 328, cor: C.lima, glow: true }, { t: "LUGAR.", at: 333, cor: C.lima, glow: true }]} />
      </div>
      <Emoji nome="ok" at={334} x={950} y={1480} size={170} />
      <Emoji nome="brilho" at={336} x={160} y={1350} size={130} wobble={1.5} />
    </AbsoluteFill>
  );
};

// ============================================================================================== CENA 4 — O HISTÓRICO (12–17 s)
const X0 = Date.parse("2026-09-08"), X1 = Date.parse("2026-12-02"), Y0 = 2950, Y1 = 4650;
const PW = 790, PH = 420;
const px = (d: string) => ((Date.parse(d) - X0) / (X1 - X0)) * PW;
const py = (v: number) => PH - ((v - Y0) / (Y1 - Y0)) * PH;
const SERIE = dados.serie as { d: string; p: number }[];
const caminho = SERIE.reduce((acc, s, i) => acc + (i === 0 ? `M ${px(s.d).toFixed(1)} ${py(s.p).toFixed(1)}` : ` H ${px(s.d).toFixed(1)} V ${py(s.p).toFixed(1)}`), "") + ` H ${PW}`;
const Grafico: React.FC = () => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const p = spring({ frame: frame - 396, fps, config: { damping: 14, stiffness: 120 } });
  const desenho = lin(frame, 402, 440, 0, 1, ease.inOut);
  const mediaD = lin(frame, 466, 480, 0, 1, ease.out);
  const marca = (at: number) => spring({ frame: frame - at, fps, config: { damping: 9, stiffness: 220, mass: 0.5 } });
  const pMenor = { x: px("2026-11-02"), y: py(dados.site.menor) }, pHoje = { x: px("2026-12-02"), y: py(dados.site.hoje) }, pMaior = { x: px("2026-11-30"), y: py(dados.site.maior) };
  const sai = lin(frame, 500, 512, 0, 1, ease.in);
  const pulso = 1 + Math.sin(frame / 3) * 0.15;
  const Label: React.FC<{ at: number; x: number; y: number; t: string; v: string; cor: string; dx?: number }> = ({ at, x, y, t, v, cor, dx = 0 }) => {
    const m = marca(at); if (frame < at) return null;
    return <div style={{ position: "absolute", left: 130 + x + dx, top: 150 + y, transform: `translate(-50%, -50%) scale(${m})`, padding: "12px 20px", borderRadius: 18, background: "rgba(8,14,35,0.92)", border: `3px solid ${cor}`, boxShadow: `0 0 26px ${cor}88`, whiteSpace: "nowrap" }}>
      <div style={{ fontFamily: FONT, fontWeight: 800, fontSize: 24, letterSpacing: "0.12em", color: cor }}>{t}</div>
      <div style={{ fontFamily: FONT, fontWeight: 900, fontSize: 42, color: "#fff" }}>{v}</div></div>;
  };
  return (
    <div style={{ position: "absolute", left: 50, top: 600, width: 980, height: 930, borderRadius: 40, background: "linear-gradient(160deg, rgba(16,30,66,0.95), rgba(8,14,35,0.96))", border: "2px solid rgba(0,232,111,0.45)", boxShadow: "0 50px 120px rgba(0,0,0,0.6), 0 0 60px rgba(0,232,111,0.2)",
      transform: `perspective(1800px) rotateX(${(1 - p) * 28}deg) translateY(${(1 - p) * 300 + sai * -200}px) scale(${(0.8 + p * 0.2) * (1 + lin(frame, 402, 500, 0, 0.05)) * (1 + sai * 0.8)})`, opacity: Math.min(1, p * 1.4) * (1 - sai), transformOrigin: "50% 40%" }}>
      <div style={{ position: "absolute", left: 50, top: 40, fontFamily: FONT, fontWeight: 800, fontSize: 44, color: "#fff" }}>Histórico do melhor preço</div>
      <div style={{ position: "absolute", left: 50, top: 98, fontFamily: FONT, fontSize: 28, color: "#9FB0D0" }}>{dados.produto}</div>
      <svg width={PW + 120} height={PH + 160} style={{ position: "absolute", left: 0, top: 150, overflow: "visible" }}>
        <defs><linearGradient id="area" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#00E86F" stopOpacity={0.45} /><stop offset="100%" stopColor="#00E86F" stopOpacity={0} /></linearGradient>
          <clipPath id="rev"><rect x={130} y={-40} width={PW * desenho + 2} height={PH + 80} /></clipPath></defs>
        <g transform="translate(130,0)">
          {[4500, 3100].map((v) => <g key={v}><line x1={0} x2={PW} y1={py(v)} y2={py(v)} stroke="rgba(255,255,255,0.12)" strokeWidth={2} /><text x={-12} y={py(v) + 10} textAnchor="end" fill="#9FB0D0" fontFamily="Rubik" fontSize={26}>{`R$ ${v.toLocaleString("pt-BR")}`}</text></g>)}
          {[["2026-09-08", "08/09"], ["2026-10-21", "21/10"], ["2026-12-02", "02/12"]].map(([d, l]) => <text key={l} x={px(d!)} y={PH + 50} textAnchor="middle" fill="#9FB0D0" fontFamily="Rubik" fontSize={28}>{l}</text>)}
        </g>
        <g clipPath="url(#rev)"><g transform="translate(130,0)">
          <path d={`${caminho} V ${PH} H 0 Z`} fill="url(#area)" />
          <path d={caminho} fill="none" stroke="#00E86F" strokeWidth={7} strokeLinejoin="round" style={{ filter: "drop-shadow(0 0 10px rgba(0,232,111,0.9))" }} />
        </g></g>
        <g transform="translate(130,0)">
          <line x1={0} x2={PW * mediaD} y1={py(dados.site.media)} y2={py(dados.site.media)} stroke={C.ouro} strokeWidth={4} strokeDasharray="16 12" />
          {frame >= 438 && <circle cx={pMenor.x} cy={pMenor.y} r={14 * marca(438) * pulso} fill={C.neon} stroke="#fff" strokeWidth={4} />}
          {frame >= 459 && <circle cx={pHoje.x} cy={pHoje.y} r={14 * marca(459) * pulso} fill="#FF9F1A" stroke="#fff" strokeWidth={4} />}
          {frame >= 478 && <circle cx={pMaior.x} cy={pMaior.y} r={12 * marca(478)} fill="#fff" />}
          {/* cabeça da linha enquanto desenha */}
          {desenho > 0 && desenho < 1 && <circle cx={PW * desenho} cy={py(SERIE[Math.min(SERIE.length - 1, Math.floor(desenho * SERIE.length))]!.p)} r={12} fill="#fff" style={{ filter: "drop-shadow(0 0 14px #00E86F)" }} />}
        </g>
      </svg>
      <Label at={459} x={pHoje.x} y={pHoje.y - 100} t="HOJE" v={brl(dados.site.hoje)} cor="#FF9F1A" dx={-140} />
      <div style={{ position: "absolute", left: 40, right: 40, top: 700, display: "flex", gap: 18 }}>
        {[{ at: 440, t: "MENOR", v: brl(dados.site.menor), d: "em 03/11", c: C.neon }, { at: 470, t: "MÉDIA", v: brl(dados.site.media), d: "desde 08/09", c: C.ouro }, { at: 480, t: "MAIOR", v: brl(dados.site.maior), d: "em 30/11", c: "#FFFFFF" }].map((b) => {
          const m = marca(b.at);
          return <div key={b.t} style={{ flex: 1, padding: "14px 18px", borderRadius: 20, background: "rgba(255,255,255,0.06)", border: `3px solid ${frame >= b.at ? b.c : "rgba(255,255,255,0.12)"}`, transform: `scale(${0.85 + 0.15 * m})`, opacity: 0.35 + 0.65 * m, boxShadow: frame >= b.at ? `0 0 24px ${b.c}55` : undefined }}>
            <div style={{ fontFamily: FONT, fontWeight: 800, fontSize: 24, letterSpacing: "0.12em", color: b.c }}>{b.t}</div>
            <div style={{ fontFamily: FONT, fontWeight: 900, fontSize: 40, color: "#fff", whiteSpace: "nowrap" }}>{b.v}</div>
            <div style={{ fontFamily: FONT, fontSize: 24, color: "#9FB0D0" }}>{b.d}</div></div>;
        })}
      </div>
      <div style={{ position: "absolute", left: 50, right: 50, bottom: 30, fontFamily: FONT, fontSize: 23, color: "rgba(255,255,255,0.55)" }}>Dados reais do Preço Baixo Club · {dados.site.verificacoes} verificações · 08/09 a 02/12/2026</div>
    </div>
  );
};
const Cena4: React.FC = () => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const pe = spring({ frame: frame - 361, fps, config: { damping: 14, stiffness: 120 } });
  const rola = lin(frame, 362, 388, 0, 18.3, ease.inOut);
  const sobe = lin(frame, 388, 404, 0, 1, ease.inOut);
  return (
    <AbsoluteFill>
      {frame < 420 && (
        <div style={{ position: "absolute", left: 540 - 280, top: interpolate(pe, [0, 1], [1900, 460]) + sobe * 380, opacity: 1 - sobe * 0.75, filter: sobe ? `blur(${sobe * 8}px)` : undefined, transform: `scale(${1 - sobe * 0.25})` }}>
          <Celular w={560} ry={-6 + Math.sin(frame / 26) * 3} rx={6}><Tela src="ui/04-produto-full.png" y={rola} /></Celular>
        </div>
      )}
      {frame >= 386 && frame < 404 && (
        <div style={{ position: "absolute", left: lin(frame, 386, 402, 305, 50), top: lin(frame, 386, 402, 700, 640), width: lin(frame, 386, 402, 470, 980), opacity: 1 - lin(frame, 398, 404, 0, 1), borderRadius: 24, overflow: "hidden", boxShadow: "0 40px 90px rgba(0,0,0,0.6)" }}>
          <Img src={staticFile("ui/historico-painel.png")} style={{ width: "100%", display: "block" }} />
        </div>
      )}
      <Grafico />
      <div style={{ position: "absolute", left: 30, right: 30, top: 240 }}>
        <Palavras size={124} modo="slam" sai={457} itens={[{ t: "É", at: 362 }, { t: "PROMOÇÃO", at: 366, cor: C.ouro, glow: true }, { t: "MESMO?", at: 376 }]} />
      </div>
      <div style={{ position: "absolute", left: 30, right: 30, top: 240 }}>
        <Palavras size={118} modo="mola" sai={498} itens={[{ t: "CONFIRA", at: 467 }, { t: "O", at: 471 }, { t: "HISTÓRICO!", at: 475, cor: C.lima, glow: true }]} />
      </div>
      <Emoji nome="olhos" at={380} x={900} y={560} size={150} sai={460} />
      <Emoji nome="alta" at={404} x={975} y={575} size={130} sai={500} />
      <Emoji nome="ideia" at={448} x={50 + 130 + px("2026-11-02")} y={600 + 150 + py(dados.site.menor) - 120} size={150} glow="rgba(255,201,40,0.8)" sai={502} />
    </AbsoluteFill>
  );
};

// ============================================================================================== CENA 5 — COMPARE. ANALISE. ECONOMIZE. (17–20 s)
const Cena5: React.FC = () => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const sp = (at: number, d = 11) => spring({ frame: frame - at, fps, config: { damping: d, stiffness: 200, mass: 0.6 } });
  const lente = lin(frame, 508, 524, -260, 1000, ease.inOut); // a lupa varre e REVELA a palavra
  const revelaC = Math.max(0, Math.min(1, (lente - 200) / 700));
  const subirA = sp(537, 12);
  const pE = sp(554, 9);
  const saco = sp(552, 8);
  const sai = lin(frame, 594, 606, 0, 1, ease.in);
  const giro = Math.sin(frame / 20) * 7;
  const varre = lin(frame, 574, 590, -20, 120);
  const row = (y: number, ativo: number) => ({ position: "absolute" as const, left: 0, right: 0, top: y, opacity: ativo });
  const moedas = frame >= 556 ? Array.from({ length: 16 }, (_, i) => {
    const d = frame - 556, a = (i / 16) * Math.PI * 2 + i, v = 18 + (i % 5) * 4;
    return <div key={i} style={{ position: "absolute", left: 170 + Math.cos(a) * v * d * 0.9, top: 1160 + Math.sin(a) * v * d * 0.6 + d * d * 0.9, width: 40, height: 40, borderRadius: 20, background: "radial-gradient(circle at 35% 35%, #FFF1A8, #FFC928 55%, #C58B00)", opacity: Math.max(0, 1 - d / 26), transform: `scale(${0.7 + (i % 3) * 0.2})` }} />;
  }) : null;
  return (
    <AbsoluteFill style={{ transform: `perspective(1800px) rotateY(${giro}deg) scale(${1 - sai * 0.4}) translateY(${-sai * 260}px)`, opacity: 1 - sai }}>
      {/* trilhos de luz por trás de cada linha */}
      {[600, 850, 1100].map((y, i) => <div key={y} style={{ position: "absolute", left: 0, right: 0, top: y + 40, height: 150, background: `linear-gradient(90deg, transparent, rgba(0,232,111,${0.12 + 0.08 * i}), transparent)`, opacity: [revelaC, subirA, pE][i] }} />)}
      {/* COMPARE. — a lupa passa e revela */}
      <div style={row(600, 1)}>
        <div style={{ position: "absolute", left: 228, top: 6, clipPath: `inset(-20% ${100 - revelaC * 100}% -20% -5%)` }}><Titulo size={150}>COMPARE.</Titulo></div>
      </div>
      <div style={{ position: "absolute", left: frame < 524 ? lente : 165 - 95, top: 600 - 20 + (frame < 524 ? 0 : Math.sin(frame / 8) * 6), width: 190, height: 190, transform: `rotate(${frame < 524 ? -20 : -8}deg)` }}>
        <Img src={staticFile("emoji/lupa.png")} style={{ width: "100%", filter: "drop-shadow(0 0 30px rgba(0,232,111,0.6))" }} />
      </div>
      {/* ANALISE. — as barras crescem e empurram a palavra */}
      <div style={{ position: "absolute", left: 0, right: 0, top: 430, textAlign: "center", opacity: lin(frame, 508, 518, 0, 1) }}>
        <span style={{ fontFamily: FONT, fontWeight: 800, fontSize: 44, letterSpacing: "0.2em", color: C.neon }}>COM O PREÇO BAIXO CLUB</span>
      </div>
      {frame >= 537 && <div style={{ position: "absolute", left: 228, top: 858 + (1 - subirA) * 140, opacity: Math.min(1, subirA * 1.5) }}><Titulo size={150}>ANALISE.</Titulo></div>}
      <Emoji nome="grafico" at={538} x={165} y={880} size={170} />
      {/* ECONOMIZE. — o saco de dinheiro cai, as moedas estouram e a palavra chega */}
      {frame >= 552 && <div style={{ position: "absolute", left: 165 - 95, top: interpolate(saco, [0, 1], [-200, 1100]), width: 190, height: 190 }}><Img src={staticFile("emoji/dinheiro.png")} style={{ width: "100%", filter: "drop-shadow(0 0 30px rgba(255,201,40,0.7))" }} /></div>}
      {moedas}
      {frame >= 554 && <div style={{ position: "absolute", left: 228, top: 1112, transform: `scale(${1 + (1 - pE) * 0.9})`, transformOrigin: "0 50%", opacity: Math.min(1, pE * 2), filter: `blur(${(1 - pE) * 8}px)` }}><Titulo size={124} color={C.lima} glow>ECONOMIZE.</Titulo></div>}
      {/* varredura de luz em "inteligência" */}
      <AbsoluteFill style={{ background: `linear-gradient(100deg, transparent ${varre - 10}%, rgba(255,255,255,0.18) ${varre}%, transparent ${varre + 10}%)`, mixBlendMode: "screen" }} />
    </AbsoluteFill>
  );
};

// ============================================================================================== CENA 6 — ENCERRAMENTO (20–24 s)
const Cena6: React.FC = () => {
  const frame = useCurrentFrame(); const { fps } = useVideoConfig();
  const pl = spring({ frame: frame - 601, fps, config: { damping: 9, stiffness: 140, mass: 0.8 } });
  const varre = lin(frame, 606, 626, -40, 140);
  const anel = lin(frame, 602, 630, 0, 1, ease.out);
  const pf = spring({ frame: frame - 612, fps, config: { damping: 14, stiffness: 110 } });
  const pu = spring({ frame: frame - 662, fps, config: { damping: 10, stiffness: 180, mass: 0.6 } });
  const pulso = frame >= 682 ? 1 + Math.exp(-(frame - 682) / 5) * 0.12 : 1;
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: 300 - 330, top: 520 - 330, width: 660, height: 660, borderRadius: "50%", border: `8px solid ${C.neon}`, opacity: (1 - anel) * 0.9, transform: `scale(${0.3 + anel * 1.2})` }} />
      <div style={{ position: "absolute", left: 300 - 260, top: 520 - 260, width: 520, height: 520, transform: `scale(${pl}) rotate(${(1 - pl) * -18}deg)`, filter: "drop-shadow(0 0 40px rgba(0,232,111,0.5)) drop-shadow(0 30px 40px rgba(0,0,0,0.55))" }}>
        <Img src={staticFile("logo-pbc.png")} style={{ width: "100%", height: "100%" }} />
        <div style={{ position: "absolute", inset: 0, background: `linear-gradient(110deg, transparent ${varre - 12}%, rgba(255,255,255,0.7) ${varre}%, transparent ${varre + 12}%)`, mixBlendMode: "overlay", WebkitMaskImage: `url(${staticFile("logo-pbc.png")})`, WebkitMaskSize: "100% 100%", maskImage: `url(${staticFile("logo-pbc.png")})`, maskSize: "100% 100%" }} />
      </div>
      <Emoji nome="brilho" at={614} x={480} y={300} size={110} wobble={1.6} />
      <div style={{ position: "absolute", left: 690, top: interpolate(pf, [0, 1], [1900, 230]) }}>
        <Celular w={330} ry={-18 + Math.sin(frame / 25) * 3} rx={6} rz={4} brilho={lin(frame, 630, 700, 0, 1)}><Tela src="ui/01-home.png" /></Celular>
      </div>
      <Emoji nome="lupa" at={624} x={650} y={900} size={110} />
      <Emoji nome="balanca" at={630} x={1010} y={980} size={100} />
      <Emoji nome="dinheiro" at={636} x={980} y={250} size={100} />
      <div style={{ position: "absolute", left: 30, right: 30, top: 1050 }}>
        <Palavras size={84} modo="sobe" itens={[{ t: "ANTES", at: 643 }, { t: "DE", at: 650 }, { t: "COMPRAR,", at: 657 }]} />
      </div>
      <div style={{ position: "absolute", left: 30, right: 30, top: 1160, transform: `scale(${pulso})` }}>
        <Palavras size={176} modo="slam" itens={[{ t: "COMPARE!", at: 659, cor: C.lima, glow: true }]} />
      </div>
      <div style={{ position: "absolute", left: 0, right: 0, top: 1370, textAlign: "center", opacity: lin(frame, 608, 620, 0, 1), transform: `translateY(${lin(frame, 608, 620, 20, 0)}px)` }}>
        <span style={{ fontFamily: FONT, fontWeight: 800, fontSize: 46, letterSpacing: "0.22em", color: "#FFFFFF" }}>PREÇO BAIXO CLUB</span>
      </div>
      {frame >= 662 && (
        <div style={{ position: "absolute", left: 540 - 360, top: 1440, width: 720, height: 104, borderRadius: 52, background: `linear-gradient(90deg, ${C.neon}, ${C.lima})`, display: "flex", alignItems: "center", justifyContent: "center", transform: `scale(${pu})`, boxShadow: `0 20px 50px rgba(0,0,0,0.5), 0 0 40px ${C.neon}88` }}>
          <span style={{ fontFamily: FONT, fontWeight: 900, fontSize: 52, color: C.fundo, letterSpacing: "-0.01em" }}>precobaixoclub.com.br</span>
        </div>
      )}
    </AbsoluteFill>
  );
};

// ============================================================================================== MONTAGEM
export const Comercial: React.FC = () => {
  const frame = useCurrentFrame();
  const hits = [0, 62, 140, 187, 210, 510, 554, 600, 682];
  return (
    <AbsoluteFill style={{ background: C.fundo }}>
      <Fonte />
      <Fundo glow={frame >= 210 ? 1.2 : 0.9} grid={frame < 90 || frame >= 600 ? 1 : 0.6} />
      <AbsoluteFill style={{ transform: shake(frame, hits) }}>
        {frame < 100 && <Cena1 />}
        {frame >= 88 && frame < 214 && <Cena2 />}
        {frame >= 205 && frame < 367 && <Cena3 />}
        {frame >= 350 && frame < 514 && <Cena4 />}
        {frame >= 506 && frame < 607 && <Cena5 />}
        {frame >= 598 && <Cena6 />}
      </AbsoluteFill>
      <Clarao at={0} dur={6} max={0.5} />
      <Clarao at={88} dur={8} max={0.35} />
      <Clarao at={187} dur={8} max={0.5} cor="#C9FF7A" />
      <Clarao at={209} dur={12} max={0.9} />
      <Clarao at={362} dur={8} max={0.4} />
      <Clarao at={506} dur={8} max={0.45} />
      <Clarao at={599} dur={12} max={0.85} />
      <Clarao at={682} dur={8} max={0.35} cor="#C9FF7A" />
    </AbsoluteFill>
  );
};
