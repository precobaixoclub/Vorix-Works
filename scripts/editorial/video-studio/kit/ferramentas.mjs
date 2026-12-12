// Guia das ferramentas do estúdio (vai para /kit/FERRAMENTAS.md de cada vídeo). Em .mjs para o deploy do piloto levar.
export const FERRAMENTAS_MD = `# Ferramentas do estúdio (o que existe e funciona neste contêiner)

Tudo aqui foi testado nesta imagem. Use o que servir à ideia; nada é obrigatório.

## Onde está cada coisa
- **Sua composição:** \`/kit/src/video/Video.tsx\` (+ até 11 arquivos em \`/kit/src/video/parts/*.tsx\`). Exporte \`Video\` e \`DURATION_IN_FRAMES\` (30 fps, 1080×1920).
- **Tempos:** \`/kit/src/lib/vorix/timing.ts\` (\`SCENE_TIMES\`, \`DURATION_SECONDS\`). Na etapa 2 eles chegam alinhados à voz gravada.
- **Acervo (originais em resolução real, fora do render):** \`/kit/acervo/\` + \`inventario-*.jpg\` (miniaturas) + \`inventario.json\` (dimensões). Para usar um arquivo: \`cp /kit/acervo/<arquivo> /kit/public/<nome>\` e depois \`staticFile("<nome>")\`. Só entra no render o que estiver em \`/kit/public\`.
- **Logo oficial:** \`/kit/public/M1.png\` (veja \`BRAND\` em \`/kit/src/lib/vorix/materials.ts\`). **Fontes:** \`/kit/src/lib/vorix/fonts.tsx\` (já carregadas; use o nome da família no CSS).
- **Biblioteca Vorix (opcional):** \`/kit/src/lib/vorix/*.tsx\` tem receitas 2D (câmera sobre foto, títulos, aparelho…). É repertório, não molde.

## Ver o que você fez
- \`node /kit/render.mjs preview 0,30,60,...\` → \`/out/sheet.jpg\`: quadros em alta, para composição e tipografia (até 40).
- \`node /kit/ferramentas/movimento.mjs [0-6 6-12 …]\` → \`/out/movimento/trecho-*.jpg\`: **sequência densa** (6 quadros/s, uma linha por segundo) e \`/out/movimento/relatorio.json\` com **fatos medidos**:
  - mudança visual por segundo;
  - trechos parados;
  - cortes;
  - área lisa (fundo chapado) por segundo;
  - texto na zona da interface, texto cortado, menor fonte e sobreposições.

  Renderiza o vídeo inteiro em 1/3 e reaproveita o resultado enquanto nada mudar. **Limite:** é sequência de imagens; mostra ritmo e evolução, mas não substitui assistir. Os números são fatos, não nota.

## Preparo de materiais (fora da sua sessão, sob pedido — nada é obrigatório)
Pedidos rodam num contêiner próprio (sem rede, com memória dedicada) enquanto você segue trabalhando. Use só se servir à ideia.
- **Recorte** (pessoa/modelo ou peça sem o fundo, MESMOS pixels da foto, original intacto):
  \`node /kit/ferramentas/preparar.mjs recorte /kit/acervo/produtos/<arquivo> <saida>.png [pessoa|peca|peca-inteira]\`
  → \`/kit/public/<saida>.png\` com transparência. \`pessoa\` (recomendado) = modelo + peça com borda precisa; \`peca\`/\`peca-inteira\` = só a roupa (borda menos limpa: confira na prévia). O primeiro recorte de uma foto leva cerca de 1–2 min; recortes já feitos voltam na hora (cache). Rode em segundo plano (\`&\` ou timeout de 600000 ms) e continue; recorte só o que for usar.
- **Gravação do site com ações reais** (abrir página, rolar até um texto, clicar num produto, digitar na busca…):
  \`node /kit/ferramentas/preparar.mjs gravacao /kit/receita.json\` → \`/kit/acervo/site/gravacao-<n>.mp4\` + quadros.
  \`receita.json\` = \`{"passos":[{"action":"wait","ms":1200},{"action":"scrollTo","text":"Camisetas"},{"action":"click","text":"Ver produto"},{"action":"mark","label":"produto"}]}\` — ações: goto (mesmo site), wait, mark, scrollTo, scrollBy (px), click (text ou selector), type (selector + text), press (Enter). Até 16 passos e 2 gravações por vídeo. Nada de finalizar compra, pagar ou enviar formulário.
- **Logo:** \`/kit/public/M1.png\` (oficial) e, quando a logo tem fundo transparente, \`/kit/public/M1-clara.png\` (toda branca, para fundo escuro) e \`/kit/public/M1-escura.png\` (toda escura, para fundo claro) — mesmas formas, só a cor muda. Não ponha a logo sobre placa/recorte de cor só para ela aparecer: escolha a versão que funciona no fundo.

## Som
- **Efeitos sonoros (opcionais):** na etapa 2 você pode pedir efeitos em \`sfx\` (cena = número da cena do storyboard, começando em 1; deslocamento em segundos dentro da cena; tipo; ganho em dB, de -24 a -2): impact, impact_soft, whoosh, whoosh_soft, pop, click, soft_click, tick, reveal, shimmer, riser. O worker mixa depois com a voz e a trilha. Use poucos e com motivo (uma virada, um clique, uma revelação).

## Pacotes liberados (importe pelo nome exato)
\`\`\`tsx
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
\`\`\`
- **Vídeo:** \`<OffthreadVideo src={staticFile("x.mp4")} muted />\` (do \`remotion\`). Serve para a gravação real do site.
- **Máscaras e camadas:** CSS (\`clipPath\`, \`maskImage\`, \`mixBlendMode\`, \`filter\`) e empilhamento de \`AbsoluteFill\`.

## O que o sistema confere no final (não define o seu layout)
- **Fatos:** números e afirmações na tela vêm só dos FATOS do briefing; códigos internos nunca aparecem.
- **Fidelidade:** a peça mostrada é a vendida.
- **Legibilidade:** fonte de pelo menos 36 px, texto inteiro no quadro, sem textos sobrepostos.
- **Zonas da interface do Instagram:** topo 10%, base 18%, laterais 5% e a coluna direita (x > 88%, de 45% a 85% da altura).
- **Fecho:** marca e chamada legíveis.
- **Duração e render:** o render não pode quebrar.
- **Áudio:** sem \`<Audio>\` na composição; voz e trilha são mixadas depois.
- **Proibido no código:** rede, \`console\`, acesso direto ao DOM e importações fora desta lista.
`;
