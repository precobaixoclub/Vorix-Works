/**
 * PROVA COMPARATIVA DOS CINCO CAMINHOS (06/12/2026) — prompts e schemas. ISOLADA do motor de produção.
 * Todos os métodos recebem o MESMO pacote (pauta, identidade, fatos verificados, ativos reais, objetivo comercial, exemplos
 * visuais dos recursos gráficos) e têm AUTONOMIA REAL: decidem conceito, texto, linguagem e composição. Nada é obrigatório
 * (foto, tela, metáfora, 3D…). A avaliação é CEGA (letras), com nota artística e técnica separadas.
 */

export const METHODS = {
  gptimage: "GPT Image produz o anúncio completo; ativos oficiais (logo e, se pedido, a tela real) aplicados com fidelidade depois",
  gptcode: "GPT (gpt-6.2-astra) como designer profissional em código",
  claudecode: "Claude Opus como designer profissional em código",
  hibrido: "Claude como diretor criativo e designer; o GPT Image gera os ativos que ele encomenda",
  atual: "motor atual da Vorix (arte da prova 028e, usada como referência; não gerada de novo)",
};

const list = (items) => items.filter(Boolean).join("\n");

/** Pacote comum em texto (idêntico para todos os métodos). */
export function packageText(pkg) {
  const p = pkg.pauta;
  if (pkg.briefMode === "livre") return freeBriefText(pkg);
  return list([
    `MARCA: ${pkg.brand}. PRODUTO DA PAUTA: ${pkg.product ?? "Vorix Site"}.`,
    `PAUTA ${p.code} — "${p.title}". Objetivo comercial: ${p.objective}. Público: ${p.audience}. Mensagem central: ${p.keyMessage}. Progressão sugerida: ${p.narrative}. Chamada da pauta: "${p.cta}". Abordagem: ${p.approach}.`,
    `Sugestão visual original da pauta (NÃO obrigatória — você pode seguir, transformar ou descartar): ${p.visualDirection}`,
    `FATOS VERIFICADOS (as ÚNICAS afirmações permitidas sobre a empresa e o produto; fonte entre parênteses):\n${pkg.facts.map((f) => `- ${f.fact} (${f.source})`).join("\n")}`,
    `RESSALVAS VERIFICADAS (não prometa o que depende delas): ${pkg.caveats.join(" | ")}`,
    `IDENTIDADE: cores ${JSON.stringify(pkg.identity.colors)}. Tipografia da marca: ${pkg.identity.typography}. Padrões preferidos: ${pkg.identity.preferred}. Evitar: ${pkg.identity.forbidden}. Tom de voz: ${pkg.identity.tone}`,
    `DIRETRIZES DA MARCA: ${pkg.identity.notes}`,
    `LOGO OFICIAL: ${pkg.logos.map((l) => `${l.file} = ${l.desc}`).join(" | ")}. Nunca redesenhe, distorça, recorte ou recolora o logo além da versão negativa fornecida.`,
    `ATIVOS REAIS (telas reais do produto, ambiente de DEMONSTRAÇÃO, sem dados de cliente): ${pkg.materials.map((m) => `${m.id} = ${m.label} (${m.width}×${m.height})`).join(" | ")}. Se mostrar uma tela, ela é a captura real (pode ser recortada, ampliada com nitidez, emoldurada, posta em perspectiva) — nunca uma interface inventada ou redesenhada. Usar tela NÃO é obrigatório.`,
    `RECURSOS GRÁFICOS: a prancha "recursos.jpg" mostra EXEMPLOS de recursos disponíveis (${pkg.resources.join("; ")}). São exemplos de técnica, não layouts: não copie a prancha.`,
    `REFERÊNCIAS DE PUBLICIDADE PROFISSIONAL: ${pkg.references}`,
    pkg.qualityRefs?.length ? `REFERÊNCIAS DE QUALIDADE (peças da própria Vorix, de OUTRA pauta, aprovadas pelo cliente): ${pkg.qualityRefs.map((q) => `${q.file} = ${q.label}`).join(" | ")}. Elas mostram o NÍVEL esperado — ideia com gancho humano, fotografia com presença, texto integrado à imagem, hierarquia limpa, acabamento de agência. NÃO são molde: não repita conceito, assunto, composição, paleta de cena, título nem estrutura; esta pauta pede uma ideia própria.` : "",
    pkg.used.length ? `JÁ USADO NESTA PAUTA EM PROVAS ANTERIORES (não repita título, conceito nem composição): ${pkg.used.map((u) => `"${u.headline}" — ${u.concept}${u.composition ? ` (${u.composition})` : ""}`).join(" | ")}` : "",
    `REGRAS DE CONTEÚDO: texto em português do Brasil; sem URL, endereço de site ou QR code; não invente funções, números, depoimentos, indicadores, preços, descontos, prazos ou resultado garantido; não atribua à Vorix nada fora dos fatos acima. A chamada deve levar ao link da bio (a da pauta ou uma variação curta com o mesmo destino).`,
  ]);
}

/**
 * Prova D2 (06/12/2026): MESMO pacote da D1, só a pauta muda de forma — briefing em camadas. O que é obrigatório
 * (assunto, objetivo, público, destino da chamada, requisitos explícitos do cliente) fica separado do que é informação
 * verdadeira (funcionalidades e benefícios) e do que vem do Bolsão como INSPIRAÇÃO OPCIONAL (abordagem, progressão,
 * mensagem, chamada e sugestão visual), sem força de requisito.
 */
function freeBriefText(pkg) {
  const p = pkg.pauta;
  return list([
    `MARCA: ${pkg.brand}. PRODUTO: ${pkg.product}.`,
    `COMO LER ESTE BRIEFING: ele vem em camadas. OBRIGATÓRIO = o que a peça precisa cumprir. INFORMAÇÃO = o que é verdadeiro e pode ser dito. INSPIRAÇÃO OPCIONAL = ideias anteriores do banco de pautas, que você pode ignorar por completo. Todo o resto é decisão sua.`,
    `OBRIGATÓRIO — Assunto: ${p.title}. Objetivo comercial: ${p.objective}. Público: ${p.audience}. Destino da chamada: o link da bio. Requisitos explícitos do cliente: ${pkg.userRequirements?.length ? pkg.userRequirements.join("; ") : "nenhum além das regras de conteúdo e dos ativos oficiais descritos abaixo"}.`,
    `INFORMAÇÃO — FUNCIONALIDADES VERIFICADAS (as ÚNICAS afirmações permitidas sobre a empresa e o produto; numeradas, fonte entre parênteses):\n${pkg.facts.map((f, n) => `[${n + 1}] ${f.fact} (${f.source})`).join("\n")}`,
    pkg.benefits?.length ? `INFORMAÇÃO — BENEFÍCIOS COMERCIAIS (consequências para o cliente, tiradas SÓ das funcionalidades acima; entre colchetes, os números que sustentam cada uma):\n${pkg.benefits.map((b) => `- ${b}`).join("\n")}` : "",
    `RESSALVAS VERIFICADAS (não prometa o que depende delas): ${pkg.caveats.join(" | ")}`,
    `IDENTIDADE: cores ${JSON.stringify(pkg.identity.colors)}. Tipografia da marca: ${pkg.identity.typography}. Padrões preferidos: ${pkg.identity.preferred}. Evitar: ${pkg.identity.forbidden}. Tom de voz: ${pkg.identity.tone}`,
    `DIRETRIZES DA MARCA: ${pkg.identity.notes}`,
    `LOGO OFICIAL: ${pkg.logos.map((l) => `${l.file} = ${l.desc}`).join(" | ")}. Nunca redesenhe, distorça, recorte ou recolora o logo além da versão negativa fornecida.`,
    `MATERIAIS REAIS DISPONÍVEIS (telas reais do produto, ambiente de DEMONSTRAÇÃO, sem dados de cliente): ${pkg.materials.map((m) => `${m.id} = ${m.label} (${m.width}×${m.height})`).join(" | ")}. Se mostrar uma tela, ela é a captura real (pode ser recortada, ampliada com nitidez, emoldurada, posta em perspectiva) — nunca uma interface inventada ou redesenhada. Usar tela NÃO é obrigatório.`,
    `RECURSOS GRÁFICOS: a prancha "recursos.jpg" mostra EXEMPLOS de recursos disponíveis (${pkg.resources.join("; ")}). São exemplos de técnica, não layouts: não copie a prancha.`,
    `REFERÊNCIAS DE PUBLICIDADE PROFISSIONAL: ${pkg.references}`,
    pkg.qualityRefs?.length ? `REFERÊNCIAS DE QUALIDADE (peças da própria Vorix, de OUTRA pauta, aprovadas pelo cliente): ${pkg.qualityRefs.map((q) => `${q.file} = ${q.label}`).join(" | ")}. Elas mostram o NÍVEL esperado — ideia com gancho humano, fotografia com presença, texto integrado à imagem, hierarquia limpa, acabamento de agência. NÃO são molde: não repita conceito, assunto, composição, paleta de cena, título nem estrutura; esta pauta pede uma ideia própria.` : "",
    `REGRAS DE CONTEÚDO: texto em português do Brasil; sem URL, endereço de site ou QR code; não invente funções, números, depoimentos, indicadores, preços, descontos, prazos ou resultado garantido; não atribua à Vorix nada fora das funcionalidades verificadas. A chamada leva ao link da bio, com as palavras que você escolher.`,
    `INSPIRAÇÃO OPCIONAL (ideias anteriores do banco de pautas — NÃO são requisito nem briefing de composição; use, transforme ou ignore por completo, sem precisar justificar): mensagem sugerida "${p.keyMessage}"; progressão sugerida "${p.narrative}"; chamada sugerida "${p.cta}"; abordagem sugerida "${p.approach}"; sugestão visual "${p.visualDirection}".`,
  ]);
}

const FREE_AUTONOMY = `AUTONOMIA E AMBIÇÃO: você define a estratégia publicitária, o conceito, o título, a composição, a imagem, a tipografia e a mensagem visual. Antes de criar, entenda o que significa, para quem está comparando ferramentas, ter atendimento, oportunidades, tarefas e propostas integrados — e encontre uma maneira criativa de comunicar esse benefício. Não queremos uma imagem bonita acompanhada de uma descrição de funcionalidades: queremos uma PUBLICIDADE de alto nível, com impacto comercial e acabamento profissional (campanha de grande agência que vende), não uma apresentação de software, um slide ou um template. Nada é obrigatório nem proibido quanto à linguagem: o caminho é seu.`;

const AUTONOMY = `AUTONOMIA: você decide TUDO — o conceito (a ideia que faz a pessoa parar), o texto (título, apoio opcional e chamada — escritos por você a partir dos fatos), a linguagem visual, a composição, a tipografia e o uso das cores. Nada é obrigatório: fotografia, captura de tela, metáfora, ilustração, 3D, tipografia pura — use o que servir à ideia. O objetivo é uma PUBLICIDADE de alto nível (campanha de grande agência que vende), não uma apresentação de software, um slide ou um template.`;

const COPY_OUT = `copy = o texto EXATO que aparece na arte: headline (obrigatório), support (opcional, "" se não houver), cta (obrigatório).`;

const copySchema = { type: "object", additionalProperties: false, required: ["headline", "support", "cta"], properties: { headline: { type: "string" }, support: { type: "string" }, cta: { type: "string" } } };
const conceptSchema = { type: "object", additionalProperties: false, required: ["name", "idea", "why_it_sells"], properties: { name: { type: "string" }, idea: { type: "string" }, why_it_sells: { type: "string" } } };
const box = { type: "object", additionalProperties: false, required: ["x", "y", "w", "h"], properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } } };

// ------------------------------------------------------------------------------------------------ GPT Image (peça completa)
export function gptImagePrompt({ pkg, fixes, previous }) {
  return list([
    `Você é o DIRETOR DE ARTE de uma grande agência e vai produzir, com a ferramenta nativa de geração de imagem, UM anúncio de feed (4:5) COMPLETO para a Vorix Works: imagem, luz, composição, elementos gráficos e a TIPOGRAFIA com o seu texto.`,
    packageText(pkg),
    pkg.briefMode === "livre" ? FREE_AUTONOMY : AUTONOMY,
    `IMAGENS ANEXAS (na ordem): ${["recursos.jpg (exemplos de recursos)", ...pkg.materials.map((m) => `${m.id} (${m.label})`), "logo oficial (só para você conhecer a marca — NÃO desenhe logotipo)", ...(pkg.qualityRefs ?? []).map((q) => `${q.file} (referência de qualidade — não copiar)`)].join(" | ")}${previous ? " | por último: a sua versão anterior" : ""}.`,
    pkg.qualityRefs ? `FORMATO: gere em retrato 1024×1536; a peça final é um recorte 4:5 (1080×1350) que perde ~17% da altura. Você decide ONDE fica o recorte: frame_offset = 0 (recorte encostado no topo, perde só embaixo), 0.5 (centro, perde ~8% em cima e ~8% embaixo) ou 1 (encostado embaixo, perde só em cima). Componha sabendo disso e mantenha margem de segurança no texto.` : `FORMATO: gere em retrato 1024×1536; a peça final é enquadrada em 1080×1350 cortando ~8% em cima e ~8% embaixo — mantenha texto e elementos essenciais fora dessas faixas.`,
    `TEXTO NA IMAGEM: Escreva o texto na imagem com ortografia e acentos corretos, tipografia profissional e legível no celular; nenhuma outra palavra.`,
    `ATIVOS OFICIAIS APLICADOS DEPOIS, COM FIDELIDADE: (1) LOGO — não desenhe nenhum logotipo; escolha um canto (logo_corner) e deixe ali uma área limpa (~24% da largura × 10% da altura) — o sistema aplica o arquivo oficial (versão escura em fundo claro, negativa em fundo escuro). (2) TELA REAL (opcional) — se a ideia mostrar o produto, NÃO desenhe interface: deixe na imagem um espaço (tela de aparelho, janela, quadro) e declare em screen_insert.use=true o retângulo box (frações 0..1 do quadro FINAL 4:5) e o recorte crop (frações 0..1 da captura escolhida, mesma proporção do box); o sistema cola ali a captura real, exata. Se não quiser tela, use=false.`,
    fixes?.length ? `CORREÇÃO DESTA RODADA (sua própria revisão da versão anterior): ${fixes.join(" | ")} — corrija sem perder o que estava bom.` : "",
    `Gere UMA imagem. Não leia arquivos nem habilidades antes. Responda JSON: concept, ${COPY_OUT} image_path = caminho absoluto da imagem gerada; logo_corner; screen_insert; frame_offset (0..1; 0.5 se não tiver preferência); decisions = suas decisões criativas.`,
  ]);
}

export const gptImageSchema = {
  type: "object", additionalProperties: false, required: ["concept", "copy", "image_path", "logo_corner", "screen_insert", "frame_offset", "decisions"],
  properties: {
    concept: conceptSchema, copy: copySchema, image_path: { type: "string" },
    logo_corner: { type: "string", enum: ["top_left", "top_right", "bottom_left", "bottom_right"] }, frame_offset: { type: "number" },
    screen_insert: { type: "object", additionalProperties: false, required: ["use", "material", "crop", "box", "radius"], properties: { use: { type: "boolean" }, material: { type: "string" }, crop: box, box, radius: { type: "integer" } } },
    decisions: { type: "array", items: { type: "string" } },
  },
};

// ------------------------------------------------------------------------------------------------ designer em código
export function designerPrompt({ pkg, agent, plan, fixes, round }) {
  const look = agent === "gpt" ? "Abra /out/arte-1.png com a ferramenta view_image" : "Abra /out/arte-1.png com Read";
  return list([
    `Você é DIRETOR DE ARTE e DESIGNER SÊNIOR de uma grande agência. Crie UM anúncio de feed (1080×1350, 4:5) da Vorix Works em código React/CSS (Remotion, Chromium), como um designer no computador: dirija, componha, renderize, OLHE e corrija até estar no nível de campanha de grande agência.`,
    packageText(pkg),
    plan ? `PLANO DO DIRETOR CRIATIVO (você mesmo, etapa anterior — siga a ideia e melhore a execução ao olhar o render): ${JSON.stringify(plan)}` : AUTONOMY,
    `ONDE ESTÁ TUDO: escreva /kit/src/art/Art.tsx (pode criar /kit/src/art/*.tsx). Arquivos em /kit/public (staticFile("nome")): ${pkg.publicFiles.join(", ")}. Olhe /kit/public/recursos.jpg (exemplos de recursos) e as capturas que quiser usar antes de decidir. Fontes por nome: Inter, Archivo (wdth 62–125%), Bricolage Grotesque, Space Grotesk, Manrope, Sora, DM Sans, Fraunces, Playfair Display, Barlow Condensed (700), DM Serif Display (400).`,
    `TEXTO: grave o texto EXATO da arte em /kit/src/texto.json como {"headline": "...", "support": "..." ou "", "cta": "..."} — a verificação confere que ele aparece na arte. Logo: use <Img src={staticFile("logo-1.png")}> (fundo claro) ou "logo-negativo.png" (fundo escuro), com data-protect="logo". Marque com data-protect="screen" cada tela real e "product"/"face" o que não pode ter texto por cima.`,
    `RENDERIZAR: node /kit/render.mjs → /out/arte-1.png e /out/checks.json; a última linha mostra "problems" medidos (margem 40px, texto cortado, corpo mínimo 26px, textos sobrepostos, texto sobre área protegida, logo, texto do texto.json presente, imagem ampliada). ${look} a cada rodada.`,
    `AVALIE como diretor de arte: impacto, originalidade do conceito, sofisticação, interesse, clareza comercial, legibilidade no celular, fidelidade à marca e aos ativos, integridade do texto. Pergunte-se: isto é publicidade de alto nível ou uma apresentação de software?`,
    fixes?.length ? `CORREÇÃO OBRIGATÓRIA desta rodada ${round} (revisão da versão anterior): ${fixes.join(" | ")} — corrija sem desmontar o que está bom.` : "",
    `ECONOMIA SEM SACRIFICAR A ARTE: leia só o necessário, escreva os arquivos inteiros de uma vez, não renderize sem ter mudado algo; nunca passe de 5 renders. Termine com o render final sem "problems".`,
    `No fim devolva: concept, ${COPY_OUT} summary (2 frases), decisions, fixes (o que viu no render e corrigiu), renders, done (true se o último render saiu sem problems).`,
  ]);
}

export const designerSchema = {
  type: "object", additionalProperties: false, required: ["concept", "copy", "summary", "decisions", "fixes", "renders", "done"],
  properties: { concept: conceptSchema, copy: copySchema, summary: { type: "string" }, decisions: { type: "array", items: { type: "string" } }, fixes: { type: "array", items: { type: "string" } }, renders: { type: "integer" }, done: { type: "boolean" } },
};

// ------------------------------------------------------------------------------------------------ híbrido: plano do diretor
export function hybridPlanPrompt({ pkg }) {
  return list([
    `Você é o DIRETOR CRIATIVO de uma grande agência e vai planejar UM anúncio de feed (1080×1350, 4:5) da Vorix Works. Depois do plano, VOCÊ MESMO vai compor a peça em código (React/CSS) com os ativos reais e com as imagens que encomendar agora a um gerador (GPT Image).`,
    packageText(pkg),
    AUTONOMY,
    `IMAGENS ANEXAS: recursos.jpg e as capturas reais, na ordem da lista de ativos.`,
    `ATIVOS A GERAR (0 a 3): para cada um, o pedido COMPLETO para o GPT Image (assunto, ação, enquadramento, lente, luz, materiais, paleta, estilo) JÁ PENSADO PARA A SUA COMPOSIÇÃO — onde fica o assunto, que área fica limpa para texto. Sem letras, números, logotipos, telas ou interfaces na imagem gerada (tela é sempre a captura real). Se não precisar, peça zero.`,
    `Devolva: concept; ${COPY_OUT} composition (onde fica cada elemento, em % do quadro), hierarchy, typography (família, peso, caixa, tamanhos), colors, materials (quais ativos reais usa e como), generated, stop_scroll (por que para o scroll), risks.`,
  ]);
}

export const hybridPlanSchema = {
  type: "object", additionalProperties: false, required: ["concept", "copy", "composition", "hierarchy", "typography", "colors", "materials", "generated", "stop_scroll", "risks"],
  properties: {
    concept: conceptSchema, copy: copySchema, composition: { type: "string" }, hierarchy: { type: "string" }, typography: { type: "string" }, colors: { type: "string" },
    materials: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "use"], properties: { id: { type: "string" }, use: { type: "string" } } } },
    generated: { type: "array", maxItems: 3, items: { type: "object", additionalProperties: false, required: ["name", "purpose", "aspect", "prompt"], properties: { name: { type: "string" }, purpose: { type: "string" }, aspect: { type: "string", enum: ["portrait", "square", "landscape"] }, prompt: { type: "string" } } } },
    stop_scroll: { type: "string" }, risks: { type: "array", items: { type: "string" } },
  },
};

// ------------------------------------------------------------------------------------------------ revisão interna do método
export const ARTISTIC = [
  ["impacto", "impacto visual e capacidade de parar o scroll"],
  ["conceito", "força e originalidade da IDEIA (não da execução)"],
  ["sofisticacao", "sofisticação estética, nível de grande agência"],
  ["interesse", "capacidade de despertar interesse e desejo"],
  ["publicidade", "parece PUBLICIDADE de alto nível (10) ou apresentação de software/slide/template (1)"],
];
export const COMMERCIAL = [
  ["clareza", "clareza da mensagem comercial (o que é, para quem, o que fazer)"],
  ["publico", "adequação ao público da pauta (o descrito em \"Público\" acima)"],
];
export const TECHNICAL = [
  ["legibilidade", "legibilidade no celular, tipografia e contraste"],
  ["acabamento", "acabamento técnico (alinhamentos, nitidez, integração, sem artefatos)"],
  ["fidelidade", "fidelidade aos ativos reais (telas não inventadas nem distorcidas)"],
  ["logo", "logotipo oficial correto, legível e bem posicionado"],
  ["textos", "integridade dos textos (ortografia, nada cortado, nada inventado)"],
  ["formato", "adequação ao 4:5 do feed"],
];
const scoreObj = (crit) => ({ type: "object", additionalProperties: false, required: crit.map(([k]) => k), properties: Object.fromEntries(crit.map(([k]) => [k, { type: "integer", minimum: 1, maximum: 10 }])) });

export function selfReviewPrompt({ pkg, copy }) {
  return list([
    `Você é o DIRETOR DE ARTE que aprova esta peça antes de ir ao cliente. A imagem anexa é o anúncio FINAL (1080×1350), visto como no celular. Seja exigente como numa grande agência: aprove só o que você assinaria. Não flexibilize.`,
    packageText(pkg),
    `TEXTO DECLARADO PELO AUTOR (deve aparecer exato): ${JSON.stringify(copy)}`,
    `Avalie SEPARADAMENTE: artistic (${ARTISTIC.map(([k, d]) => `${k} = ${d}`).join("; ")}), commercial (${COMMERCIAL.map(([k, d]) => `${k} = ${d}`).join("; ")}) e technical (${TECHNICAL.map(([k, d]) => `${k} = ${d}`).join("; ")}), 1 a 10. A nota artística ignora a execução técnica: técnica impecável não salva uma publicidade visualmente mediana.`,
    `text_read = o texto que você lê na imagem; invented = true se houver afirmação fora dos fatos verificados. verdict = "approve" só se todas as notas artísticas e técnicas forem ≥ 7, o texto estiver exato e nada for inventado. must_fix = correções concretas (onde, o quê, como), no máximo 6; vazio se aprovar.`,
  ]);
}

export const selfReviewSchema = {
  type: "object", additionalProperties: false, required: ["text_read", "invented", "artistic", "commercial", "technical", "verdict", "strengths", "must_fix"],
  properties: {
    text_read: { type: "string" }, invented: { type: "boolean" }, artistic: scoreObj(ARTISTIC), commercial: scoreObj(COMMERCIAL), technical: scoreObj(TECHNICAL),
    verdict: { type: "string", enum: ["approve", "reject"] }, strengths: { type: "array", items: { type: "string" } }, must_fix: { type: "array", maxItems: 6, items: { type: "string" } },
  },
};

// ------------------------------------------------------------------------------------------------ avaliação CEGA
export function blindPrompt({ pkg, letters }) {
  return list([
    `Você é um DIRETOR DE CRIAÇÃO independente julgando uma concorrência de agências. As imagens anexas são ${letters.length} anúncios de feed (1080×1350) para a MESMA pauta, identificados SÓ por letras, nesta ordem: ${letters.join(", ")}. A ÚLTIMA imagem anexa NÃO concorre: é a prancha dos ativos reais oficiais (capturas do Vorix Site e o logo), para você conferir a fidelidade.`,
    `Você não sabe quem fez cada peça nem com que ferramenta — julgue só o que vê.`,
    packageText(pkg),
    `Para CADA letra: text_read (o texto que você lê), concept_read (a ideia da peça em 1 frase), composition_read (a estrutura visual em 1 frase), notas 1–10 SEPARADAS — artistic (${ARTISTIC.map(([k, d]) => `${k} = ${d}`).join("; ")}), commercial (${COMMERCIAL.map(([k, d]) => `${k} = ${d}`).join("; ")}), technical (${TECHNICAL.map(([k, d]) => `${k} = ${d}`).join("; ")}) —, invented (afirmação fora dos fatos verificados ou interface inventada), invented_detail, artistic_verdict ("alto_nivel" = assinaria como campanha de grande agência; "boa"; "mediana"; "fraca"), strengths, weaknesses.`,
    `REGRA: a nota e o veredito ARTÍSTICOS ignoram a execução técnica — técnica impecável NÃO compensa uma publicidade visualmente mediana; e uma ideia forte com falha técnica recebe a falha na nota técnica, não na artística. Use a escala inteira; não dê notas parecidas por cautela.`,
    `Depois: ranking_artistic e ranking_technical (letras, da melhor para a pior); repeated = pares ou grupos de letras que repetem o mesmo conceito, título ou composição (com o que se repete); summary (3 frases).`,
  ]);
}

export function blindSchema(letters) {
  return {
    type: "object", additionalProperties: false, required: ["pieces", "ranking_artistic", "ranking_technical", "repeated", "summary"],
    properties: {
      pieces: { type: "array", items: { type: "object", additionalProperties: false,
        required: ["letter", "text_read", "concept_read", "composition_read", "artistic", "commercial", "technical", "invented", "invented_detail", "artistic_verdict", "strengths", "weaknesses"],
        properties: { letter: { type: "string", enum: letters }, text_read: { type: "string" }, concept_read: { type: "string" }, composition_read: { type: "string" },
          artistic: scoreObj(ARTISTIC), commercial: scoreObj(COMMERCIAL), technical: scoreObj(TECHNICAL), invented: { type: "boolean" }, invented_detail: { type: "string" },
          artistic_verdict: { type: "string", enum: ["alto_nivel", "boa", "mediana", "fraca"] }, strengths: { type: "array", items: { type: "string" } }, weaknesses: { type: "array", items: { type: "string" } } } } },
      ranking_artistic: { type: "array", items: { type: "string", enum: letters } }, ranking_technical: { type: "array", items: { type: "string", enum: letters } },
      repeated: { type: "array", items: { type: "object", additionalProperties: false, required: ["letters", "what"], properties: { letters: { type: "array", items: { type: "string", enum: letters } }, what: { type: "string" } } } },
      summary: { type: "string" },
    },
  };
}

/** Preço público por milhão de tokens (US$) — base dos relatórios anteriores (028d/028e). Cache: cobrado como entrada (limite superior). */
export const CODEX_PRICE = { "gpt-6.2-astra": { input: 8, output: 40 }, "gpt-6.2-sol": { input: 2, output: 10 } };
export const codexCost = (model, u) => { const p = CODEX_PRICE[model]; return p ? ((u.input ?? 0) * p.input + (u.output ?? 0) * p.output) / 1e6 : undefined; };

// ------------------------------------------------------------------------------------------------ legenda (mesmo pedido para todos)
export function captionPrompt({ pkg, copy, concept }) {
  return list([
    `Você é o autor do anúncio anexo (feed do Instagram da Vorix Works) e vai escrever a LEGENDA que acompanha a peça.`,
    packageText(pkg),
    `TEXTO DA ARTE: ${JSON.stringify(copy)}. CONCEITO: ${JSON.stringify(concept ?? {})}.`,
    `LEGENDA: português do Brasil, 2 a 4 frases, no tom da marca, complementando a arte (não repita o título palavra por palavra); só afirmações dos fatos verificados; termine com a chamada para o link da bio. Sem URL, sem hashtags, sem emoji.`,
    `Responda JSON: caption.`,
  ]);
}
export const captionSchema = { type: "object", additionalProperties: false, required: ["caption"], properties: { caption: { type: "string" } } };
