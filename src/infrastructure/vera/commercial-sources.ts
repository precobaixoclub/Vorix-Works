import type { CommercialProduct, CommercialSourceResult, VeraCommercialDataPort } from "../../application/vera/commercial-data.js";
import { storeLabel } from "../../application/vera/commercial-data.js";

/**
 * FONTES COMERCIAIS REAIS POR EMPRESA (12/12/2026) — implementação da porta da Vera. Mecanismo universal: cada empresa
 * declara as fontes públicas do PRÓPRIO site que ela tem (registro abaixo, ou VERA_COMMERCIAL_SOURCES em JSON), e os
 * marketplaces conectados na Vorix aparecem sozinhos. Só leitura, com tempo limite; falha de uma fonte não derruba as outras.
 *
 * Tipos de fonte (o formato da resposta é que define o leitor, não a marca):
 * - comparador_publico_json: lista pública de produtos com ofertas por loja (`items[]` com name, price, marketplace,
 *   comparison_preview[{marketplace, price}], has_real_comparison, price_confidence) e busca por `?q=`.
 *   É o mesmo dado público que o motor criativo já lê do site da empresa (BRAND_DATA_SOURCES da pesquisa).
 */
export type CommercialSourceConfig = { workspaceId: string; label: string; kind: "comparador_publico_json"; url: string };

/** Fontes já usadas pelo motor criativo (scripts/editorial/editorial-research.mjs → BRAND_DATA_SOURCES). */
export const VERA_COMMERCIAL_SOURCES_DEFAULT: readonly CommercialSourceConfig[] = [
  { workspaceId: "workspace-mwmu8kgf-uhe66l", label: "Preço Baixo Club (precobaixoclub.com.br)", kind: "comparador_publico_json", url: "https://precobaixoclub.com.br/api/public/products" },
];

export function commercialSourcesFromEnv(raw: string | undefined): readonly CommercialSourceConfig[] {
  if (!raw?.trim()) return VERA_COMMERCIAL_SOURCES_DEFAULT;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return VERA_COMMERCIAL_SOURCES_DEFAULT;
    return parsed.filter((item): item is CommercialSourceConfig => Boolean(item) && typeof item === "object"
      && typeof (item as CommercialSourceConfig).workspaceId === "string" && typeof (item as CommercialSourceConfig).url === "string"
      && /^https:\/\//.test((item as CommercialSourceConfig).url) && (item as CommercialSourceConfig).kind === "comparador_publico_json"
      && typeof (item as CommercialSourceConfig).label === "string");
  } catch {
    return VERA_COMMERCIAL_SOURCES_DEFAULT;
  }
}

type Fetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
type Query = (sql: string, values?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;

const num = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined);

/** Lê um item do comparador público (puro, exportado para teste). Item sem preço válido = descartado. */
export function comparatorProduct(item: Record<string, unknown>): CommercialProduct | undefined {
  const name = typeof item.name === "string" ? item.name.trim() : "";
  if (!name) return undefined;
  const preview = Array.isArray(item.comparison_preview) ? item.comparison_preview as Array<Record<string, unknown>> : [];
  const fromPreview = preview.map((offer) => ({ store: typeof offer.marketplace === "string" ? storeLabel(offer.marketplace) : "", price: num(offer.price) }))
    .filter((offer): offer is { store: string; price: number } => Boolean(offer.store) && offer.price !== undefined);
  const own = typeof item.marketplace === "string" && num(item.price) !== undefined ? [{ store: storeLabel(item.marketplace), price: num(item.price)! }] : [];
  const offers = fromPreview.length ? fromPreview : own;
  if (!offers.length) return undefined;
  const discount = num(item.trusted_discount) ?? undefined;
  const reference = num(item.reference_price);
  return {
    name: name.replace(/\s+/g, " "),
    ...(typeof item.category === "string" && item.category ? { category: item.category } : {}),
    offers,
    realComparison: item.has_real_comparison === true && fromPreview.length >= 2,
    trusted: item.price_confidence === "trusted",
    ...(reference !== undefined ? { referencePrice: reference } : {}),
    ...(discount !== undefined ? { discountPct: discount } : {}),
  };
}

export class VeraCommercialSources implements VeraCommercialDataPort {
  constructor(private readonly deps: { sources: readonly CommercialSourceConfig[]; query?: Query; fetch?: Fetch; timeoutMs?: number; log?: (message: string, extra?: Record<string, unknown>) => void }) {}

  async search(scope: { tenantId: string; workspaceId: string }, input: { query: string; limit: number; onlyComparisons: boolean; now: Date }): Promise<CommercialSourceResult[]> {
    const consultedAt = input.now.toISOString();
    const results: CommercialSourceResult[] = [];
    for (const source of this.deps.sources.filter((item) => item.workspaceId === scope.workspaceId)) {
      results.push(await this.comparator(source, input, consultedAt));
    }
    const marketplaces = await this.marketplaces(scope).catch(() => []);
    for (const provider of marketplaces) {
      results.push({ source: `marketplace conectado (${storeLabel(provider)})`, kind: "marketplace", status: "indisponivel", consultedAt, products: [],
        note: "A conta está conectada na Vorix, mas a leitura dos anúncios pela Vera ainda não foi liberada: não use preço desta fonte." });
    }
    return results;
  }

  private async comparator(source: CommercialSourceConfig, input: { query: string; limit: number; onlyComparisons: boolean }, consultedAt: string): Promise<CommercialSourceResult> {
    const fetcher = this.deps.fetch ?? (globalThis.fetch as unknown as Fetch);
    const pages = input.onlyComparisons ? 3 : 1;
    const products: CommercialProduct[] = [];
    try {
      for (let page = 1; page <= pages; page += 1) {
        const url = `${source.url}?q=${encodeURIComponent(input.query)}${page > 1 ? `&page=${page}` : ""}`;
        const response = await fetcher(url, { signal: AbortSignal.timeout(this.deps.timeoutMs ?? 8_000), headers: { accept: "application/json", "user-agent": "VorixVera/1.0 (+consulta de dados comerciais)" } });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const body = await response.json() as { items?: unknown; pages?: unknown };
        const items = Array.isArray(body.items) ? body.items as Array<Record<string, unknown>> : [];
        for (const item of items) {
          const product = comparatorProduct(item);
          if (product && (!input.onlyComparisons || product.realComparison)) products.push(product);
        }
        if (products.length >= input.limit || !items.length || (typeof body.pages === "number" && page >= body.pages)) break;
      }
    } catch (error) {
      this.deps.log?.("[vera] fonte comercial indisponível", { fonte: source.label, erro: String((error as Error)?.message ?? error).slice(0, 160) });
      return { source: source.label, kind: "site_da_empresa", status: "indisponivel", consultedAt, products: [], note: "A fonte não respondeu agora; não use valores de memória." };
    }
    // Comparação real e preço confiável primeiro (é o que sustenta uma peça comparativa).
    products.sort((a, b) => Number(b.realComparison) - Number(a.realComparison) || Number(b.trusted) - Number(a.trusted));
    return { source: source.label, kind: "site_da_empresa", status: products.length ? "ok" : "vazio", consultedAt, products: products.slice(0, input.limit) };
  }

  private async marketplaces(scope: { tenantId: string; workspaceId: string }): Promise<string[]> {
    if (!this.deps.query) return [];
    const { rows } = await this.deps.query(`select distinct provider from marketplace_connections where tenant_id=$1 and workspace_id=$2 and status='CONNECTED'`, [scope.tenantId, scope.workspaceId]);
    return rows.map((row) => String(row.provider ?? "")).filter(Boolean);
  }
}
