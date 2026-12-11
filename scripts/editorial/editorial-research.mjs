/**
 * PESQUISA REAL compartilhada (vídeo e imagens, 03/12/2026): o Claude corre atrás de preços e informações REAIS na
 * internet (WebSearch + WebFetch; só lê). Só dado CONFIRMADO na página aberta vira fato, sempre com a fonte. Fotos: só
 * o endereço — quem baixa e confere o domínio é o piloto (downloadResearchPhotos no vídeo).
 */
import { claudeAsk } from "./claude-ask.mjs";

/** Lojas cujas fotos de PRODUTO podem entrar (comparador de preços mostra o produto da loja). Outras marcas: só o próprio site. */
export const STORE_PHOTO_HOSTS = { "precobaixoclub.com.br": ["mlstatic.com", "kabum.com.br", "media-amazon.com", "ssl-images-amazon.com", "mlcdn.com.br", "magazineluiza.com.br", "casasbahia.com.br", "pontofrio.com.br", "americanas.com.br", "shopee.com.br", "susercontent.com", "alicdn.com", "aliexpress-media.com"] };
/**
 * Bancos de imagem com licença de uso comercial gratuito e sem atribuição obrigatória (Pexels, Pixabay): ilustram PROCESSO e
 * ambiente (máquina de costura, estamparia, estoque…) para QUALQUER marca — 04/12/2026: "busque conteúdo na internet,
 * referências de uma máquina de costura". Nunca como "foto da nossa fábrica": é ilustração.
 */
export const STOCK_PHOTO_HOSTS = ["images.pexels.com", "cdn.pixabay.com"];
export const photoStores = (selection) => { let own = []; try { own = STORE_PHOTO_HOSTS[new URL(selection.site).hostname.replace(/^www\./, "")] ?? []; } catch { own = []; } return [...own, ...STOCK_PHOTO_HOSTS]; };

/**
 * Fontes de DADO REAL do próprio site da marca (o que fez o comercial de 24 s do terminal funcionar: preços e histórico
 * vieram do PBC, que abre para robôs — as lojas bloqueiam). Lidas por WebFetch como qualquer página.
 */
export const BRAND_DATA_SOURCES = {
  "precobaixoclub.com.br": "https://precobaixoclub.com.br/api/public/products (JSON público: produtos, ofertas por loja e has_real_comparison = o mesmo produto comparado de verdade) e a página do produto https://precobaixoclub.com.br/produto/{slug}-{id} (o histórico de preço fica no elemento #priceHistoryData: menor, média, maior e as datas). Prefira produto com has_real_comparison e use o preço de cada loja como aparece ali.",
};
export const brandDataSources = (selection) => { try { return BRAND_DATA_SOURCES[new URL(selection.site).hostname.replace(/^www\./, "")]; } catch { return undefined; } };

const RESEARCH_SCHEMA = { type: "object", additionalProperties: false, required: ["facts", "summary"], properties: {
  summary: { type: "string" },
  facts: { type: "array", maxItems: 8, items: { type: "object", additionalProperties: false, required: ["fact", "source", "confirmed"], properties: {
    fact: { type: "string" }, source: { type: "string" }, seenAt: { type: "string" }, confirmed: { type: "boolean" } } } },
  images: { type: "array", maxItems: 4, items: { type: "object", additionalProperties: false, required: ["url", "page", "what"], properties: {
    url: { type: "string" }, page: { type: "string" }, what: { type: "string" } } } } } };
// `ask` (10/12/2026, acesso híbrido): chamada do Claude pela rota do motor (assinatura, chave com reserva, ou híbrido);
// sem ele, o claudeAsk direto, como antes (vídeo).
export async function researchFacts(selection, idea, operations = [], { medium = "vídeo", model, ask = claudeAsk } = {}) {
  if (process.env.VORIX_RESEARCH === "off" || process.env.VORIX_VIDEO_RESEARCH === "off") return [];
  const today = new Date().toISOString().slice(0, 10);
  const prompt = [
    `Você é o pesquisador da agência. Antes de criar a peça (${medium}) da marca ${selection.brand}${selection.site ? ` (${selection.site})` : ""}, corra atrás de informações REAIS e atuais (hoje é ${today}) que deixem a peça mais forte e surpreendente.`,
    `Pauta: ${idea.title}${idea.keyMessage ? ` — ${idea.keyMessage}` : ""}${idea.cta ? ` | chamada: ${idea.cta}` : ""}`,
    selection.segment ? `Segmento: ${selection.segment}` : undefined,
    brandDataSources(selection) ? `DADOS REAIS NO SITE DA MARCA (comece por aqui; abrem para robôs): ${brandDataSources(selection)}` : undefined,
    `Use WebSearch e WebFetch: comece pelo site da marca e vá atrás de preços reais (o mesmo produto em lojas diferentes, histórico, faixa de preço), dados do tema, tendências e informações que o público reconhece. Abra a página antes de usar um dado.`,
    `CONFIRMAÇÃO: confirmed=true SÓ se você abriu a página (WebFetch) e viu o dado nela. Valor tirado de resultado de busca, página bloqueada (403/503) ou notícia antiga = confirmed=false (fica fora do vídeo). Lojas costumam bloquear robôs: prefira o site da própria marca e páginas que abrem.`,
    `REGRAS: copie números e nomes EXATAMENTE como estão na página; cada fato com a URL exata onde foi visto (source) e a data (seenAt). Nada de concorrente falado mal, nada de dado sem página aberta, nada inventado. Se não achar nada útil, devolva facts vazio.`,
    `FOTOS (opcional, até 4): endereço DIRETO da imagem (url, .jpg/.png/.webp) + a página onde ela aparece (page) + o que mostra (what). Podem vir do site da própria marca${STORE_PHOTO_HOSTS[(() => { try { return new URL(selection.site).hostname.replace(/^www\./, ""); } catch { return ""; } })()] ? `, da foto do PRODUTO na página da loja (${STORE_PHOTO_HOSTS[new URL(selection.site).hostname.replace(/^www\./, "")].join(", ")})` : ""} ou de banco de imagem com licença comercial gratuita — Pexels (images.pexels.com) e Pixabay (cdn.pixabay.com) — para ILUSTRAR o processo, o ambiente ou o uso do produto (ex.: máquina de costura em close, estamparia, pilhas de produto, pessoa usando). Busque no Pexels/Pixabay pelo tema da pauta e traga a URL direta da imagem em boa resolução. Fotos de outros sites têm direito autoral: não traga.`,
    `Devolva até 8 fatos curtos (uma frase cada) e um resumo de 2 linhas do que encontrou.`,
  ].filter(Boolean).join("\n");
  const t0 = Date.now();
  try {
    const { output } = await ask({ prompt, schema: RESEARCH_SCHEMA, timeout: 600000, maxTurns: 6, research: true, ...(model ? { model } : {}) });
    // Só dado CONFIRMADO na página aberta vira fato do vídeo (03/12/2026: lojas bloquearam e vieram preços de busca).
    const facts = (output?.facts ?? []).filter((f) => f.confirmed === true && /^https?:\/\//.test(String(f.source ?? "")) && String(f.fact ?? "").trim()).slice(0, 8)
      .map((f) => ({ fact: String(f.fact).trim().slice(0, 300), source: String(f.source).trim().slice(0, 300), ...(f.seenAt ? { seenAt: String(f.seenAt).slice(0, 20) } : {}) }));
    operations.push({ step: `pesquisa na internet (${medium})`, durationMs: Date.now() - t0, outcome: `${facts.length} fato(s) confirmado(s) com fonte (${(output?.facts ?? []).length - facts.length} sem confirmação descartado(s))`, detail: facts.map((f) => `${f.fact} [${f.source}]`).join(" | ").slice(0, 600) });
    facts.images = (output?.images ?? []).slice(0, 4);
    return facts;
  } catch (error) {
    operations.push({ step: `pesquisa na internet (${medium})`, outcome: "failed", detail: String(error?.message ?? error).slice(0, 200) });
    return [];
  }
}
