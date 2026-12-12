import { createHash } from "node:crypto";
import { z } from "zod";
import {
  ASSET_MATERIAL_TYPES, ASSET_USAGE_PRIORITIES,
  type AssetKind, type AssetMaterialType, type AssetRecord, type AssetUsagePriority,
} from "../../../domain/asset-library/asset-library.model.js";
import {
  EDITORIAL_IDEA_STATUS_LABEL, EDITORIAL_IDEA_STATUSES, MANUAL_EXTERNAL_ID_PREFIX, nextManualExternalId, parseManualEditorialIdea,
  type EditorialIdea, type EditorialIdeaContent, type ReferenceVideo,
} from "../../../domain/editorial/editorial-idea.model.js";
import type { IdeaBrief } from "../../../domain/editorial/idea-brief.js";
import { SOCIAL_NETWORKS, type SocialNetwork, type SocialPostFormat } from "../../../domain/social/social-publishing.model.js";
import { keywords, normalizeForMatch, scoreMemory, type VeraMaterial, type VeraMemoryKind, type VeraTask } from "../../../domain/vera/vera.model.js";
import type { WhatsappApprovalRepositoryPort } from "../../approvals/whatsapp-approval-service.js";
import type { AssetLibraryRepositoryPort } from "../../ports/asset-library-repository.port.js";
import type { EditorialIdeaRepositoryPort } from "../../ports/editorial-idea-repository.port.js";
import type { ObjectStoragePort } from "../../ports/object-storage.port.js";
import { zonedTimeToUtc } from "../../scheduling/timezone.js";
import type { SocialPostService, SocialPostView } from "../../social/social-post-service.js";
import type { VeraRepositoryPort } from "../vera-ports.js";
import { commercialDataGap, offerFact, priceBR, type CommercialProduct, type VeraCommercialDataPort } from "../commercial-data.js";
import { explainProductionFailure } from "../production-failure.js";
import { resolveCompany, VeraToolError, type VeraToolDefinition, type VeraToolScope, type VeraTurnState } from "../vera-tools.js";

/**
 * MÓDULO MARKETING DA VERA — ferramentas que operam os serviços REAIS da Vorix (Bolsão, Biblioteca, Perfil da Marca,
 * catálogo, fila de produção do Diretor Criativo, aprovação pelo WhatsApp, agendamento e publicação). Nenhuma lógica de
 * negócio é refeita aqui: cada ferramenta valida, chama o serviço oficial e devolve o ESTADO REAL que o sistema confirmou.
 */
export type VeraMarketingDeps = {
  repository: VeraRepositoryPort;
  ideas: EditorialIdeaRepositoryPort;
  storage: ObjectStoragePort;
  assets?: AssetLibraryRepositoryPort;
  brand?: {
    get(input: { tenantId: string; workspaceId: string }): Promise<Record<string, unknown> | undefined>;
    /** Informação PERMANENTE da empresa, só quando o usuário pede para a Vorix "saber" algo. */
    addPermanent(input: { tenantId: string; workspaceId: string; area: "produtos_servicos" | "diferenciais" | "publico" | "posicionamento" | "geral"; text: string; actorUserId: string }): Promise<void>;
  };
  products?: { list(input: { tenantId: string; workspaceId: string; search?: string }): Promise<Array<{ id: string; name: string; code?: string; category?: string; priceCents?: number; active: boolean }>> };
  /** Fontes comerciais reais além do catálogo (site da empresa, marketplaces) — só leitura. */
  commercial?: VeraCommercialDataPort;
  posts?: Pick<SocialPostService, "composerOptions" | "create" | "get" | "calendar" | "publishNow" | "reschedule" | "cancel">;
  /** Marcação gravada na origem da publicação (ex.: "somente aprovação", ideia do Bolsão). */
  publicationOrigin?: (input: { tenantId: string; workspaceId: string; postId: string }) => Promise<{ approvalOnly: boolean; ideaId?: string } | undefined>;
  approvals?: Pick<WhatsappApprovalRepositoryPort, "listRecent" | "decideRequest">;
  /**
   * Produção sob demanda (12/12/2026): o pedido vai para a fila production_requests, consumida no servidor pelo piloto
   * oficial (scripts/editorial/vera-production.mjs). `video: false` = vídeo sob demanda pausado (investigação do motor).
   */
  production: { workspaces: "all" | readonly string[]; maxPerDay: number; video?: boolean };
  idGenerator: () => string;
  defaultTimezone: string;
  /**
   * HOMOLOGAÇÃO (12/12/2026): ideias e materiais da Biblioteca criados pela Vera nascem ARQUIVADOS e marcados — os motores
   * só selecionam ideia "available" e material "active", então nunca entram numa produção. A Vera só altera registros da
   * própria homologação e não grava no Perfil da Marca (que os motores leem).
   */
  homologation?: boolean;
};

type Tool = VeraToolDefinition<VeraMarketingDeps>;

export const HOMOLOGATION_TITLE_PREFIX = "[HOMOLOGAÇÃO]";
export const HOMOLOGATION_TAG = "homologacao-vera";

function homologationTitle(deps: VeraMarketingDeps, title: string): string {
  if (!deps.homologation || title.startsWith(HOMOLOGATION_TITLE_PREFIX)) return title;
  return `${HOMOLOGATION_TITLE_PREFIX} ${title}`.slice(0, 160);
}

/** Na homologação, só registros criados nela podem ser alterados (os reais podem estar no rodízio do piloto). */
function guardHomologationIdea(deps: VeraMarketingDeps, idea: EditorialIdea) {
  if (deps.homologation && !idea.title.startsWith(HOMOLOGATION_TITLE_PREFIX)) {
    throw new VeraToolError("capability_unavailable", `Nesta fase de homologação a Vera não altera ideias reais do Bolsão ("${idea.title}" pode estar no rodízio do piloto). Ela pode consultar esta ideia ou criar uma ideia de homologação complementar. Explique isso ao cliente.`);
  }
}

// ------------------------------------------------------------------------------------------------ utilidades

function tzOf(scope: VeraToolScope | undefined, deps: VeraMarketingDeps): string {
  return scope?.access.timezone || deps.defaultTimezone;
}

function localLabel(iso: string | undefined, timezone: string): string | undefined {
  if (!iso) return undefined;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;
  return new Intl.DateTimeFormat("pt-BR", { timeZone: timezone, weekday: "short", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(date);
}

function requireScope(scope: VeraToolScope | undefined): VeraToolScope {
  if (!scope) throw new VeraToolError("company_required", "Empresa não resolvida.");
  return scope;
}

const LOCAL_DATETIME = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "use AAAA-MM-DDTHH:mm no horário local da empresa");

function futureUtc(localDateTime: string, timezone: string, now: Date): string {
  const utc = zonedTimeToUtc(localDateTime, timezone);
  if (new Date(utc).getTime() <= now.getTime() + 60_000) throw new VeraToolError("datetime_in_past", `O horário ${localDateTime} (${timezone}) já passou ou é imediato demais. Para publicar agora, use publicar_agora.`);
  return utc;
}

function materialSummary(material: VeraMaterial, timezone: string) {
  const analysis = material.analysis ?? {};
  const gist = analysis.description ?? analysis.transcript ?? analysis.text;
  return {
    id: material.id, tipo: material.kind, recebidoEm: localLabel(material.receivedAt, timezone), status: material.status,
    ...(material.caption ? { legendaDoUsuario: material.caption.slice(0, 300) } : {}),
    ...(material.originalName ? { arquivo: material.originalName } : {}),
    ...(gist ? { conteudo: gist.slice(0, 280) } : {}),
    ...(analysis.durationSeconds ? { duracaoSegundos: Math.round(analysis.durationSeconds) } : {}),
    analise: material.analysisStatus,
    ...(material.links.length ? { vinculos: material.links.map((link) => ({ tipo: link.type, id: link.id, ...(link.label ? { rotulo: link.label } : {}) })) } : {}),
  };
}

function ideaSummary(idea: EditorialIdea, timezone: string) {
  return {
    id: idea.id, codigo: idea.externalId, titulo: idea.title, status: idea.status, statusLegivel: EDITORIAL_IDEA_STATUS_LABEL[idea.status],
    formato: idea.format, categoria: idea.category, criadaEm: localLabel(idea.createdAt, timezone), atualizadaEm: localLabel(idea.updatedAt, timezone),
    imagensDeReferencia: idea.referenceImages?.length ?? 0, videosDeReferencia: idea.referenceVideos?.length ?? 0,
    ...(idea.suggestedDate ? { dataSugerida: idea.suggestedDate } : {}),
  };
}

/**
 * Item de LISTA (busca no Bolsão): só o que serve para escolher — sem o id interno quando há código (as ferramentas aceitam
 * os dois), sem o status repetido em duas formas e sem a data de atualização. ver_ideia traz a ficha completa.
 */
function ideaListItem(idea: EditorialIdea, timezone: string) {
  return {
    ...(idea.externalId ? { codigo: idea.externalId } : { id: idea.id }), titulo: idea.title, status: idea.status, formato: idea.format,
    ...(idea.category ? { categoria: idea.category } : {}), criadaEm: localLabel(idea.createdAt, timezone),
    ...(idea.suggestedDate ? { dataSugerida: idea.suggestedDate } : {}),
    ...(idea.referenceImages?.length ? { imagensDeReferencia: idea.referenceImages.length } : {}),
    ...(idea.referenceVideos?.length ? { videosDeReferencia: idea.referenceVideos.length } : {}),
  };
}

function ideaDetail(idea: EditorialIdea, timezone: string) {
  return {
    ...ideaSummary(idea, timezone),
    objetivoComercial: idea.commercialObjective, publico: idea.targetAudience, conceito: idea.concept, mensagemPrincipal: idea.keyMessage,
    abordagem: idea.approach, direcaoVisual: idea.visualDirection, legenda: idea.caption, chamada: idea.cta, prioridade: idea.priority,
    ...(idea.creativePrompt ? { orientacaoCriativa: idea.creativePrompt } : {}),
    ...(idea.carouselScript ? { telas: idea.carouselScript } : {}),
    ...(idea.brief ? { classificacao: idea.brief } : {}),
    referencias: { imagens: idea.referenceImages ?? [], videos: idea.referenceVideos ?? [] },
  };
}

async function findIdea(deps: VeraMarketingDeps, scope: VeraToolScope, reference: string): Promise<EditorialIdea> {
  const direct = await deps.ideas.get(scope.workspaceId, reference);
  if (direct && direct.tenantId === scope.tenantId) return direct;
  const all = await deps.ideas.listByWorkspace(scope.workspaceId);
  const byCode = all.find((idea) => idea.tenantId === scope.tenantId && idea.externalId.toUpperCase() === reference.trim().toUpperCase());
  if (byCode) return byCode;
  throw new VeraToolError("idea_not_found", `Ideia "${reference}" não encontrada em ${scope.access.workspaceName}. Use buscar_ideias.`);
}

function similarity(a: string, b: string): number {
  const left = new Set(keywords(a));
  const right = new Set(keywords(b));
  if (!left.size || !right.size) return 0;
  const common = [...left].filter((word) => right.has(word)).length;
  return common / Math.min(left.size, right.size);
}

async function loadMaterials(deps: VeraMarketingDeps, turn: VeraTurnState, ids: readonly string[]): Promise<VeraMaterial[]> {
  const unique = [...new Set(ids)];
  const materials = await deps.repository.getMaterials(turn.userId, unique);
  const missing = unique.filter((id) => !materials.some((material) => material.id === id));
  if (missing.length) throw new VeraToolError("material_not_found", `Materiais não encontrados para este usuário: ${missing.join(", ")}. Use listar_materiais.`);
  const discarded = materials.filter((material) => material.status === "discarded");
  if (discarded.length) throw new VeraToolError("material_discarded", `Materiais descartados não podem ser usados: ${discarded.map((material) => material.id).join(", ")}.`);
  return unique.map((id) => materials.find((material) => material.id === id)!);
}

/** Material de outra empresa (já vinculado a ela) não entra em outra sem o usuário pedir explicitamente. */
function assertSameCompany(materials: readonly VeraMaterial[], scope: VeraToolScope, allowCrossCompany: boolean | undefined) {
  if (allowCrossCompany) return;
  const foreign = materials.filter((material) => material.links.some((link) => link.workspaceId !== scope.workspaceId));
  if (foreign.length) throw new VeraToolError("material_other_company", `Os materiais ${foreign.map((material) => material.id).join(", ")} já estão vinculados a outra empresa. Confirme com o usuário se devem ser usados também em ${scope.access.workspaceName} e repita com usarEmOutraEmpresa=true.`);
}

const EXTENSION: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "audio/ogg": "ogg", "audio/mpeg": "mp3", "audio/mp4": "m4a", "application/pdf": "pdf" };

/**
 * Cópia do material para o armazenamento da EMPRESA (`<tenant>/<workspace>/vera/<material>.<ext>`), mesmo padrão de chave
 * do upload de mídia do painel — as regras de posse e de URL assinada da Vorix passam a valer para ele. O original
 * recebido pelo WhatsApp é preservado. Chave determinística: copiar de novo não duplica.
 */
async function materialUrlInCompany(deps: VeraMarketingDeps, material: VeraMaterial, scope: VeraToolScope): Promise<string> {
  const existing = material.links.find((link) => link.workspaceId === scope.workspaceId && link.url);
  if (existing?.url) return existing.url;
  if (!material.storageKey || !deps.storage.read) throw new VeraToolError("material_unavailable", `O arquivo do material ${material.id} não está disponível.`);
  const data = await deps.storage.read(material.storageKey, { maxBytes: 200 * 1024 * 1024 });
  const ext = EXTENSION[material.mimeType ?? ""] ?? material.storageKey.split(".").pop() ?? "bin";
  const key = `${scope.tenantId}/${scope.workspaceId}/vera/${material.id}.${ext}`;
  const { url } = await deps.storage.put({ key, body: data, contentType: material.mimeType ?? "application/octet-stream" });
  return url;
}

async function linkMaterials(deps: VeraMarketingDeps, materials: readonly VeraMaterial[], scope: VeraToolScope, link: { type: "idea" | "library_asset"; id: string; label?: string }, urls: Map<string, string>, now: Date) {
  for (const material of materials) {
    const links = [...material.links.filter((item) => !(item.type === link.type && item.id === link.id)), { ...link, tenantId: scope.tenantId, workspaceId: scope.workspaceId, at: now.toISOString(), ...(urls.get(material.id) ? { url: urls.get(material.id)! } : {}) }];
    await deps.repository.updateMaterial(material.id, { status: "used", links, contextTenantId: scope.tenantId, contextWorkspaceId: scope.workspaceId });
    material.links = links;
  }
}

async function rememberEntity(deps: VeraMarketingDeps, turn: VeraTurnState, scope: VeraToolScope, text: string, refType: string, refId: string) {
  await deps.repository.addMemory({ id: deps.idGenerator(), userId: turn.userId, tenantId: scope.tenantId, workspaceId: scope.workspaceId, kind: "entity", text, refType, refId, importance: 2, createdAt: turn.now.toISOString() }).catch(() => undefined);
}

const VIDEO_USE = z.enum(["material_da_peca", "referencia_de_estilo"]).optional()
  .describe("Vídeos enviados: 'material_da_peca' (gravação da empresa a usar na peça; vai para a Biblioteca vinculado à ideia) ou 'referencia_de_estilo' (vídeo de referência de linguagem). Padrão: material_da_peca.");

/** Distribui materiais numa ideia: imagens → referências (até 6), vídeos → referência de estilo (até 3) ou Biblioteca. */
async function placeMaterialsInIdea(deps: VeraMarketingDeps, turn: VeraTurnState, scope: VeraToolScope, idea: { title: string; externalId: string; referenceImages?: readonly string[]; referenceVideos?: readonly ReferenceVideo[] }, materials: readonly VeraMaterial[], videoUse: "material_da_peca" | "referencia_de_estilo") {
  const urls = new Map<string, string>();
  const referenceImages = [...(idea.referenceImages ?? [])];
  const referenceVideos = [...(idea.referenceVideos ?? [])];
  const libraryAssets: string[] = [];
  const context: string[] = [];
  const skipped: string[] = [];
  for (const material of materials) {
    if (material.kind === "image") {
      const url = await materialUrlInCompany(deps, material, scope);
      urls.set(material.id, url);
      if (referenceImages.includes(url)) continue;
      if (referenceImages.length >= 6) { skipped.push(`${material.id} (limite de 6 imagens por ideia)`); continue; }
      referenceImages.push(url);
    } else if (material.kind === "video") {
      const url = await materialUrlInCompany(deps, material, scope);
      urls.set(material.id, url);
      if (videoUse === "referencia_de_estilo") {
        if (referenceVideos.some((video) => video.url === url)) continue;
        if (referenceVideos.length >= 3) { skipped.push(`${material.id} (limite de 3 vídeos de referência)`); continue; }
        referenceVideos.push({ url, role: "both", ...(material.caption ? { note: material.caption.slice(0, 600) } : {}) });
      } else {
        const asset = await registerLibraryAsset(deps, scope, material, url, { kind: "video", name: `${idea.title} — vídeo ${material.id.slice(-4)}`, tags: [`ideia:${idea.externalId}`, "vera"], materialType: "video_institucional", aiInstructions: `Gravação enviada pelo cliente para a ideia ${idea.externalId} (${idea.title}).${material.analysis?.description ? ` Conteúdo: ${material.analysis.description.slice(0, 300)}` : ""}`, usagePriority: "preferred" });
        if (asset) libraryAssets.push(asset.id);
      }
    } else if (material.analysis?.transcript || material.analysis?.text || material.analysis?.description) {
      context.push(`${material.kind} ${material.id}`);
    }
  }
  return { referenceImages, referenceVideos, libraryAssets, urls, context, skipped };
}

async function ensureLibrary(deps: VeraMarketingDeps, scope: VeraToolScope) {
  if (!deps.assets) throw new VeraToolError("library_unavailable", "A Biblioteca não está disponível neste ambiente.");
  return (await deps.assets.getLibraryByWorkspace(scope.workspaceId)) ?? deps.assets.createLibrary({ workspaceId: scope.workspaceId });
}

async function registerLibraryAsset(deps: VeraMarketingDeps, scope: VeraToolScope, material: VeraMaterial, url: string, input: { kind: AssetKind; name: string; tags: string[]; materialType?: AssetMaterialType; aiInstructions?: string; usageRule?: string; usagePriority?: AssetUsagePriority }): Promise<AssetRecord | undefined> {
  if (!deps.assets) return undefined;
  const library = await ensureLibrary(deps, scope);
  const objectKey = new URL(url, "http://local").pathname.replace(/^\/+/, "").replace(/^uploads\//, "");
  const existing = (await deps.assets.listAssets(library.id)).find((asset) => (asset.status === "active" || (deps.homologation && asset.tags.includes(HOMOLOGATION_TAG))) && (asset.tags.includes(`vera-material:${material.id}`)));
  if (existing) return existing;
  return deps.assets.registerAsset({
    libraryId: library.id, kind: input.kind,
    name: (deps.homologation ? `${HOMOLOGATION_TITLE_PREFIX} ${input.name}` : input.name).slice(0, 200),
    tags: [...new Set([...input.tags, `vera-material:${material.id}`, ...(deps.homologation ? [HOMOLOGATION_TAG] : [])])],
    // Homologação: nasce arquivado — os motores só leem material "active" da Biblioteca.
    ...(deps.homologation ? { status: "archived" as const } : {}),
    storageRef: { provider: "object_storage", objectKey: objectKey || `${scope.tenantId}/${scope.workspaceId}/vera/${material.id}`, metadata: { url, source: "vera-whatsapp", sha256: material.sha256 ?? "" } },
    ...(input.materialType ? { materialType: input.materialType } : {}),
    ...(input.aiInstructions ? { aiInstructions: input.aiInstructions.slice(0, 2_000) } : {}),
    ...(input.usageRule ? { usageRule: input.usageRule.slice(0, 2_000) } : {}),
    ...(input.usagePriority ? { usagePriority: input.usagePriority } : {}),
  });
}

function postSummary(post: SocialPostView, timezone: string) {
  const first = post.destinations[0];
  return {
    id: post.id, estado: post.state, agendadaPara: localLabel(post.scheduledAt, post.timezone ?? timezone), exigeAprovacao: post.requiresApproval,
    redes: [...new Set(post.destinations.map((destination) => destination.network))],
    destinos: post.destinations.map((destination) => ({ rede: destination.network, estado: destination.state, ...(destination.publishedAt ? { publicadaEm: localLabel(destination.publishedAt, timezone) } : {}), ...(destination.externalUrl ? { link: destination.externalUrl } : {}), ...(destination.problem ? { problema: destination.problem } : {}) })),
    ...(first?.caption ? { legenda: first.caption.slice(0, 240) } : {}),
    midia: (first?.media ?? []).map((media) => media.kind),
  };
}

function requirePosts(deps: VeraMarketingDeps) {
  if (!deps.posts) throw new VeraToolError("publishing_unavailable", "O módulo de publicações não está disponível neste ambiente.");
  return deps.posts;
}

function actor(turn: VeraTurnState, scope: VeraToolScope) {
  return { userId: turn.userId, role: scope.access.role as "owner" | "admin" | "editor" | "viewer", permissions: scope.access.permissions } as never;
}

// ------------------------------------------------------------------------------------------------ empresas

const listCompanies: Tool = {
  name: "listar_empresas", scope: "none", mutates: false,
  description: "Lista as empresas que este usuário pode operar e qual está em contexto na conversa.",
  schema: z.object({}),
  async run({ turn }) {
    return { ok: true, data: { empresaEmContexto: turn.access.find((item) => item.workspaceId === turn.activeWorkspaceId)?.workspaceName ?? null, empresas: turn.access.map((item) => ({ id: item.workspaceId, nome: item.workspaceName, papel: item.role })) } };
  },
};

const setActiveCompany: Tool = {
  name: "definir_empresa_em_contexto", scope: "none", mutates: false,
  description: "Muda a empresa em contexto da conversa (ex.: \"vamos falar agora da CMKV\"). As próximas ações usam essa empresa até o usuário mudar de assunto.",
  schema: z.object({ empresa: z.string().min(1).max(200) }),
  async run({ turn, args }) {
    const resolved = resolveCompany(turn.access, String(args.empresa), undefined);
    if (!resolved.ok) return { ok: false, code: resolved.code, message: resolved.message, data: resolved.options ? { empresas: resolved.options } : undefined };
    turn.activeTenantId = resolved.access.tenantId;
    turn.activeWorkspaceId = resolved.access.workspaceId;
    return { ok: true, data: { empresaEmContexto: resolved.access.workspaceName, id: resolved.access.workspaceId } };
  },
};

// ------------------------------------------------------------------------------------------------ materiais recebidos

const listMaterials: Tool = {
  name: "listar_materiais", scope: "none", mutates: false,
  description: "Lista os arquivos que o usuário enviou pelo WhatsApp (fotos, vídeos, áudios, documentos, links), com o conteúdo interpretado, quando chegaram e onde já foram usados. Use para descobrir quais materiais ele quer dizer com \"essas fotos\", \"aquele vídeo\".",
  schema: z.object({
    status: z.enum(["pendentes", "usados", "todos"]).optional().describe("Padrão: todos os não descartados"),
    tipo: z.enum(["image", "video", "audio", "document", "link"]).optional(),
    desdeDias: z.number().int().min(1).max(120).optional().describe("Só os recebidos nos últimos N dias (padrão 30)"),
    limite: z.number().int().min(1).max(60).optional(),
  }),
  async run({ turn, deps, args }) {
    const since = new Date(turn.now.getTime() - (Number(args.desdeDias ?? 30)) * 86_400_000).toISOString();
    const status = args.status === "pendentes" ? "pending" : args.status === "usados" ? "used" : undefined;
    const items = (await deps.repository.listMaterials(turn.userId, { ...(status ? { status } : {}), sinceIso: since, limit: Number(args.limite ?? 40) }))
      .filter((material) => material.status !== "discarded" && (!args.tipo || material.kind === args.tipo));
    const timezone = turn.access.find((item) => item.workspaceId === turn.activeWorkspaceId)?.timezone ?? deps.defaultTimezone;
    return { ok: true, data: { total: items.length, materiais: items.map((material) => materialSummary(material, timezone)) } };
  },
};

const discardMaterials: Tool = {
  name: "descartar_materiais", scope: "none", mutates: true, claims: "delete",
  description: "Marca materiais recebidos como descartados (não serão mais oferecidos nem usados). O arquivo original segue a política de retenção.",
  schema: z.object({ materialIds: z.array(z.string()).min(1).max(30) }),
  sensitive: { action: "discard_materials", target: (args) => [...(args.materialIds as string[])].sort().join(","), summary: (args) => `descartar ${(args.materialIds as string[]).length} material(is)` },
  async run({ turn, deps, args }) {
    const materials = await deps.repository.getMaterials(turn.userId, args.materialIds as string[]);
    for (const material of materials) await deps.repository.updateMaterial(material.id, { status: "discarded" });
    return { ok: true, data: { descartados: materials.map((material) => material.id) } };
  },
};

// ------------------------------------------------------------------------------------------------ Bolsão

const BENEFIT = z.object({ texto: z.string().min(1).max(400), fonte: z.enum(["cliente", "perfil_da_marca", "catalogo"]).describe("De onde veio a informação: nunca invente benefício.") });

const createIdea: Tool = {
  name: "cadastrar_ideia", scope: "workspace", permission: "asset:update", mutates: true, claims: "idea",
  description: [
    "Cadastra uma ideia (pauta) no Bolsão da empresa, organizada para o Diretor Criativo. Use só quando o usuário quer registrar (não numa conversa exploratória).",
    "Transforme o pedido informal numa pauta comercial útil, SEM inventar preços, condições, produtos, benefícios ou fatos.",
    "Separe: fatosInformados (o que o usuário afirmou), beneficios (com a fonte), restricoes, e sugestoesCriativas (suas ideias, que o Diretor pode ignorar).",
    "Se materialIds vier, os arquivos são vinculados (imagens como referência; vídeos como material da peça na Biblioteca, salvo referência de estilo).",
    "A ferramenta avisa sobre possíveis ideias duplicadas; nesse caso pergunte ao usuário antes de repetir com permitirDuplicada=true.",
  ].join(" "),
  schema: z.object({
    titulo: z.string().min(3).max(160),
    formato: z.enum(["single_image", "carousel", "video"]),
    categoria: z.string().max(80).optional(),
    objetivoComercial: z.string().max(400).optional(),
    publico: z.string().max(400).optional(),
    produtoOuServico: z.string().max(300).optional(),
    contexto: z.string().max(1200).optional().describe("Contexto informado pelo usuário (o porquê, a ocasião)."),
    mensagemPrincipal: z.string().max(400).optional(),
    abordagem: z.string().max(400).optional(),
    direcaoVisual: z.string().max(600).optional(),
    legendaSugerida: z.string().max(2000).optional(),
    chamada: z.string().max(160).optional(),
    dataSugerida: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    validoAte: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("Promoções: último dia em que a pauta pode ir ao ar."),
    prioridade: z.enum(["high", "normal"]).optional(),
    fatosInformados: z.array(z.string().min(1).max(400)).max(20).optional(),
    beneficios: z.array(BENEFIT).max(20).optional(),
    restricoes: z.array(z.string().min(1).max(400)).max(20).optional(),
    sugestoesCriativas: z.object({ conceito: z.array(z.string().max(400)).max(5).optional(), composicao: z.array(z.string().max(400)).max(5).optional(), titulo: z.array(z.string().max(400)).max(5).optional(), legenda: z.array(z.string().max(400)).max(5).optional() }).optional(),
    telasCarrossel: z.array(z.object({ headline: z.string().min(1).max(120), body: z.string().max(400) })).min(2).max(10).optional().describe("Obrigatório para carrossel (2 a 10 telas)."),
    materialIds: z.array(z.string()).max(12).optional(),
    usoDosVideos: VIDEO_USE,
    usarEmOutraEmpresa: z.boolean().optional(),
    permitirDuplicada: z.boolean().optional(),
  }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const existing = (await deps.ideas.listByWorkspace(scope.workspaceId)).filter((idea) => idea.tenantId === scope.tenantId);
    const probe = `${args.titulo} ${args.contexto ?? ""} ${args.mensagemPrincipal ?? ""}`;
    if (!args.permitirDuplicada) {
      const similar = existing.filter((idea) => idea.status !== "archived" && idea.status !== "published")
        .map((idea) => ({ idea, score: Math.max(similarity(String(args.titulo), idea.title), similarity(probe, `${idea.title} ${idea.concept} ${idea.keyMessage}`)) }))
        .filter((item) => item.score >= 0.6).sort((a, b) => b.score - a.score).slice(0, 3);
      if (similar.length) return { ok: false, code: "possible_duplicate", message: "Há ideias parecidas no Bolsão. Pergunte ao usuário se quer complementar uma delas ou criar outra mesmo assim.", data: { parecidas: similar.map((item) => ideaSummary(item.idea, tzOf(scope, deps))) } };
    }
    const materials = args.materialIds ? await loadMaterials(deps, turn, args.materialIds as string[]) : [];
    assertSameCompany(materials, scope, args.usarEmOutraEmpresa as boolean | undefined);
    const externalId = nextManualExternalId(existing.map((idea) => idea.externalId).filter((id) => id.startsWith(`${MANUAL_EXTERNAL_ID_PREFIX}-`)));
    const title = homologationTitle(deps, String(args.titulo));
    const placed = await placeMaterialsInIdea(deps, turn, scope, { title, externalId }, materials, (args.usoDosVideos as "material_da_peca" | "referencia_de_estilo" | undefined) ?? "material_da_peca");
    const transcripts = materials.filter((material) => material.kind === "audio" && material.analysis?.transcript).map((material) => material.analysis!.transcript!.slice(0, 600));
    const creativePrompt = [
      args.produtoOuServico ? `Produto/serviço em foco: ${args.produtoOuServico}.` : "",
      args.contexto ? `Contexto informado pelo cliente: ${args.contexto}` : "",
      transcripts.length ? `Explicação do cliente por áudio (transcrita): ${transcripts.join(" | ")}` : "",
      placed.libraryAssets.length ? `Gravações da empresa para esta pauta estão na Biblioteca (tag ideia:${externalId}).` : "",
    ].filter(Boolean).join("\n").slice(0, 3_500);
    const sugestoes = (args.sugestoesCriativas ?? {}) as Record<string, string[] | undefined>;
    const brief: IdeaBrief = {
      version: 1,
      ...(args.fatosInformados ? { mandatoryInfo: args.fatosInformados as string[] } : {}),
      ...(args.restricoes ? { restrictions: args.restricoes as string[] } : {}),
      ...(args.beneficios ? { benefits: (args.beneficios as Array<{ texto: string; fonte: string }>).map((benefit) => ({ text: benefit.texto, source: benefit.fonte })) } : {}),
      ...(Object.values(sugestoes).some((value) => value?.length) ? { suggestions: { ...(sugestoes.conceito ? { concept: sugestoes.conceito } : {}), ...(sugestoes.composicao ? { composition: sugestoes.composicao } : {}), ...(sugestoes.titulo ? { headline: sugestoes.titulo } : {}), ...(sugestoes.legenda ? { caption: sugestoes.legenda } : {}) } } : {}),
      ...(placed.libraryAssets.length ? { references: placed.libraryAssets.map((id) => `asset:${id}`) } : {}),
      ...(args.validoAte ? { validUntil: String(args.validoAte) } : {}),
    };
    let content: EditorialIdeaContent;
    try {
      content = parseManualEditorialIdea({
        title, format: args.formato, category: args.categoria, commercialObjective: args.objetivoComercial, targetAudience: args.publico,
        concept: args.contexto ?? args.mensagemPrincipal, keyMessage: args.mensagemPrincipal, approach: args.abordagem ?? "Ideia trazida pelo cliente (Vera, WhatsApp)",
        visualDirection: args.direcaoVisual, caption: args.legendaSugerida, cta: args.chamada, priority: args.prioridade ?? "normal",
        ...(args.telasCarrossel ? { carouselScript: args.telasCarrossel } : {}),
        ...(creativePrompt ? { creativePrompt } : {}),
        referenceImages: placed.referenceImages, referenceVideos: placed.referenceVideos, brief,
      }, externalId);
    } catch (error) {
      throw new VeraToolError("invalid_idea", error instanceof Error ? error.message : String(error));
    }
    if (args.dataSugerida) content = { ...content, suggestedDate: String(args.dataSugerida) };
    const { created } = await deps.ideas.importMany({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, ideas: [content], ...(deps.homologation ? { status: "archived" as const } : {}) });
    const idea = (await deps.ideas.listByWorkspace(scope.workspaceId)).find((item) => item.externalId === externalId);
    if (!created || !idea) throw new VeraToolError("idea_not_created", "O Bolsão não confirmou o cadastro.");
    await linkMaterials(deps, materials, scope, { type: "idea", id: idea.id, label: `${externalId} ${idea.title}` }, placed.urls, turn.now);
    await rememberEntity(deps, turn, scope, `Ideia "${idea.title}" (${externalId}) cadastrada no Bolsão da ${scope.access.workspaceName} em ${localLabel(turn.now.toISOString(), tzOf(scope, deps))}${materials.length ? ` com ${materials.length} material(is)` : ""}.`, "idea", idea.id);
    return { ok: true, data: { confirmado: true, ideia: ideaSummary(idea, tzOf(scope, deps)), materiaisVinculados: materials.map((material) => material.id), videosNaBiblioteca: placed.libraryAssets, ...(placed.skipped.length ? { naoVinculados: placed.skipped } : {}), ...(deps.homologation ? { homologacao: "Registro de homologação: cadastrado ARQUIVADO e marcado [HOMOLOGAÇÃO]; não entra no rodízio de produção." } : {}) } };
  },
};

const searchIdeas: Tool = {
  name: "buscar_ideias", scope: "workspace", permission: "asset:read", mutates: false,
  description: "Busca ideias no Bolsão da empresa por texto, status e data de criação (para resolver \"aquela ideia de ontem\").",
  schema: z.object({
    consulta: z.string().max(200).optional(),
    status: z.enum(EDITORIAL_IDEA_STATUSES).optional(),
    criadasNosUltimosDias: z.number().int().min(1).max(365).optional(),
    limite: z.number().int().min(1).max(30).optional(),
  }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const since = args.criadasNosUltimosDias ? turn.now.getTime() - Number(args.criadasNosUltimosDias) * 86_400_000 : 0;
    const query = keywords(String(args.consulta ?? ""));
    const ideas = (await deps.ideas.listByWorkspace(scope.workspaceId))
      .filter((idea) => idea.tenantId === scope.tenantId && (!args.status || idea.status === args.status) && new Date(idea.createdAt).getTime() >= since)
      .map((idea) => {
        const words = new Set(keywords(`${idea.externalId} ${idea.title} ${idea.category} ${idea.concept} ${idea.keyMessage}`));
        return { idea, score: query.length ? query.filter((word) => words.has(word)).length : 1 };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.idea.createdAt.localeCompare(a.idea.createdAt))
      .slice(0, Number(args.limite ?? 12));
    return { ok: true, data: { empresa: scope.access.workspaceName, total: ideas.length, ideias: ideas.map((item) => ideaListItem(item.idea, tzOf(scope, deps))) } };
  },
};

const getIdea: Tool = {
  name: "ver_ideia", scope: "workspace", permission: "asset:read", mutates: false,
  description: "Mostra uma ideia do Bolsão completa (pelo id ou código, ex.: IDEIA-012, CMKV-VITRINE-003).",
  schema: z.object({ ideia: z.string().min(1).max(120) }),
  async run({ deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    return { ok: true, data: ideaDetail(await findIdea(deps, scope, String(args.ideia)), tzOf(scope, deps)) };
  },
};

const updateIdea: Tool = {
  name: "atualizar_ideia", scope: "workspace", permission: "asset:update", mutates: true, claims: "idea",
  description: "Altera campos de uma ideia existente do Bolsão (preserva o resto). Para acrescentar arquivos use vincular_materiais_a_ideia.",
  schema: z.object({
    ideia: z.string().min(1).max(120),
    titulo: z.string().min(3).max(160).optional(),
    objetivoComercial: z.string().max(400).optional(),
    publico: z.string().max(400).optional(),
    mensagemPrincipal: z.string().max(400).optional(),
    conceito: z.string().max(1200).optional(),
    abordagem: z.string().max(400).optional(),
    direcaoVisual: z.string().max(600).optional(),
    legenda: z.string().max(2000).optional(),
    chamada: z.string().max(160).optional(),
    prioridade: z.enum(["high", "normal"]).optional(),
    acrescentarAoContexto: z.string().max(1200).optional().describe("Informação nova do usuário para somar à orientação criativa, sem apagar a anterior."),
    fatosInformadosAdicionais: z.array(z.string().max(400)).max(10).optional(),
    restricoesAdicionais: z.array(z.string().max(400)).max(10).optional(),
  }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const idea = await findIdea(deps, scope, String(args.ideia));
    guardHomologationIdea(deps, idea);
    const brief: IdeaBrief = { version: 1, ...(idea.brief ?? {}) };
    if (args.fatosInformadosAdicionais) brief.mandatoryInfo = [...(brief.mandatoryInfo ?? []), ...(args.fatosInformadosAdicionais as string[])].slice(0, 20);
    if (args.restricoesAdicionais) brief.restrictions = [...(brief.restrictions ?? []), ...(args.restricoesAdicionais as string[])].slice(0, 20);
    const creativePrompt = [idea.creativePrompt ?? "", args.acrescentarAoContexto ? `Complemento do cliente (${localLabel(turn.now.toISOString(), tzOf(scope, deps))}): ${args.acrescentarAoContexto}` : ""].filter(Boolean).join("\n").slice(0, 3_500);
    const content = parseManualEditorialIdea({
      title: args.titulo ? homologationTitle(deps, String(args.titulo)) : idea.title, format: idea.format, category: idea.category, commercialObjective: args.objetivoComercial ?? idea.commercialObjective,
      targetAudience: args.publico ?? idea.targetAudience, concept: args.conceito ?? idea.concept, keyMessage: args.mensagemPrincipal ?? idea.keyMessage,
      approach: args.abordagem ?? idea.approach, visualDirection: args.direcaoVisual ?? idea.visualDirection, narrativeStructure: idea.narrativeStructure,
      caption: args.legenda ?? idea.caption, cta: args.chamada ?? idea.cta, priority: args.prioridade ?? idea.priority,
      ...(idea.carouselScript ? { carouselScript: idea.carouselScript } : {}), ...(idea.videoScript ? { videoScript: idea.videoScript } : {}),
      ...(creativePrompt ? { creativePrompt } : {}), referenceImages: idea.referenceImages ?? [], referenceVideos: idea.referenceVideos ?? [], brief,
    }, idea.externalId);
    const { externalId: _externalId, suggestedDate: _suggested, ...patch } = content;
    const updated = await deps.ideas.replaceContent(scope.workspaceId, idea.id, patch);
    if (!updated) throw new VeraToolError("idea_not_updated", "O Bolsão não confirmou a alteração.");
    await rememberEntity(deps, turn, scope, `Ideia "${updated.title}" (${updated.externalId}) atualizada em ${localLabel(turn.now.toISOString(), tzOf(scope, deps))}.`, "idea", updated.id);
    return { ok: true, data: { confirmado: true, ideia: ideaSummary(updated, tzOf(scope, deps)), ...(idea.status !== "available" ? { aviso: `A ideia está "${EDITORIAL_IDEA_STATUS_LABEL[idea.status]}": a alteração vale para as próximas produções.` } : {}) } };
  },
};

const attachMaterials: Tool = {
  name: "vincular_materiais_a_ideia", scope: "workspace", permission: "asset:update", mutates: true, claims: "idea",
  description: "Acrescenta materiais recebidos a uma ideia EXISTENTE do Bolsão (não cria outra). Imagens viram referência; vídeos vão para a Biblioteca vinculados à ideia (ou referência de estilo).",
  schema: z.object({ ideia: z.string().min(1).max(120), materialIds: z.array(z.string()).min(1).max(12), usoDosVideos: VIDEO_USE, usarEmOutraEmpresa: z.boolean().optional() }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const idea = await findIdea(deps, scope, String(args.ideia));
    guardHomologationIdea(deps, idea);
    const materials = await loadMaterials(deps, turn, args.materialIds as string[]);
    assertSameCompany(materials, scope, args.usarEmOutraEmpresa as boolean | undefined);
    const placed = await placeMaterialsInIdea(deps, turn, scope, idea, materials, (args.usoDosVideos as "material_da_peca" | "referencia_de_estilo" | undefined) ?? "material_da_peca");
    const brief: IdeaBrief = { version: 1, ...(idea.brief ?? {}) };
    if (placed.libraryAssets.length) brief.references = [...new Set([...(brief.references ?? []), ...placed.libraryAssets.map((id) => `asset:${id}`)])].slice(0, 20);
    const content = parseManualEditorialIdea({
      title: idea.title, format: idea.format, category: idea.category, commercialObjective: idea.commercialObjective, targetAudience: idea.targetAudience,
      concept: idea.concept, keyMessage: idea.keyMessage, approach: idea.approach, visualDirection: idea.visualDirection, narrativeStructure: idea.narrativeStructure,
      caption: idea.caption, cta: idea.cta, priority: idea.priority, ...(idea.carouselScript ? { carouselScript: idea.carouselScript } : {}), ...(idea.videoScript ? { videoScript: idea.videoScript } : {}),
      ...(idea.creativePrompt ? { creativePrompt: idea.creativePrompt } : {}), referenceImages: placed.referenceImages, referenceVideos: placed.referenceVideos, brief,
    }, idea.externalId);
    const { externalId: _externalId, suggestedDate: _suggested, ...patch } = content;
    const updated = await deps.ideas.replaceContent(scope.workspaceId, idea.id, patch);
    if (!updated) throw new VeraToolError("idea_not_updated", "O Bolsão não confirmou a alteração.");
    await linkMaterials(deps, materials, scope, { type: "idea", id: idea.id, label: `${idea.externalId} ${idea.title}` }, placed.urls, turn.now);
    await rememberEntity(deps, turn, scope, `${materials.length} material(is) acrescentado(s) à ideia "${idea.title}" (${idea.externalId}) em ${localLabel(turn.now.toISOString(), tzOf(scope, deps))}.`, "idea", idea.id);
    return { ok: true, data: { confirmado: true, ideia: ideaSummary(updated, tzOf(scope, deps)), materiaisVinculados: materials.map((material) => material.id), videosNaBiblioteca: placed.libraryAssets, ...(placed.skipped.length ? { naoVinculados: placed.skipped } : {}) } };
  },
};

const archiveIdea: Tool = {
  name: "arquivar_ideia", scope: "workspace", permission: "asset:update", mutates: true, claims: "delete",
  description: "Arquiva uma ideia do Bolsão (sai do rodízio, mas não é apagada). Prefira arquivar a excluir.",
  schema: z.object({ ideia: z.string().min(1).max(120) }),
  sensitive: { action: "archive_record", target: (args) => `idea:${args.ideia}`, summary: (args) => `arquivar a ideia ${args.ideia}` },
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const idea = await findIdea(deps, scope, String(args.ideia));
    guardHomologationIdea(deps, idea);
    if (idea.status === "in_production") throw new VeraToolError("idea_in_production", "A ideia está em produção agora; não dá para arquivar.");
    const updated = await deps.ideas.update(scope.workspaceId, idea.id, { status: "archived" });
    if (!updated) throw new VeraToolError("idea_not_updated", "O Bolsão não confirmou o arquivamento.");
    await rememberEntity(deps, turn, scope, `Ideia "${idea.title}" (${idea.externalId}) arquivada a pedido do usuário.`, "idea", idea.id);
    return { ok: true, data: { confirmado: true, ideia: ideaSummary(updated, tzOf(scope, deps)) } };
  },
};

const deleteIdea: Tool = {
  name: "excluir_ideia", scope: "workspace", permission: "asset:update", mutates: true, claims: "delete",
  description: "Exclui definitivamente uma ideia do Bolsão. Só para ideias que nunca foram produzidas; para as outras, arquive.",
  schema: z.object({ ideia: z.string().min(1).max(120) }),
  sensitive: { action: "delete_idea", target: (args) => `idea:${args.ideia}`, summary: (args) => `excluir definitivamente a ideia ${args.ideia}` },
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const idea = await findIdea(deps, scope, String(args.ideia));
    guardHomologationIdea(deps, idea);
    if (idea.status !== "available" && idea.status !== "archived") throw new VeraToolError("idea_has_history", `A ideia está "${EDITORIAL_IDEA_STATUS_LABEL[idea.status]}" e tem histórico de produção: arquive em vez de excluir.`);
    const deleted = await deps.ideas.delete(scope.workspaceId, idea.id);
    if (!deleted) throw new VeraToolError("idea_not_deleted", "O Bolsão não confirmou a exclusão.");
    await rememberEntity(deps, turn, scope, `Ideia "${idea.title}" (${idea.externalId}) excluída a pedido do usuário.`, "idea", idea.id);
    return { ok: true, data: { confirmado: true, excluida: { id: idea.id, codigo: idea.externalId, titulo: idea.title } } };
  },
};

// ------------------------------------------------------------------------------------------------ Biblioteca

const saveToLibrary: Tool = {
  name: "guardar_na_biblioteca", scope: "workspace", permission: "asset:create", mutates: true, claims: "library",
  description: [
    "Guarda materiais recebidos na Biblioteca da empresa, com a finalidade dita pelo usuário:",
    "'oficial' (fotos/vídeos oficiais de produtos e da empresa), 'referencia' (referência de estilo, não entra na peça),",
    "'restrito' (NÃO pode ser usado em publicações — informe o motivo), 'futuras_producoes' (disponível para as próximas peças).",
  ].join(" "),
  schema: z.object({
    materialIds: z.array(z.string()).min(1).max(30),
    finalidade: z.enum(["oficial", "referencia", "restrito", "futuras_producoes"]),
    tipoMaterial: z.enum(ASSET_MATERIAL_TYPES).optional(),
    nome: z.string().max(160).optional(),
    regraDeUso: z.string().max(600).optional().describe("Como pode (ou não) ser usado, nas palavras do usuário."),
    quandoUsar: z.string().max(600).optional(),
    tags: z.array(z.string().max(40)).max(10).optional(),
    usarEmOutraEmpresa: z.boolean().optional(),
  }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const materials = await loadMaterials(deps, turn, args.materialIds as string[]);
    assertSameCompany(materials, scope, args.usarEmOutraEmpresa as boolean | undefined);
    const purpose = String(args.finalidade);
    const saved: Array<{ materialId: string; assetId: string }> = [];
    const skipped: string[] = [];
    for (const [index, material] of materials.entries()) {
      if (material.kind === "audio" || material.kind === "link") { skipped.push(`${material.id} (${material.kind} não vai para a Biblioteca)`); continue; }
      const url = await materialUrlInCompany(deps, material, scope);
      const kind: AssetKind = purpose === "referencia" ? "reference" : material.kind === "video" ? "video" : material.kind === "document" ? "document" : args.tipoMaterial === "produto" ? "product" : "photo";
      const materialType: AssetMaterialType | undefined = (args.tipoMaterial as AssetMaterialType | undefined)
        ?? (purpose === "referencia" ? (material.kind === "video" ? "video_referencia" : "referencia_visual") : material.kind === "video" ? "video_institucional" : undefined);
      const usageRule = purpose === "restrito" ? `NÃO USAR EM PUBLICAÇÕES. ${args.regraDeUso ?? "Restrição informada pelo cliente."}` : purpose === "referencia" ? `Somente referência de estilo; não reproduzir na peça. ${args.regraDeUso ?? ""}`.trim() : (args.regraDeUso as string | undefined);
      const usagePriority: AssetUsagePriority = purpose === "restrito" ? "on_request" : purpose === "oficial" ? "preferred" : "automatic";
      const asset = await registerLibraryAsset(deps, scope, material, url, {
        kind, name: String(args.nome ?? material.caption ?? material.originalName ?? `${purpose} ${material.kind}`).slice(0, 150) + (materials.length > 1 ? ` (${index + 1})` : ""),
        tags: [...((args.tags as string[] | undefined) ?? []), `finalidade:${purpose}`, "vera"], ...(materialType ? { materialType } : {}),
        ...(usageRule ? { usageRule } : {}), ...(args.quandoUsar ? { aiInstructions: String(args.quandoUsar) } : material.analysis?.description ? { aiInstructions: `Conteúdo: ${material.analysis.description.slice(0, 400)}` } : {}), usagePriority,
      });
      if (!asset) throw new VeraToolError("library_unavailable", "A Biblioteca não está disponível neste ambiente.");
      saved.push({ materialId: material.id, assetId: asset.id });
      await linkMaterials(deps, [material], scope, { type: "library_asset", id: asset.id, label: purpose }, new Map([[material.id, url]]), turn.now);
    }
    if (saved.length) await rememberEntity(deps, turn, scope, `${saved.length} material(is) guardado(s) na Biblioteca da ${scope.access.workspaceName} como "${purpose}".`, "library", saved.map((item) => item.assetId).join(","));
    return { ok: true, data: { confirmado: saved.length > 0, guardados: saved, ...(skipped.length ? { ignorados: skipped } : {}) } };
  },
};

const searchLibrary: Tool = {
  name: "buscar_na_biblioteca", scope: "workspace", permission: "asset:read", mutates: false,
  description: "Consulta os materiais ativos da Biblioteca da empresa (nome, tipo, regra de uso).",
  schema: z.object({ consulta: z.string().max(120).optional(), limite: z.number().int().min(1).max(40).optional() }),
  async run({ deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const library = deps.assets ? await deps.assets.getLibraryByWorkspace(scope.workspaceId) : undefined;
    if (!library || !deps.assets) return { ok: true, data: { total: 0, materiais: [] } };
    const query = keywords(String(args.consulta ?? ""));
    const assets = (await deps.assets.listAssets(library.id)).filter((asset) => asset.status === "active" || (deps.homologation && asset.tags.includes(HOMOLOGATION_TAG)))
      .filter((asset) => !query.length || query.some((word) => keywords(`${asset.name} ${asset.tags.join(" ")} ${asset.materialType ?? ""} ${asset.kind}`).includes(word)))
      .slice(0, Number(args.limite ?? 20));
    return { ok: true, data: { total: assets.length, materiais: assets.map((asset) => ({ id: asset.id, nome: asset.name, tipo: asset.kind, tipoMaterial: asset.materialType, regraDeUso: asset.usageRule, prioridade: asset.usagePriority, tags: asset.tags, ...(asset.tags.includes(HOMOLOGATION_TAG) ? { homologacao: true } : {}) })) } };
  },
};

const updateLibraryAsset: Tool = {
  name: "ajustar_material_da_biblioteca", scope: "workspace", permission: "asset:update", mutates: true, claims: "library",
  description: "Muda a regra de uso de um material da Biblioteca (ex.: \"essa imagem não pode ser usada\") ou arquiva o material.",
  schema: z.object({ assetId: z.string().min(1), regraDeUso: z.string().max(600).optional(), proibirEmPublicacoes: z.boolean().optional(), prioridade: z.enum(ASSET_USAGE_PRIORITIES).optional(), arquivar: z.boolean().optional() }),
  sensitive: undefined,
  async run({ deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    if (!deps.assets) throw new VeraToolError("library_unavailable", "A Biblioteca não está disponível neste ambiente.");
    const library = await deps.assets.getLibraryByWorkspace(scope.workspaceId);
    const asset = await deps.assets.getAsset(String(args.assetId));
    if (!library || !asset || asset.libraryId !== library.id) throw new VeraToolError("asset_not_found", "Material não encontrado na Biblioteca desta empresa.");
    if (deps.homologation && !asset.tags.includes(HOMOLOGATION_TAG)) throw new VeraToolError("capability_unavailable", "Nesta fase de homologação a Vera não altera materiais reais da Biblioteca (os motores usam esses materiais). Só os materiais guardados na homologação podem ser ajustados.");
    if (args.arquivar) {
      const archived = await deps.assets.archiveAsset(asset.id);
      return { ok: true, data: { confirmado: true, id: archived.id, status: archived.status } };
    }
    const usageRule = args.proibirEmPublicacoes ? `NÃO USAR EM PUBLICAÇÕES. ${args.regraDeUso ?? ""}`.trim() : (args.regraDeUso as string | undefined);
    const updated = await deps.assets.updateAsset(asset.id, { ...(usageRule ? { usageRule } : {}), ...(args.proibirEmPublicacoes ? { usagePriority: "on_request" as const } : args.prioridade ? { usagePriority: args.prioridade as AssetUsagePriority } : {}) });
    return { ok: true, data: { confirmado: true, id: updated.id, regraDeUso: updated.usageRule, prioridade: updated.usagePriority } };
  },
};

// ------------------------------------------------------------------------------------------------ empresa e catálogo

const companyProfile: Tool = {
  name: "ver_perfil_da_empresa", scope: "workspace", permission: "asset:read", mutates: false,
  description: "Lê o Perfil da Marca (posicionamento, público, produtos/serviços, diferenciais, tom de voz) — a inteligência permanente da empresa.",
  schema: z.object({}),
  async run({ deps, scope: maybe }) {
    const scope = requireScope(maybe);
    const profile = deps.brand ? await deps.brand.get({ tenantId: scope.tenantId, workspaceId: scope.workspaceId }) : undefined;
    return { ok: true, data: { empresa: scope.access.workspaceName, perfil: profile ?? null } };
  },
};

const addCompanyKnowledge: Tool = {
  name: "registrar_informacao_da_empresa", scope: "workspace", permission: "asset:update", mutates: true, claims: "company",
  description: [
    "Registra uma informação sobre a empresa. 'permanente' vai para o Perfil da Marca (ex.: \"agora também fabricamos camisetas para empresas\").",
    "'temporaria' (promoção, condição com prazo) NÃO vai para o perfil: fica como memória da empresa com validade.",
    "Só use quando o usuário quer que a Vorix passe a saber disso; nunca registre opinião de conversa como fato da empresa.",
  ].join(" "),
  schema: z.object({
    texto: z.string().min(3).max(800),
    tipo: z.enum(["permanente", "temporaria"]),
    area: z.enum(["produtos_servicos", "diferenciais", "publico", "posicionamento", "geral"]).optional(),
    validoAte: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    if (args.tipo === "temporaria") {
      const expiresAt = args.validoAte ? new Date(`${args.validoAte}T23:59:59-03:00`).toISOString() : new Date(turn.now.getTime() + 30 * 86_400_000).toISOString();
      await deps.repository.addMemory({ id: deps.idGenerator(), userId: turn.userId, tenantId: scope.tenantId, workspaceId: scope.workspaceId, kind: "note", text: `[${scope.access.workspaceName}, temporário até ${expiresAt.slice(0, 10)}] ${args.texto}`, importance: 2, expiresAt, createdAt: turn.now.toISOString() });
      return { ok: true, data: { confirmado: true, onde: "memória temporária da empresa (não altera o Perfil da Marca)", validoAte: expiresAt.slice(0, 10) } };
    }
    if (deps.homologation) throw new VeraToolError("capability_unavailable", "Nesta fase de homologação a Vera não grava no Perfil da Marca (os motores criativos leem o perfil). Ofereça guardar como informação temporária (memória da empresa) e avise que o registro permanente fica para depois da homologação.");
    if (!deps.brand) throw new VeraToolError("brand_unavailable", "O Perfil da Marca não está disponível neste ambiente.");
    await deps.brand.addPermanent({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, area: (args.area as "geral" | undefined) ?? "geral", text: String(args.texto), actorUserId: turn.userId });
    return { ok: true, data: { confirmado: true, onde: "Perfil da Marca", area: args.area ?? "geral" } };
  },
};

const listProducts: Tool = {
  name: "listar_produtos", scope: "workspace", permission: "product:read", mutates: false,
  description: "Consulta o catálogo de produtos da empresa (nome, código, categoria, preço cadastrado). Use os dados reais; nunca invente preço.",
  schema: z.object({ consulta: z.string().max(120).optional(), limite: z.number().int().min(1).max(40).optional() }),
  async run({ deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    if (!deps.products) return { ok: false, code: "catalog_unavailable", message: "O catálogo não está disponível neste ambiente." };
    const products = (await deps.products.list({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, ...(args.consulta ? { search: String(args.consulta) } : {}) })).slice(0, Number(args.limite ?? 20));
    return { ok: true, data: { total: products.length, produtos: products.map((product) => ({ id: product.id, nome: product.name, codigo: product.code, categoria: product.category, ativo: product.active, ...(typeof product.priceCents === "number" ? { preco: (product.priceCents / 100).toFixed(2) } : {}) })) } };
  },
};


const commercialData: Tool = {
  name: "consultar_dados_comerciais", scope: "workspace", permission: "product:read", mutates: false,
  description: [
    "Consulta dados comerciais REAIS da empresa para uma pauta: catálogo da Vorix, fontes públicas do site da própria empresa (ex.: comparador de preços) e marketplaces conectados.",
    "Use ANTES de pedir peça que cite preço, oferta, desconto, comparação ou característica comercial. Devolve, por produto, o fato pronto (com fonte e hora) para atualizar_ideia.fatosInformadosAdicionais.",
    "somenteComparacoesReais: só produtos que a fonte comparou de verdade entre lojas. Nunca complete com preço que não veio daqui.",
  ].join(" "),
  schema: z.object({ consulta: z.string().min(2).max(120), somenteComparacoesReais: z.boolean().optional(), limite: z.number().int().min(1).max(8).optional() }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const query = String(args.consulta).trim();
    const limit = Number(args.limite ?? 5);
    const onlyComparisons = args.somenteComparacoesReais === true;
    const tz = tzOf(scope, deps);
    const consultedLabel = localLabel(turn.now.toISOString(), tz) ?? turn.now.toISOString().slice(0, 16).replace("T", " ");
    const catalog = deps.products && !onlyComparisons
      ? (await deps.products.list({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, search: query }).catch(() => []))
        .filter((product) => product.active && typeof product.priceCents === "number").slice(0, limit)
      : [];
    const sources = deps.commercial ? await deps.commercial.search({ tenantId: scope.tenantId, workspaceId: scope.workspaceId }, { query, limit, onlyComparisons, now: turn.now }).catch(() => []) : [];
    const catalogProducts = catalog.map((product) => {
      const price = (product.priceCents ?? 0) / 100;
      const item: CommercialProduct = { name: product.name, offers: [{ store: "o catálogo", price }], realComparison: false, trusted: true };
      return { produto: product.name, ofertas: [{ loja: "catálogo", preco: priceBR(price) }], fatoParaPauta: offerFact(item, "catálogo da empresa na Vorix", consultedLabel) };
    });
    const catalogSource = catalogProducts.length ? [{ fonte: "catálogo da Vorix", situacao: "ok", produtos: catalogProducts }] : [];
    const fontes = [
      ...catalogSource,
      ...sources.map((source) => ({
        fonte: source.source, situacao: source.status, ...(source.note ? { observacao: source.note } : {}),
        produtos: source.products.slice(0, limit).map((product) => ({
          produto: product.name, ...(product.category ? { categoria: product.category } : {}),
          ofertas: product.offers.map((offer) => ({ loja: offer.store, preco: priceBR(offer.price) })),
          comparacaoReal: product.realComparison, precoConfiavel: product.trusted,
          fatoParaPauta: offerFact(product, source.source, localLabel(source.consultedAt, tz) ?? consultedLabel),
        })),
      })),
    ];
    const found = fontes.some((fonte) => fonte.produtos.length > 0);
    return { ok: true, data: {
      consulta: query, consultadoEm: consultedLabel, encontrou: found, fontes,
      ...(!deps.products && !sources.length ? { semFontes: "Esta empresa não tem catálogo nem fonte comercial configurada na Vorix." } : {}),
      orientacao: found
        ? "Use só estes valores, como estão. Para a peça citar, registre o fatoParaPauta escolhido em atualizar_ideia.fatosInformadosAdicionais (com a fonte e a hora) e diga na legenda que os preços podem mudar."
        : "Nada encontrado: não invente valores. Explique ao cliente e proponha uma alternativa sem números (benefício, dica de compra, convite para conferir no site/link).",
    } };
  },
};

// ------------------------------------------------------------------------------------------------ produção

/** Encerra a tarefa de "só avisar" que acompanha o mesmo pedido/peça (substituída por um encadeamento novo). */
async function replaceNotifyTasks(deps: VeraMarketingDeps, turn: VeraTurnState, match: (task: VeraTask) => boolean) {
  for (const task of await deps.repository.listTasks(turn.userId, "waiting")) {
    if (task.action.type === "notify" && match(task)) await deps.repository.updateTask(task.id, { status: "cancelled", completedAt: turn.now.toISOString(), result: { motivo: "substituída por um encadeamento novo" } }, turn.now.toISOString());
  }
}

const PRODUCIBLE_FORMATS = ["single_image", "carousel", "video"] as const;

const requestProduction: Tool = {
  name: "pedir_producao", scope: "workspace", permission: "publication:create", mutates: true, claims: "production",
  description: [
    "Pede a produção de uma ideia DISPONÍVEL do Bolsão pelo motor oficial da Vorix (o mesmo piloto diário: Diretor Criativo, Quality Gates, aprovação pelo WhatsApp).",
    "Formato = o formato da ideia (imagem ou carrossel); para outro formato, atualize a ideia antes. Ajustes de conteúdo também entram na ideia ANTES do pedido (atualizar_ideia).",
    "A peça fica pronta em geral em 15 a 45 minutos e chega ao WhatsApp como pedido de aprovação com código; nada é publicado sem a aprovação explícita do cliente.",
    "publicarEm (opcional): quando o cliente quer publicar SE aprovar — a Vera acompanha e agenda nesse horário depois da aprovação. Sem publicarEm, a peça usa o horário editorial reservado (12h ou 19h) e o cliente pode reagendar.",
    "O pedido já fica acompanhado: o cliente é avisado quando a peça ficar pronta ou se a produção falhar. Pedido repetido da mesma ideia e formato não duplica.",
  ].join(" "),
  schema: z.object({
    ideia: z.string().min(1).max(120),
    formato: z.enum(PRODUCIBLE_FORMATS).optional().describe("Padrão: o formato da ideia."),
    publicarEm: LOCAL_DATETIME.optional().describe("Se aprovar, publicar neste dia/horário (local da empresa, até 7 dias)."),
  }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const allowed = deps.production.workspaces === "all" || deps.production.workspaces.includes(scope.workspaceId);
    if (!allowed) return { ok: false, code: "production_unavailable", message: `A produção sob demanda ainda não está liberada para ${scope.access.workspaceName}.` };
    const idea = await findIdea(deps, scope, String(args.ideia));
    const format = (args.formato as (typeof PRODUCIBLE_FORMATS)[number] | undefined) ?? (idea.format as (typeof PRODUCIBLE_FORMATS)[number]);
    if (format === "video" && !deps.production.video) {
      return { ok: false, code: "capability_unavailable", message: "A produção de vídeo sob demanda está pausada enquanto o motor de vídeo passa pela investigação criativa. Imagem e carrossel estão liberados; a ideia pode ficar pronta no Bolsão para o vídeo depois." };
    }
    if (!PRODUCIBLE_FORMATS.includes(format)) throw new VeraToolError("format_not_producible", `Formato "${idea.format}" não tem produção sob demanda.`);
    if (format !== idea.format) throw new VeraToolError("format_mismatch", `A ideia está como ${idea.format}. Para produzir em ${format}, atualize o formato da ideia primeiro (e as telas, se for carrossel).`);
    if (idea.status !== "available") throw new VeraToolError("idea_not_available", `A ideia está "${EDITORIAL_IDEA_STATUS_LABEL[idea.status]}": só ideias disponíveis entram em produção${idea.status === "in_production" || idea.status === "produced" ? " (ela já está em produção ou aguardando aprovação; veja o andamento ou as aprovações pendentes)" : ""}.`);
    if (format === "carousel" && !idea.carouselScript?.length) throw new VeraToolError("carousel_without_slides", "Para carrossel, a ideia precisa das telas (atualize a ideia com as telas primeiro).");
    // Pauta que depende de preço/oferta/comparação sem nenhum valor real registrado: o motor barraria o número inventado
    // (ou a peça sairia sem o que promete). Para ANTES de gastar com a produção e devolve o caminho certo.
    const gap = commercialDataGap(idea);
    if (gap) return { ok: false, code: "commercial_data_missing", message: `A pauta depende de dado comercial ("${gap}"), mas não tem nenhum preço ou oferta real registrado. Antes de pedir: consulte consultar_dados_comerciais e, com o cliente de acordo, registre os dados encontrados (com fonte e hora) em atualizar_ideia.fatosInformadosAdicionais — ou ajuste a pauta para não depender de números. Explique isso ao cliente em linguagem simples; não peça a produção ainda.` };
    const tz = tzOf(scope, deps);
    let targetLocal: string | undefined;
    if (args.publicarEm) {
      const target = Date.parse(futureUtc(String(args.publicarEm), tz, turn.now));
      if (target - turn.now.getTime() > 7 * 86_400_000) throw new VeraToolError("target_too_far", "Para produção sob demanda, o horário de publicação pode ser de até 7 dias à frente.");
      if (target - turn.now.getTime() < 90 * 60_000) throw new VeraToolError("target_too_soon", "A produção e a aprovação levam um tempo: escolha um horário pelo menos 1h30 à frente.");
      targetLocal = String(args.publicarEm);
    }
    if (idea.scheduledDate && targetLocal && targetLocal.slice(0, 10) < idea.scheduledDate) throw new VeraToolError("before_idea_date", `A ideia está marcada para ${idea.scheduledDate}; escolha um horário a partir desse dia ou ajuste a data da ideia.`);
    const since = new Date(turn.now.getTime() - 86_400_000).toISOString();
    const count = await deps.repository.countProductionRequestsSince(scope.workspaceId, since);
    if (count >= deps.production.maxPerDay) return { ok: false, code: "production_daily_limit", message: `Limite diário de pedidos de produção da empresa atingido (${deps.production.maxPerDay} em 24 h).` };
    const { request, existing } = await deps.repository.createProductionRequest({
      id: deps.idGenerator(), tenantId: scope.tenantId, workspaceId: scope.workspaceId, ideaId: idea.id, format, quantity: 1,
      requestedBy: turn.userId, source: "vera", approvalOnly: false, status: "pending", publicationIds: [], createdAt: turn.now.toISOString(),
      ...(targetLocal ? { targetLocal } : {}),
    });
    if (!existing) {
      await rememberEntity(deps, turn, scope, `Produção pedida: ideia "${idea.title}" (${idea.externalId}) em ${format}${targetLocal ? `, publicar em ${targetLocal} se aprovada` : ""}, pedido ${request.id}.`, "production_request", request.id);
      const action: VeraTask["action"] = targetLocal ? { type: "schedule_publication", localDateTime: targetLocal, timezone: tz } : { type: "notify" };
      await deps.repository.createTask({ id: deps.idGenerator(), conversationId: turn.conversation.id, userId: turn.userId, tenantId: scope.tenantId, workspaceId: scope.workspaceId, status: "waiting", description: `${targetLocal ? `produzir "${idea.title}" e, se aprovada, agendar para ${targetLocal}` : `avisar quando "${idea.title}" ficar pronta`}`, waitingFor: { type: "production", requestId: request.id }, action, attempts: 0, createdAt: turn.now.toISOString(), updatedAt: turn.now.toISOString() });
    }
    return { ok: true, data: { confirmado: true, jaExistia: existing, pedido: { id: request.id, status: request.status, formato: request.format, ideia: idea.externalId, ...(request.targetLocal ? { publicarSeAprovadaEm: request.targetLocal } : {}) }, observacao: existing ? "Já havia um pedido aberto para esta ideia e formato; sigo acompanhando o mesmo." : `Pedido na fila do motor oficial. Aviso quando a peça ficar pronta (ela chega aqui como pedido de aprovação com código)${targetLocal ? " e, se aprovada, agendo no horário combinado" : ""}.` } };
  },
};

const productionStatus: Tool = {
  name: "ver_andamento_da_producao", scope: "workspace", permission: "publication:read", mutates: false,
  description: "Mostra o andamento REAL dos pedidos de produção da empresa: pending = na fila; claimed = em produção no motor; done = pronta e enviada para aprovação; failed = não concluída (com o motivo). Também o estado das ideias.",
  schema: z.object({ pedido: z.string().optional(), limite: z.number().int().min(1).max(20).optional() }),
  async run({ deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const requests = args.pedido
      ? [await deps.repository.getProductionRequest(scope.tenantId, scope.workspaceId, String(args.pedido))].filter((item): item is NonNullable<typeof item> => Boolean(item))
      : await deps.repository.listProductionRequests(scope.tenantId, scope.workspaceId, Number(args.limite ?? 10));
    const tz = tzOf(scope, deps);
    const rows = [];
    for (const request of requests) {
      const idea = await deps.ideas.get(scope.workspaceId, request.ideaId);
      rows.push({ id: request.id, status: request.status, formato: request.format, pedidoEm: localLabel(request.createdAt, tz), ...(request.detail ? { andamento: request.detail } : {}), ...(request.plannedSlot ? { horarioReservado: request.plannedSlot } : {}), ...(request.targetLocal ? { publicarSeAprovadaEm: request.targetLocal } : {}), ...(request.completedAt ? { concluidoEm: localLabel(request.completedAt, tz) } : {}), ...(request.status === "failed" || request.status === "cancelled" ? (() => { const failure = explainProductionFailure(request.error); return { motivo: failure.explanation, comoResolver: failure.suggestion, tipoDeFalha: failure.category }; })() : {}), publicacoes: request.publicationIds, ideia: idea ? { codigo: idea.externalId, titulo: idea.title, status: EDITORIAL_IDEA_STATUS_LABEL[idea.status] } : null });
    }
    return { ok: true, data: { pedidos: rows } };
  },
};

// ------------------------------------------------------------------------------------------------ aprovação

const listApprovals: Tool = {
  name: "listar_aprovacoes_pendentes", scope: "workspace", permission: "publication:read", mutates: false,
  description: "Lista as peças aguardando a decisão do usuário (pedidos de aprovação enviados pelo WhatsApp), com código, legenda e horário previsto.",
  schema: z.object({}),
  async run({ turn, deps, scope: maybe }) {
    const scope = requireScope(maybe);
    if (!deps.approvals) return { ok: true, data: { pendentes: [] } };
    const open = (await deps.approvals.listRecent(scope.tenantId, 60)).filter((request) => request.workspaceId === scope.workspaceId && request.status === "sent");
    const tz = tzOf(scope, deps);
    const rows = [];
    for (const request of open) {
      const post = deps.posts ? await deps.posts.get({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, postId: request.publicationId }).catch(() => undefined) : undefined;
      const origin = deps.publicationOrigin ? await deps.publicationOrigin({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, postId: request.publicationId }).catch(() => undefined) : undefined;
      rows.push({ pedidoId: request.id, codigo: request.code, publicacao: request.publicationId, enviadoEm: localLabel(request.sentAt, tz), somenteAprovacao: origin?.approvalOnly ?? false, aprovadorEhEsteUsuario: request.approverUserId === turn.userId, ...(post ? { publicacaoAtual: postSummary(post, tz) } : {}) });
    }
    return { ok: true, data: { pendentes: rows } };
  },
};

const decideApproval: Tool = {
  name: "decidir_aprovacao", scope: "workspace", permission: "publication:approve", mutates: true, claims: "approval",
  description: [
    "Registra a decisão do usuário sobre uma peça aguardando aprovação, pelo MESMO fluxo oficial das respostas 1/2. Pedido de refação/ajuste de uma peça pendente = reprovar com o motivo (o fluxo oficial refaz a mesma ideia).",
    "Aprovar exige a frase do usuário em 'autorizacao'. Reprovar exige 'motivoLiteral': as palavras EXATAS do usuário sobre o que mudar",
    "(nunca resuma nem reescreva; você pode acrescentar 'complemento' com o contexto que entendeu). O sistema aplica em segundos e",
    "envia a confirmação oficial. Atenção: em peça 'somente aprovação', aprovar NÃO publica.",
  ].join(" "),
  schema: z.object({
    pedido: z.string().min(1).max(80).describe("Código (ex.: XB2E) ou id do pedido de aprovação."),
    decisao: z.enum(["aprovar", "reprovar"]),
    motivoLiteral: z.string().max(12_000).optional(),
    complemento: z.string().max(2_000).optional(),
    autorizacao: z.string().max(300).optional(),
  }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    if (!deps.approvals) throw new VeraToolError("approvals_unavailable", "A aprovação pelo WhatsApp não está ativa nesta conta.");
    const key = String(args.pedido).trim();
    const request = (await deps.approvals.listRecent(scope.tenantId, 100)).find((item) => item.workspaceId === scope.workspaceId && (item.id === key || item.code.toUpperCase() === key.toUpperCase()));
    if (!request) throw new VeraToolError("approval_not_found", `Pedido de aprovação "${key}" não encontrado em ${scope.access.workspaceName}.`);
    if (request.status !== "sent") throw new VeraToolError("approval_closed", `O pedido ${request.code} já foi decidido ou encerrado (estado: ${request.status}).`);
    let reason: string | undefined;
    if (args.decisao === "aprovar") {
      const { verifyAuthorizationQuote } = await import("../../../domain/vera/vera.model.js");
      const verdict = verifyAuthorizationQuote({ action: "approve_publication", target: request.id, quote: args.autorizacao as string | undefined, userTexts: turn.userTexts, pendingConfirmation: turn.conversation.pendingConfirmation, workspaceId: scope.workspaceId, now: turn.now });
      if (!verdict.ok) {
        turn.pendingConfirmation = { action: "approve_publication", target: request.id, summary: `aprovar a peça ${request.code}`, askedAt: turn.now.toISOString(), workspaceId: scope.workspaceId };
        return { ok: false, code: "needs_confirmation", message: `Aprovação NÃO registrada (${verdict.reason}). Confirme com o usuário se ele aprova a peça ${request.code}.` };
      }
    } else {
      const literal = String(args.motivoLiteral ?? "").trim();
      if (literal) {
        const present = turn.userTexts.some((text) => normalizeForMatch(text).includes(normalizeForMatch(literal)));
        if (!present) return { ok: false, code: "reason_not_literal", message: "motivoLiteral precisa ser o trecho exato que o usuário escreveu/falou neste turno (o motivo é preservado sem reescrita)." };
      }
      reason = [literal, args.complemento ? `Contexto entendido pela assistente: ${args.complemento}` : ""].filter(Boolean).join("\n") || undefined;
    }
    const decided = await deps.approvals.decideRequest(request.id, args.decisao === "aprovar" ? "approve" : "reject", reason, turn.now.toISOString());
    if (!decided) throw new VeraToolError("approval_closed", `O pedido ${request.code} já tinha sido decidido.`);
    const origin = deps.publicationOrigin ? await deps.publicationOrigin({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, postId: request.publicationId }).catch(() => undefined) : undefined;
    const isVideo = args.decisao === "reprovar" && deps.posts
      ? await deps.posts.get({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, postId: request.publicationId }).then((post) => post.destinations.some((destination) => destination.media?.some((media) => media.kind === "video"))).catch(() => false)
      : false;
    await rememberEntity(deps, turn, scope, `Peça ${request.code} (publicação ${request.publicationId}) ${args.decisao === "aprovar" ? "aprovada" : `reprovada: ${reason ?? "sem motivo"}`} pelo usuário.`, "publication", request.publicationId);
    return { ok: true, data: { confirmado: true, decisaoRegistrada: args.decisao, codigo: request.code, publicacao: request.publicationId, somenteAprovacao: origin?.approvalOnly ?? false, observacao: "Decisão registrada no fluxo oficial; o sistema aplica em até ~10 s e envia a confirmação oficial ao aprovador. Reprovação com motivo = pedido de refação pelo fluxo oficial da marca.", ...(isVideo && !deps.production.video ? { refacaoDeVideo: "A refação automática de vídeo está pausada durante a investigação do motor: o pedido fica registrado com o motivo e retido, sem rodar sozinho." } : {}) } };
  },
};

// ------------------------------------------------------------------------------------------------ publicações

const listPublications: Tool = {
  name: "listar_publicacoes", scope: "workspace", permission: "publication:read", mutates: false,
  description: "Mostra as publicações da empresa num período (agendadas, aguardando aprovação, publicadas, com falha).",
  schema: z.object({ de: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), ate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), limite: z.number().int().min(1).max(60).optional() }),
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const posts = requirePosts(deps);
    const tz = tzOf(scope, deps);
    const from = args.de ? zonedTimeToUtc(`${args.de}T00:00`, tz) : new Date(turn.now.getTime() - 86_400_000).toISOString();
    const to = args.ate ? zonedTimeToUtc(`${args.ate}T23:59`, tz) : new Date(turn.now.getTime() + 8 * 86_400_000).toISOString();
    const list = await posts.calendar({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, from, to, limit: Number(args.limite ?? 40) });
    return { ok: true, data: { empresa: scope.access.workspaceName, fuso: tz, total: list.length, publicacoes: list.map((post) => postSummary(post, tz)) } };
  },
};

const getPublication: Tool = {
  name: "ver_publicacao", scope: "workspace", permission: "publication:read", mutates: false,
  description: "Estado REAL de uma publicação (por rede): use para confirmar se foi publicada, agendada ou falhou.",
  schema: z.object({ publicacao: z.string().min(1) }),
  async run({ deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const post = await requirePosts(deps).get({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, postId: String(args.publicacao) });
    return { ok: true, data: postSummary(post, tzOf(scope, deps)) };
  },
};

const reschedulePublication: Tool = {
  name: "reagendar_publicacao", scope: "workspace", permission: "publication:create", mutates: true, claims: "schedule",
  description: "Muda o dia/horário de uma publicação já agendada (horário local da empresa, AAAA-MM-DDTHH:mm).",
  schema: z.object({ publicacao: z.string().min(1), dataHoraLocal: LOCAL_DATETIME }),
  sensitive: { action: "reschedule_publication", target: (args) => `post:${args.publicacao}`, summary: (args) => `mudar a publicação ${args.publicacao} para ${args.dataHoraLocal}` },
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const tz = tzOf(scope, deps);
    futureUtc(String(args.dataHoraLocal), tz, turn.now);
    const post = await requirePosts(deps).reschedule({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, postId: String(args.publicacao), localDateTime: String(args.dataHoraLocal), timezone: tz, actor: actor(turn, scope) });
    await rememberEntity(deps, turn, scope, `Publicação ${post.id} reagendada para ${localLabel(post.scheduledAt, tz)}.`, "publication", post.id);
    return { ok: true, data: { confirmado: true, publicacao: postSummary(post, tz) } };
  },
};

const cancelPublication: Tool = {
  name: "cancelar_publicacao", scope: "workspace", permission: "publication:cancel", mutates: true, claims: "cancel",
  description: "Cancela uma publicação agendada ou aguardando aprovação (não apaga o que já foi ao ar).",
  schema: z.object({ publicacao: z.string().min(1) }),
  sensitive: { action: "cancel_publication", target: (args) => `post:${args.publicacao}`, summary: (args) => `cancelar a publicação ${args.publicacao}` },
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const post = await requirePosts(deps).cancel({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, postId: String(args.publicacao), actor: actor(turn, scope) });
    await rememberEntity(deps, turn, scope, `Publicação ${post.id} cancelada a pedido do usuário.`, "publication", post.id);
    return { ok: true, data: { confirmado: post.state === "CANCELLED", publicacao: postSummary(post, tzOf(scope, deps)) } };
  },
};

const publishNow: Tool = {
  name: "publicar_agora", scope: "workspace", permission: "publication:publish", mutates: true, claims: "publish",
  description: "Envia AGORA uma publicação já aprovada para as redes. O resultado pode demorar: só diga que publicou quando o estado for PUBLISHED.",
  schema: z.object({ publicacao: z.string().min(1) }),
  sensitive: { action: "publish_now", target: (args) => `post:${args.publicacao}`, summary: (args) => `publicar agora a publicação ${args.publicacao}` },
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const posts = requirePosts(deps);
    const key = { tenantId: scope.tenantId, workspaceId: scope.workspaceId, postId: String(args.publicacao) };
    const origin = deps.publicationOrigin ? await deps.publicationOrigin(key).catch(() => undefined) : undefined;
    if (origin?.approvalOnly) throw new VeraToolError("approval_only", "Essa peça foi enviada SOMENTE para aprovação: ela não é publicada por este fluxo.");
    const current = await posts.get(key);
    if (current.state === "AWAITING_APPROVAL") throw new VeraToolError("awaiting_approval", "A publicação ainda aguarda aprovação. Aprove primeiro (decidir_aprovacao) e depois publique.");
    if (current.state === "PUBLISHED") return { ok: true, data: { confirmado: true, jaPublicada: true, publicacao: postSummary(current, tzOf(scope, deps)) } };
    const post = await posts.publishNow({ ...key, actor: actor(turn, scope) });
    const published = post.state === "PUBLISHED";
    if (!published) {
      await deps.repository.createTask({ id: deps.idGenerator(), conversationId: turn.conversation.id, userId: turn.userId, tenantId: scope.tenantId, workspaceId: scope.workspaceId, status: "waiting", description: `avisar o resultado da publicação ${post.id}`, waitingFor: { type: "publication", publicationId: post.id }, action: { type: "notify" }, attempts: 0, createdAt: turn.now.toISOString(), updatedAt: turn.now.toISOString() });
    }
    return { ok: true, data: { confirmado: published, estado: post.state, publicacao: postSummary(post, tzOf(scope, deps)), observacao: published ? "Publicada nas redes." : "Enviada para publicação; aguardando a confirmação das redes. Vou avisar o resultado real." } };
  },
};

function chooseFormat(options: Awaited<ReturnType<SocialPostService["composerOptions"]>>[number], kind: "image" | "video", count: number): SocialPostFormat | undefined {
  const preferred: SocialPostFormat[] = kind === "video" ? ["reel", "feed_video", "short_video"] : count > 1 ? ["carousel"] : ["feed_image", "photo_post"];
  return preferred.find((format) => options.formats.some((item) => item.format === format && item.kinds.includes(kind) && item.maxItems >= count));
}

const createPublication: Tool = {
  name: "criar_publicacao", scope: "workspace", permission: "publication:create", mutates: true, claims: "schedule",
  description: [
    "Cria uma publicação nas redes da empresa a partir de materiais enviados (uma imagem, várias imagens = carrossel, ou um vídeo), com legenda.",
    "quando='agendar' exige dataHoraLocal; quando='agora' publica imediatamente (se a marca exigir aprovação, ela nasce aguardando aprovação e segue o fluxo oficial).",
    "Use para conteúdo pronto do cliente; para peças criadas pela Vorix, use pedir_producao.",
  ].join(" "),
  schema: z.object({
    materialIds: z.array(z.string()).min(1).max(10),
    legenda: z.string().min(1).max(2_200),
    redes: z.array(z.enum(SOCIAL_NETWORKS)).min(1).max(4),
    quando: z.enum(["agora", "agendar"]),
    dataHoraLocal: LOCAL_DATETIME.optional(),
    usarEmOutraEmpresa: z.boolean().optional(),
  }),
  sensitive: { action: "schedule_publication", target: (args) => `new:${[...(args.materialIds as string[])].sort().join(",")}`, summary: (args) => `${args.quando === "agora" ? "publicar agora" : `agendar para ${args.dataHoraLocal}`} ${(args.materialIds as string[]).length} material(is) em ${(args.redes as string[]).join(" e ")}` },
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const posts = requirePosts(deps);
    const tz = tzOf(scope, deps);
    if (args.quando === "agendar") {
      if (!args.dataHoraLocal) throw new VeraToolError("datetime_required", "Informe dataHoraLocal para agendar.");
      futureUtc(String(args.dataHoraLocal), tz, turn.now);
    } else {
      const { verifyAuthorizationQuote } = await import("../../../domain/vera/vera.model.js");
      const verdict = verifyAuthorizationQuote({ action: "publish_now", target: `new:${[...(args.materialIds as string[])].sort().join(",")}`, quote: args.autorizacao as string | undefined, userTexts: turn.userTexts, pendingConfirmation: turn.conversation.pendingConfirmation, workspaceId: scope.workspaceId, now: turn.now });
      if (!verdict.ok) return { ok: false, code: "needs_confirmation", message: `Publicação imediata NÃO feita (${verdict.reason}). Confirme com o usuário que é para publicar agora.` };
    }
    const materials = await loadMaterials(deps, turn, args.materialIds as string[]);
    assertSameCompany(materials, scope, args.usarEmOutraEmpresa as boolean | undefined);
    const kinds = new Set(materials.map((material) => material.kind));
    if (kinds.size !== 1 || (!kinds.has("image") && !kinds.has("video"))) throw new VeraToolError("unsupported_media", "Uma publicação usa só imagens (1 ou mais) ou um único vídeo.");
    const kind = materials[0]!.kind as "image" | "video";
    if (kind === "video" && materials.length > 1) throw new VeraToolError("unsupported_media", "Uma publicação de vídeo usa um único vídeo.");
    const options = await posts.composerOptions({ tenantId: scope.tenantId, workspaceId: scope.workspaceId });
    const destinations: Array<{ accountId: string; format: SocialPostFormat }> = [];
    const missing: string[] = [];
    for (const network of args.redes as SocialNetwork[]) {
      const account = options.find((option) => option.network === network && option.publishable);
      const format = account ? chooseFormat(account, kind, materials.length) : undefined;
      if (!account || !format) { missing.push(network); continue; }
      destinations.push({ accountId: account.accountId, format });
    }
    if (missing.length) throw new VeraToolError("network_unavailable", `Sem conta conectada e apta para este conteúdo em: ${missing.join(", ")}.`);
    const media = [];
    for (const material of materials) media.push({ url: await materialUrlInCompany(deps, material, scope), kind, ...(material.mimeType ? { mimeType: material.mimeType } : {}), ...(material.sizeBytes ? { sizeBytes: material.sizeBytes } : {}) });
    const idempotencyKey = `vera:${createHash("sha256").update(`${turn.turnId}|${scope.workspaceId}|${materials.map((material) => material.id).join(",")}|${(args.redes as string[]).join(",")}|${args.quando}|${args.dataHoraLocal ?? ""}`).digest("hex").slice(0, 40)}`;
    const post = await posts.create({
      tenantId: scope.tenantId, workspaceId: scope.workspaceId, actor: actor(turn, scope), idempotencyKey,
      base: { caption: String(args.legenda), media }, destinations,
      when: args.quando === "agora" ? { mode: "now" } : { mode: "schedule", localDateTime: String(args.dataHoraLocal), timezone: tz },
      source: { artifacts: [{ kind: "vera_whatsapp", payload: { materialIds: materials.map((material) => material.id), requestedBy: turn.userId } } as never] },
    });
    await linkMaterials(deps, materials, scope, { type: "library_asset", id: `post:${post.id}`, label: "publicação" }, new Map(), turn.now);
    await rememberEntity(deps, turn, scope, `Publicação ${post.id} criada (${post.state}) para ${localLabel(post.scheduledAt, tz) ?? "agora"} em ${(args.redes as string[]).join(" e ")}.`, "publication", post.id);
    if (args.quando === "agora" && post.state !== "PUBLISHED" && post.state !== "AWAITING_APPROVAL") {
      await deps.repository.createTask({ id: deps.idGenerator(), conversationId: turn.conversation.id, userId: turn.userId, tenantId: scope.tenantId, workspaceId: scope.workspaceId, status: "waiting", description: `avisar o resultado da publicação ${post.id}`, waitingFor: { type: "publication", publicationId: post.id }, action: { type: "notify" }, attempts: 0, createdAt: turn.now.toISOString(), updatedAt: turn.now.toISOString() });
    }
    return { ok: true, data: { confirmado: true, publicacao: postSummary(post, tz), ...(post.state === "AWAITING_APPROVAL" ? { observacao: "A marca exige aprovação: a publicação nasceu aguardando aprovação e o pedido sai pelo fluxo oficial." } : {}) } };
  },
};

// ------------------------------------------------------------------------------------------------ tarefas encadeadas

const planAfter: Tool = {
  name: "programar_apos_aprovacao", scope: "workspace", permission: "publication:create", mutates: true, claims: "schedule",
  description: [
    "Guarda uma ação para quando uma etapa assíncrona terminar: depois que um pedido de produção ficar pronto e/ou depois que a peça for APROVADA,",
    "agendar para um horário ou publicar. Ex.: \"se eu aprovar, quero publicar amanhã às 18h\". A ação só roda se a aprovação acontecer; a autorização",
    "do usuário fica registrada (citada em 'autorizacao') e não é pedida de novo.",
  ].join(" "),
  schema: z.object({
    aguardar: z.enum(["producao", "aprovacao"]),
    pedidoProducao: z.string().optional(),
    publicacao: z.string().optional(),
    acao: z.enum(["agendar", "publicar_agora", "apenas_avisar"]),
    dataHoraLocal: LOCAL_DATETIME.optional(),
  }),
  sensitive: { action: "schedule_after_approval", target: (args) => `after:${args.pedidoProducao ?? args.publicacao ?? ""}`, summary: (args) => `${args.acao === "agendar" ? `agendar para ${args.dataHoraLocal}` : args.acao === "publicar_agora" ? "publicar assim que aprovar" : "avisar"} depois da aprovação` },
  async run({ turn, deps, args, scope: maybe }) {
    const scope = requireScope(maybe);
    const tz = tzOf(scope, deps);
    if (args.acao === "agendar") {
      if (!args.dataHoraLocal) throw new VeraToolError("datetime_required", "Informe dataHoraLocal.");
      futureUtc(String(args.dataHoraLocal), tz, turn.now);
    }
    let waitingFor: VeraTask["waitingFor"];
    if (args.aguardar === "producao") {
      const request = args.pedidoProducao ? await deps.repository.getProductionRequest(scope.tenantId, scope.workspaceId, String(args.pedidoProducao)) : undefined;
      if (!request) throw new VeraToolError("production_not_found", "Pedido de produção não encontrado nesta empresa.");
      waitingFor = { type: "production", requestId: request.id };
    } else {
      if (!args.publicacao) throw new VeraToolError("publication_required", "Informe a publicação que aguarda aprovação.");
      await requirePosts(deps).get({ tenantId: scope.tenantId, workspaceId: scope.workspaceId, postId: String(args.publicacao) });
      waitingFor = { type: "approval", publicationId: String(args.publicacao) };
    }
    const action: VeraTask["action"] = args.acao === "agendar" ? { type: "schedule_publication", localDateTime: String(args.dataHoraLocal), timezone: tz } : args.acao === "publicar_agora" ? { type: "publish_now" } : { type: "notify" };
    const task: VeraTask = { id: deps.idGenerator(), conversationId: turn.conversation.id, userId: turn.userId, tenantId: scope.tenantId, workspaceId: scope.workspaceId, status: "waiting", description: `${args.acao === "agendar" ? `agendar para ${args.dataHoraLocal}` : args.acao === "publicar_agora" ? "publicar" : "avisar"} após ${args.aguardar}`, waitingFor, action, ...(args.autorizacao ? { authorizationQuote: String(args.autorizacao) } : {}), attempts: 0, createdAt: turn.now.toISOString(), updatedAt: turn.now.toISOString() };
    await replaceNotifyTasks(deps, turn, (other) => other.workspaceId === scope.workspaceId && JSON.stringify(other.waitingFor) === JSON.stringify(waitingFor));
    await deps.repository.createTask(task);
    return { ok: true, data: { confirmado: true, tarefa: { id: task.id, descricao: task.description, aguardando: waitingFor } } };
  },
};

const listTasks: Tool = {
  name: "listar_pendencias", scope: "none", mutates: false,
  description: "Lista o que está pendente para este usuário: tarefas aguardando produção/aprovação, pedidos de produção e materiais ainda não usados.",
  schema: z.object({}),
  async run({ turn, deps }) {
    const tasks = await deps.repository.listTasks(turn.userId, "waiting");
    const pending = await deps.repository.listMaterials(turn.userId, { status: "pending", sinceIso: new Date(turn.now.getTime() - 30 * 86_400_000).toISOString(), limit: 40 });
    const memories = await deps.repository.listMemories(turn.userId, { limit: 20, kinds: ["pending"], nowIso: turn.now.toISOString() });
    return { ok: true, data: { tarefas: tasks.map((task) => ({ id: task.id, descricao: task.description, aguardando: task.waitingFor, desde: task.createdAt, empresa: turn.access.find((item) => item.workspaceId === task.workspaceId)?.workspaceName })), materiaisNaoUsados: pending.length, pendenciasAnotadas: memories.map((memory) => ({ id: memory.id, texto: memory.text, em: memory.createdAt })) } };
  },
};

const cancelTask: Tool = {
  name: "cancelar_pendencia", scope: "none", mutates: true, claims: "cancel",
  description: "Cancela uma tarefa encadeada (ex.: o agendamento combinado para depois da aprovação).",
  schema: z.object({ tarefa: z.string().min(1) }),
  async run({ turn, deps, args }) {
    const task = (await deps.repository.listTasks(turn.userId, "waiting")).find((item) => item.id === args.tarefa);
    if (!task) throw new VeraToolError("task_not_found", "Tarefa não encontrada entre as pendentes deste usuário.");
    await deps.repository.updateTask(task.id, { status: "cancelled", completedAt: turn.now.toISOString() }, turn.now.toISOString());
    return { ok: true, data: { confirmado: true, cancelada: task.description } };
  },
};

// ------------------------------------------------------------------------------------------------ memória

const MEMORY_KIND: Record<string, VeraMemoryKind> = { preferencia: "preference", decisao: "decision", pendencia: "pending", nota: "note" };

const remember: Tool = {
  name: "lembrar", scope: "none", mutates: true, claims: "memory",
  description: "Guarda na memória de longo prazo algo útil para conversas futuras: preferência do usuário, decisão tomada, pendência combinada. Não é o Perfil da Marca.",
  schema: z.object({ texto: z.string().min(3).max(600), tipo: z.enum(["preferencia", "decisao", "pendencia", "nota"]), empresa: z.string().max(200).optional(), validadeDias: z.number().int().min(1).max(365).optional() }),
  async run({ turn, deps, args }) {
    const resolved = args.empresa ? resolveCompany(turn.access, String(args.empresa), undefined) : undefined;
    if (resolved && !resolved.ok) return { ok: false, code: resolved.code, message: resolved.message };
    const company = resolved?.ok ? resolved.access : turn.access.find((item) => item.workspaceId === turn.activeWorkspaceId);
    await deps.repository.addMemory({ id: deps.idGenerator(), userId: turn.userId, ...(company ? { tenantId: company.tenantId, workspaceId: company.workspaceId } : {}), kind: MEMORY_KIND[String(args.tipo)]!, text: String(args.texto), importance: args.tipo === "nota" ? 1 : 2, ...(args.validadeDias ? { expiresAt: new Date(turn.now.getTime() + Number(args.validadeDias) * 86_400_000).toISOString() } : {}), createdAt: turn.now.toISOString() });
    return { ok: true, data: { confirmado: true } };
  },
};

const recall: Tool = {
  name: "consultar_memoria", scope: "none", mutates: false,
  description: "Procura na memória de longo prazo (ideias cadastradas, decisões, preferências, pendências, publicações mexidas), com datas. Por padrão só a empresa em contexto (mais as memórias gerais do cliente); empresa=\"todas\" só quando ele pedir uma visão geral.",
  schema: z.object({ consulta: z.string().min(2).max(200), empresa: z.string().max(200).optional(), limite: z.number().int().min(1).max(30).optional() }),
  async run({ turn, deps, args }) {
    const query = keywords(String(args.consulta));
    const everything = normalizeForMatch(String(args.empresa ?? "")) === "todas";
    const resolved = args.empresa && !everything ? resolveCompany(turn.access, String(args.empresa), undefined) : undefined;
    if (resolved && !resolved.ok) return { ok: false, code: resolved.code, message: resolved.message };
    const target = resolved?.ok ? resolved.access.workspaceId : turn.activeWorkspaceId;
    const memories = await deps.repository.listMemories(turn.userId, { limit: 300, nowIso: turn.now.toISOString() });
    const allowed = new Set(turn.access.map((item) => item.workspaceId));
    const name = (workspaceId?: string) => turn.access.find((item) => item.workspaceId === workspaceId)?.workspaceName;
    // Separação por empresa: memória de outra empresa não aparece numa conversa sobre esta.
    const ranked = memories.filter((memory) => !memory.workspaceId || (everything ? allowed.has(memory.workspaceId) : memory.workspaceId === target))
      .map((memory) => ({ memory, score: scoreMemory(memory, query, turn.now) })).sort((a, b) => b.score - a.score).slice(0, Number(args.limite ?? 10));
    return { ok: true, data: { empresa: everything ? "todas" : name(target) ?? "nenhuma em contexto (só memórias gerais)", memorias: ranked.map(({ memory }) => ({ id: memory.id, tipo: memory.kind, texto: memory.text, em: memory.createdAt, empresa: memory.workspaceId ? name(memory.workspaceId) ?? "outra" : "geral", ...(memory.refType ? { registro: `${memory.refType}:${memory.refId}` } : {}) })) } };
  },
};

const forget: Tool = {
  name: "esquecer", scope: "none", mutates: true, claims: "memory",
  description: "Apaga um item da memória de longo prazo a pedido do usuário (\"esquece aquela promoção\").",
  schema: z.object({ memoriaId: z.string().min(1) }),
  sensitive: { action: "forget_memory", target: (args) => `memory:${args.memoriaId}`, summary: () => "apagar esse item da memória" },
  async run({ turn, deps, args }) {
    const removed = await deps.repository.deleteMemory(turn.userId, String(args.memoriaId), turn.now.toISOString());
    if (!removed) throw new VeraToolError("memory_not_found", "Item de memória não encontrado.");
    return { ok: true, data: { confirmado: true } };
  },
};

export const MARKETING_TOOLS: readonly Tool[] = [
  listCompanies, setActiveCompany,
  listMaterials, discardMaterials,
  createIdea, searchIdeas, getIdea, updateIdea, attachMaterials, archiveIdea, deleteIdea,
  saveToLibrary, searchLibrary, updateLibraryAsset,
  companyProfile, addCompanyKnowledge, listProducts, commercialData,
  requestProduction, productionStatus,
  listApprovals, decideApproval,
  listPublications, getPublication, createPublication, reschedulePublication, cancelPublication, publishNow,
  planAfter, listTasks, cancelTask,
  remember, recall, forget,
];
