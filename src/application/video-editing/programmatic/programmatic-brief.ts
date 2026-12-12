/**
 * FLUXO PROGRAMÁTICO — a IA orquestradora ESCREVE a composição Remotion com as RECEITAS VERTICAIS do kit
 * (Onda + Shotcraft calibrados) e as COMPETÊNCIAS selecionadas (Skills extraídas), a partir de um BRIEFING COMPLETO
 * (ideia, objetivo, público, conceito do Diretor Criativo, perfil da marca, materiais preparados, memória, áudio).
 *   1) DIREÇÃO AUDIOVISUAL plano a plano (o que acontece DURANTE cada plano) + composição já ANIMADA
 *   2) PRÉVIA ANIMADA (quadros ao longo do tempo com os tempos reais da fala) → CRÍTICA AUDIOVISUAL + correção
 *   3) render final → revisão MEDIDA (ritmo, layout, texto visível) → até 2 correções dirigidas (a melhor fica)
 * Os tempos vêm de ../lib/vorix/timing (escrito pelo sistema): re-cronometrar não custa IA.
 */

export type Fraction = { x: number; y: number; w: number; h: number };
export type ProgrammaticMaterial = { file: string; kind: "image" | "screen_recording" | "logo" | "product_cutout" | "ui_element" | "photo" | "print_cutout" | "detail"; width: number; height: number; label: string; evidence?: string; print?: Fraction; of?: string };
export type BrandProfile = { positioning?: string; audience?: string; differentiators?: string[]; notes?: string; style?: string[]; typography?: string; preferred?: string[]; forbidden?: string[]; intensity?: string; imageStyles?: string[]; logoBackground?: string };
export type CreativeConcept = { name: string; language?: string; idea: string; hook?: string; story?: string; reveal?: string; closing?: string; visualDevice?: string; rationale?: string };
export type MusicTrack = { id: string; title: string; mood: string; bpm?: number; seconds?: number };
export type ProgrammaticBrief = {
  brand: { name: string; tone: string; palette: Record<string, string>; site?: string; profile?: BrandProfile; design?: { font: string; ink: string; paper: string; accent: string } };
  idea: { title: string; message: string; cta: string; audience?: string; approach?: string; objective?: string; narrative?: string; category?: string };
  /** Conceito escolhido pelo Diretor Criativo (executar, não reinventar). */
  concept?: CreativeConcept;
  /** O ESTÚDIO do Claude lapida a composição olhando os renders: a direção entrega a base (sem polimento fino). */
  studio?: boolean;
  /** Fatos PARA O CONSUMIDOR (já sem códigos internos). */
  facts: string[];
  /** Informação INTERNA (códigos de produto, identificadores): nunca na tela nem na fala. */
  internal?: { codes: string[]; notes?: string[] };
  materials: ProgrammaticMaterial[];
  seconds: number;
  narration: boolean;
  segment?: string;
  /** Lições da marca (reprovações recorrentes) — curtas. */
  lessons?: string[];
  /** Guia de linguagem MEDIDO nos materiais (material-assessment.ts → languageGuide). */
  materialGuide?: string;
  references?: string[];
  /** Referências VISUAIS anexas às chamadas criativas (imagens e quadros de vídeos em ordem temporal): rótulo de cada arquivo. */
  referenceFrames?: string[];
  /** Emojis 3D do kit (public/emoji/<nome>.png, Noto, Apache-2.0) disponíveis para a composição. */
  emojis?: string[];
  /** Música: `choose` = a IA escolhe da biblioteca (ou pede composição); `fixed` = escolha do cliente no Bolsão. */
  music?: { mode: "choose" | "fixed" | "none"; catalog?: MusicTrack[]; fixed?: string };
  /** Competências selecionadas (texto já extraído) e o registro do que foi entregue. */
  skills?: { text: string; selected: { id: string; why: string; chars: number; source: string }[] };
  /** Informação ausente no cadastro (registrada; usar alternativa coerente, nunca inventar). */
  missing?: string[];
  /** A prancha do catálogo de receitas vai anexa nas chamadas criativas. */
  catalogSheet?: boolean;
  /** Roteiro FIXO (provas comparativas, pauta com texto aprovado): a fala de cada plano não muda. */
  script?: { voice: string; headline?: string }[];
  /** Referências profissionais (Motion.md do OpenMotion) escolhidas pelo Diretor Criativo: estrutura a ADAPTAR. */
  motionReferences?: { id: string; title: string; text: string }[];
  /** TRECHO de um anúncio (provas comparativas): sem fecho — chamada e marca no fim não são exigidas. */
  excerpt?: boolean;
};

/** Tipos de efeito que o worker tem na biblioteca própria (mixSfx). */
export const SFX_KINDS = ["impact", "impact_soft", "whoosh", "whoosh_soft", "pop", "click", "soft_click", "tick", "reveal", "shimmer", "riser"] as const;
export type SfxCue = { scene: number; offset: number; kind: (typeof SFX_KINDS)[number]; gainDb: number };

export const PROGRAMMATIC_BUDGET = { creativeCalls: 2, compileFixes: 1, corrections: 2, inputTokens: 320_000 } as const;

const FORBIDDEN_PT: Record<string, string> = { NO_GRADIENTS: "sem degradês chamativos", NO_EMOJI: "sem emoji", NO_THICK_BORDERS: "sem bordas grossas", NO_STRONG_SHADOWS: "sem sombras fortes", NO_ROUNDED_CARDS: "sem cartões arredondados", NO_ALL_CAPS: "sem frases inteiras em caixa alta" };
const PREFERRED_PT: Record<string, string> = { HAIRLINE_DIVIDERS: "filetes finos", GENEROUS_WHITESPACE: "respiro generoso", DEPTH_LAYERS: "camadas de profundidade", SOFT_GLOW: "brilho suave" };
const tr = (xs: readonly string[] | undefined, map: Record<string, string>) => (xs ?? []).map((x) => map[x] ?? x.toLowerCase().replace(/_/g, " "));

/** Guia das RECEITAS do kit (o que importar, para que serve cada uma, propriedades) — vai com a prancha do catálogo. */
export const RECIPES_GUIDE = `KIT — RECEITAS VERTICAIS DA VORIX (ferramentas à disposição, NÃO obrigação: use quando servirem ao filme; escreva seu próprio React/TSX quando o anúncio pedir algo que elas não fazem — animações, cenas e elementos próprios são bem-vindos; não há quantidade mínima de componentes). A prancha "CATÁLOGO" anexa mostra cada uma em 3 momentos.
Imports permitidos: "react", "remotion", "../lib/vorix/recipes", "../lib/vorix/timing", "../lib/vorix/materials" e, se precisar de algo cru, "../lib/onda/registry/components/<nome>/<Nome>", "../lib/shotcraft/Look" (springAt, stagger, glow, Sheen, Dust, GridFloor, TextReveal, LOOKS), "../lib/shotcraft/Polish" (EASE, ramp, Grain, Vignette, SpeedBlur, softShadow), "../lib/shotcraft/Motion" (E, seg, lerp). NÃO use PageCam/PageCam2D (são horizontais): use CameraMove.
TEMPO (direção manda, a fala se encaixa): declare em direction.shots[i].seconds a duração que o plano PRECISA (suspense, câmera, revelação, leitura, batida) — o sistema posiciona a locução dentro dos planos, com pausas, e grava SCENE_TIMES. import { SCENE_TIMES, DURATION_SECONDS } from "../lib/vorix/timing"; export const DURATION_IN_FRAMES = Math.round(DURATION_SECONDS * 30); plano i = <Shot start={SCENE_TIMES[i].start} end={SCENE_TIMES[i].end} enter=… exit=…>. Nunca escreva tempos absolutos de plano à mão (o sistema reescreve SCENE_TIMES com a fala real). Dentro do plano, at/dur são SEGUNDOS desde o início do plano; useShot() dá { t, dur }; useProgress(at, dur, EASE.out) dá 0→1.
RECEITAS (import { … } from "../lib/vorix/recipes"):
- Shot {start,end,enter,exit,overlap=8,bg}: plano com transição POR MOVIMENTO: "push-up" | "push-left" | "mask-up" | "mask-left" | "zoom-through" | "slide-over" | "flash" | "cut". A entrada cobre a saída do anterior (sobreposição curta).
- CameraMove {src, keys:[{t,x,y,zoom,rot?}], area?, radius?}: câmera sobre foto/captura real (x,y = ponto da IMAGEM 0–1 no centro; zoom 1 = cobre a área). Push-in, travelling, do detalhe ao todo, paralaxe (2 câmeras).
- DetailZoom {src, at, dur, fill, area?}: foto inteira → câmera vai até a ESTAMPA (caixa medida no preparo).
- PrintReveal {src (material print_cutout), at, dur, width, top, direction, glow}: estampa recortada desenhada por máscara, com brilho suave.
- Compare {a:{src,label}, b:{src,label}, at, top, height, focus:0|1, focusAt, zoomTo:"print"}: A/B que entra em sequência; foco amplia um lado e pode aproximar a estampa.
- Title {text, mode:"stagger"|"mask"|"blur"|"highlight"|"lead-zoom", at, size, color, accent, top, left, width, align, weight, upper, font}: tipografia cinética (Onda), já na área segura.
- TextWindow {text, src, at, size, top}: o material aparece DENTRO das letras (abertura de marca/promessa).
- NumberRoll {value, at, size, color, top, left}: número real rolando (só números dos FATOS).
- Spot {x,y,at,radius}: holofote (Onda) no detalhe citado. FocusRing {box:{x,y,w,h} px, at}: anel que se desenha. CursorTap {from?, to:{x,y}, at, travel}: cursor + toque (software).
- LogoLockup {logo (material logo), cta, at, top, logoWidth, plate, ctaColor}: logo oficial sem alteração + filete + chamada; plate=true põe placa clara quando o logo só funciona em fundo claro.
- Backdrop {color, glow, glowAt, grain}: fundo da marca com luz suave, grão e vinheta. FlashCut (corte com flash). Constantes: EASE, SAFE (área segura em px), COLORS {ink,paper,accent}, FONT, material(file) (tamanho e caixa da estampa).
- CLOSE/recorte: o close (material detail) e o recorte (print_cutout) têm resolução limitada — use-os em painel ou até ~70% da largura; para ir ao detalhe em tela cheia, use DetailZoom sobre a FOTO inteira. Painéis com foto vertical: aponte a câmera para a estampa (material(src).print), nunca para o centro da foto.
FAMÍLIAS E EXTRAS (import de "../lib/vorix/families/moda" | "../lib/vorix/families/camadas" | "../lib/vorix/families/campanha" | "../lib/vorix/device"; leia o arquivo para as propriedades): moda = Stage, PhotoBokeh, LightSweep, EditorialType, ModaHero, ModaDetalhe, ModaComparar, ModaEstampa, ModaColecao, ModaFechamento (editorial de moda com foto inteira); camadas = PecaCamadas, ArteVirandoPeca, ArtesEmRitmo, DrawOn (arte/estampa ganhando a peça em camadas); campanha = CampImpacto, CampRevelacao, CampRitmo, CampManifesto, CampAssinatura (cenas de campanha na batida, com useBeats/beatPulse); device = DeviceScreen (tela ou gravação real dentro de aparelho com perspectiva). Repertório, não molde: combine, adapte ou escreva o seu.
Materiais SÓ por nome de arquivo (src="M1.png" etc.); <Img src={staticFile(...)}/> se precisar cru. Não use <Audio> (trilha e voz são mixadas depois). Sem console, document, window, fetch.`;

/**
 * Regras de qualidade (princípios GERAIS para qualquer cliente — nada específico de uma marca). Vêm das avaliações
 * humanas das provas e do que o sistema MEDE nos quadros reais (ritmo, fecho, progressão, área segura, texto visível).
 */
export const QUALITY_RULES = `QUALIDADE (anúncio pago profissional, vertical 1080×1920):
- É UM VÍDEO, NÃO SLIDES: cada plano tem um motivo e um desenvolvimento (entra, desenvolve, pousa); a passagem entre planos tem continuidade. Execução pobre ou repetitiva (a mesma foto com título trocando por corte seco) reprova; simplicidade INTENCIONAL do conceito é válida — não há quantidade mínima de efeitos, transições ou 3D.
- GANCHO (0–1,5 s): o resultado concreto para o público, já com o material real em cena e movimento; nunca abrir com logo ou frase genérica.
- Quadro ocupado com intenção: elemento dominante ocupa 50–80% da tela; varie escala e enquadramento entre planos (geral → detalhe → geral).
- PRODUTO: o detalhe real (estampa, textura, acabamento) costuma vender — câmera do todo ao detalhe e de volta quando servir; cores, estampas e modelos diferentes do catálogo quando o conceito pedir; nunca redesenhar o produto.
- SOFTWARE: o sistema FUNCIONANDO — elementos reais isolados em alta resolução (≥ 60% da largura), câmera até a área da ação, cursor/toque e destaque; máximo 1 cartão só de texto (fora o fecho).
- DADOS/PROVA: o número é protagonista, cresce até o valor real; o cartão nunca fica pequeno.
- CONTINUIDADE: o próximo elemento entra antes do anterior sair (6–10 quadros), por movimento; nunca dissolver tela inteira por mais de 6 quadros nem deixar quadro vazio/escuro entre planos.
- RITMO (medido): pausa de leitura ≈0,8 s + 1 s a cada 3 palavras visíveis; mais de 5 s sem informação nova reprova; informação entra QUANDO é dita.
- FECHO: logo oficial + chamada entram junto da última frase; o vídeo termina ≤ 2 s depois da última palavra.
- ÁREA SEGURA (medida): nenhum texto nos 10% de cima, nos 18% de baixo, a menos de 5% das laterais nem na coluna de botões à direita (45–85% da altura). Fonte mínima 36 px; títulos ≥ 90 px.
- TEXTO VISÍVEL (medido nos quadros): nenhuma palavra cortada por máscara/borda parada na tela, nenhuma palavra incompleta, nenhum código interno/SKU/número de modelo/identificador; títulos ≤ 6 palavras; CTA com verbo + destino.
- Fidelidade: materiais reais sem distorção, sem redesenhar produto; NUNCA inventar preço, desconto, dado, funcionalidade ou característica.`;

function header(b: ProgrammaticBrief) {
  const p = b.brand.profile ?? {};
  const c = b.concept;
  return [
    `Você é a equipe criativa sênior de uma agência — diretor(a) de criação, diretor(a) de arte, motion designer, redator(a) publicitário(a) e editor(a) — e entrega o anúncio como código Remotion (React/TSX). Vertical 1080×1920, 30 fps, ≈${b.seconds} s, para ${b.brand.name}${b.segment ? ` (${b.segment})` : ""}. Responda só o JSON do schema. Não execute comandos.`,
    `IDEIA: ${b.idea.title}. MENSAGEM: ${b.idea.message}. CHAMADA: ${b.idea.cta}.${b.idea.objective ? ` OBJETIVO COMERCIAL: ${b.idea.objective}.` : ""}${b.idea.audience ? ` PÚBLICO: ${b.idea.audience}.` : ""}${b.idea.approach ? ` ABORDAGEM PEDIDA: ${b.idea.approach}.` : ""}${b.idea.narrative ? ` ESTRUTURA SUGERIDA: ${b.idea.narrative}.` : ""}`,
    c ? `CONCEITO ESCOLHIDO PELO DIRETOR CRIATIVO (execute-o — não troque por outro): "${c.name}"${c.language ? ` (${c.language})` : ""} — ${c.idea}${c.hook ? ` | gancho: ${c.hook}` : ""}${c.story ? ` | história: ${c.story}` : ""}${c.reveal ? ` | revelação: ${c.reveal}` : ""}${c.closing ? ` | fecho: ${c.closing}` : ""}${c.visualDevice ? ` | recurso visual: ${c.visualDevice}` : ""}.` : "",
    `MARCA ${b.brand.name}: tom ${b.brand.tone || "não informado (use o estilo e as notas abaixo)"}${p.positioning ? `; posicionamento: ${p.positioning}` : ""}${p.audience ? `; público da marca: ${p.audience}` : ""}${p.differentiators?.length ? `; diferenciais REAIS (cadastrados): ${p.differentiators.join(" | ")}` : ""}${p.style?.length ? `; estilo: ${p.style.join(", ").toLowerCase()}` : ""}${p.typography ? `; tipografia: ${p.typography}` : ""}${p.intensity ? `; intensidade comercial: ${p.intensity.toLowerCase()}` : ""}${p.imageStyles?.length ? `; imagem: ${p.imageStyles.join(", ").toLowerCase().replace(/_/g, " ")}` : ""}.`,
    p.notes ? `DIRETRIZES DA MARCA: ${p.notes.replace(/\s+/g, " ").slice(0, 900)}` : "",
    p.preferred?.length || p.forbidden?.length ? `PADRÕES: prefira ${tr(p.preferred, PREFERRED_PT).join(", ") || "—"}; evite ${tr(p.forbidden, FORBIDDEN_PT).join(", ") || "—"}.` : "",
    `PALETA: ${Object.entries(b.brand.palette).map(([k, v]) => `${k} ${v}`).join(", ")}.${b.brand.design ? ` Design: fonte "${b.brand.design.font}" (FONT do kit), tinta ${b.brand.design.ink}, papel ${b.brand.design.paper}, destaque ${b.brand.design.accent} (COLORS do kit).` : ""}${b.brand.site ? ` Site: ${b.brand.site}.` : ""}${p.logoBackground ? ` LOGO: ${p.logoBackground}.` : ""}`,
    `FATOS PARA O CONSUMIDOR (só estes): ${b.facts.join(" | ")}`,
    b.internal?.codes.length ? `INTERNO (nunca na tela nem na fala): códigos ${b.internal.codes.join(", ")}${b.internal.notes?.length ? `; ${b.internal.notes.join("; ")}` : ""}.` : "",
    `MATERIAIS REAIS PREPARADOS (public/, miniaturas anexas): ${b.materials.map((m) => `${m.file} [${m.kind} ${m.width}×${m.height}${m.print ? ", estampa medida" : ""}] ${m.label}${m.evidence ? ` — prova: ${m.evidence}` : ""}`).join(" | ")}`,
    b.materialGuide ? `LINGUAGEM COMPATÍVEL COM OS MATERIAIS (medida nos pixels, não suposição):
${b.materialGuide}` : "",
    b.references?.length ? `REFERÊNCIAS DA MARCA (inspiram, não copie): ${b.references.join(" | ")}` : "",
    b.referenceFrames?.length ? `REFERÊNCIAS VISUAIS ANEXAS (arquivos cujo nome contém "ref-"; ABRA e OLHE cada uma antes de criar): ${b.referenceFrames.join(" | ")}. Nos vídeos, a prancha mostra quadros em ordem temporal (esquerda→direita, cima→baixo): leia composição, progressão, movimento, transições, tipografia e ritmo. Inspire-se na LINGUAGEM; não copie textos, logos nem layouts.` : "",
    b.emojis?.length ? `EMOJIS 3D DO KIT (opcionais; use só quando reforçarem a fala ou a emoção do plano, animados com mola/escala/rotação e sombra — nunca decoração solta): <Img src={staticFile("emoji/NOME.png")} /> com NOME em: ${b.emojis.join(", ")}.` : "",
    b.lessons?.length ? `A MARCA JÁ REPROVOU (recorrente): ${b.lessons.join(" | ")}` : "",
    b.script?.length ? `ROTEIRO FIXO (use EXATAMENTE estas falas, uma por plano, nesta ordem): ${b.script.map((x, i) => `plano ${i + 1}: "${x.voice}"${x.headline ? ` (título sugerido: ${x.headline})` : ""}`).join(" | ")}` : "",
    b.motionReferences?.length ? `REFERÊNCIAS PROFISSIONAIS ESCOLHIDAS (decupagens de vídeos reais — ADAPTE a estrutura, o ritmo, a linguagem de câmera e de tipografia à marca e aos materiais; não copie textos, marcas nem imagens):\n${b.motionReferences.map((r) => `### ${r.title}\n${r.text}`).join("\n\n")}` : "",
    b.missing?.length ? `AUSENTE NO CADASTRO (use alternativa coerente, nunca invente): ${b.missing.join("; ")}.` : "",
    `ÁUDIO: ${b.narration ? `COM narração (voz local): locução por plano, frases naturais (total ≈ ${Math.round(b.seconds * 2.3)} palavras).` : "SEM narração: o texto da tela carrega a mensagem; dê tempo de leitura."}${b.music?.mode === "choose" ? ` MÚSICA: escolha em "music" a faixa da biblioteca que combina com o objetivo, o segmento, o ritmo e a marca (ou "compor" com o clima): ${(b.music.catalog ?? []).map((t) => `${t.id} — ${t.title} (${t.mood}${t.bpm ? `, ${t.bpm} bpm` : ""})`).join("; ")}.` : b.music?.mode === "fixed" ? ` MÚSICA definida pelo cliente: ${b.music.fixed} (em "music" repita a escolha).` : ` SEM música (em "music" use "nenhuma").`} EFEITOS SONOROS (em "sfx", decisão SUA): até 10 efeitos sincronizados com o que acontece na tela — impact (revelação, preço, marca), whoosh/whoosh_soft (passagem, entrada rápida), pop (emoji, selo, número aparecendo), click/soft_click (toque, botão, cursor), tick (contagem, item de lista), reveal/shimmer (destaque, brilho), riser (tensão antes de um impacto, ~1 s antes). Cada efeito: scene (índice do plano, 0 = primeiro), offset (segundos depois do início do plano), kind, gainDb (−18 discreto … −3 forte; a fala precisa continuar clara). Use [] se o filme não pedir efeitos.`,
    RECIPES_GUIDE,
    b.skills?.text ?? "",
    QUALITY_RULES,
  ].filter(Boolean).join("\n");
}

const DIRECTION_FIELDS = `para CADA plano: intent (intenção comercial), hero (elemento protagonista), start (composição inicial), progression (o que muda até o fim do plano), camera (movimento de câmera), elements (movimento dos elementos), typography (coreografia tipográfica), enter e exit (como entra e sai), continuity (o que liga ao próximo), rhythm (duração e batida), transition (tipo), sound (relação com fala, música e efeitos)`;

/** ETAPA 1 — direção audiovisual plano a plano + composição ANIMADA (não quadros estáticos). */
/**
 * Com o estúdio (04/12/2026, "gastar menos, igual no terminal"): o código era escrito duas vezes — completo e polido na
 * direção e de novo no estúdio. A direção entrega a BASE certa; o polimento é feito uma vez, olhando o render.
 */
export const STUDIO_BASE = `ESTÚDIO A SEGUIR: o Claude vai renderizar, OLHAR e lapidar este código no estúdio. Escreva o Video.tsx ENXUTO e certo na estrutura: os planos, os materiais de cada um, os textos, as entradas/saídas e o movimento principal de cada plano. NÃO gaste código em polimento fino (microanimações, partículas, sombras, ajustes de posição, variações decorativas) — isso é feito no estúdio vendo o quadro. Base curta e correta > base longa.`;
export function directionPrompt(b: ProgrammaticBrief): string {
  return `${header(b)}

ETAPA 1/2 — DIREÇÃO AUDIOVISUAL + ANIMAÇÃO. Planeje como VÍDEO: o que acontece DURANTE cada plano, não como ele aparece num instante. Um plano por frase da locução (copy.scenes), 4 a 7 planos.
Em "direction": o conceito em uma frase e os planos — ${DIRECTION_FIELDS}.
Em "copy": público, dor, benefício provado pelo material, gancho e, por plano, título da tela${b.narration ? " e locução" : ""}.
Em "files": src/video/Video.tsx ANIMADO e completo (exporta DURATION_IN_FRAMES e Video), usando SCENE_TIMES/DURATION_SECONDS do timing. Componha com total liberdade de código (React/TSX + Remotion): receitas, Onda e Shotcraft quando servirem, código próprio quando o filme pedir — o objetivo é o melhor anúncio, não usar bibliotecas. Em "components": o que você usou (receitas, componentes ou "código próprio: …"). Em "sfx": os efeitos sonoros sincronizados. Em "skillsApplied": cada técnica das competências aplicada e em que plano. Em "music": a escolha e o motivo. Em "critique": "". Em "rationale": as decisões de direção em poucas linhas.${b.studio ? `
${STUDIO_BASE}` : ""}`;
}

/** ETAPA 2 — crítica audiovisual da PRÉVIA ANIMADA (quadros ao longo do tempo) + correção. */
export function critiquePrompt(b: ProgrammaticBrief, code: string, preview: { times: string; measured: readonly string[] }): string {
  return `${header(b)}

ETAPA 2/2 — A imagem "PRÉVIA" anexa é o SEU vídeo renderizado com os tempos reais da fala: quadros no início, meio e fim de cada plano e ao redor de cada transição, com o segundo carimbado (${preview.times}). Você vê quadros, não o vídeo contínuo: julgue o MOVIMENTO pela mudança entre quadros vizinhos do mesmo plano e a CONTINUIDADE pelos quadros da transição.
MEDIÇÕES DO SISTEMA NOS QUADROS DA PRÉVIA: ${preview.measured.length ? preview.measured.join(" | ") : "nenhum problema medido"}.
Critique com rigor de diretor(a) de criação: movimento (há câmera/elementos se movendo com propósito em todo plano?), ritmo, continuidade e transições, composição e ocupação do quadro, legibilidade, sobreposições, enquadramento, progressão narrativa, valorização do produto/sistema, aderência ao conceito e à marca, cara de "slides". Em "critique": os problemas por plano, com o tempo. Depois CORRIJA: devolva TODOS os arquivos, "direction" atualizada, "components", "skillsApplied", "music", "sfx" (ressincronizados com o novo corte) e a copy final (mude a copy só se for indispensável — a locução já foi gravada).

CÓDIGO ATUAL:
${code}`;
}

/** CORREÇÃO DIRIGIDA (até 2): problemas medidos no render final e/ou achados da revisão editorial. */
export function correctionPrompt(b: ProgrammaticBrief, code: string, problems: readonly string[], round: number, origin: string): string {
  return `${header(b)}

CORREÇÃO DIRIGIDA ${round}/${PROGRAMMATIC_BUDGET.corrections} (${origin}) — problemas encontrados no vídeo renderizado:
${problems.map((x) => `- ${x}`).join("\n")}
Corrija na etapa responsável (composição, movimento, texto, ritmo) e mantenha o resto: mesma copy e mesmos materiais; os tempos vêm do SCENE_TIMES. Texto cortado/sobreposto/fora da área segura: reposicione ou reduza o texto, nunca a fonte. Tela estática: revele a informação seguinte quando ela é dita (câmera ao ponto citado), sem movimento decorativo. Devolva TODOS os arquivos e os demais campos; em "critique" diga o que mudou.

CÓDIGO ATUAL:
${code}`;
}

/** Compatibilidade (refação de versões e reajuste de tempos): mesmo cabeçalho + o pedido de animação. */
export function animationPrompt(b: ProgrammaticBrief, approvedCode: string, rationale: string, sceneTimes?: { scene: number; start: number; end: number; voice?: string }[]): string {
  const times = sceneTimes?.length
    ? `TEMPOS REAIS DA LOCUÇÃO: ${sceneTimes.map((t) => `plano ${t.scene + 1}: ${t.start.toFixed(2)}–${t.end.toFixed(2)} s${t.voice ? ` "${t.voice}"` : ""}`).join(" | ")} (o sistema os grava em SCENE_TIMES).`
    : `Distribua os planos em ${b.seconds} s pelo peso de leitura.`;
  return `${header(b)}

ANIMAÇÃO: ${times} Video.tsx exporta DURATION_IN_FRAMES e Video, com os tempos de ../lib/vorix/timing (ou, em código antigo, export const SCENE_TIMES). Mantenha a direção de arte.

STORYBOARD APROVADO:
${rationale.slice(0, 3000)}
${approvedCode}`;
}
/** @deprecated nome antigo da etapa 1 (mantido para provas e testes antigos). */
export const storyboardPrompt = directionPrompt;

const str = { type: "string" } as const;
const shotProps = ["intent", "hero", "start", "progression", "camera", "elements", "typography", "enter", "exit", "continuity", "rhythm", "transition", "sound"] as const;
const shotSchema = { type: "object", additionalProperties: false, required: [...shotProps, "seconds"], properties: { ...Object.fromEntries(shotProps.map((k) => [k, str])), seconds: { type: "number" } } } as const;
export const programmaticSchema = {
  type: "object", additionalProperties: false, required: ["files", "rationale", "copy", "direction", "components", "skillsApplied", "music", "critique", "sfx"],
  properties: {
    files: { type: "array", minItems: 1, maxItems: 8, items: { type: "object", additionalProperties: false, required: ["path", "content"], properties: { path: str, content: str } } },
    rationale: str,
    critique: str,
    copy: { type: "object", additionalProperties: false, required: ["audience", "pain", "benefit", "hook", "scenes", "cta"], properties: {
      audience: str, pain: str, benefit: str, hook: str, cta: str,
      scenes: { type: "array", minItems: 1, maxItems: 8, items: { type: "object", additionalProperties: false, required: ["headline", "voice"], properties: { headline: str, voice: str } } },
    } },
    direction: { type: "object", additionalProperties: false, required: ["concept", "shots"], properties: {
      concept: str,
      shots: { type: "array", minItems: 1, maxItems: 8, items: shotSchema },
    } },
    components: { type: "array", items: str },
    skillsApplied: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "where"], properties: { id: str, where: str } } },
    music: { type: "object", additionalProperties: false, required: ["choice", "mood", "reason"], properties: { choice: str, mood: { type: "string", enum: ["elegant", "pop", "cinematic"] }, reason: str } },
    sfx: { type: "array", maxItems: 12, items: { type: "object", additionalProperties: false, required: ["scene", "offset", "kind", "gainDb"], properties: { scene: { type: "integer" }, offset: { type: "number" }, kind: { type: "string", enum: [...SFX_KINDS] }, gainDb: { type: "number" } } } },
  },
} as const;

/**
 * Efeitos da IA → instantes ABSOLUTOS da versão (puro, testado): ancorados no início do plano, então acompanham os tempos
 * finais (correção, timeline dirigida, refação). Descarta o que cai fora do vídeo ou de um plano inexistente; volume entre
 * −24 e −2 dB; no máximo 12 (limite do worker).
 */
export function resolveSfx(cues: readonly SfxCue[] | undefined, sceneTimes: readonly { start: number; end: number }[] | undefined, seconds: number): { at: number; kind: SfxCue["kind"]; gainDb: number }[] {
  if (!cues?.length || !sceneTimes?.length) return [];
  return cues.flatMap((c) => {
    const t = sceneTimes[Math.trunc(c.scene)];
    if (!t || !(SFX_KINDS as readonly string[]).includes(c.kind)) return [];
    const at = +(t.start + Math.max(0, Math.min(c.offset, t.end - t.start))).toFixed(3);
    return at < seconds - 0.05 ? [{ at, kind: c.kind, gainDb: +Math.max(-24, Math.min(-2, Number.isFinite(c.gainDb) ? c.gainDb : -8)).toFixed(1) }] : [];
  }).sort((a, b) => a.at - b.at).slice(0, 12);
}

export type ShotDirection = Record<(typeof shotProps)[number], string> & { seconds?: number };

/**
 * JUIZ VISUAL (antes × depois): uma correção só fica se não PIORAR o vídeo. Avalia as duas pranchas da prévia, nos
 * mesmos tempos, em composição, movimento, criatividade e força comercial — independente dos alertas técnicos.
 */
export const judgeSchema = {
  type: "object", additionalProperties: false, required: ["better", "antes", "depois", "reason"],
  properties: {
    better: { type: "string", enum: ["antes", "depois", "empate"] },
    antes: { type: "object", additionalProperties: false, required: ["composicao", "movimento", "criativa", "comercial"], properties: { composicao: { type: "number" }, movimento: { type: "number" }, criativa: { type: "number" }, comercial: { type: "number" } } },
    depois: { type: "object", additionalProperties: false, required: ["composicao", "movimento", "criativa", "comercial"], properties: { composicao: { type: "number" }, movimento: { type: "number" }, criativa: { type: "number" }, comercial: { type: "number" } } },
    reason: str,
  },
} as const;
/**
 * JULGAMENTO ABSOLUTO DE PUBLICABILIDADE (não é "melhor que a anterior"): 5 camadas sobre os quadros do vídeo FINAL.
 * Técnica, composição e movimento também têm medição; criativa e comercial são julgamento. Defeito MEDIDO grave
 * (obstrução, texto cortado, código interno, logo cortado) reprova mesmo que a nota da IA seja alta.
 */
const layer = { type: "object", additionalProperties: false, required: ["score", "issues"], properties: { score: { type: "number" }, issues: { type: "array", items: { type: "string" } } } } as const;
export const assessSchema = {
  type: "object", additionalProperties: false, required: ["tecnica", "composicao", "movimento", "criativa", "comercial", "publicavel", "reason"],
  properties: { tecnica: layer, composicao: layer, movimento: layer, criativa: layer, comercial: layer, publicavel: { type: "boolean" }, reason: { type: "string" } },
} as const;
export type AssessLayer = { score: number; issues: string[] };
export type AssessOutput = { tecnica: AssessLayer; composicao: AssessLayer; movimento: AssessLayer; criativa: AssessLayer; comercial: AssessLayer; publicavel: boolean; reason: string };
/** Régua: TODAS as camadas ≥ 8 (meta comercial 9). Não se flexibiliza para aprovar. */
export const PUBLISH_BAR = { minLayer: 8, minCommercial: 8 } as const;
export function assessPrompt(b: ProgrammaticBrief, measured: readonly string[], times: string, extra?: { motionTimes?: string; temporal?: readonly string[] }): string {
  return `Você é o diretor(a) de criação que APROVA ou BARRA a veiculação de um anúncio vertical pago de ${b.brand.name} (${b.idea.title}). Imagem 1 = o vídeo FINAL em quadros uniformes ao longo do tempo (${times}).${extra?.motionTimes ? ` Imagem 2 = quadros DENTRO das passagens entre cenas e das entradas (${extra.motionTimes}) — julgue fluidez, aceleração/desaceleração, continuidade (direção, escala, cor, ponto focal), perda de conteúdo e qualidade das transições; um quadro de transição não é estado final.` : ""} Julgue de forma ABSOLUTA (não compare com versões anteriores), como um anúncio de agência premium; avalie o GANCHO (1º segundo) e o ENCERRAMENTO:
- técnica: nitidez, cortes, quadros vazios/escuros, texto cortado, elementos fora do quadro;
- composição: hierarquia, ocupação, enquadramento do produto, equilíbrio, área segura, NADA cobrindo o produto (bloco opaco, logo, retângulo, texto sobre a estampa);
- movimento: câmera e elementos com propósito, continuidade, ritmo (julgue pela mudança entre quadros);
- criativa: conceito claro, surpresa, acabamento, coerência com a marca (${(b.brand.profile?.style ?? []).join(", ").toLowerCase() || b.brand.tone});
- comercial: valoriza o produto, clareza da mensagem, força da chamada, fidelidade aos materiais.
Notas 0–10 por camada, com os problemas concretos (com o segundo). "publicavel" = true só se você veicularia hoje sem ajuste. MEDIÇÕES DO SISTEMA: ${measured.length ? measured.join(" | ") : "nenhum defeito medido"}.${extra?.temporal?.length ? ` MEDIÇÕES TEMPORAIS: ${extra.temporal.join(" | ")}.` : ""} Responda só o JSON.`;
}
/** Veredito final: a IA julga, mas não anula defeito MEDIDO; todas as camadas ≥ 7 e comercial ≥ 8. */
export function publishable(a: AssessOutput | undefined, measuredBlocking: readonly string[]): { publishable: boolean; minLayer: number; reasons: string[] } {
  if (!a) return { publishable: false, minLayer: 0, reasons: ["julgamento absoluto indisponível"] };
  const scores = [a.tecnica.score, a.composicao.score, a.movimento.score, a.criativa.score, a.comercial.score];
  const minLayer = Math.min(...scores);
  const reasons = [...measuredBlocking.map((m) => `medido: ${m}`), ...(minLayer < PUBLISH_BAR.minLayer ? [`camada abaixo de ${PUBLISH_BAR.minLayer}`] : []), ...(a.comercial.score < PUBLISH_BAR.minCommercial ? [`comercial abaixo de ${PUBLISH_BAR.minCommercial}`] : []), ...(!a.publicavel ? [`a direção de criação não veicularia: ${a.reason}`] : [])];
  return { publishable: reasons.length === 0, minLayer, reasons };
}
/**
 * Quadros TEMPORAIS para o julgamento: em cada passagem entre cenas, 0,25 s e 0,08 s antes e depois do corte (o que
 * acontece no MOVIMENTO), e a entrada de cada cena (+0,2 s). Máx. 18.
 */
export function temporalFrames(times: readonly { start: number; end: number }[], seconds: number, fps = 30): number[] {
  const out = new Set<number>();
  const last = Math.round(seconds * fps) - 1;
  for (const [i, t] of times.entries()) {
    if (i > 0) for (const d of [-0.25, -0.08, 0.08, 0.25]) out.add(Math.max(0, Math.min(last, Math.round((t.start + d) * fps))));
    out.add(Math.max(0, Math.min(last, Math.round((t.start + 0.2) * fps))));
  }
  return [...out].sort((a, b) => a - b).slice(0, 18);
}
/** Quadros uniformes do vídeo final para o julgamento absoluto (12). */
export const assessFrames = (seconds: number, fps = 30, n = 12) => Array.from({ length: n }, (_, i) => Math.min(Math.round(seconds * fps) - 1, Math.round(((i + 0.5) / n) * seconds * fps)));

export type JudgeOutput = { better: "antes" | "depois" | "empate"; antes: Record<"composicao" | "movimento" | "criativa" | "comercial", number>; depois: Record<"composicao" | "movimento" | "criativa" | "comercial", number>; reason: string };
export function judgePrompt(b: ProgrammaticBrief, motivo: string): string {
  return `Você é diretor(a) de criação e julga DUAS versões do mesmo anúncio vertical de ${b.brand.name} (${b.idea.title}). Imagem 1 = ANTES; imagem 2 = DEPOIS (${motivo}). Os quadros estão nos MESMOS tempos (segundo carimbado). Notas de 0 a 10 para composição (ocupação, hierarquia, enquadramento do produto), movimento (câmera/elementos com propósito, continuidade), criativa (conceito, surpresa, acabamento de agência) e comercial (valoriza o produto, clareza, chamada). Uma versão que só eliminou um alerta técnico mas ficou mais pobre visualmente é PIOR. Diga qual é melhor (ou empate) e por quê, em uma frase. Responda só o JSON.`;
}
export type ProgrammaticOutput = {
  files: { path: string; content: string }[]; rationale: string; critique?: string;
  copy: { audience: string; pain: string; benefit: string; hook: string; cta: string; scenes: { headline: string; voice: string }[] };
  direction?: { concept: string; shots: ShotDirection[] }; components?: string[]; skillsApplied?: { id: string; where: string }[];
  music?: { choice: string; mood: "elegant" | "pop" | "cinematic"; reason: string };
  /** Efeitos sonoros decididos pela IA, ancorados no PLANO (início do plano + offset): seguem a versão final mesmo se os tempos mudarem. */
  sfx?: SfxCue[];
  /** Modo plano: o plano que gerou ESTA saída (a versão escolhida leva o seu plano; um plano descartado não vaza). */
  familyPlan?: unknown;
};

/** Conhecimento EFETIVAMENTE entregue à IA (registrado no consumo de cada vídeo). */
export function promptKnowledge(b?: ProgrammaticBrief) {
  return {
    skillsInstalled: b?.skills?.selected.length ?? 0,
    skills: (b?.skills?.selected ?? []).map((s) => ({ id: s.id, chars: s.chars, source: s.source })),
    blocks: [
      { id: "receitas", source: "assets/video-kit/src/lib/vorix/recipes.tsx (Onda MIT + Shotcraft Apache-2.0, calibrados no vertical) + prancha do catálogo", chars: RECIPES_GUIDE.length },
      { id: "qualidade", source: "regras gerais da Vorix: avaliações humanas + medições do Quality Gate", chars: QUALITY_RULES.length },
      ...(b?.skills ? [{ id: "competencias", source: "assets/video-skills (extraídas por contexto) + cartões Vorix", chars: b.skills.text.length }] : []),
    ],
    catalogSheet: Boolean(b?.catalogSheet),
  };
}
/** @deprecated forma antiga (sem briefing). */
export const PROMPT_KNOWLEDGE = promptKnowledge();

/** Números da copy conferidos contra os FATOS (medido, sem IA): número fora dos fatos e provável código interno. */
export function copyNumbersCheck(copy: { hook?: string; cta?: string; scenes: readonly { headline: string; voice: string }[] }, facts: readonly string[]): { unknown: string[]; codes: string[] } {
  const norm = (t: string) => t.replace(/\s+/g, "").replace(/,/g, ".").toLowerCase();
  const factText = norm(facts.join(" "));
  const text = [copy.hook ?? "", copy.cta ?? "", ...copy.scenes.flatMap((x) => [x.headline, x.voice])].join(" ");
  // Contagem regressiva ("3, 2, 1") é recurso narrativo, não dado: sai da conferência (só a sequência descendente ≤ 10).
  const countdown = new Set<string>();
  // Qualquer separador curto entre os números ("3, 2, 1", "3 · 2 · 1", "3… 2… 1").
  for (const m of text.matchAll(/\b(10|[1-9])\b(?:[^\p{L}\d]{1,4}(?:10|[1-9])\b){1,9}/gu)) {
    const seq = m[0].match(/\d+/g)!.map(Number);
    if (seq.length >= 2 && seq.every((n, i) => i === 0 || n === seq[i - 1]! - 1)) seq.forEach((n) => countdown.add(String(n)));
  }
  // Numeração dos itens ("1, 2, 3", "1/3 · 2/3 · 3/3") também é recurso narrativo: só a sequência COMPLETA de 1 até N,
  // com N até o número de cenas. Número solto ("3 cores", "2 anos") continua conferido. (02/12/2026: "Três estampas
  // prontas em três batidas" reprovado por numerar as estampas.)
  // Cada número da sequência precisa estar no TÍTULO de uma cena diferente ("1" na 1ª estampa, "2" na 2ª…): "1 desconto
  // e 2 lojas" numa frase não é numeração.
  // "01 · 02 · 03" (com zero à esquerda) é a mesma numeração (03/12/2026: "01" reprovado como número fora dos fatos).
  const headlineHas = copy.scenes.map((scene) => new Set([...scene.headline.matchAll(/\b0?(10|[1-9])\b(?![.,]\d)/g)].map((m) => Number(m[1]))));
  const top = Math.max(0, ...headlineHas.flatMap((set) => [...set]));
  const enumeration = new Set<string>();
  const taken = new Set<number>();
  const assigned = top >= 2 && top <= copy.scenes.length && Array.from({ length: top }, (_, i) => i + 1).every((n) => {
    const scene = headlineHas.findIndex((set, index) => set.has(n) && !taken.has(index));
    if (scene < 0) return false;
    taken.add(scene);
    return true;
  });
  if (assigned) for (let n = 1; n <= top; n += 1) { enumeration.add(String(n)); if (n < 10) enumeration.add(`0${n}`); }
  const nums = [...new Set([...text.matchAll(/\d+(?:[.,]\d+)*%?/g)].map((m) => m[0]))].filter((n) => !countdown.has(n) && !enumeration.has(n));
  const unknown = nums.filter((n) => !factText.includes(norm(n).replace(/%$/, "")));
  const codes = nums.filter((n) => /^\d{5,}$/.test(n));
  return { unknown, codes };
}

/** Consumo separando o que veio do cache do que foi processado de fato. */
export type CallUsage = { stage: string; ms: number; inputTokens: number; cachedInputTokens: number; outputTokens: number };
export function usageSummary(calls: readonly CallUsage[], brief?: ProgrammaticBrief) {
  const input = calls.reduce((a, c) => a + c.inputTokens, 0), cached = calls.reduce((a, c) => a + c.cachedInputTokens, 0), output = calls.reduce((a, c) => a + c.outputTokens, 0);
  const max = PROGRAMMATIC_BUDGET.creativeCalls + PROGRAMMATIC_BUDGET.compileFixes + PROGRAMMATIC_BUDGET.corrections;
  // Orçamento = chamadas avulsas; a sessão do estúdio tem teto próprio (turnos/tempo) e aparece à parte (`studio`).
  const single = calls.filter((c) => !c.stage.startsWith("estudio")), studio = calls.filter((c) => c.stage.startsWith("estudio"));
  const singleInput = single.reduce((a, c) => a + c.inputTokens, 0);
  return { knowledge: promptKnowledge(brief), calls: calls.length, inputTokens: input, cachedInputTokens: cached, processedInputTokens: input - cached, outputTokens: output, aiMs: calls.reduce((a, c) => a + c.ms, 0),
    ...(studio.length ? { studio: { sessions: studio.length, inputTokens: studio.reduce((a, c) => a + c.inputTokens, 0), cachedInputTokens: studio.reduce((a, c) => a + c.cachedInputTokens, 0), outputTokens: studio.reduce((a, c) => a + c.outputTokens, 0), ms: studio.reduce((a, c) => a + c.ms, 0) } } : {}),
    withinBudget: single.length <= max && singleInput <= PROGRAMMATIC_BUDGET.inputTokens };
}

/** Tempos das cenas a partir da locução alinhada (palavras do roteiro com tempo), com folga mínima por cena. */
export function sceneTimesFromSpeech(sceneVoices: readonly string[], words: readonly { word: string; start: number; end: number }[], totalSeconds: number, minScene = 1.2): { scene: number; start: number; end: number; voice: string }[] {
  const counts = sceneVoices.map((v) => v.split(/\s+/).filter(Boolean).length);
  let k = 0;
  const starts = counts.map((c) => { const w = words[k]; k += c; return w ? w.start : NaN; });
  const out: { scene: number; start: number; end: number; voice: string }[] = [];
  for (let i = 0; i < sceneVoices.length; i += 1) {
    const prevEnd = out.at(-1)?.end ?? 0;
    const start = i === 0 ? 0 : Math.max(prevEnd, Number.isFinite(starts[i]!) ? starts[i]! - 0.15 : prevEnd);
    out.push({ scene: i, start, end: start + minScene, voice: sceneVoices[i]! });
    if (i > 0) out[i - 1]!.end = Math.max(out[i - 1]!.start + minScene, start);
  }
  if (out.length) out.at(-1)!.end = Math.max(out.at(-1)!.start + minScene, totalSeconds);
  return out.map((t) => ({ ...t, start: +t.start.toFixed(2), end: +t.end.toFixed(2) }));
}

/** Tempos ESTIMADOS (antes da locução existir): pelo número de palavras de cada fala. */
export function estimatedSceneTimes(sceneVoices: readonly string[], totalSeconds: number): { scene: number; start: number; end: number; voice: string }[] {
  const weights = sceneVoices.map((v) => Math.max(2, v.split(/\s+/).filter(Boolean).length));
  const sum = weights.reduce((a, w) => a + w, 0);
  let t = 0;
  return sceneVoices.map((voice, scene) => { const d = (weights[scene]! / sum) * totalSeconds; const r = { scene, start: +t.toFixed(2), end: +(t + d).toFixed(2), voice }; t += d; return r; });
}

/** Conteúdo do módulo de tempos (`../lib/vorix/timing`) gravado pelo sistema antes de cada render. */
export function timingModule(times: readonly { start: number; end: number }[], seconds: number, beats: readonly number[] = []): string {
  return `// Gerado pelo sistema: tempos dos planos (segundos), alinhados à fala real ou à batida da trilha.\nexport const SCENE_TIMES: readonly { start: number; end: number }[] = ${JSON.stringify(times.map((t) => ({ start: +t.start.toFixed(2), end: +t.end.toFixed(2) })))};\nexport const DURATION_SECONDS = ${+seconds.toFixed(2)};\nexport const BEATS: readonly number[] = ${JSON.stringify(beats.map((b) => +b.toFixed(3)))};\n`;
}

/**
 * Quadros da PRÉVIA ANIMADA: em cada plano, logo DEPOIS das entradas (≈0,5 s), no meio e no fim; e 2 quadros dentro de
 * cada transição (marcados — não são estado final). Máx. 36.
 */
export function previewFrames(times: readonly { start: number; end: number }[], fps = 30): number[] {
  const out = new Set<number>();
  times.forEach((t, i) => {
    const d = t.end - t.start;
    for (const s of [t.start + Math.min(0.55, d * 0.35), t.start + d * 0.62, t.end - Math.min(0.15, d * 0.08)]) out.add(Math.round(s * fps));
    if (i > 0) for (const s of [t.start + 0.08, t.start + 0.22]) out.add(Math.round(s * fps));
  });
  return [...out].sort((a, b) => a - b).slice(0, 36);
}
/** Quadros que caem DENTRO de uma transição (para a crítica não ler movimento de entrada como defeito). */
export function transitionFrames(times: readonly { start: number; end: number }[], frames: readonly number[], fps = 30): number[] {
  return frames.filter((f) => times.some((t, i) => i > 0 && f / fps >= t.start && f / fps < t.start + 0.3));
}

/**
 * TIMELINE DIRIGIDA: a duração vem dos planos (direção) e a fala se encaixa neles, com pausas. Cada fala começa logo
 * depois do início do seu plano; o plano dura o que a direção pediu, nunca menos que a fala + respiro.
 */
export function directedTimeline(lines: readonly { from: number; to: number }[], planned: readonly (number | undefined)[], opts: { lead?: number; minShot?: number; tail?: number; maxTotal?: number; maxSlack?: number } = {}): { shots: { start: number; end: number }[]; placements: { from: number; to: number; at: number }[]; total: number } {
  const lead = opts.lead ?? 0.18, minShot = opts.minShot ?? 1.2, tail = opts.tail ?? 1.6;
  // Sobra MÁXIMA depois da fala num plano que não é o último: silêncio entre frases = sobra + margens do recorte (0,10 s)
  // + entrada do plano seguinte (lead). Com 1,0 s fica em ~1,3 s, dentro do limite do controle (1,4 s entre frases).
  // 02/12: planos de suspense de 4 s sobre frases de 1,5 s deixavam pausas de até 2,6 s e o vídeo era barrado.
  const maxSlack = opts.maxSlack ?? 1.0;
  const shots: { start: number; end: number }[] = [], placements: { from: number; to: number; at: number }[] = [];
  let t = 0;
  lines.forEach((l, i) => {
    const speech = Math.max(0, l.to - l.from);
    const last = i === lines.length - 1;
    const at = t + (i === 0 ? 0.05 : lead);
    const want = last ? planned[i] ?? 0 : Math.min(planned[i] ?? 0, at - t + speech + maxSlack);
    const dur = Math.max(minShot, want, at - t + speech + (last ? tail : 0.35));
    placements.push({ from: l.from, to: l.to, at: +at.toFixed(3) });
    shots.push({ start: +t.toFixed(2), end: +(t + dur).toFixed(2) });
    t += dur;
  });
  let total = t;
  if (opts.maxTotal && total > opts.maxTotal && shots.length) {
    const k = opts.maxTotal / total;
    // Comprime proporcionalmente só o que excede a fala (nunca corta locução).
    let acc = 0;
    shots.forEach((s, i) => { const speechEnd = placements[i]!.at - s.start + (placements[i]!.to - placements[i]!.from) + 0.3; const d = Math.max(speechEnd, (s.end - s.start) * k); placements[i]!.at = +(acc + (placements[i]!.at - s.start)).toFixed(3); s.start = +acc.toFixed(2); s.end = +(acc + d).toFixed(2); acc += d; });
    total = acc;
  }
  return { shots, placements, total: +total.toFixed(2) };
}

/**
 * Fim REAL da fala: última palavra alinhada (o arquivo de voz tem silêncio no fim). Sem palavras, cai na duração do arquivo.
 */
export function lastSpoken(n: { seconds: number; words: readonly { end: number }[] }): number {
  return n.words.length ? Math.max(...n.words.map((w) => w.end)) : n.seconds;
}

/**
 * Grafia para a VOZ (03/12/2026): o texto ia cru para o VoxCPM2/Kokoro e "Preço Baixo Club" saía "clube". É o que
 * foi feito à mão no comercial do terminal ("Clâb" → "clâbi"). Só troca palavras inteiras; o alinhamento continua
 * comparando com o roteiro ESCRITO (o Whisper escreve "clube", "cabum"… — ver PRONUNCIATION_ALIAS).
 */
export const SPEECH_LEXICON: Readonly<Record<string, string>> = { Pix: "píks", PIX: "píks", Vorix: "Vórix", Club: "clâb", app: "ép", site: "sáite", online: "onláine",
  KaBuM: "Cabúm", Kabum: "Cabúm", Shopee: "Xopí", "compare antes": "compare, antes", "Compare antes": "Compare, antes" };
export function speechText(text: string, lexicon: Readonly<Record<string, string>> = {}): string {
  let out = String(text ?? "").replace(/\*/g, "");
  for (const [from, to] of Object.entries({ ...SPEECH_LEXICON, ...lexicon }).sort((a, b) => b[0].length - a[0].length)) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\d])${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\d])`, "gu"), to);
  }
  return out.replace(/\s+/g, " ").trim();
}

const UNITS = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze", "treze", "catorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const TENS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const HUNDREDS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos", "oitocentos", "novecentos"];
/** Número inteiro por extenso (pt-BR, até 999.999.999). */
export function spellNumber(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n < 20) return UNITS[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? ` e ${UNITS[n % 10]}` : "");
  if (n === 100) return "cem";
  if (n < 1000) return HUNDREDS[Math.floor(n / 100)]! + (n % 100 ? ` e ${spellNumber(n % 100)}` : "");
  if (n < 1_000_000) { const k = Math.floor(n / 1000), r = n % 1000; return `${k === 1 ? "mil" : `${spellNumber(k)} mil`}${r ? (r < 100 || r % 100 === 0 ? " e " : " ") + spellNumber(r) : ""}`; }
  const m = Math.floor(n / 1_000_000), r = n % 1_000_000;
  return `${m === 1 ? "um milhão" : `${spellNumber(m)} milhões`}${r ? (r < 100 || (r < 1000 && r % 100 === 0) ? " e " : " ") + spellNumber(r) : ""}`;
}

/**
 * NÚMEROS FALADOS (03/12/2026, vídeo do Preço Baixo reprovado: "todos os preços que ele falou, falou errado"): a voz
 * recebe preço, porcentagem e número por extenso — "R$ 8,90" → "oito reais e noventa centavos". O texto da TELA não muda.
 */
export function spokenNumbers(text: string): string {
  const reais = (int: number, cents: number) => {
    const head = int ? `${spellNumber(int)} ${int === 1 ? "real" : "reais"}` : "";
    const tail = cents ? `${spellNumber(cents)} ${cents === 1 ? "centavo" : "centavos"}` : "";
    return head && tail ? `${head} e ${tail}` : head || tail || "zero reais";
  };
  return String(text ?? "")
    .replace(/R\$\s?(\d{1,3}(?:\.\d{3})*|\d+)(?:,(\d{1,2}))?/g, (_, int: string, cents?: string) => reais(Number(int.replace(/\./g, "")), cents ? Number(cents.padEnd(2, "0")) : 0))
    .replace(/(\d+)(?:,(\d+))?\s?%/g, (_, a: string, b?: string) => `${spellNumber(Number(a))}${b ? ` vírgula ${spellNumber(Number(b))}` : ""} por cento`)
    .replace(/\b(\d{1,3}(?:\.\d{3})+)\b/g, (_, n: string) => spellNumber(Number(n.replace(/\./g, ""))))
    .replace(/\b(\d+),(\d+)\b/g, (_, a: string, b: string) => `${spellNumber(Number(a))} vírgula ${spellNumber(Number(b))}`)
    .replace(/\b\d+\b/g, (n: string) => spellNumber(Number(n)));
}

