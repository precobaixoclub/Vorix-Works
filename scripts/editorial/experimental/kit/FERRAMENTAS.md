# Ferramentas do estúdio (o que existe e funciona neste contêiner)

Tudo aqui foi renderizado de verdade nesta imagem antes de chegar até você. Use o que servir à ideia; nada é obrigatório.

## Onde está cada coisa
- **Sua composição:** `/kit/src/video/Video.tsx` (+ até 11 arquivos em `/kit/src/video/parts/*.tsx`). Exporte `Video` e `DURATION_IN_FRAMES` (30 fps, 1080×1920).
- **Tempos:** `/kit/src/lib/vorix/timing.ts` (`SCENE_TIMES`, `DURATION_SECONDS`). Na etapa 2 eles chegam alinhados à voz gravada.
- **Acervo (originais em resolução real, fora do render):** `/kit/acervo/` + `inventario-*.jpg` (miniaturas) + `inventario.json` (dimensões). Para usar um arquivo: `cp /kit/acervo/<arquivo> /kit/public/<nome>` e depois `staticFile("<nome>")`. Só entra no render o que estiver em `/kit/public`.
- **Logo oficial:** `/kit/public/M1.png` (veja `BRAND` em `/kit/src/lib/vorix/materials.ts`). **Fontes:** `/kit/src/lib/vorix/fonts.tsx` (já carregadas; use o nome da família no CSS).
- **Biblioteca Vorix (opcional):** `/kit/src/lib/vorix/*.tsx` tem receitas 2D (câmera sobre foto, títulos, aparelho…). É repertório, não molde.

## Ver o que você fez
- `node /kit/render.mjs preview 0,30,60,...` → `/out/sheet.jpg`: quadros em alta, para composição e tipografia (até 40).
- `node /kit/ferramentas/movimento.mjs [0-6 6-12 …]` → `/out/movimento/trecho-*.jpg`: **sequência densa** (6 quadros/s, uma linha por segundo) e `/out/movimento/relatorio.json` com **fatos medidos**:
  - mudança visual por segundo;
  - trechos parados;
  - cortes;
  - área lisa (fundo chapado) por segundo;
  - texto na zona da interface, texto cortado, menor fonte e sobreposições.

  Renderiza o vídeo inteiro em 1/3 e reaproveita o resultado enquanto nada mudar. **Limite:** é sequência de imagens; mostra ritmo e evolução, mas não substitui assistir. Os números são fatos, não nota.

## Recorte local (produto e pessoa)
`recortar <original> /kit/public/<saida>.png [pessoa|peca|peca-inteira]` → PNG com transparência e os MESMOS pixels da foto; o original não muda.
- `pessoa` (recomendado): modelo + peça SEM o fundo, borda precisa (cabelo inclusive). Permite trocar fundo, criar cenário, camadas, 2.5D e plano 3D.
- `peca` / `peca-inteira`: só a roupa. **Borda imperfeita nesta versão**: pode levar pedaço de braço, pescoço ou cabelo. Use só se a prévia mostrar uma borda limpa.

Leva de 4 a 5 minutos por foto (CPU). Rode em segundo plano, com timeout de 600000 ms, e siga trabalhando. Recorte só o que for usar.

## Pacotes liberados (importe pelo nome exato)
```tsx
// Transições entre cenas (a duração total = soma das cenas − transições)
import { TransitionSeries, linearTiming, springTiming } from "@remotion/transitions";
import { slide } from "@remotion/transitions/slide";   // também: fade, wipe, flip, clockWipe, iris, none
<TransitionSeries>
  <TransitionSeries.Sequence durationInFrames={36}><A /></TransitionSeries.Sequence>
  <TransitionSeries.Transition presentation={slide({ direction: "from-right" })} timing={linearTiming({ durationInFrames: 10 })} />
  <TransitionSeries.Sequence durationInFrames={34}><B /></TransitionSeries.Sequence>
</TransitionSeries>

// Motion blur de câmera (custo de render ≈ samples × quadros: use em trechos curtos)
import { CameraMotionBlur } from "@remotion/motion-blur";
<CameraMotionBlur shutterAngle={180} samples={6}>{/* conteúdo em movimento */}</CameraMotionBlur>

// 3D (three.js + react-three-fiber) — textura de foto/recorte num plano, luz, câmera
import { ThreeCanvas } from "@remotion/three";
import { useLoader } from "@react-three/fiber";
import { TextureLoader } from "three";
import { SRGBColorSpace } from "three";
// Cor fiel: textura sRGB + material SEM luz e sem tone mapping (a luz do 3D escurece/lava as cores da peça).
const Peca = () => { const t = useLoader(TextureLoader, staticFile("peca.png")); t.colorSpace = SRGBColorSpace; return (<mesh><planeGeometry args={[2, 2.6]} /><meshBasicMaterial map={t} toneMapped={false} transparent /></mesh>); };
<ThreeCanvas linear width={1080} height={1920} camera={{ fov: 40, position: [0, 0, 6] }}><Peca /></ThreeCanvas>   // proporção do plano = proporção da imagem

// Vetores: trajetórias e formas
import { evolvePath, getLength, interpolatePath } from "@remotion/paths";
import { makeStar, makeCircle, makeRect, makeTriangle } from "@remotion/shapes";   // ou <Star/>, <Circle/>…
// Ruído orgânico (textura, tremor, partículas)
import { noise2D, noise3D } from "@remotion/noise";
// Áudio → movimento (a voz gravada está em /kit/public/audio/locucao.wav na etapa 2)
import { useAudioData, visualizeAudio } from "@remotion/media-utils";
```
- **Vídeo:** `<OffthreadVideo src={staticFile("x.mp4")} muted />` (do `remotion`). Serve para a gravação real do site.
- **Máscaras e camadas:** CSS (`clipPath`, `maskImage`, `mixBlendMode`, `filter`) e empilhamento de `AbsoluteFill`.

## O que o sistema confere no final (não define o seu layout)
- **Fatos:** números e afirmações na tela vêm só dos FATOS do briefing; códigos internos nunca aparecem.
- **Fidelidade:** a peça mostrada é a vendida.
- **Legibilidade:** fonte de pelo menos 36 px, texto inteiro no quadro, sem textos sobrepostos.
- **Zonas da interface do Instagram:** topo 10%, base 18%, laterais 5% e a coluna direita (x > 88%, de 45% a 85% da altura).
- **Fecho:** marca e chamada legíveis.
- **Duração e render:** o render não pode quebrar.
- **Áudio:** sem `<Audio>` na composição; voz e trilha são mixadas depois.
- **Proibido no código:** rede, `console`, acesso direto ao DOM e importações fora desta lista.
