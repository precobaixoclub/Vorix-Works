/**
 * SELEÇÃO CONTEXTUAL DE SKILLS (conhecimento especializado de terceiros, licenças abertas, em assets/video-skills).
 * Cada geração recebe só as Skills que o contexto pede — por etapa (copy, direção, crítica) — com orçamento de tamanho.
 * O Codex as descobre na pasta do job (.agents/skills) e lê o SKILL.md das que se aplicam; a leitura fica nos logs.
 * Nada aqui é regra por empresa: decide-se pelo segmento, materiais, abordagem, formato e áudio.
 */

export type SkillStage = "copy" | "direction" | "review";
export type SkillEntry = { id: string; stages: SkillStage[]; when: (ctx: SkillContext) => boolean; why: string; weight: number };
export type SkillContext = {
  /** Segmento declarado ou inferido (software, ecommerce, moda, eventos, servicos…). */
  segment?: string;
  materialKinds: string[];
  approach?: string;
  idea?: string;
  narration: boolean;
  targetSeconds: number;
};

const has = (ctx: SkillContext, re: RegExp) => re.test(`${ctx.segment ?? ""} ${ctx.approach ?? ""} ${ctx.idea ?? ""}`.toLowerCase());
const screens = (ctx: SkillContext) => ctx.materialKinds.some((k) => k === "screen_recording" || k === "screenshot");
const products = (ctx: SkillContext) => ctx.materialKinds.includes("product_photo");

export const SKILL_CATALOG: readonly SkillEntry[] = [
  { id: "shot-recipes", stages: ["direction", "review"], when: () => true, why: "receitas de planos com a tradução para a linguagem do motor", weight: 10 },
  { id: "motion-art-direction", stages: ["direction"], when: () => true, why: "linguagem de movimento coerente e o que (não) animar", weight: 9 },
  { id: "shot-composition", stages: ["direction", "review"], when: () => true, why: "grade, ponto focal, espaço negativo, camadas", weight: 8 },
  { id: "product-demo-video", stages: ["direction"], when: (c) => screens(c) || has(c, /software|saas|app|site|plataforma|demonstra/), why: "demonstração de produto digital", weight: 7 },
  { id: "launch-video", stages: ["direction"], when: (c) => has(c, /lan[çc]amento|novidade|launch|apresenta/), why: "estrutura de vídeo de lançamento", weight: 5 },
  { id: "promo-video", stages: ["copy", "direction"], when: (c) => products(c) || has(c, /oferta|promo|pre[çc]o|e-?commerce|loja/), why: "promoção e oferta de produto", weight: 6 },
  { id: "photo-slideshow", stages: ["direction"], when: (c) => products(c) && !screens(c), why: "fotos de produto sem cara de slideshow", weight: 6 },
  { id: "kinetic-typography", stages: ["direction"], when: (c) => !c.narration || has(c, /tipogr|cin[ée]tic|motion design|texto/), why: "tipografia cinética", weight: 6 },
  { id: "short-form-video", stages: ["copy", "direction"], when: (c) => c.targetSeconds <= 35, why: "Reels/TikTok: gancho, retenção, ritmo", weight: 6 },
  { id: "ad-creative-video", stages: ["copy"], when: () => true, why: "ângulos e ganchos de anúncio", weight: 7 },
  { id: "logo-animation", stages: ["direction"], when: () => true, why: "assinatura e animação de marca", weight: 3 },
  { id: "color-motion", stages: ["direction"], when: (c) => has(c, /moda|vestu|fashion|eleg|casamento|premium/), why: "cor e luz em movimento", weight: 3 },
];

/** Limites por etapa (cada Skill custa tokens quando lida). */
export const SKILL_BUDGET: Readonly<Record<SkillStage, number>> = { copy: 2, direction: 5, review: 2 };

export function selectSkills(ctx: SkillContext, stage: SkillStage): { id: string; why: string }[] {
  return SKILL_CATALOG.filter((s) => s.stages.includes(stage) && s.when(ctx))
    .sort((a, b) => b.weight - a.weight)
    .slice(0, SKILL_BUDGET[stage])
    .map((s) => ({ id: s.id, why: s.why }));
}

/** Bloco do prompt que apresenta as Skills desta geração. */
export function skillsPromptBlock(skills: readonly { id: string; why: string }[]): string {
  if (!skills.length) return "";
  return [
    ``,
    `SKILLS DESTA GERAÇÃO (conhecimento especializado em .agents/skills/<nome>/SKILL.md — você PODE e DEVE LER os arquivos das que se aplicam antes de decidir; só leitura, nenhum outro comando):`,
    ...skills.map((s) => `- ${s.id}: ${s.why}`),
    `Aplique o conhecimento traduzindo-o para a linguagem do motor (veja shot-recipes/SKILL.md quando disponível). Registre em skillsApplied quais usou e o que mudou na peça por causa delas.`,
  ].join("\n");
}
