/**
 * BRIEFING OPERACIONAL do fluxo programático (puro, testado): junta TUDO o que o Vorix já sabe da ideia e da marca —
 * pauta do Bolsão (objetivo, público, estrutura), conceito do Diretor Criativo, perfil da marca (tom, estilo,
 * tipografia, padrões, logo, paleta), referências, memória criativa e áudio — e separa o que é do CONSUMIDOR do que
 * é INTERNO (códigos de produto, identificadores). Ausências ficam registradas; nada é inventado.
 */

const CODE_RE = /\b0\d{5}\b/g;
const LETTER = ["A", "B", "C", "D"];

/** Resumo da análise musical medida (mesmo formato de music-sync.ts → trackSummary) para a IA escolher a trilha. */
export function trackSummary(id, a) {
  const q = (from, to) => { const xs = a.barEnergy.filter((_, i) => a.bars[i] >= from && a.bars[i] < to); return xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) : 0; };
  return `${id}: ${a.bpm} bpm; impactos ${a.impacts.length ? a.impacts.map((i) => `${i.at.toFixed(1)}s(+${Math.round(i.jump * 100)}%)`).join(", ") : "nenhum (energia constante)"}; energia 0–5s ${q(0, 5)}%, 5–10s ${q(5, 10)}%, 10–15s ${q(10, 15)}%, 15–20s ${q(15, 20)}%`;
}

/** Troca códigos internos por um nome para o consumidor ("estampa A"); devolve o texto e os códigos encontrados. */
export function consumerText(text, names) {
  if (!text) return "";
  return String(text)
    .replace(/\b(?:modelos?|c[oó]digos?|refs?\.?|sku)\s+(?=0\d{5})/gi, "")
    .replace(CODE_RE, (code) => names[code] ?? "a peça")
    .replace(/\s+([,.;:!?])/g, "$1").replace(/\s{2,}/g, " ").trim();
}

/** A ideia é SOBRE o código (ex.: lançamento do "modelo 000045")? Só então ele pode aparecer. */
export const ideaIsAboutCode = (idea) => /\b(c[oó]digo|sku|refer[eê]ncia)\b/i.test(`${idea.title ?? ""}`);

/**
 * Fotos de produto: uma VARIAÇÃO de cor por estampa (a mesma cor em todas quando possível, para comparação justa),
 * o resto fica registrado como variação disponível. Cada estampa ganha um nome para o consumidor (estampa A, B…).
 */
export function organizeProductMaterials(materials) {
  const products = materials.filter((m) => m.role === "product_photo" && m.productCode);
  const others = materials.filter((m) => !(m.role === "product_photo" && m.productCode));
  const codes = [...new Set(products.map((m) => m.productCode))];
  // Cor da variação no rótulo do catálogo ("camiseta azul-claro — estampa 000037"): cores podem ter hífen.
  const colorOf = (m) => String(m.label ?? "").split(/\s+[—–]\s+|\s+\(/)[0].replace(/^(camiseta|camisa|produto)\s+/i, "").trim().toLowerCase();
  const byCode = new Map(codes.map((c) => [c, products.filter((m) => m.productCode === c)]));
  const common = codes.length > 1 ? [...new Set(products.map(colorOf))].filter((color) => codes.every((c) => byCode.get(c).some((m) => colorOf(m) === color))) : [];
  const pick = common.find((c) => /preto|marinho|grafite|escur/.test(c)) ?? common[0];
  const names = Object.fromEntries(codes.map((c, i) => [c, codes.length > 1 ? `estampa ${LETTER[i] ?? i + 1}` : "a estampa"]));
  const chosen = [], variations = [];
  for (const code of codes) {
    const list = byCode.get(code);
    const main = (pick && list.find((m) => colorOf(m) === pick)) ?? list[0];
    chosen.push({ ...main, group: names[code].replace(/\s+/g, "-"), consumerLabel: `camiseta ${colorOf(main)} — ${names[code]} (foto oficial do catálogo)` });
    for (const m of list) if (m !== main) variations.push(`${names[code]} também em ${colorOf(m)}`);
  }
  return { chosen: [...chosen, ...others.map((m) => ({ ...m, consumerLabel: consumerText(m.label, names) }))], codes, names, variations };
}

const FONT_BY = [
  [/serif|editorial|elegan|luxo/i, "Playfair Display"], [/geometric|geom[eé]tric/i, "Sora"], [/humanist|human/i, "Manrope"],
  [/grotesk|neo|commercial|bold/i, "Archivo"],
];
/** Fonte do kit coerente com a tipografia da marca (o kit tem 9 famílias OFL carregadas). */
export function fontFor(typography) {
  const t = typography ? `${typography.family ?? ""} ${typography.construction ?? ""} ${typography.voice ?? ""} ${typography.era ?? ""}` : "";
  if (/serif/i.test(typography?.family ?? "") && !/sans/i.test(typography?.family ?? "")) return "Playfair Display";
  for (const [re, font] of FONT_BY) if (re.test(t)) return font;
  return "Inter";
}
const lum = (hex) => { const v = String(hex).replace("#", ""); if (v.length < 6) return 0.5; const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Tinta (escura), papel (clara) e destaque a partir das cores da marca (papéis declarados quando houver). */
export function designFor(colors, typography) {
  const list = (colors ?? []).map((c) => (typeof c === "string" ? { hex: c } : c)).filter((c) => /^#?[0-9a-f]{6}$/i.test(String(c.hex ?? c.value ?? "").replace("#", "")));
  const hex = (c) => `#${String(c.hex ?? c.value).replace("#", "").toUpperCase()}`;
  const sorted = [...list].sort((a, b) => lum(hex(a)) - lum(hex(b)));
  const accent = list.find((c) => /accent/i.test(c.role ?? "")) ?? [...list].sort((a, b) => Math.abs(lum(hex(b)) - 0.5) < Math.abs(lum(hex(a)) - 0.5) ? 1 : -1)[0];
  return { font: fontFor(typography), ink: sorted[0] ? hex(sorted[0]) : "#0A0A0A", paper: sorted.at(-1) ? hex(sorted.at(-1)) : "#F5F2EB", accent: accent ? hex(accent) : "#C9A227" };
}
const typographyText = (t) => (t ? [t.family, t.construction, t.weight, t.voice, t.headlineCase ? `títulos ${String(t.headlineCase).toLowerCase()}` : ""].filter(Boolean).join(", ").toLowerCase() : "");

/**
 * Briefing completo. `concept` = conceito validado do Diretor Criativo (directionRecord + campos do conceito).
 * Devolve { brief, internal, missing } — `missing` também vai ao briefing (a IA usa alternativa coerente).
 */
export function buildProgrammaticBrief({ selection, idea, ideaFull = {}, profile, concept, materials, audio, musicCatalog = [], seconds, narration, lessons = [] }) {
  const { chosen, codes, names, variations } = organizeProductMaterials(materials);
  const allowCodes = ideaIsAboutCode(idea);
  const c = (t) => (allowCodes ? String(t ?? "") : consumerText(t, names));
  const id = profile?.identity ?? {};
  const missing = [];
  const tone = id.toneOfVoice ?? id.tone ?? "";
  if (!tone) missing.push("tom de voz da marca (usar as diretrizes e o estilo do perfil)");
  if (!id.positioning) missing.push("posicionamento da marca");
  if (!ideaFull.targetAudience && !id.targetAudience) missing.push("público-alvo");
  if (!ideaFull.commercialObjective) missing.push("objetivo comercial da pauta");
  if (!selection.logo) missing.push("logo oficial (fecho com o nome da marca em texto)");
  if (!concept) missing.push("conceito do Diretor Criativo (a equipe cria o conceito a partir da pauta)");
  const colors = Array.isArray(id.colors) ? id.colors : (selection.brandStyle?.colors ?? []);
  const palette = Object.fromEntries(colors.map((col, i) => (typeof col === "string" ? [`cor${i + 1}`, col] : [col.name ?? `cor${i + 1}`, col.hex ?? col.value])).filter(([, v]) => typeof v === "string"));
  const design = designFor(colors, id.typography);
  const logoBackground = selection.logo ? (selection.logo.backgrounds?.length === 1 ? (selection.logo.backgrounds[0] === "LIGHT" ? "versão oficial só para fundo CLARO (sobre fundo escuro use placa clara: LogoLockup plate)" : "versão oficial para fundo ESCURO") : "versão oficial") : undefined;
  const facts = [c(idea.keyMessage), c(idea.caption), ...variations.map((v) => `variação disponível: ${v}`)].filter(Boolean).map((t) => t.slice(0, 600));
  const music = audio.music?.mode === "none" ? { mode: "none" } : audio.music?.mode === "auto" ? { mode: "choose", catalog: musicCatalog.map((t) => ({ id: t.id, title: t.title, mood: t.mood, bpm: t.bpm, seconds: t.seconds, ...(t.analysis ? { analysis: t.analysis, summary: trackSummary(t.id, t.analysis) } : {}) })) } : { mode: "fixed", fixed: audio.music?.mode === "library" ? `biblioteca: ${audio.music.trackId}` : "música enviada pela empresa" };
  const brief = {
    brand: { name: selection.brand, tone, palette, design, profile: {
      ...(id.positioning ? { positioning: id.positioning } : {}), ...(id.targetAudience ? { audience: id.targetAudience } : {}), ...(id.notes ? { notes: c(id.notes) } : {}),
      ...(Array.isArray(id.differentiators) && id.differentiators.length ? { differentiators: id.differentiators.slice(0, 12).map((d) => c(d).slice(0, 160)) } : {}),
      ...(id.style ? { style: [id.style.primary, ...(id.style.traits ?? [])].filter(Boolean) } : {}), ...(id.typography ? { typography: typographyText(id.typography) } : {}),
      ...(id.preferredPatterns?.length ? { preferred: id.preferredPatterns } : {}), ...(id.forbiddenPatterns?.length ? { forbidden: id.forbiddenPatterns } : {}),
      ...(id.commercialIntensity ? { intensity: id.commercialIntensity } : {}), ...(id.imageStyles?.length ? { imageStyles: id.imageStyles } : {}), ...(logoBackground ? { logoBackground } : {}),
    } },
    idea: { title: c(idea.title), message: c(idea.keyMessage), cta: c(idea.cta), ...(ideaFull.targetAudience || id.targetAudience ? { audience: c(ideaFull.targetAudience ?? id.targetAudience) } : {}), ...(idea.visualDirection ? { approach: c(idea.visualDirection).slice(0, 500) } : {}), ...(ideaFull.commercialObjective ? { objective: c(ideaFull.commercialObjective) } : {}), ...(ideaFull.narrativeStructure ? { narrative: c(ideaFull.narrativeStructure).slice(0, 400) } : {}), ...(idea.category ? { category: idea.category } : {}) },
    ...(concept ? { concept: Object.fromEntries(Object.entries(concept).filter(([, v]) => typeof v === "string" && v).map(([k, v]) => [k, c(v).slice(0, 500)])) } : {}),
    facts, internal: { codes: allowCodes ? [] : codes, notes: allowCodes ? [] : codes.map((code) => `${names[code]} = código ${code} (só para identificar a foto)`) },
    materials: [], seconds, narration, segment: selection.segment ?? (selection.businessKind === "physical_products" ? "moda/produto" : selection.businessKind === "software" ? "software" : undefined),
    ...(lessons.length ? { lessons: lessons.slice(0, 5) } : {}), ...(selection.references?.length ? { references: selection.references.slice(0, 6).map((r) => `${r.name}${r.guidance ? `: ${r.guidance}` : ""}`.slice(0, 240)) } : {}),
    music, missing,
  };
  return { brief, chosen, internal: brief.internal, missing, names };
}

/** Música final: a escolha da IA (biblioteca) quando o cliente deixou automático; a do cliente sempre prevalece. */
export function resolveMusic(audioMusic, aiChoice, catalog = []) {
  if (!audioMusic || audioMusic.mode !== "auto") return { music: audioMusic ?? { mode: "auto" }, decidedBy: "cliente" };
  const id = String(aiChoice?.choice ?? "").trim();
  const track = catalog.find((t) => t.id === id || id.startsWith(`${t.id} `) || id.includes(t.id));
  if (track) return { music: { mode: "library", trackId: track.id }, decidedBy: "ia", reason: aiChoice?.reason };
  if (/nenhum|sem m[uú]sica/i.test(id)) return { music: { mode: "none" }, decidedBy: "ia", reason: aiChoice?.reason };
  return { music: { mode: "auto", mood: aiChoice?.mood ?? "cinematic" }, decidedBy: "ia (composição)", reason: aiChoice?.reason };
}
