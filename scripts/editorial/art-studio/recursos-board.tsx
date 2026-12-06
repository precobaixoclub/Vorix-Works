// PROVA COMPARATIVA (06/12/2026): prancha de EXEMPLOS VISUAIS dos recursos gráficos disponíveis — igual para todos os
// métodos. Textos neutros ("Aa", "Chamada") para não sugerir título, conceito nem layout. Renderizada pelo kit de arte.
import React from "react";
import { AbsoluteFill, Img, staticFile } from "remotion";

const CAP = staticFile("M2.jpg");
const LABEL: React.CSSProperties = { position: "absolute", left: 0, right: 0, bottom: 0, height: 52, background: "#0B0F19", color: "#fff", fontFamily: "Inter", fontSize: 26, fontWeight: 600, display: "flex", alignItems: "center", paddingLeft: 18 };
const Tile: React.FC<{ x: number; y: number; label: string; bg?: string; children: React.ReactNode }> = ({ x, y, label, bg = "#E5E7EB", children }) => (
  <div style={{ position: "absolute", left: x, top: y, width: 488, height: 404, overflow: "hidden", background: bg, borderRadius: 14 }}>
    {children}
    <div style={LABEL}>{label}</div>
  </div>
);

export const Art: React.FC = () => {
  const X = [40, 552], Y = [40, 468, 896];
  return (
    <AbsoluteFill style={{ background: "#ffffff" }}>
      <Tile x={X[0]} y={Y[0]} label="1 · Recorte + lupa no detalhe">
        <Img src={CAP} style={{ position: "absolute", inset: 0, width: "100%", height: 352, objectFit: "cover", objectPosition: "top", filter: "brightness(0.75)" }} />
        <div style={{ position: "absolute", left: 206, top: 236, width: 44, height: 56, borderRadius: 10, border: "2px solid #fff" }} />
        <div style={{ position: "absolute", left: 286, top: 36, width: 190, height: 190, borderRadius: "50%", overflow: "hidden", border: "3px solid #9333EA", boxShadow: "0 10px 30px rgba(0,0,0,.35)" }}>
          <Img src={CAP} style={{ position: "absolute", width: 1300, left: -516, top: -627 }} />
        </div>
        <div style={{ position: "absolute", left: 248, top: 236, width: 60, height: 2, background: "#fff", transform: "rotate(-40deg)", transformOrigin: "left center" }} />
      </Tile>
      <Tile x={X[1]} y={Y[0]} label="2 · Janela em CSS + perspectiva" bg="#1F2937">
        <div style={{ position: "absolute", left: 60, top: 40, width: 380, height: 270, perspective: 900 }}>
          <div style={{ width: "100%", height: "100%", transform: "rotateY(-20deg) rotateX(8deg)", borderRadius: 12, overflow: "hidden", background: "#fff", boxShadow: "0 30px 60px rgba(0,0,0,.5)" }}>
            <div style={{ height: 26, background: "#E5E7EB", display: "flex", gap: 6, alignItems: "center", paddingLeft: 10 }}>{[0, 1, 2].map((i) => <div key={i} style={{ width: 9, height: 9, borderRadius: 9, background: "#9CA3AF" }} />)}</div>
            <Img src={CAP} style={{ width: "100%", height: 244, objectFit: "cover", objectPosition: "top" }} />
          </div>
        </div>
      </Tile>
      <Tile x={X[0]} y={Y[1]} label="3 · Sangria e escala (sai do quadro)">
        <Img src={CAP} style={{ position: "absolute", left: 90, top: 40, width: 900, borderRadius: 10, boxShadow: "0 20px 50px rgba(0,0,0,.25)" }} />
      </Tile>
      <Tile x={X[1]} y={Y[1]} label="4 · Tipografia como imagem" bg="#0B0F19">
        <div style={{ position: "absolute", left: 10, top: -40, fontFamily: "Archivo", fontWeight: 900, fontStretch: "62%", fontSize: 380, lineHeight: 1, letterSpacing: -12, background: "linear-gradient(120deg,#B990FC,#9333EA)", WebkitBackgroundClip: "text", color: "transparent" }}>Aa</div>
      </Tile>
      <Tile x={X[0]} y={Y[2]} label="5 · Camadas, profundidade e brilho" bg="#0B0F19">
        <div style={{ position: "absolute", left: 140, top: 110, width: 260, height: 180, borderRadius: 999, background: "#9333EA", filter: "blur(70px)", opacity: 0.55 }} />
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ position: "absolute", left: 60 + i * 70, top: 40 + i * 50, width: 260, height: 190, borderRadius: 12, overflow: "hidden", border: "1px solid rgba(255,255,255,.25)", boxShadow: "0 18px 40px rgba(0,0,0,.45)" }}>
            <Img src={CAP} style={{ width: 520, marginLeft: -i * 120, marginTop: -i * 60 }} />
          </div>
        ))}
      </Tile>
      <Tile x={X[1]} y={Y[2]} label="6 · Anotação com fio + pílula">
        <Img src={CAP} style={{ position: "absolute", left: 24, top: 24, width: 300, height: 300, objectFit: "cover", objectPosition: "top left", borderRadius: 10 }} />
        <div style={{ position: "absolute", left: 250, top: 120, width: 110, height: 1, background: "#0B0F19" }} />
        <div style={{ position: "absolute", left: 240, top: 114, width: 13, height: 13, borderRadius: 13, background: "#9333EA" }} />
        <div style={{ position: "absolute", left: 364, top: 100, fontFamily: "Inter", fontSize: 26, color: "#0B0F19" }}>detalhe</div>
        <div style={{ position: "absolute", left: 300, top: 260, padding: "12px 22px", borderRadius: 999, background: "#9333EA", color: "#fff", fontFamily: "Inter", fontWeight: 700, fontSize: 26 }}>Chamada</div>
      </Tile>
    </AbsoluteFill>
  );
};
