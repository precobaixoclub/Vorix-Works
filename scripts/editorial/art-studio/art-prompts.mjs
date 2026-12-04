/**
 * ESTÚDIO DE ARTE — prompts e schemas (prova de conceito, 04/12/2026). Cada IA no que faz melhor:
 *   Claude = diretor criativo (plano), designer (composição em código, renderiza, olha, corrige) e revisor visual;
 *   GPT Image = gerador de ativos (cena, fundo, foto conceitual) sob encomenda, já para a composição planejada.
 * Aprendizados do motor de vídeo reaproveitados: estúdio isolado que renderiza e OLHA, medições determinísticas no DOM,
 * fatos só da pauta, materiais reais intocados, limite de rodadas, consumo medido.
 */

/** Linguagem visual de cada marca (pedido do cliente, 04/12/2026) — as peças não podem parecer o mesmo template. */
export const BRAND_LANGUAGE = {
  "workspace-cee-prelaunch-mv47cmfh": "CMKV Wears — estética PREMIUM DE MODA: valoriza o tecido, a estampa e a qualidade da peça; posicionamento comercial de FABRICANTE (lotes, revenda, mix para lojas). Referências: editorial de moda, lookbook, campanha de marca de roupa — nunca panfleto de loja.",
  "workspace-mwmu8kgf-uhe66l": "Preço Baixo Club — comunicação COMERCIAL MODERNA: economia, comparação de preços, descoberta de ofertas e incentivo a usar o site. Energia, contraste, clareza de número e de benefício; parece app/produto digital confiável, nunca encarte de supermercado.",
  "workspace-mwmumsxd-fmvh3h": "Rumo ao Altar — estética EMOCIONAL, SOFISTICADA e ELEGANTE do universo dos casamentos: papelaria fina, editorial de noiva, luz suave, delicadeza; o site é a ferramenta do casal, mas a peça vende o sentimento.",
  "workspace-mscc9pi2-jkvwbo": "Vorix Works — estética TECNOLÓGICA, PROFISSIONAL e MODERNA de plataforma SaaS de alto nível: precisão, profundidade, interfaces reais em destaque, sofisticação de produto digital premium.",
};

export const QUALITY_CRITERIA = [
  ["estetica", "qualidade estética e percepção profissional (nível de designer/agência)"],
  ["hierarquia", "hierarquia visual e legibilidade (o que se lê primeiro, segundo, terceiro)"],
  ["posicionamento", "posicionamento dos elementos, alinhamentos, áreas de respiro e equilíbrio"],
  ["sobreposicao", "ausência de sobreposições indevidas (texto sobre rosto/produto/tela, elementos colidindo)"],
  ["tipografia", "contraste e tipografia (escolha, peso, tamanho, entrelinha, caixa)"],
  ["marca", "fidelidade à identidade visual e à linguagem própria da marca"],
  ["ativos", "qualidade dos ativos usados (nitidez, recorte, integração, sem distorção)"],
  ["integridade", "ortografia e integridade das informações (nada inventado, texto exato)"],
  ["mensagem", "clareza da mensagem comercial"],
  ["atencao", "capacidade de parar o scroll nas redes sociais"],
  ["celular", "leitura e impacto em tela de celular"],
  ["natural", "ausência de aparência amadora, de template ou excessivamente artificial"],
];

const list = (items) => items.filter(Boolean).join("\n");

export function planPrompt({ brand, language, idea, screen, materials, palette, notes, lessons, recent }) {
  return list([
    `Você é o DIRETOR CRIATIVO de uma agência premium e vai planejar UMA arte estática de feed (1080×1350, 4:5) para ${brand}. Ninguém desenha antes do seu plano: o designer vai compor em código com os materiais reais, e um gerador de imagem (GPT Image) produz SOB ENCOMENDA só os ativos que você pedir.`,
    `LINGUAGEM DA MARCA: ${language}`,
    `IDENTIDADE CONFIGURADA: cores ${JSON.stringify(palette)}${notes ? `; diretrizes: ${notes.replace(/\s+/g, " ").slice(0, 1200)}` : ""}`,
    `PAUTA: ${JSON.stringify(idea)}`,
    `TEXTO DA ARTE (EXATO — não reescreva, não invente número, preço, prazo ou função): ${JSON.stringify(screen)}`,
    `MATERIAIS REAIS DISPONÍVEIS (imagens anexas na mesma ordem; use pelo nome): ${materials.map((m) => `${m.id} = ${m.label} (${m.kind}, ${m.width}×${m.height})`).join(" | ") || "nenhum além do logo"}`,
    lessons?.length ? `O QUE O CLIENTE JÁ REPROVOU NESTA MARCA (não repita): ${lessons.join(" | ")}` : "",
    recent?.length ? `PEÇAS RECENTES DA MARCA (não repita a mesma estrutura): ${recent.join(" | ")}` : "",
    `DECIDA com autonomia — sem template: o conceito (a ideia que faz a pessoa parar), a estratégia de comunicação, a composição (onde fica cada elemento, em % do quadro), a hierarquia (1º, 2º, 3º), a tipografia (família, peso, caixa, tamanhos aproximados) entre: Inter, Archivo (variável, inclusive larga/condensada), Bricolage Grotesque, Space Grotesk, Manrope, Sora, DM Sans, Fraunces, Playfair Display, Barlow Condensed (bold), DM Serif Display — e o uso das cores.`,
    `MATERIAIS REAIS vêm antes de qualquer imagem gerada: telas reais do sistema, fotos reais de produto e o logo oficial nunca são redesenhados nem inventados. Imagem gerada serve para CENA, FUNDO, CLIMA ou METÁFORA — nunca para mostrar interface, produto da marca, logotipo, preço ou texto.`,
    `ATIVOS A GERAR (0 a 2): para cada um, escreva o pedido COMPLETO para o GPT Image (assunto, ação, enquadramento, lente, luz, materiais, paleta, estilo fotográfico ou 3D) JÁ PENSADO PARA A COMPOSIÇÃO: diga onde o assunto fica e qual área precisa ficar LIMPA e escura/clara para o texto, de modo que nada precise ser sobreposto em região inadequada. Sem letras, números, logotipos, telas ou interfaces na imagem. Se os materiais reais bastam, peça zero.`,
    `Seja específico e ambicioso: pense como uma campanha que ganharia prêmio, mas que vende. Nada de banco de imagens genérico, ícones 3D clichês ou colagem.`,
  ]);
}

export const planSchema = {
  type: "object", additionalProperties: false,
  required: ["concept", "strategy", "composition", "hierarchy", "typography", "colors", "materials", "generated", "stop_scroll", "risks"],
  properties: {
    concept: { type: "string" }, strategy: { type: "string" }, composition: { type: "string" }, hierarchy: { type: "string" },
    typography: { type: "object", additionalProperties: false, required: ["headline", "support", "notes"], properties: { headline: { type: "string" }, support: { type: "string" }, notes: { type: "string" } } },
    colors: { type: "string" },
    materials: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "use"], properties: { id: { type: "string" }, use: { type: "string" } } } },
    generated: { type: "array", maxItems: 2, items: { type: "object", additionalProperties: false, required: ["name", "purpose", "aspect", "prompt"],
      properties: { name: { type: "string" }, purpose: { type: "string" }, aspect: { type: "string", enum: ["portrait", "square", "landscape"] }, prompt: { type: "string" } } } },
    stop_scroll: { type: "string" }, risks: { type: "array", items: { type: "string" } },
  },
};

export function studioPrompt({ brand, language, plan, brief, fixes, round }) {
  return list([
    `Você é o DESIGNER SÊNIOR de uma agência premium. Monte a arte estática de feed (1080×1350) de ${brand} em código React/CSS (Remotion, Chromium): trabalhe como um designer no computador — componha, renderize, OLHE o resultado e corrija até estar com nível de agência.`,
    `LINGUAGEM DA MARCA: ${language}`,
    `PLANO DO DIRETOR CRIATIVO (siga a ideia; melhore a execução quando vir algo melhor ao olhar o render): ${JSON.stringify(plan)}`,
    `ONDE ESTÁ TUDO: escreva /kit/src/art/Art.tsx (só aí — pode criar /kit/src/art/*.tsx). Textos, cores, logo e materiais em /kit/src/brief.ts (BRIEF). Arquivos em /kit/public (use staticFile("nome")). Fontes carregadas por nome: Inter, Archivo (wdth 62–125%), Bricolage Grotesque, Space Grotesk, Manrope, Sora, DM Sans, Fraunces, Playfair Display, Barlow Condensed (700), DM Serif Display (400) — pesos livres nas variáveis.`,
    `MATERIAIS: ${JSON.stringify(brief.materials)}. LOGO OFICIAL: ${JSON.stringify(brief.logos)} (use a versão que contrasta com o fundo; nunca recolorir, distorcer ou cortar).`,
    `TEXTO (EXATO, obrigatório): ${JSON.stringify(brief.text)}. Pode quebrar linhas e escolher caixa alta/baixa; não troque palavras, não acrescente número, preço, prazo ou promessa.`,
    `LIBERDADE: layout próprio (nada de template): tipografia expressiva, escala, contraste, profundidade (sombras, luz, desfoque), máscaras, recortes, formas, gradientes, grids quebrados, blend modes. Telas reais podem ganhar moldura de aparelho/janela desenhada em CSS, perspectiva suave (transform 3D) e recorte do trecho que importa — sem inventar conteúdo.`,
    `MARQUE com data-protect="product" | "face" | "screen" | "logo" o elemento de cada produto, rosto relevante, tela real e o logo — a verificação automática reprova texto em cima deles.`,
    `RENDERIZAR: node /kit/render-art.mjs → /out/art.png, /out/art-preview.jpg (540×675) e /out/checks.json; a última linha mostra "problems" (medidos: margem, texto cortado, corpo mínimo 26px, sobreposição, logo, texto obrigatório, imagem ampliada). Olhe /out/art-preview.jpg com Read a cada rodada e /out/art.png inteiro antes de terminar.`,
    `AVALIE ao olhar: qualidade estética/profissional; hierarquia e legibilidade; posicionamento e respiro; sobreposições indevidas; contraste e tipografia; fidelidade à marca; qualidade dos ativos; ortografia e integridade; clareza da mensagem comercial; poder de parar o scroll; leitura no celular; nada amador, de template ou artificial.`,
    fixes?.length ? `CORREÇÃO OBRIGATÓRIA desta rodada ${round} (revisão anterior): ${fixes.join(" | ")} — corrija estes pontos sem desmontar o que está bom.` : "",
    `ECONOMIA (cada passo reenvia a sessão): leia só o necessário, escreva o arquivo inteiro de uma vez por rodada, não renderize sem ter mudado algo. Normalmente 2 rodadas bastam; nunca passe de 4. Termine com o render final sem "problems".`,
    `No fim devolva: summary (2 frases), decisions (as decisões criativas tomadas), fixes (problemas que você viu no render e corrigiu), renders (quantas vezes renderizou), done (true se o último render saiu sem problems).`,
  ]);
}

export const studioSchema = {
  type: "object", additionalProperties: false, required: ["summary", "decisions", "fixes", "renders", "done"],
  properties: { summary: { type: "string" }, decisions: { type: "array", items: { type: "string" } }, fixes: { type: "array", items: { type: "string" } }, renders: { type: "integer" }, done: { type: "boolean" } },
};

export function reviewPrompt({ brand, language, brief, checks }) {
  return list([
    `Você é o DIRETOR DE ARTE que aprova peças antes de irem para o cliente. A imagem anexa é a arte FINAL de ${brand} para o feed (1080×1350), vista como no celular. Seja exigente como numa agência premium: só aprove o que você assinaria.`,
    `LINGUAGEM DA MARCA: ${language}`,
    `TEXTO QUE DEVE APARECER EXATO: ${JSON.stringify(brief.text)}`,
    `MEDIÇÕES AUTOMÁTICAS do render: ${JSON.stringify(checks)}`,
    `Dê nota de 1 a 10 em cada critério: ${QUALITY_CRITERIA.map(([k, d]) => `${k} = ${d}`).join("; ")}.`,
    `verdict = "approve" só se TODAS as notas forem ≥ 7 e nada bloquear (texto errado, informação inventada, sobreposição em rosto/produto/tela, logo errado). must_fix = correções concretas e acionáveis para o designer (onde, o quê, como), no máximo 6; vazio se aprovar.`,
  ]);
}

export const reviewSchema = {
  type: "object", additionalProperties: false, required: ["scores", "verdict", "strengths", "issues", "must_fix"],
  properties: {
    scores: { type: "object", additionalProperties: false, required: QUALITY_CRITERIA.map(([k]) => k), properties: Object.fromEntries(QUALITY_CRITERIA.map(([k]) => [k, { type: "integer", minimum: 1, maximum: 10 }])) },
    verdict: { type: "string", enum: ["approve", "reject"] }, strengths: { type: "array", items: { type: "string" } },
    issues: { type: "array", items: { type: "string" } }, must_fix: { type: "array", maxItems: 6, items: { type: "string" } },
  },
};

/** Custo pela tabela pública da API (US$ por milhão de tokens; 04/12/2026). A prova roda na assinatura — é estimativa. */
export const PRICE = { "claude-opus-5-5": { input: 4, cacheWrite: 5, cacheRead: 0.2, output: 20 }, "claude-sonnet-5-5": { input: 2, cacheWrite: 2.5, cacheRead: 0.1, output: 10 } };
export function claudeCost(model, u) {
  const p = PRICE[model] ?? PRICE["claude-opus-5-5"];
  return ((u.input ?? 0) * p.input + (u.cacheWrite ?? 0) * p.cacheWrite + (u.cacheRead ?? 0) * p.cacheRead + (u.output ?? 0) * p.output) / 1e6;
}
