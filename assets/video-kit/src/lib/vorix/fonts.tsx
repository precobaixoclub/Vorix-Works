// Fontes OFL do Vorix (arquivos em public/fonts). Uso: fontFamily "Inter", "Archivo", "Bricolage Grotesque", "Space Grotesk",
// "Manrope", "Sora", "DM Sans", "Fraunces", "Playfair Display" (variáveis: qualquer peso 100–900).
import React, { useEffect, useState } from "react";
import { continueRender, delayRender, staticFile } from "remotion";

export const FONTS: Record<string, string> = {
  Inter: "inter-var.ttf", Archivo: "archivo-var.ttf", "Bricolage Grotesque": "bricolage-var.ttf", "Space Grotesk": "space-grotesk-var.ttf",
  Manrope: "manrope-var.ttf", Sora: "sora-var.ttf", "DM Sans": "dm-sans-var.ttf", Fraunces: "fraunces-var.ttf", "Playfair Display": "playfair-var.ttf",
};

export const FontsLoader: React.FC<{ onReady?: () => void }> = ({ onReady }) => {
  const [handle] = useState(() => delayRender("fontes"));
  useEffect(() => {
    Promise.all(Object.entries(FONTS).map(async ([family, file]) => {
      const face = new FontFace(family, `url(${staticFile(`fonts/${file}`)})`, { weight: "100 900" });
      await face.load();
      (document.fonts as unknown as { add(f: FontFace): void }).add(face);
    })).catch(() => undefined).then(() => { onReady?.(); requestAnimationFrame(() => continueRender(handle)); });
  }, [handle]);
  return null;
};
