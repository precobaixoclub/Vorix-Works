/**
 * SKILLS NO FLUXO PROGRAMÁTICO (puro — copiado ao piloto em lib/). As Skills curadas (assets/video-skills: iArt MIT,
 * receitas Shotcraft Apache) voltam a chegar à IA, mas SELECIONADAS pelo contexto e EXTRAÍDAS: só as seções que
 * ensinam a executar (técnica, tempos, curvas, composição) — sem instalação, exportação, CLI ou verificação de
 * terceiros — com orçamento de tamanho. Antes a IA lia as pastas inteiras (≈432 mil tokens por vídeo); aqui o pacote
 * vai no prefixo das chamadas (reaproveitado pelo cache) e fica registrado: selecionadas, entregues e declaradas.
 */

export type SkillContext = { segment?: string; materialKinds: readonly string[]; approach?: string; idea?: string; narration: boolean; seconds: number; hasLogo: boolean };
type Entry = { id: string; why: string; weight: number; when: (c: SkillContext) => boolean };

const has = (c: SkillContext, re: RegExp) => re.test(`${c.segment ?? ""} ${c.approach ?? ""} ${c.idea ?? ""}`.toLowerCase());
const screens = (c: SkillContext) => c.materialKinds.some((k) => /screen|ui_element|screenshot/.test(k));
const products = (c: SkillContext) => c.materialKinds.some((k) => /photo|product|print/.test(k));

/** Catálogo (licenças em assets/video-skills/NOTICE.md). Sem regra por empresa: decide o contexto da ideia. */
// Seleção por RELEVÂNCIA (12/12/2026): produto físico não cai mais automaticamente no photo-slideshow (a CMKV recebeu
// "Ken Burns e troca de fotos" e saiu assim); as competências de anúncio entram quando servem ao conceito. Mais
// competências com menos texto cada (orçamento total próximo do anterior, no prefixo com cache).
export const SKILL_CATALOG: readonly Entry[] = [
  { id: "motion-art-direction", why: "linguagem de movimento coerente: o que animar, o que deixar parado, assinatura de movimento", weight: 10, when: () => true },
  { id: "shot-composition", why: "grade, ponto focal, espaço negativo, camadas e escala no vertical", weight: 9, when: () => true },
  { id: "product-demo-video", why: "demonstração de site/app: cursor, toque, zoom até a região, transições entre telas, gravação em aparelho", weight: 9, when: (c) => screens(c) || has(c, /software|saas|app|sistema|plataforma|demonstra|site|loja virtual|navega/) },
  { id: "ad-creative-video", why: "anatomia do anúncio (gancho → benefício → prova → chamada) e taxonomia de ganchos", weight: 8, when: () => true },
  { id: "promo-video", why: "anúncio de produto/oferta: estrutura e ritmo comercial", weight: 8, when: (c) => products(c) || has(c, /oferta|promo|pre[çc]o|loja|e-?commerce|cole[çc][ãa]o/) },
  { id: "animation-principles", why: "tempo, antecipação, overshoot, follow-through e pose final firme", weight: 7, when: () => true },
  { id: "kinetic-typography", why: "tipografia cinética: granularidade, técnicas de revelação, tempos", weight: 6, when: () => true },
  { id: "short-form-video", why: "Reels/TikTok: retenção nos 3 s, ritmo, legibilidade no celular", weight: 6, when: (c) => c.seconds <= 35 },
  { id: "launch-video", why: "estrutura de lançamento/novidade", weight: 6, when: (c) => has(c, /lan[çc]amento|novidade|nova cole|chegou|launch|estreia/) },
  { id: "color-motion", why: "cor e luz em movimento (moda, variedade de cores, premium)", weight: 5, when: (c) => products(c) || has(c, /moda|vestu|fashion|streetwear|premium|eleg|cores?/) },
  { id: "logo-animation", why: "assinatura: logo com respeito à marca, encaixe e tempo", weight: 4, when: (c) => c.hasLogo },
  { id: "photo-slideshow", why: "quando o filme é feito só de fotos: câmera, profundidade e cortes com motivo (sem cara de slideshow)", weight: 3, when: (c) => products(c) && !screens(c) && !c.materialKinds.some((k) => /recording|video/.test(k)) },
];
export const SKILL_LIMIT = 8;
export const SKILL_CHARS = 2400;

export function selectSkills(c: SkillContext): { id: string; why: string }[] {
  return SKILL_CATALOG.filter((s) => s.when(c)).sort((a, b) => b.weight - a.weight).slice(0, SKILL_LIMIT).map(({ id, why }) => ({ id, why }));
}

const DROP = /deliver|verify|verifica|reference files|refer[eê]ncias|when to use|quando usar|batch|csv|multi-aspect|export|install|setup|checklist de entrega|render the|cli|npx|output checklist/i;
/**
 * Extrai de um SKILL.md as seções de EXECUÇÃO (descarta frontmatter, instalação, exportação, CLI e verificação de
 * terceiros; blocos de shell saem; código de exemplo fica curto) e corta no orçamento por seção inteira.
 */
export function extractSkill(markdown: string, maxChars = SKILL_CHARS): string {
  const body = markdown.replace(/^---[\s\S]*?---\s*/, "");
  const sections = body.split(/\n(?=#{1,3} )/);
  const kept: string[] = [];
  let total = 0;
  for (const sec of sections) {
    const head = sec.split("\n", 1)[0] ?? "";
    if (/^#{1,3} /.test(head) && DROP.test(head)) continue;
    const clean = sec
      .replace(/```(?:bash|sh|shell|console|powershell)[\s\S]*?```/g, "")
      .replace(/```[a-z]*\n([\s\S]*?)```/g, (_m, code: string) => `\`\`\`\n${code.split("\n").slice(0, 14).join("\n")}\n\`\`\``)
      .replace(/\n{3,}/g, "\n\n").trim();
    if (!clean) continue;
    if (total + clean.length > maxChars) { if (!kept.length) kept.push(clean.slice(0, maxChars)); break; }
    kept.push(clean); total += clean.length;
  }
  return kept.join("\n\n");
}

/** Competências que não existiam como Skill instalada: escritas pela Vorix (declaradas como tal no registro). */
export const VORIX_CARDS = {
  "vorix-ecommerce": `PRODUTO/E-COMMERCE (cartão Vorix): o produto é o herói e precisa ser DESEJADO e RECONHECIDO. Repertório que costuma vender (adapte ao conceito — não é roteiro fixo): 1) gancho com o produto em movimento (detalhe que intriga: textura, estampa, caimento) já nos 0–1,5 s; 2) peça inteira com câmera (DetailZoom/CameraMove: do todo ao detalhe ou do detalhe ao todo); 3) diferencial PROVADO pela foto (close da estampa, acabamento) — nunca inventado; 4) variações/escolha (Compare) quando fizer parte da ideia; 5) a loja real navegada (busca, página do produto, cor/tamanho) quando houver gravação do site; 6) chamada com destino ("na loja", "no site") + logo. Quando listados, a ESTAMPA RECORTADA (PrintReveal) e o CLOSE (detail) servem a momentos de assinatura e textura; famílias moda/camadas do kit ajudam em editorial de moda. Cores, estampas e modelos diferentes do catálogo entram quando servirem ao conceito. Código de produto, SKU e número de modelo nunca na tela.`,
  "vorix-sincronia-musical": `SINCRONIA COM TRILHA E LOCUÇÃO (cartão Vorix): cortes e entradas fortes caem na fala (a palavra-chave entra quando é dita); entre frases, use a respiração para um movimento de câmera ou revelação; impacto visual (crash zoom, FlashCut, revelação) no início da frase do benefício; o fecho (logo + chamada) entra junto da última frase e pousa. A trilha é mixada depois: escolha a faixa pelo clima e pela energia do roteiro (não pelo título) e evite mais de 1 efeito de impacto a cada 2 s.`,
  "vorix-receitas": `RECEITAS DE PLANO (Shotcraft) → componentes do kit: crash-zoom-punch = CameraMove com zoom 1→1.8 em 0,4–0,6 s + Shot exit "zoom-through"; depth-layer-moves = duas CameraMove sobrepostas em velocidades diferentes (fundo desfocado, frente nítida); text-as-mask = TextWindow; spotlight-hero-card = Spot + CameraMove push-in; lead-word-zoom-assemble = Title mode "lead-zoom"; marker-underline = Title mode "highlight"; blur-slide/type-entrance = Title "blur"/"mask"/"stagger"; cursor-flyover = CameraMove por chaves + CursorTap; scan/annotate = FocusRing em sequência; logo-shrink-lockup = LogoLockup; transições = Shot enter/exit ("push-up", "push-left", "mask-up", "mask-left", "zoom-through", "slide-over", "flash"), sobreposição 6–10 quadros, nunca dissolve longo.`,
  /**
   * APRENDIZADO EXPERIMENTAL POSITIVO (02/12/2026): técnicas do comercial "O mesmo produto. Por que pagar mais?" (Preço Baixo
   * Club, 24 s), feito integralmente pelo Claude com código próprio. Não houve aprovação formal: é repertório, não modelo.
   */
  "vorix-tecnicas-comercial": `TÉCNICAS QUE JÁ FUNCIONARAM NUM COMERCIAL DA VORIX (aprendizado experimental, NÃO é modelo: adapte à marca, ao segmento e ao conceito; use só o que servir a este filme). 1) Emojis contextualizados e animados: um emoji 3D por ideia-chave (dinheiro voando no gasto, lupa na busca, balança na comparação, olhos na surpresa), entrando com mola/escala e leve rotação, com sombra — reforça a FALA do momento, nunca enfeite. 2) Tipografia cinética: palavra-chave entra quando é dita (máscara, escala, peso), número/preço com contagem ou batida; no máximo 2 linhas por tela. 3) Profundidade: camadas em velocidades diferentes (fundo desfocado, objeto, texto à frente), sombras suaves, brilho e grão discretos. 4) Elementos 3D/objetos: aparelho recortado (celular/produto) com inclinação, perspectiva e reflexo, girando levemente — a interface REAL dentro dele. 5) Animações próprias em React quando o kit não tiver (cartões que voam, setas que desenham, barras que crescem) — código seu, não só receitas. 6) Interface real em movimento: capturas do produto rolando/ampliando no ponto citado pela fala (câmera ao botão, ao preço, ao resultado), com destaque do elemento. 7) Sincronia musical: cortes nas batidas da trilha (≈120 BPM = 0,5 s), entradas fortes no tempo 1. 8) Efeitos sonoros: whoosh na passagem, pop no emoji/selo, click no toque, impact na revelação do preço e da marca, riser antes da grande revelação — poucos e precisos. 9) Direção vocal: frases curtas, uma ideia por frase, a frase da revelação mais lenta; nome da marca no fim com pausa antes. 10) Transições motivadas: o movimento de saída prepara a entrada (zoom que atravessa, empurrão na direção do olhar), sem dissolve longo e sem tela vazia. 11) Composição comercial: gancho com dor reconhecível nos 0–2 s, prova com dado real, benefício concreto, chamada clara. 12) Encerramento impactante: logo grande com entrada marcada, chamada curta e o benefício em uma linha, pousando por 1,5–2 s.`,
} as const;

export type SkillPack = { selected: { id: string; why: string; chars: number; source: "iArt/Shotcraft" | "Vorix" }[]; text: string; missing: string[] };
/** Monta o pacote: Skills selecionadas (extraídas dos arquivos fornecidos) + cartões Vorix do contexto. */
export function buildSkillPack(c: SkillContext, files: Readonly<Record<string, string | undefined>>): SkillPack {
  const selected: SkillPack["selected"] = [], parts: string[] = [], missing: string[] = [];
  for (const s of selectSkills(c)) {
    const md = files[s.id];
    if (!md) { missing.push(s.id); continue; }
    const text = extractSkill(md);
    parts.push(`### SKILL ${s.id} — ${s.why}\n${text}`);
    selected.push({ ...s, chars: text.length, source: "iArt/Shotcraft" });
  }
  const cards: (keyof typeof VORIX_CARDS)[] = ["vorix-receitas", "vorix-sincronia-musical", "vorix-tecnicas-comercial", ...(products(c) ? ["vorix-ecommerce" as const] : [])];
  for (const id of cards) { parts.push(`### ${id}\n${VORIX_CARDS[id]}`); selected.push({ id, why: "cartão Vorix", chars: VORIX_CARDS[id].length, source: "Vorix" }); }
  return { selected, missing, text: `COMPETÊNCIAS SELECIONADAS PARA ESTE VÍDEO (repertório: aplique o que servir ao filme, com as receitas do kit ou com código próprio — declare em "skillsApplied" o que usou e onde; não há mínimo):\n${parts.join("\n\n")}` };
}
