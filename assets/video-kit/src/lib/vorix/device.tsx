/**
 * TELA REAL DENTRO DE UM APARELHO EM MOVIMENTO (base para o vídeo, 03/12/2026).
 *
 * Mesmo princípio das imagens (device-screen.ts): a interface NUNCA é desenhada — a gravação/captura REAL do site entra
 * na tela do aparelho só por transformação geométrica (homografia → CSS matrix3d). O quadrilátero pode mudar a cada
 * quadro (aparelho girando, câmera se aproximando): passe `quad` como função do quadro.
 *
 * Uso: <DeviceScreen src="materiais/M3.mp4" video quad={(f) => interpolarQuad(f)} width={1080} height={2340} />
 */
import React from "react";
import { Img, OffthreadVideo, staticFile, useCurrentFrame } from "remotion";

export type Point = { x: number; y: number };
export type Quad = [Point, Point, Point, Point];

function solve(matrix: number[][], vector: number[]): number[] {
  const n = vector.length;
  const a = matrix.map((row, index) => [...row, vector[index]!]);
  for (let column = 0; column < n; column += 1) {
    let pivot = column;
    for (let row = column + 1; row < n; row += 1) if (Math.abs(a[row]![column]!) > Math.abs(a[pivot]![column]!)) pivot = row;
    [a[column], a[pivot]] = [a[pivot]!, a[column]!];
    for (let row = 0; row < n; row += 1) {
      if (row === column) continue;
      const factor = a[row]![column]! / a[column]![column]!;
      for (let k = column; k <= n; k += 1) a[row]![k]! -= factor * a[column]![k]!;
    }
  }
  return a.map((row, index) => row[n]! / row[index]!);
}

/** CSS matrix3d que leva um elemento width×height (origem 0 0) para dentro do quadrilátero. */
export function quadToMatrix3d(quad: Quad, width: number, height: number): string {
  const from: Quad = [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: height }, { x: 0, y: height }];
  const m: number[][] = [], v: number[] = [];
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = from[i]!, { x: u, y: w } = quad[i]!;
    m.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); v.push(u);
    m.push([0, 0, 0, x, y, 1, -w * x, -w * y]); v.push(w);
  }
  const h = [...solve(m, v), 1];
  return `matrix3d(${[h[0], h[3], 0, h[6], h[1], h[4], 0, h[7], 0, 0, 1, 0, h[2], h[5], 0, h[8]].map((n) => Number(n!.toFixed(9))).join(",")})`;
}

/** Gravação (vídeo) ou captura (imagem) REAL encaixada na tela do aparelho, com brilho de vidro discreto. */
export const DeviceScreen: React.FC<{ src: string; video?: boolean; quad: Quad | ((frame: number) => Quad); width: number; height: number; gloss?: number }> = ({ src, video, quad, width, height, gloss = 0.07 }) => {
  const frame = useCurrentFrame();
  const q = typeof quad === "function" ? quad(frame) : quad;
  const style: React.CSSProperties = { position: "absolute", left: 0, top: 0, width, height, transformOrigin: "0 0", transform: quadToMatrix3d(q, width, height) };
  return (
    <div style={style}>
      {video ? <OffthreadVideo src={staticFile(src)} style={{ width, height, objectFit: "cover" }} muted /> : <Img src={staticFile(src)} style={{ width, height, objectFit: "cover" }} />}
      <div style={{ position: "absolute", inset: 0, background: `linear-gradient(135deg, rgba(255,255,255,${gloss}) 0%, rgba(255,255,255,0) 45%)`, pointerEvents: "none" }} />
    </div>
  );
};
