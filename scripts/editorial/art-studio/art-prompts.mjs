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

// ======================================================================================= prova ampliada (5 estratégias)
/** Critérios da revisão profissional (pedido do cliente, 04/12/2026 §6). */
export const PRO_CRITERIA = [
  ["impacto", "impacto visual e capacidade de parar o scroll"],
  ["estetica", "qualidade estética e aparência profissional (nível de grande agência)"],
  ["originalidade", "originalidade (nada de template, banco de imagens ou slide)"],
  ["mensagem", "clareza da mensagem comercial"],
  ["hierarquia", "hierarquia visual e equilíbrio da composição"],
  ["legibilidade", "legibilidade no celular, tipografia e contraste"],
  ["marca", "fidelidade à identidade e à linguagem própria da marca"],
  ["fidelidade", "fidelidade aos produtos e às interfaces reais (nada inventado, nada distorcido)"],
  ["logo", "logotipo oficial correto, legível e bem posicionado"],
  ["textos", "integridade de todos os textos (exatos, sem erro, sem texto inventado)"],
  ["comercial", "potencial comercial e capacidade de despertar interesse"],
  ["natural", "ausência de aparência amadora ou excessivamente artificial"],
  ["formato", "adequação ao formato 4:5 do feed e à rede social"],
];

const screensText = (brief) => brief.screens.map((s, i) => `TELA ${i + 1}: ${JSON.stringify({ headline: s.headline, ...(s.body ? { body: s.body } : {}), ...(s.cta ? { cta: s.cta } : {}) })}`).join("\n");

/** Designer de SÉRIE (Claude ou GPT, mesma liberdade): dirige e compõe a peça inteira em código, renderiza, olha, corrige. */
export function seriesDesignPrompt({ brand, language, brief, plan, fixes, round, agent }) {
  const look = agent === "gpt" ? "Abra /out/prancha.jpg e as telas /out/arte-<n>.png com a ferramenta view_image" : "Abra /out/prancha.jpg e as telas /out/arte-<n>.png com Read";
  return list([
    `Você é DIRETOR DE ARTE e DESIGNER SÊNIOR de uma grande agência. Crie a peça de feed de ${brand} (${brief.screens.length > 1 ? `carrossel de ${brief.screens.length} telas` : "arte única"}, 1080×1350 cada) em código React/CSS (Remotion, Chromium), como um designer no computador: dirija, componha, renderize, OLHE o resultado e corrija até estar no nível de campanha de grande agência.`,
    `LINGUAGEM DA MARCA: ${language}`,
    `IDENTIDADE: cores ${JSON.stringify(brief.palette)}${brief.notes ? `; diretrizes: ${brief.notes.replace(/\s+/g, " ").slice(0, 900)}` : ""}`,
    `PAUTA: ${JSON.stringify(brief.idea)}`,
    `TEXTO DE CADA TELA (EXATO — pode quebrar linha e escolher caixa; não troque palavras, não acrescente número, preço, prazo, promessa ou rótulo que não esteja aqui):\n${screensText(brief)}`,
    plan ? `PLANO DO DIRETOR CRIATIVO (siga a ideia; melhore a execução quando vir algo melhor ao olhar o render): ${JSON.stringify(plan)}` : `DIREÇÃO: é sua. Antes de escrever o código, decida o conceito da série, a linguagem visual, a composição de cada tela, a tipografia e o uso das cores — algo que só esta marca e esta pauta teriam. Sem template, sem slide, sem a mesma estrutura repetida com texto trocado; a série deve ter unidade e ritmo.`,
    `ONDE ESTÁ TUDO: escreva /kit/src/art/Art.tsx (pode criar /kit/src/art/*.tsx). Cada QUADRO é uma TELA: a tela atual é useCurrentFrame() (0 = capa). Textos, cores, logo e materiais em /kit/src/brief.ts (BRIEF.screens[i]). Arquivos em /kit/public (staticFile("nome")). Fontes por nome: Inter, Archivo (wdth 62–125%), Bricolage Grotesque, Space Grotesk, Manrope, Sora, DM Sans, Fraunces, Playfair Display, Barlow Condensed (700), DM Serif Display (400).`,
    `MATERIAIS REAIS: ${JSON.stringify(brief.materials)}. LOGO OFICIAL: ${JSON.stringify(brief.logos)} (versão que contrasta com o fundo; nunca recolorir, distorcer ou cortar). Fotos de produto e telas reais nunca são redesenhadas nem inventadas; podem ser recortadas, ampliadas com nitidez, emolduradas (aparelho/janela em CSS) e postas em perspectiva suave.`,
    `RECURSOS: tipografia expressiva, escala, grid quebrado, profundidade (sombras, luz, desfoque), máscaras, recortes, gradientes, formas, blend modes, transform 3D. Marque com data-protect="product" | "face" | "screen" | "logo" cada produto, rosto relevante, tela real e o logo.`,
    `RENDERIZAR: node /kit/render-art.mjs → /out/arte-<n>.png, /out/prancha.jpg (série inteira) e /out/checks.json; a última linha mostra "problems" medidos (margem 40px, texto cortado, corpo mínimo 26px, sobreposição, texto sobre área protegida, logo, texto obrigatório por tela, imagem ampliada). ${look} a cada rodada.`,
    `AVALIE como diretor de arte: impacto, estética, originalidade, clareza da mensagem, hierarquia, legibilidade no celular, tipografia e contraste, fidelidade à marca e aos produtos/interfaces, logo, integridade dos textos, potencial comercial, nada amador ou artificial, adequação ao 4:5.`,
    fixes?.length ? `CORREÇÃO OBRIGATÓRIA desta rodada ${round} (revisão independente): ${fixes.join(" | ")} — corrija sem desmontar o que está bom.` : "",
    `ECONOMIA: leia só o necessário, escreva os arquivos inteiros de uma vez por rodada, não renderize sem ter mudado algo. Normalmente 2–3 rodadas; nunca passe de 4. Termine com o render final sem "problems".`,
    `No fim devolva: summary (2 frases), decisions (decisões criativas), fixes (o que viu no render e corrigiu), renders (quantas vezes renderizou), done (true se o último render saiu sem problems).`,
  ]);
}

/** Motor A — o GPT dirige e GERA a peça publicitária completa (fotografia, luz, composição, elementos gráficos e o texto). */
export function gptDirectPrompt({ brand, language, brief, refs, fixes }) {
  return list([
    `Você é o DIRETOR DE ARTE de uma grande agência e vai produzir, com a ferramenta nativa de geração de imagem, ${brief.screens.length > 1 ? `as ${brief.screens.length} telas de um carrossel` : "uma arte"} de feed para ${brand}: peças publicitárias COMPLETAS (fotografia ou 3D, cenário, luz, profundidade, elementos gráficos, composição e a TIPOGRAFIA com o texto abaixo) — nível de campanha premiada, não banco de imagens nem template.`,
    `LINGUAGEM DA MARCA: ${language}`,
    `IDENTIDADE: cores ${JSON.stringify(brief.palette)}${brief.notes ? `; diretrizes: ${brief.notes.replace(/\s+/g, " ").slice(0, 900)}` : ""}`,
    `PAUTA: ${JSON.stringify(brief.idea)}`,
    `TEXTO DE CADA TELA — escreva EXATAMENTE estas palavras na imagem, com ortografia e acentos corretos, tipografia profissional e legível no celular; nenhuma outra palavra, número, preço ou marca:\n${screensText(brief)}`,
    refs.length ? `REFERÊNCIAS REAIS ANEXAS (na ordem): ${refs.map((r, i) => `Imagem ${i + 1} = ${r.label}`).join(" | ")}. Produto real: reproduza a peça, a cor e a estampa com fidelidade (nunca invente outra). Tela real de sistema: se aparecer, deve ser fiel à captura (pode estar num aparelho/janela em perspectiva); nunca invente interface, botão, preço ou dado.` : "",
    `FORMATO: retrato 4:5 (será enquadrado em 1080×1350; mantenha textos e elementos importantes dentro dos 88% centrais). LOGO: NÃO desenhe logotipo; deixe o canto superior esquerdo (cerca de 24% da largura × 11% da altura) limpo e calmo — o logo oficial é aplicado depois.`,
    brief.screens.length > 1 ? `SÉRIE: as telas precisam ter unidade (mesma linguagem, luz, paleta e tipografia) e ritmo — não a mesma imagem com texto trocado.` : "",
    fixes?.length ? `CORREÇÃO OBRIGATÓRIA (revisão independente da versão anterior, anexada por último): ${fixes.join(" | ")}` : "",
    `Gere UMA imagem por tela, na ordem (tela 1 = capa). Não leia arquivos nem habilidades antes. Responda JSON: images = lista de { screen, path } com o caminho absoluto de cada imagem gerada; decisions = suas decisões criativas.`,
  ]);
}

export const gptDirectSchema = {
  type: "object", additionalProperties: false, required: ["images", "decisions"],
  properties: { images: { type: "array", items: { type: "object", additionalProperties: false, required: ["screen", "path"], properties: { screen: { type: "integer" }, path: { type: "string" } } } }, decisions: { type: "array", items: { type: "string" } } },
};

/** Revisão profissional da peça RENDERIZADA (imagens finais anexas, na ordem das telas). */
export function seriesReviewPrompt({ brand, language, brief, checks }) {
  return list([
    `Você é DIRETOR DE ARTE de uma grande agência e aprova peças antes de irem ao cliente. As imagens anexas são as TELAS FINAIS de ${brand} (na ordem: tela 1 = capa), 1080×1350, vistas como no celular. Seja exigente: aprove só o que você assinaria. Não flexibilize para evitar reprovação.`,
    `LINGUAGEM DA MARCA: ${language}`,
    `TEXTO QUE DEVE APARECER EXATO EM CADA TELA:\n${screensText(brief)}`,
    checks ? `MEDIÇÕES AUTOMÁTICAS: ${JSON.stringify(checks).slice(0, 2500)}` : "",
    `Para CADA tela: transcreva o texto que você lê na imagem (text_read), diga se está exatamente igual ao pedido (text_exact) e dê nota de 1 a 10 em: ${PRO_CRITERIA.map(([k, d]) => `${k} = ${d}`).join("; ")}.`,
    `Depois: series (unidade e ritmo da série, 1–10; arte única = nota da própria arte), verdict "approve" só se TODAS as notas de TODAS as telas forem ≥ 7, todos os textos exatos e nada bloquear (informação inventada, produto ou interface distorcidos, logo errado). must_fix = correções concretas e acionáveis (tela, onde, o quê, como), no máximo 8; vazio se aprovar.`,
  ]);
}

export const seriesReviewSchema = {
  type: "object", additionalProperties: false, required: ["screens", "series", "verdict", "strengths", "must_fix"],
  properties: {
    screens: { type: "array", items: { type: "object", additionalProperties: false, required: ["screen", "text_read", "text_exact", "scores", "issues"],
      properties: { screen: { type: "integer" }, text_read: { type: "string" }, text_exact: { type: "boolean" }, issues: { type: "array", items: { type: "string" } },
        scores: { type: "object", additionalProperties: false, required: PRO_CRITERIA.map(([k]) => k), properties: Object.fromEntries(PRO_CRITERIA.map(([k]) => [k, { type: "integer", minimum: 1, maximum: 10 }])) } } } },
    series: { type: "integer", minimum: 1, maximum: 10 }, verdict: { type: "string", enum: ["approve", "reject"] },
    strengths: { type: "array", items: { type: "string" } }, must_fix: { type: "array", maxItems: 8, items: { type: "string" } },
  },
};
