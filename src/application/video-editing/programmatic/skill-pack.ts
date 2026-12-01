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
export const SKILL_CATALOG: readonly Entry[] = [
  { id: "motion-art-direction", why: "linguagem de movimento coerente: o que animar, o que deixar parado, assinatura de movimento", weight: 10, when: () => true },
  { id: "shot-composition", why: "grade, ponto focal, espaço negativo, camadas e escala no vertical", weight: 9, when: () => true },
  { id: "animation-principles", why: "tempo, antecipação, overshoot, follow-through e pose final firme", weight: 8, when: () => true },
  { id: "ad-creative-video", why: "anatomia do anúncio (gancho → benefício → prova → chamada) e taxonomia de ganchos", weight: 8, when: () => true },
  { id: "product-demo-video", why: "demonstração de software: cursor, toque, zoom até a região, transições entre telas", weight: 9, when: (c) => screens(c) || has(c, /software|saas|app|sistema|plataforma|demonstra/) },
  { id: "photo-slideshow", why: "fotos de produto SEM cara de slideshow: câmera, profundidade, cortes com motivo", weight: 8, when: (c) => products(c) && !screens(c) },
  { id: "promo-video", why: "anúncio de produto/oferta: estrutura e ritmo comercial", weight: 6, when: (c) => products(c) || has(c, /oferta|promo|pre[çc]o|loja|e-?commerce|cole[çc][ãa]o/) },
  { id: "kinetic-typography", why: "tipografia cinética: granularidade, técnicas de revelação, tempos", weight: 7, when: (c) => !c.narration || has(c, /tipogr|frase|texto|quiz|pergunta/) },
  { id: "short-form-video", why: "Reels/TikTok: retenção nos 3 s, ritmo de cortes, legibilidade no celular", weight: 6, when: (c) => c.seconds <= 35 },
  { id: "launch-video", why: "estrutura de lançamento/novidade", weight: 5, when: (c) => has(c, /lan[çc]amento|novidade|nova cole|chegou|launch/) },
  { id: "logo-animation", why: "assinatura: logo com respeito à marca, encaixe e tempo", weight: 4, when: (c) => c.hasLogo },
  { id: "color-motion", why: "cor e luz em movimento (moda, premium, elegância)", weight: 4, when: (c) => has(c, /moda|vestu|fashion|streetwear|premium|eleg/) },
];
export const SKILL_LIMIT = 5;
export const SKILL_CHARS = 3200;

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
  "vorix-ecommerce": `PRODUTO/E-COMMERCE (cartão Vorix): o produto é o herói e precisa ser DESEJADO e RECONHECIDO. Ordem que vende: 1) gancho com o produto em movimento (detalhe que intriga: textura, estampa, caimento) já nos 0–1,5 s; 2) peça inteira com câmera (DetailZoom/CameraMove: do todo ao detalhe ou do detalhe ao todo); 3) diferencial PROVADO pela foto (close da estampa, acabamento) — nunca inventado; 4) variações/escolha (Compare) quando fizer parte da ideia; 5) chamada com destino ("na loja", "no site") + logo. Use a ESTAMPA RECORTADA (PrintReveal) para momentos de assinatura do desenho; use o CLOSE (material detail) para textura. Uma variação de cor por estampa, salvo se a ideia for sobre as cores. Código de produto, SKU e número de modelo nunca na tela.`,
  "vorix-sincronia-musical": `SINCRONIA COM TRILHA E LOCUÇÃO (cartão Vorix): cortes e entradas fortes caem na fala (a palavra-chave entra quando é dita); entre frases, use a respiração para um movimento de câmera ou revelação; impacto visual (crash zoom, FlashCut, revelação) no início da frase do benefício; o fecho (logo + chamada) entra junto da última frase e pousa. A trilha é mixada depois: escolha a faixa pelo clima e pela energia do roteiro (não pelo título) e evite mais de 1 efeito de impacto a cada 2 s.`,
  "vorix-receitas": `RECEITAS DE PLANO (Shotcraft) → componentes do kit: crash-zoom-punch = CameraMove com zoom 1→1.8 em 0,4–0,6 s + Shot exit "zoom-through"; depth-layer-moves = duas CameraMove sobrepostas em velocidades diferentes (fundo desfocado, frente nítida); text-as-mask = TextWindow; spotlight-hero-card = Spot + CameraMove push-in; lead-word-zoom-assemble = Title mode "lead-zoom"; marker-underline = Title mode "highlight"; blur-slide/type-entrance = Title "blur"/"mask"/"stagger"; cursor-flyover = CameraMove por chaves + CursorTap; scan/annotate = FocusRing em sequência; logo-shrink-lockup = LogoLockup; transições = Shot enter/exit ("push-up", "push-left", "mask-up", "mask-left", "zoom-through", "slide-over", "flash"), sobreposição 6–10 quadros, nunca dissolve longo.`,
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
  const cards: (keyof typeof VORIX_CARDS)[] = ["vorix-receitas", "vorix-sincronia-musical", ...(products(c) ? ["vorix-ecommerce" as const] : [])];
  for (const id of cards) { parts.push(`### ${id}\n${VORIX_CARDS[id]}`); selected.push({ id, why: "cartão Vorix", chars: VORIX_CARDS[id].length, source: "Vorix" }); }
  return { selected, missing, text: `COMPETÊNCIAS SELECIONADAS PARA ESTE VÍDEO (técnicas a EXECUTAR com as receitas do kit — declare em "skillsApplied" quais usou e onde):\n${parts.join("\n\n")}` };
}
