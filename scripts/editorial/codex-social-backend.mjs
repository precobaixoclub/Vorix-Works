import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { buildApiContainer } from "./dist/interfaces/api/di/container.js";
import { loadApiConfig } from "./dist/interfaces/api/config/api-config.js";
import { resolveEffectiveEntitlements } from "./dist/application/billing/entitlement-use-cases.js";
import { parseManualEditorialIdea } from "./dist/domain/editorial/editorial-idea.model.js";
import { hasPermission } from "./dist/domain/identity/identity.model.js";
import { classifyObjectKeyOwner, parseOwnedObjectUrl, signForExternalPublication } from "./dist/shared/utils/object-url-signing.js";
import { PRODUCT_THEME_DEMANDS, instructionScreens, planEditorialCreative, rankProductsForIdea, rotationOrder, screensForIdea } from "./dist/application/creative-engine/plan-editorial-creative.js";
import { COMPOSITION_ARCHETYPES, palettePlan, palettePlanLines, palettePlanRoles } from "./dist/application/creative-engine/creative-spec.js";
import { redactSecrets } from "./dist/application/creative-engine/creative-trace.js";
import { validateProfileConfig } from "./dist/domain/editorial/production-profile.js";
import { rankIdeasForSlot } from "./dist/application/creative-engine/editorial-calendar.js";
import { matchesRejectedPiece, redoArtText, redoScopeViolations, resolveRedoScope, scopedText } from "./dist/application/creative-engine/redo-scope.js";
import { applyProductMemory, buildCreativeMemory, feedbackEventsFromRows, memoryGuidance } from "./dist/application/creative-engine/creative-memory.js";
import { expertiseFor } from "./dist/application/creative-engine/creative-expertise.js";
import { verifyApprovedArt } from "./dist/application/creative-engine/publication-guard.js";
import { layoutSummary, planScreenInsert, sanitizeLayoutSpec, sceneInstructionLines, screenContentLines, screenFeasibilityLines } from "./dist/application/creative-engine/layout-spec.js";
import { screenUsageFrom, briefFromIdea, directionImageLines, directionRecord, directionVideoLines, materialInventory, preferredArchetypes, recentConceptsFrom, selectCreativeDirection } from "./dist/application/creative-engine/creative-director.js";
import { catalogPhotoSignals } from "./dist/infrastructure/media/creative/catalog-photo-signals.js";
import { briefExpired, briefSummary, colorGuidance, forbidsUrl, resolveIdeaBrief, stripCaptionUrls } from "./dist/domain/editorial/idea-brief.js";
import { versionPublishBlock, humanReviewRequired } from "./dist/application/video-editing/programmatic/publication-guard.js";
import { CATALOG_CLAIMS_RULE, catalogEligibility, parseCommercialRights } from "./dist/application/creative-engine/commercial-rights.js";
import { mergeBrandText } from "./dist/application/knowledge/brand-intelligence.js";
import { dHash, dominantColors, rgbHex, sha256Prefix, siteCaptureScore, textureStats } from "./dist/infrastructure/media/creative/image-analysis.js";
import { assessCaptureQuality } from "./dist/infrastructure/media/creative/capture-quality.js";
import { claimArtException, consumedArtExceptionMatches, linkArtExceptionPublication, releaseArtException, requestArtException } from "./dist/infrastructure/storage/postgres/editorial-art-exception-store.js";

// Loaded on stdin from the host, in the Vorix API container. The renderer has no DB access.
const tenantId = "tenant-vorix";
const cmkvWorkspaceId = "workspace-cee-prelaunch-mv47cmfh";
// Estampas da CMKV — conferidas uma a uma nas fotos do catálogo em 26/11/2026 (o catálogo só diz "Camisa").
// SÓ ORIENTAÇÃO DE ASSUNTO (12/12/2026): do que cada estampa fala, para o planejador ordenar a peça que combina com a
// pauta; peça de ocasião (fitness, praia, western, natal…) sai em pauta daquela ocasião. NÃO decide o que pode ser
// divulgado: a elegibilidade do catálogo vem da AUTORIZAÇÃO COMERCIAL da empresa (catalogScope) — produto sem tema
// também entra no rodízio, inclusive estampas de marcas conhecidas.
const cmkvProductThemes = {
  "000028": ["western", "country", "rodeio*", "fazenda", "rancho", "ranch", "boi", "longhorn"],
  "000032": ["girassol", "girassois", "mudanca", "mudar", "inspira*", "proposito", "change", "flor*"],
  "000033": ["flor*", "floral", "natureza", "primavera", "supera*", "resilien*", "recomec*", "delicad*"],
  "000034": ["fe", "deus", "god", "lua", "luas", "gratidao", "espiritual*", "abencoad*"],
  "000035": ["coracao", "coracoes", "amor", "amar", "carinho", "afeto", "romantic*", "minimalis*"],
  "000036": ["amor", "amar", "coracao", "romantic*", "carinho", "namorad*", "apaixonad*"],
  "000037": ["fe", "deus", "gratidao", "grata", "espiritual*", "oracao", "abencoad*", "bencao"],
  "000038": ["deus", "fe", "gratidao", "espiritual*", "abencoad*", "testemunho"],
  "000039": ["borboleta*", "leveza", "liberdade", "transforma*", "delicad*"],
  "000040": ["praia", "pe na areia", "verao", "drink*", "coco", "chope", "ferias", "litoral"],
  "000041": ["panda*", "fofo*", "fofura", "divertid*", "amizade", "amigos", "amigas", "turma", "bichinho*"],
  "000042": ["paris", "viage*", "viajar", "torre eiffel", "franca", "sonho*", "turismo"],
  "000043": ["limao", "limoes", "limonada", "verao", "refrescan*", "fruta*", "piquenique", "alegria", "divertid*"],
  "000044": ["amor", "love", "romantic*", "namorad*", "casal", "coracao", "coracoes"],
  "000045": ["fitness", "treino*", "academia", "malha*", "capivara", "motiva*", "foco", "disciplina", "supera*", "humor", "engracad*"],
  "000046": ["natal", "natalin*", "papai noel", "fim de ano", "humor", "trocadilho"],
  "000047": ["amor", "love", "coracao", "coracoes", "onca", "animal print", "atitude", "ousad*"],
  "000048": ["borboleta*", "autoestima", "seja voce", "be yourself", "autentic*", "essencia", "transforma*", "rosa"],
  "000049": ["borboleta*", "transforma*", "transforme", "mudanca", "recomec*", "renova*", "rosa"],
  "000050": ["coracao", "coracoes", "amor", "carinho", "afeto"],
  "000057": ["pet", "pets", "cachorro*", "cao", "caes", "gato*", "pata", "patinha*", "bicho*", "adocao"],
};
// Funcionalidades da Vorix que as peças podem demonstrar (a captura real vem da Biblioteca da marca).
const VORIX_FEATURES = [
  { key: "atendimento_whatsapp", label: "Atendimento pelo WhatsApp", keywords: ["whatsapp", "atendimento", "mensagens", "responder", "caixa de entrada"] },
  { key: "continuidade_atendimento", label: "Histórico e continuidade do atendimento", keywords: ["historico", "continuidade", "transferencia", "repasse", "muda de pessoa", "proximo atendente", "contexto"] },
  { key: "conteudo_ia", label: "Produção de conteúdo com IA", keywords: ["conteudo", "conteudos", "posts", "redes sociais", "calendario", "pautas", "marketing"] },
  { key: "reunioes_analise", label: "Gravação e análise de reuniões", keywords: ["reuniao", "reunioes", "gravacao", "gravador", "transcricao", "resumo", "decisoes", "ata"] },
  { key: "editor_site", label: "Editor de site e loja da Vorix", keywords: ["pagina", "site", "landing page", "editor do site", "pagina publicada", "navegacao", "clique", "vitrine", "catalogo", "loja online", "loja virtual", "vorix site"] },
];
// Rumo ao Altar e Preço Baixo Club também são plataformas digitais: as pautas pedem a tela REAL (capa com os nomes
// do casal, presentes, planos; oferta, histórico de preço). Sem estas funcionalidades o motor de imagem nunca
// recebia as capturas da Biblioteca e o Codex desenhava interface inventada — reprovada no Quality Gate (02/12/2026).
// As chaves batem com a etiqueta feature: das capturas em scripts/editorial/library/<marca>/manifest.json.
const RUMO_AO_ALTAR_FEATURES = [
  { key: "site_capa", label: "Capa do site do casal", keywords: ["capa", "nomes", "nome de voces", "contagem regressiva", "contador", "previa do site", "site de voces"] },
  { key: "modelos", label: "Modelos de site", keywords: ["modelo", "modelos", "estilo", "classico", "minimalista", "moderno", "template"] },
  { key: "historia", label: "História do casal no site", keywords: ["historia", "nossa historia"] },
  { key: "evento", label: "Cerimônia e recepção", keywords: ["cerimonia", "recepcao", "local do casamento", "endereco"] },
  { key: "presentes", label: "Lista de presentes com Pix", keywords: ["presente", "lista de presentes", "pix"] },
  { key: "fotos", label: "Fotos e álbum (QR Code)", keywords: ["foto", "album", "qr code"] },
  { key: "mensagens", label: "Mensagens dos convidados", keywords: ["mensagem", "mensagens", "recado"] },
  { key: "acoes", label: "Ações da festa", keywords: ["acoes da festa", "rifa", "brincadeira"] },
  { key: "mesas", label: "Mesas e check-in", keywords: ["mesa", "mesas", "check-in"] },
  { key: "planos", label: "Planos e ativação", keywords: ["plano", "planos", "mensalidade", "pagamento unico", "ativacao", "ativar", "essencial", "premium", "master"] },
  { key: "criar", label: "Criar o site grátis", keywords: ["gratis", "gratuit", "comecar", "criar o site", "criacao", "cadastro", "programar"] },
];
const PRECO_BAIXO_CLUB_FEATURES = [
  { key: "busca_ofertas", label: "Busca de produtos e ofertas", keywords: ["busca", "buscar", "pesquis", "barra de busca", "modelo exato", "filtro", "filtros", "orcamento"] },
  { key: "oferta_produto", label: "Oferta do produto (preço, desconto e loja)", keywords: ["ver oferta", "card de oferta", "desconto", "marketplace", "na loja", "clique"] },
  { key: "historico", label: "Histórico de preço e comparação de ofertas", keywords: ["historico", "grafico", "menor preco", "maior preco", "tendencia", "diferenca", "compar", "ofertas disponiveis", "variacao", "ranking"] },
  { key: "categorias", label: "Ofertas por categoria", keywords: ["categoria", "categorias", "descobrir", "explorar"] },
  { key: "canais", label: "Canais de ofertas", keywords: ["canal", "canais", "telegram", "grupo de ofertas"] },
];
// Por workspace: contas IG+FB e, opcionalmente, como aplicar a logo nesta marca.
// creative.businessKind decide o modo das pautas (produto físico / software / conceitual); creative.products
// (produto físico) é calculado a cada pedido pela AUTORIZAÇÃO COMERCIAL da empresa (catalogScope); creative.features, o que o
// software demonstra. Marcas sem catálogo nem software seguem conceituais, como antes.
// logo.placement: top_left|top_center|top_right|bottom_left|bottom_center|bottom_right (fixa a posição);
// logo.treatment: auto|none|shadow|halo|plate (auto = sem caixa, sombra suave só se faltar contraste);
// logo.scale: 0.6–1.6. Sem configuração, vale o que as notas do Perfil da Marca dizem, senão o automático.
const brands = new Map([
  // Rumo ao Altar (casamento): sem a linguagem "3D tecnológico" — foge do clima romântico da marca.
  ["workspace-mwmumsxd-fmvh3h", { accounts: ["soc-mwmvbruu-sz6rkd12", "soc-mwmvbryk-dthxstki"], logo: {}, creative: { businessKind: "software", features: RUMO_AO_ALTAR_FEATURES, coreFeature: "site_capa", avoidArchetypes: ["concept_3d"] }, site: "https://rumoaoaltar.com.br" }],
  ["workspace-mscc9pi2-jkvwbo", { accounts: ["soc-mwk1mgoy-xhcr2duq", "soc-mwk1my6f-lbham9eo"], logo: { preserveWordmarkContrast: true }, creative: { businessKind: "software", features: VORIX_FEATURES }, site: "https://vorixworks.com" }],
  ["workspace-mwmu8kgf-uhe66l", { accounts: ["soc-mwmu9f8k-kj2covm2", "soc-mwmugp3j-hwva5nax"], logo: {}, creative: { businessKind: "software", features: PRECO_BAIXO_CLUB_FEATURES, coreFeature: "busca_ofertas" }, site: "https://precobaixoclub.com.br" }],
  [cmkvWorkspaceId, { accounts: ["soc-mwkwg3lc-zj3g4xyk", "soc-mwmuj7ud-3py2gdyo"], logo: {}, creative: { businessKind: "physical_products", productThemes: cmkvProductThemes, presentation: "fashion_campaign" }, site: "https://vorixworks.com/s/cmkv-wears" }],
]);
const timezone = "America/Sao_Paulo";
const prefix = "codex-editorial-v1";
const c = buildApiContainer(loadApiConfig());
/** Perfil visual + Perfil da Marca em TEXTO (Clara): posicionamento, público, tom, negócio e diferenciais cadastrados
 * pela empresa entram na identidade que o piloto usa (antes só o perfil visual era lido e esses campos nunca chegavam). */
async function brandProfileFor(workspaceId, profile) {
  const text = await c.resolveBrandProfile(workspaceId).catch(() => undefined);
  return text ? { ...(profile ?? {}), identity: mergeBrandText(profile?.identity, text) } : profile;
}
const db = c.pool;
const mode = request.action;
// PAUTA EM CAMADAS (06/12/2026): pedida pelo piloto só com VORIX_BRIEF_LAYERS=on (desligada até a validação artística).
// Desligada, o motor segue como antes — exceto as correções objetivas (restrições, público, legenda original).
const briefLayers = request.briefLayers === true;
/** Camadas da pauta (classificação explícita ou leitura das pautas antigas). Nunca derruba o piloto: falhou, segue sem. */
const layersOf = (idea) => { try { return resolveIdeaBrief(idea); } catch { return undefined; } };
const workspaceId = request.workspaceId;
const scope = { tenantId, workspaceId };

function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}

async function actorForPublish() {
  const { rows } = await db.query(`select u.id, m.role from users u join tenant_members m on m.user_id=u.id
    where m.tenant_id=$1 and m.role='owner' and u.status='active'`, [tenantId]);
  requireCondition(rows.length === 1 && hasPermission(rows[0].role, "marketing:social_publish"), "Responsável pelo Vorix indisponível para publicação");
  const entitlement = await resolveEffectiveEntitlements(c.identity, tenantId);
  requireCondition(!entitlement.readOnly && await c.solutionAccess.hasAccess(tenantId, "marketing"), "Marketing indisponível para publicação");
  return { userId: rows[0].id, role: rows[0].role };
}

async function ownedImage(url) {
  const key = parseOwnedObjectUrl(url)?.key;
  const owner = key && classifyObjectKeyOwner(key);
  requireCondition(owner?.kind === "workspace" && owner.tenantId === tenantId && owner.workspaceId === workspaceId,
    "A imagem de referência ou a logo precisa pertencer ao workspace");
  const response = await fetch(signForExternalPublication(url), { signal: AbortSignal.timeout(20000) });
  requireCondition(response.ok, `Imagem do workspace indisponível (${response.status})`);
  return sharp(Buffer.from(await response.arrayBuffer())).rotate().resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true }).png().toBuffer();
}

async function logoFile(url) {
  // PNG preserva a transparência original; o renderizador decide tamanho e tratamento.
  return ownedImage(url);
}

async function brandFor(workspace, config, profile) {
  const identity = profile?.identity;
  // Todas as versões oficiais (com os fundos para os quais servem): o renderizador escolhe a compatível.
  const logos = [];
  for (const logo of [...(identity?.logos ?? [])].sort((a, b) => a.priority - b.priority)) {
    const asset = await db.query(`select a.storage_ref->>'objectKey' as key from assets a join asset_libraries l on l.id=a.library_id
      where a.id=$1 and l.workspace_id=$2 and a.status='active'`, [logo.assetId, workspaceId]);
    const key = asset.rows[0]?.key;
    if (!key) continue;
    logos.push({ data: (await logoFile(c.objectStorage.resolvePublicUrl(key))).toString("base64"), variant: logo.variant, backgrounds: logo.backgrounds ?? [] });
  }
  if (!logos.length && workspace.settings?.logoUrl) {
    // Último recurso: avatar do workspace (costuma ter fundo sólido; o renderizador remove o fundo).
    logos.push({ data: (await logoFile(workspace.settings.logoUrl)).toString("base64"), variant: "AVATAR", backgrounds: [] });
  }
  requireCondition(logos.length, "Workspace sem logo oficial configurada no Perfil da Marca");
  return { profile, name: workspace.name, logos, logoConfig: config?.logo ?? {} };
}

/**
 * Peças desta marca já publicadas ou agendadas perto do horário (14 dias para trás e tudo o que está à frente),
 * de qualquer origem — piloto ou publicação manual. Base do calendário inteligente.
 */
async function nearbyPieces(allIdeas) {
  const byId = new Map(allIdeas.map(idea => [idea.id, idea]));
  const { rows } = await db.query(`select source_artifacts->0->'payload'->>'editorialIdeaId' as idea_id,
      case when jsonb_typeof(source_artifacts->0->'payload'->'imageUrls')='array' then jsonb_array_length(source_artifacts->0->'payload'->'imageUrls') else 0 end as images,
      coalesce(published_at, scheduled_at, created_at) as at
    from publication_plans where tenant_id=$1 and workspace_id=$2 and state not in ('cancelled','failed','superseded') and ${NOT_EXPERIMENTAL_PLAN} and ${NOT_REMOVED_PLAN}
      and coalesce(published_at, scheduled_at, created_at) > now() - interval '14 days'
    order by at desc limit 30`, [tenantId, workspaceId]);
  return rows.map(row => {
    const idea = row.idea_id ? byId.get(row.idea_id) : undefined;
    return { ...(idea ? { ideaId: idea.id, title: idea.title, category: idea.category, approach: idea.approach, text: idea.keyMessage } : {}),
      format: idea?.format ?? (Number(row.images) > 1 ? "carousel" : "single_image"), at: new Date(row.at).toISOString() };
  });
}

async function cmkvCatalogPhotos() {
  const { rows } = await db.query(`select distinct p.code, v.option_values->>'color' as color, v.image_url as url
    from products p join product_variants v on v.product_id=p.id and v.workspace_id=p.workspace_id and v.tenant_id=p.tenant_id
    where p.tenant_id=$1 and p.workspace_id=$2 and p.active and v.active and v.image_url is not null
      and p.details->>'siteVisible'='true' and p.details->>'catalogVisible'='true' and p.details->>'type'='APPAREL'
      and coalesce(v.option_values->>'color','') <> ''
    order by p.code, color, url`, [tenantId, workspaceId]);
  return rows;
}

function cmkvIdeaPhotos(idea, photosByUrl) {
  const photos = (idea.referenceImages ?? []).map(url => photosByUrl.get(url));
  const fits = idea.format === "carousel" ? photos.length >= 2 : photos.length >= 1 && photos.length <= 3;
  return fits && photos.every(Boolean) ? photos : undefined;
}

function cmkvFallbackIdea(slot, products, previous) {
  const order = rotationOrder([...products.keys()], previous);
  const product = order.map(code => [code, products.get(code)]).find(([, photos]) => photos.length >= 2);
  requireCondition(product, "Catálogo da CMKV sem duas fotos de cores distintas dos modelos editoriais");
  const [code, photos] = product;
  const uses = previous.filter(item => item.codes?.includes(code)).length;
  const pair = [photos[uses % photos.length], photos[(uses + 1) % photos.length]];
  const colors = pair.map(photo => photo.color.toLocaleLowerCase("pt-BR"));
  // Vitrine: a peça é divulgada e a chamada leva ao site (29/11: as perguntas de engajamento não vendiam).
  const themes = [
    ["A cor muda tudo", "A mesma estampa ganha outro clima em cada cor.", "Veja todas as cores no site."],
    ["Uma estampa, várias cores", "Escolha o tom que é a sua cara.", "Escolha a sua no site."],
    ["Mesma estampa. Outro clima.", "Tem cor que faz o traço aparecer de cara e cor que deixa o detalhe pra quem chega perto.", "Veja as cores no site."],
  ];
  const [title, hook, cta] = themes[uses % themes.length];
  return parseManualEditorialIdea({
    title, format: "single_image", category: "Vitrine CMKV", approach: "Comparação de cores",
    keyMessage: title,
    visualDirection: "Campanha de moda com as duas fotos reais do mesmo modelo, em luz de recorte. Proporções diferentes, tecido em destaque e uma manchete curta. Dourado discreto nos reflexos, sem rótulos de vitrine.",
    caption: `${hook} Disponível em ${colors.join(", ")}${photos.length > 2 ? " e outras cores" : ""}.\n\n${cta} Link na bio: vorixworks.com/s/cmkv-wears`,
    cta, suggestedDate: slot.slice(0, 10),
    referenceImages: pair.map(photo => photo.url),
  }, `CMKV-AUTO-${slot.slice(0, 10)}-${slot.slice(11, 13)}`);
}

async function selectCmkvIdea({ slot, ideas, candidates, used, allowCreate }) {
  const photos = await cmkvCatalogPhotos();
  const photosByUrl = new Map(photos.map(photo => [photo.url, photo]));
  const fallbackId = `CMKV-AUTO-${slot.slice(0, 10)}-${slot.slice(11, 13)}`;
  const current = ideas.find(idea => idea.externalId === fallbackId);
  for (const idea of candidates) {
    if (idea.externalId.startsWith("CMKV-AUTO-") && idea.externalId !== fallbackId) continue;
    const catalogPhotos = cmkvIdeaPhotos(idea, photosByUrl);
    if (catalogPhotos) return { idea, catalogPhotos };
  }
  if (!allowCreate) return {};
  requireCondition(!current, "A pauta automática deste horário não tem fotos oficiais válidas");
  // Pauta automática de vitrine (comparação de cores): só estampas de uso geral — nunca peça de ocasião (Natal, academia…).
  const occasions = new Set(PRODUCT_THEME_DEMANDS.map(demand => demand.theme));
  const products = new Map((brands.get(workspaceId).creative.products ?? []).filter(code => !(cmkvProductThemes[code] ?? []).some(theme => occasions.has(theme))).map(code => [code, []]));
  for (const photo of photos) {
    const group = products.get(photo.code);
    if (group && !group.some(entry => entry.color === photo.color || entry.url === photo.url)) group.push(photo);
  }
  const fallback = cmkvFallbackIdea(slot, products, used);
  await c.editorialIdeaRepository.importMany({ tenantId, workspaceId, ideas: [fallback] });
  const { rows } = await db.query("select id from editorial_ideas where tenant_id=$1 and workspace_id=$2 and external_id=$3",
    [tenantId, workspaceId, fallback.externalId]);
  const idea = rows[0] && await c.editorialIdeaRepository.get(workspaceId, rows[0].id);
  const catalogPhotos = idea?.status === "available" && cmkvIdeaPhotos(idea, photosByUrl);
  requireCondition(catalogPhotos, "Não foi possível recuperar a pauta automática da CMKV");
  return { idea, catalogPhotos };
}

// ---------------------------------------------------------------- memória criativa da marca

// PROVA EXPERIMENTAL (06/12/2026): decisões de peças marcadas como experimentais (payload.experimental = true — prova
// operacional com outro motor, enviada só para aprovação) NÃO ensinam a memória criativa nem entram nas métricas de produção.
// O motivo fica guardado no pedido de aprovação (para testar a refação depois); só não contamina a marca.
const NOT_EXPERIMENTAL = "coalesce(p.source_artifacts->0->'payload'->>'experimental', '') <> 'true'";
// A mesma marcação nas consultas sem apelido e por publication_id (variedade do calendário, cores recentes, travas de
// peça reprovada e de legenda repetida): o post de teste nunca bloqueia nem orienta uma pauta normal.
const NOT_EXPERIMENTAL_PLAN = "coalesce(source_artifacts->0->'payload'->>'experimental', '') <> 'true'";
// REMOVIDA DAS REDES (10/12/2026): publicação que o cliente apagou nas redes sociais (payload.removedFromNetworksAt, gravado
// pelo operador a pedido dele) deixa de existir para o motor — a pauta volta ao Bolsão (não conta como usada), não entra no
// histórico visual, na variedade do calendário nem nas cores recentes, e a conferência não a remarca como publicada. As
// decisões do cliente sobre ela (aprovou/reprovou e por quê) continuam ensinando a memória criativa da marca.
const NOT_REMOVED_PLAN = "coalesce(source_artifacts->0->'payload'->>'removedFromNetworksAt', '') = ''";
const NOT_REMOVED = "coalesce(p.source_artifacts->0->'payload'->>'removedFromNetworksAt', '') = ''";
const NOT_EXPERIMENTAL_DESTINATION = "not exists (select 1 from publication_plans x where x.id=d.publication_id and x.tenant_id=d.tenant_id and coalesce(x.source_artifacts->0->'payload'->>'experimental', '') = 'true')";
// Fotos de produto (P1…) que a composição livre pode usar — só as que o próprio brief ofereceu (key + id do plano).
const layoutProductsOf = (req) => {
  const list = Array.isArray(req.products) ? req.products.filter((item) => item && typeof item.key === "string" && typeof item.id === "string").slice(0, 3).map((item) => ({ key: item.key, id: item.id, ...(typeof item.label === "string" ? { label: item.label.slice(0, 120) } : {}) })) : [];
  return list.length ? list : undefined;
};
/**
 * Aprovações e reprovações (com motivo) desta marca pelo WhatsApp, com as linguagens e produtos de cada peça.
 * Só leitura e só deste workspace: a memória de uma marca nunca vê as decisões de outra.
 */
async function brandMemory() {
  const { rows } = await db.query(`select q.workspace_id, q.publication_id, q.decision, q.reason, q.decided_at,
      jsonb_build_object('editorialIdeaId', p.source_artifacts->0->'payload'->'editorialIdeaId', 'imageUrls', p.source_artifacts->0->'payload'->'imageUrls',
        'catalogProductCodes', p.source_artifacts->0->'payload'->'catalogProductCodes',
        'creative', jsonb_build_object('archetypes', p.source_artifacts->0->'payload'->'creative'->'archetypes', 'mode', p.source_artifacts->0->'payload'->'creative'->'mode',
          'direction', jsonb_build_object('name', p.source_artifacts->0->'payload'->'creative'->'direction'->'name', 'language', p.source_artifacts->0->'payload'->'creative'->'direction'->'language',
            'typography', p.source_artifacts->0->'payload'->'creative'->'direction'->'typography'),
          'finalReview', p.source_artifacts->0->'payload'->'creative'->'finalReview')) as payload
    from publication_approval_requests q join publication_plans p on p.id=q.publication_id and p.tenant_id=q.tenant_id and p.workspace_id=q.workspace_id
    where q.tenant_id=$1 and q.workspace_id=$2 and q.decision is not null and q.decided_at > now() - interval '60 days' and ${NOT_EXPERIMENTAL}
    order by q.decided_at desc limit 120`, [tenantId, workspaceId]);
  return buildCreativeMemory(feedbackEventsFromRows(rows), { workspaceId });
}

const memorySummary = memory => ({
  version: memory.version,
  lessons: memory.lessons.map(lesson => ({ category: lesson.category, occurrences: lesson.occurrences, examples: lesson.examples })),
  observedOnce: memory.observed.map(item => item.category), archetypeBias: memory.archetypeBias, avoidProducts: memory.avoidProducts, sample: memory.sample,
  // Memória v2: aprendizados com status (confirmado/em observação), evidência (peças de origem) e regras de plano.
  learnings: memory.learnings?.map(item => ({ id: item.id, status: item.status, occurrences: item.occurrences, evidence: item.evidence, lastAt: item.lastAt })),
  planRules: memory.planRules,
  // Memória positiva: acertos aprovados por linguagem (contestados ficam registrados, mas fora da orientação).
  positives: memory.positives?.map(item => ({ id: item.id, status: item.status, approvals: item.approvals, modes: item.modes, examples: item.examples, lastAt: item.lastAt, ...(item.contestedAt ? { contestedAt: item.contestedAt } : {}),
    ...(item.withReservations ? { withReservations: item.withReservations, reservations: item.reservations } : {}), ...(item.rejectionsSince ? { rejectionsSince: item.rejectionsSince } : {}) })),
  ...(memory.automated ? { automated: memory.automated } : {}),
  guidance: { software: memoryGuidance(memory, "image", { mode: "software" }), physical: memoryGuidance(memory, "image", { mode: "physical_product" }), redo: memoryGuidance(memory, "redo") },
});

// ---------------------------------------------------------------- motor criativo: plano da pauta

const ARCHETYPES = Object.fromEntries(COMPOSITION_ARCHETYPES.map(item => [item.id, { operation: item.operation, mode: item.mode, label: item.label, intent: item.intent, textLayout: item.textLayout }]));

async function ownedBytes(url) {
  const key = parseOwnedObjectUrl(url)?.key;
  const owner = key && classifyObjectKeyOwner(key);
  requireCondition(owner?.kind === "workspace" && owner.tenantId === tenantId && owner.workspaceId === workspaceId, "A referência precisa pertencer ao workspace");
  const response = await fetch(signForExternalPublication(url), { signal: AbortSignal.timeout(20000) });
  requireCondition(response.ok, `Imagem do workspace indisponível (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * CATÁLOGO ELEGÍVEL (12/12/2026): produtos do catálogo ativo que a AUTORIZAÇÃO COMERCIAL da empresa cobre para divulgação
 * ORGÂNICA nos perfis Instagram + Facebook dela (o que o piloto publica). Regra universal (dist: commercial-rights.js);
 * o registro chega no pedido (piloto). Sem registro = padrão (catálogo próprio, orgânico). Registro inválido = erro —
 * nunca vira autorização. Produtos novos entram sozinhos quando a autorização cobre todo o catálogo.
 */
async function catalogScope() {
  const parsed = parseCommercialRights(request.commercialRights, workspaceId);
  requireCondition(parsed.ok, `Autorização comercial inválida: ${parsed.ok ? "" : parsed.error}`);
  const codes = [...new Set((await catalogPhotos()).map((photo) => String(photo.code)))].sort();
  const result = catalogEligibility(parsed.rights, codes, { use: "organic", channels: ["instagram", "facebook"] });
  return { products: result.eligible, blockedProducts: result.excluded.map((item) => item.code), catalogScope: result.scope, catalogExcluded: result.excluded.slice(0, 20) };
}

/** Fotos do catálogo físico do workspace (produto ativo, visível, com cor e foto). */
async function catalogPhotos() {
  const { rows } = await db.query(`select distinct p.code, v.option_values->>'color' as color, v.image_url as url
    from products p join product_variants v on v.product_id=p.id and v.workspace_id=p.workspace_id and v.tenant_id=p.tenant_id
    where p.tenant_id=$1 and p.workspace_id=$2 and p.active and v.active and v.image_url is not null
      and p.details->>'siteVisible'='true' and p.details->>'catalogVisible'='true'
      and coalesce(v.option_values->>'color','') <> ''
    order by p.code, color, url`, [tenantId, workspaceId]);
  return rows;
}

const variantName = color => String(color ?? "").replace(/\s*-\s*Logo.*$/i, "").trim();

/**
 * DADOS REAIS DO PRODUTO para o contrato de composição (06/12/2026, CMKV UY9L: o título prometia "o preço confirmado" e a
 * arte saiu sem preço). Preço PÚBLICO pela mesma regra da loja (variante com preço próprio usa o dela; senão o do
 * produto), por cor. Preços diferentes entre tamanhos da mesma cor = "a partir de" o menor. Nunca se inventa preço.
 */
async function productFactsFor(codes) {
  const wanted = [...new Set((codes ?? []).filter(Boolean).map(String))];
  if (!wanted.length) return {};
  const { rows } = await db.query(`select p.code, p.name, p.price_cents, v.list_price_cents, v.price_override, v.option_values->>'color' as color
    from products p join product_variants v on v.product_id=p.id and v.workspace_id=p.workspace_id and v.tenant_id=p.tenant_id
    where p.tenant_id=$1 and p.workspace_id=$2 and p.active and v.active and p.code = any($3::text[])`, [tenantId, workspaceId, wanted]);
  const facts = {};
  for (const row of rows) {
    const entry = facts[row.code] ??= { name: String(row.name ?? "").trim(), byColor: {} };
    const price = Number(row.price_override === false ? row.price_cents : row.list_price_cents);
    if (!Number.isFinite(price) || price <= 0) continue;
    (entry.byColor[variantName(row.color) || "*"] ??= []).push(price);
  }
  for (const entry of Object.values(facts)) {
    entry.prices = Object.fromEntries(Object.entries(entry.byColor).map(([color, list]) => [color, { priceCents: Math.min(...list), priceFrom: new Set(list).size > 1 }]));
    delete entry.byColor;
  }
  return facts;
}

/**
 * Cores que foram destaque (foto principal) nas peças recentes da marca, da mais recente para a mais antiga.
 * Conta também as canceladas/reprovadas: o cliente viu (29/11: "sempre a camisa azul como destaque").
 */
async function recentHeroColors() {
  const { rows } = await db.query(`select r->>'variantLabel' as color from publication_plans p,
      jsonb_array_elements(p.source_artifacts->0->'payload'->'creative'->'trace'->'references') r
    where p.tenant_id=$1 and p.workspace_id=$2 and p.created_at > now() - interval '21 days' and r->>'role'='product_photo' and ${NOT_EXPERIMENTAL} and ${NOT_REMOVED}
    order by p.created_at desc`, [tenantId, workspaceId]);
  return rows.map(row => String(row.color ?? "")).filter(Boolean);
}

/**
 * Ordem das cores de uma peça: o destaque roda entre as cores (a que está há mais tempo sem ser destaque vai
 * na frente; nunca usada vem antes de todas). Antes era a ordem alfabética — "Azul-Claro" sempre na frente.
 */
export function heroColorOrder(colors, recentHeroes, seed = "") {
  const unique = [...new Set(colors.map(String))];
  const last = (color) => { const index = recentHeroes.indexOf(color); return index < 0 ? Number.POSITIVE_INFINITY : index; };
  const spin = (color) => [...`${seed}:${color}`].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7);
  return unique.sort((a, b) => last(b) - last(a) || spin(a) - spin(b));
}

/** Capturas reais do software na Biblioteca da marca. Etiquetas: feature:, form:, dpr:, focus:x,y,w,h. */
const formOf = (row) => { const form = row.tags.find(item => item.startsWith("form:"))?.slice(5); return form === "mobile" || (!form && /\b(celular|mobile|smartphone)\b/i.test(row.name ?? "")) ? "mobile" : "desktop"; };
async function libraryCaptures() {
  // Perfil visual (0216): o que a tela MOSTRA e a leitura OCR já feita (reaproveitada se o arquivo for o mesmo).
  const { rows } = await db.query(`select a.id, a.name, a.tags, a.material_type, a.ai_instructions, a.storage_ref->>'objectKey' as key, p.summary, p.content_sha256, p.reading
    from assets a join asset_libraries l on l.id=a.library_id left join asset_visual_profiles p on p.asset_id=a.id
    where l.workspace_id=$1 and a.status='active' and a.material_type in ('screenshot_app','screenshot_site')`, [workspaceId]).catch(() => db.query(`select a.id, a.name, a.tags, a.material_type, a.ai_instructions, a.storage_ref->>'objectKey' as key
    from assets a join asset_libraries l on l.id=a.library_id
    where l.workspace_id=$1 and a.status='active' and a.material_type in ('screenshot_app','screenshot_site')`, [workspaceId]));
  return rows.filter(row => row.key).map(row => {
    const tag = prefix => row.tags.find(item => item.startsWith(prefix))?.slice(prefix.length);
    const focus = tag("focus:")?.split(",").map(Number);
    return {
      // Sem etiqueta form:, o nome decide ("Site PBC (celular) — …"): print de celular numa janela larga ficava ilegível (03/12/2026).
      candidate: { id: row.id, source: "brand_library", materialType: row.material_type, name: row.name, tags: row.tags, notes: row.ai_instructions ?? undefined, form: formOf(row) },
      ...(row.summary ? { seen: String(row.summary).slice(0, 360) } : {}),
      ...(row.content_sha256 && Array.isArray(row.reading?.facts) ? { stored: { sha256: row.content_sha256, facts: row.reading.facts.slice(0, 18) } } : {}),
      url: c.objectStorage.resolvePublicUrl(row.key),
      meta: { devicePixelRatio: Number(tag("dpr:")) || 1, ...(focus?.length === 4 && focus.every(Number.isFinite) ? { focus: { x: focus[0], y: focus[1], w: focus[2], h: focus[3] } } : {}), feature: tag("feature:"), form: formOf(row),
        // Origem da captura (url:/anchor:): permite RECAPTURAR o trecho pedido pelo Diretor com o gravador local (composição livre).
        ...(tag("url:") ? { sourceUrl: tag("url:") } : {}), ...(tag("anchor:") ? { anchor: tag("anchor:") } : {}) },
    };
  });
}

/** Histórico visual recente da marca (impressões das peças publicadas pela automação). */
/**
 * Biblioteca de materiais da marca (Configurações › Marca › Materiais): referências de estilo (imagem e vídeo,
 * com a orientação de uso que o cliente escreveu) e vídeos PRÓPRIOS (produto, institucional, gravação de tela)
 * que o vídeo pode usar como material. Vídeo cuja orientação diz "referência" nunca vira material de corte.
 */
async function brandLibrary() {
  const { rows } = await db.query(`select a.name, a.kind, a.material_type, a.ai_instructions, a.usage_rule, a.usage_priority, a.storage_ref->>'objectKey' as key
    from assets a join asset_libraries l on l.id=a.library_id where l.workspace_id=$1 and a.status='active' order by a.created_at desc limit 60`, [workspaceId]);
  const guidance = (row, max = 280) => [row.ai_instructions, row.usage_rule].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, max);
  const isReference = (row) => ["video_referencia", "referencia_visual", "campanha"].includes(row.material_type) || /\brefer[eê]ncia/i.test(guidance(row));
  return {
    // A chave e o tipo vão junto: o vídeo do Claude OLHA a referência (imagem ou quadros do vídeo), não só o nome.
    references: rows.filter(isReference).slice(0, 8).map((row) => ({ name: `${row.kind === "video" ? "vídeo" : "imagem"} "${String(row.name).slice(0, 60)}"`, guidance: guidance(row) || undefined, ...(row.key ? { key: row.key, kind: row.kind === "video" ? "video" : "image" } : {}) })),
    // Captura cadastrada leva a orientação da marca (ex.: recortes medidos de cada elemento) — o diretor não chuta coordenadas.
    // Referências visuais em IMAGEM: o Codex recebe como "referência de estilo" (luz, clima, acabamento), sem copiar.
    styleImages: rows.filter((row) => row.key && row.kind !== "video" && row.material_type === "referencia_visual").slice(0, 2).map((row) => ({
      candidate: { id: `biblioteca:${String(row.key).slice(-24)}`, source: "brand_library", materialType: "referencia_visual", name: String(row.name).slice(0, 80), tags: [], notes: guidance(row) || undefined },
      url: c.objectStorage.resolvePublicUrl(row.key) })),
    screens: new Map(rows.filter((row) => row.key && ["screenshot_site", "screenshot_app"].includes(row.material_type)).map((row) => [row.key, `${String(row.name).slice(0, 70)}${guidance(row) ? ` — ${guidance(row, 480)}` : ""}`])),
    videos: rows.filter((row) => row.kind === "video" && row.key && !isReference(row) && ["video_produto", "video_institucional", "gravacao_tela", null].includes(row.material_type ?? null))
      .slice(0, 2).map((row) => ({ objectKey: row.key, kind: "video", role: row.material_type === "gravacao_tela" ? "screen_recording" : "footage", label: `${String(row.name).slice(0, 60)}${guidance(row) ? ` — ${guidance(row).slice(0, 220)}` : ""}` })),
  };
}

/** Brief do Diretor Criativo para uma pauta de imagem/carrossel (o host chama o Codex com ele). */
async function imageBrief(idea, planned, context, library, catalog = [], products = []) {
  const refs = planned.plan.screens.flatMap((screen) => screen.spec.requiredReferences ?? []);
  const identity = context.profile?.identity ?? {};
  const medium = idea.format === "carousel" ? "carousel" : "image";
  // Composição livre: pedida pelo piloto (VORIX_FREE_LAYOUT), só peça única. Produto físico só com o catálogo de fotos
  // oficiais (P1…) — o piloto o pede com VORIX_FREE_LAYOUT_PRODUCTS (desligado por padrão; ver productCatalogFor).
  const freeLayout = request.freeLayout === true && medium === "image" && planned.plan.screens.length === 1 && (["software", "conceptual"].includes(planned.plan.mode) || (planned.plan.mode === "physical_product" && products.length > 0)) && (!request.textOverride || request.freeLayoutRedo === true);
  const layoutProducts = products.map((item) => ({ key: item.key, id: item.id, label: item.label }));
  const brief = briefFromIdea({
    // 05/12/2026: o Diretor não recebia o que a marca vende nem os diferenciais (iam só para o gerador de imagem).
    medium, brand: { name: context.brandName, positioning: identity.positioning, tone: identity.toneOfVoice ?? identity.tone, audience: identity.targetAudience, palette: palettePlanLines(palettePlan(identity)),
      ...(identity.businessDescription || identity.productsOrServices ? { offer: String(identity.businessDescription ?? [].concat(identity.productsOrServices).join(", ")).slice(0, 260) } : {}),
      differentiators: (Array.isArray(identity.differentiators) ? identity.differentiators : identity.differentiators ? [identity.differentiators] : []).map((item) => String(item).slice(0, 160)).slice(0, 5) },
    // Memória v2: repertório especializado do segmento (seletivo).
    // As regras do plano (planRules) já agem no planejador e as lições da memória chegam em "lessons" — repeti-las aqui só gastava tokens.
    expertise: expertiseFor({ businessKind: context.businessKind, presentation: context.presentation, mode: planned.plan.mode, format: idea.format, rules: context.memory?.planRules }),
    idea: { title: idea.title, objective: idea.commercialObjective, concept: idea.concept, keyMessage: idea.keyMessage, cta: idea.cta, audience: idea.targetAudience, caption: idea.caption },
    instructions: [idea.creativePrompt, idea.visualDirection, idea.approach, idea.narrativeStructure],
    // Restrições comerciais da pauta: SEMPRE (não são preferência). Pauta em camadas: o Diretor recebe as camadas.
    // Produto do catálogo: fiel como é e sem alegar licenciamento/parceria (regra da autorização comercial).
    restrictions: [...(layersOf(idea)?.restrictions ?? []).map((item) => item.text), ...(planned.plan.mode === "physical_product" ? [CATALOG_CLAIMS_RULE] : [])],
    ...(briefLayers && layersOf(idea) ? { layers: layersOf(idea) } : {}),
    inventory: materialInventory({ medium, productPhotos: refs.filter((ref) => ref.role === "product_photo" || ref.role === "product_variant").length, screens: refs.filter((ref) => ref.role === "software_capture").length, logo: true, references: library.references.length,
      // Provedor sem geração de imagem (declarado pelo piloto): o Diretor não recebe "O QUE O MOTOR DE IMAGEM GERA".
      ...(request.capabilities?.imageGeneration === false ? { conceptImages: false } : {}) }),
    recentConcepts: recentConceptsFrom(context.used.map((row) => row.creative)),
    lessons: planned.plan.screens[0]?.spec.learned ?? [],
    references: library.references,
    // Encenação da tela e narrativa: o Diretor vê as telas reais (miniaturas anexadas) e como as peças recentes as usaram.
    // Perfil visual: o Diretor lê o que cada tela MOSTRA (pessoas, fotos dentro da tela, funcionalidade), além da miniatura.
    // Tamanho e densidade (09/12/2026, RA-NOVA-2026-040b): a legibilidade de cada tela chega ao Diretor em qualquer estratégia.
    screens: catalog.map((item) => ({ key: item.key, label: item.seen ? `${item.label} — mostra: ${String(item.seen).slice(0, 220)}` : item.label, form: item.form, width: item.width, height: item.height, devicePixelRatio: item.devicePixelRatio })),
    screenUsage: screenUsageFrom(context.used.map((row) => row.creative)),
    ...(idea.format === "carousel" ? { slides: planned.plan.screens.map((screen) => [screen.screen.headline, screen.screen.body].filter(Boolean).join(" — ")) } : {}),
    // Tipografia do título: a fonte serifada do Perfil da Marca restringe; as fontes recentes pedem variedade.
    typography: { serifOnly: identity.typography?.family === "SERIF", recent: context.used.map((row) => row.creative?.direction?.typography?.face).filter(Boolean).slice(0, 4) },
    // COMPOSIÇÃO LIVRE (08/12/2026): peça única de software/conceitual — o Diretor desenha a composição (layout-spec.ts).
    ...(freeLayout ? { layout: { screens: catalog.map((item) => ({ key: item.key, id: item.id, width: item.width, height: item.height, devicePixelRatio: item.devicePixelRatio, form: item.form, label: item.label })), ...(layoutProducts.length ? { products: layoutProducts } : {}), hasCta: Boolean(idea.cta) } } : {}),
  });
  // CONTRATO DE CORES (09/12/2026, PBC-036c): o MESMO plano que o Diretor recebe (linhas e papéis) vai ao contrato da peça,
  // à revisão e aos requisitos do gerador — antes o contrato guardava só as 4 primeiras cores, sem papel.
  const colorPlan = palettePlan(identity);
  return { prompt: brief.prompt, schema: brief.schema, requestedLanguages: brief.briefing.requestedLanguages, footage: false, recentConcepts: recentConceptsFrom(context.used.map((row) => row.creative)),
    ...(colorPlan ? { palette: { lines: palettePlanLines(colorPlan), roles: palettePlanRoles(colorPlan) } } : {}),
    allowed: planned.plan.screens.map((screen) => [screen.spec.composition.archetype, ...screen.spec.composition.alternatives]),
    screens: catalog.map((item) => ({ key: item.key, id: item.id, width: item.width, height: item.height, devicePixelRatio: item.devicePixelRatio, form: item.form, label: item.label, ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}), ...(item.seen ? { seen: item.seen } : {}) })), slides: planned.plan.screens.length, serifOnly: identity.typography?.family === "SERIF",
    ...(freeLayout ? { freeLayout: true } : {}), ...(freeLayout && layoutProducts.length ? { products: layoutProducts } : {}),
    recentFaces: context.used.map((row) => row.creative?.direction?.typography?.face).filter(Boolean).slice(0, 4) };
}

/**
 * FOTOS OFICIAIS NA COMPOSIÇÃO LIVRE (06/12/2026): as fotos de produto que o plano escolheu para a pauta (só as do
 * catálogo da própria marca, já conferidas pelo plano) viram P1, P2… com miniatura — o Diretor ENXERGA a peça real e pode
 * usá-la como elemento "product" da composição. Nada é gerado: a foto entra pelo arquivo real (recorte ou moldura).
 */
async function productCatalogFor(planned) {
  const refs = [...new Map((planned.plan.screens[0]?.transmitted ?? []).filter((ref) => ref.role === "product_photo" || ref.role === "product_variant").map((ref) => [ref.id, ref])).values()].slice(0, 3);
  const out = [];
  for (const [index, ref] of refs.entries()) {
    const data = planned.assets?.[ref.id]?.data;
    if (!data) continue;
    const bytes = Buffer.from(data, "base64");
    const meta = await sharp(bytes).metadata();
    out.push({ key: `P${index + 1}`, id: ref.id, label: `camiseta ${String(ref.variantLabel ?? "").toLocaleLowerCase("pt-BR")} — estampa ${ref.productCode ?? "?"}`.replace(/camiseta\s+—/, "camiseta —"),
      width: meta.width, height: meta.height, thumb: await thumbnail(bytes), ...(ref.productCode ? { productCode: ref.productCode } : {}), ...(ref.variantLabel ? { variantLabel: ref.variantLabel } : {}) });
  }
  return out;
}

/**
 * Telas reais da empresa para o Diretor escolher (genérico: toda captura da Biblioteca). As do plano vêm primeiro;
 * miniatura leve para o Diretor ENXERGAR a página e apontar a região; a resolução cheia só é baixada se for escolhida.
 */
// 07/12/2026 (auditoria de tokens): eram até 10 miniaturas por chamada do Diretor, as do plano primeiro e o resto em
// qualquer ordem. Agora: as do plano, depois as da MESMA funcionalidade, depois as que mais compartilham palavras com a
// pauta — no máximo 6. Cada miniatura a menos é imagem a menos no contexto do Diretor.
const SCREEN_CATALOG_MAX = 6;
/**
 * GRADE DE COORDENADAS (06/12/2026, prova 028d): o Diretor pedia o trecho da tela (region em frações) sem referência
 * nenhuma na miniatura — o recorte do topo de S4 trouxe uma barra preta para o cartão de contato. A miniatura agora tem
 * linhas a cada 10% com os valores nas bordas (0.1 … 0.9) e o nome da tela: ele lê onde está o conteúdo que pede.
 */
async function gridThumb(bytes, width, key) {
  const base = await sharp(bytes).rotate().resize({ width, withoutEnlargement: true }).toBuffer();
  const { width: w, height: h } = await sharp(base).metadata();
  const font = Math.max(10, Math.round(w / 52));
  // Valores numa MARGEM fora da tela (em cima e à esquerda): nada do conteúdo fica coberto — o cabeçalho também se lê.
  const top = font + 8, left = font * 2 + 8;
  const parts = [];
  for (let step = 1; step < 10; step += 1) {
    const x = left + Math.round((w * step) / 10), y = top + Math.round((h * step) / 10), label = `0.${step}`;
    parts.push(`<line x1="${x}" y1="${top}" x2="${x}" y2="${top + h}" stroke="#FF2D7A" stroke-opacity="0.6" stroke-width="1" stroke-dasharray="4 4"/>`,
      `<line x1="${left}" y1="${y}" x2="${left + w}" y2="${y}" stroke="#FF2D7A" stroke-opacity="0.6" stroke-width="1" stroke-dasharray="4 4"/>`,
      `<text x="${x}" y="${font + 2}" font-family="Arial, sans-serif" font-size="${font}" fill="#C2185B" text-anchor="middle">${label}</text>`,
      `<text x="${left - 4}" y="${y + font / 2 - 1}" font-family="Arial, sans-serif" font-size="${font}" fill="#C2185B" text-anchor="end">${label}</text>`);
  }
  parts.push(`<text x="4" y="${font + 2}" font-family="Arial, sans-serif" font-size="${font}" font-weight="700" fill="#111">${key}</text>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w + left}" height="${h + top}">${parts.join("")}</svg>`;
  return sharp(base).extend({ top, left, bottom: 0, right: 0, background: "#FFFFFF" }).composite([{ input: Buffer.from(svg) }]).jpeg({ quality: 72 }).toBuffer();
}
/**
 * FATOS DO CADASTRO (06/12/2026, prova 028d: "base de fatos vazia"). Os fatos verificados só eram gravados quando a
 * pesquisa na internet dava certo — e ela falhou em todas as rodadas (limite do Claude). O que a PRÓPRIA empresa cadastrou
 * no Perfil da Marca (o que faz, produtos/serviços, diferenciais) é verificado por ela e já ia ao Diretor, mas não à fonte
 * que libera o que o texto da peça pode dizer. Sem consulta externa e sem custo; nada é inventado.
 */
function registeredFactsFrom(identity) {
  if (!identity) return [];
  const list = (value) => (Array.isArray(value) ? value : value ? [value] : []).map((item) => String(item).replace(/\s+/g, " ").trim()).filter((item) => item.length > 3);
  const facts = [
    ...list(identity.businessDescription).map((fact) => ({ fact, field: "o que a empresa faz" })),
    ...list(identity.productsOrServices).map((fact) => ({ fact, field: "produto/serviço" })),
    ...list(identity.differentiators).map((fact) => ({ fact, field: "diferencial" })),
    // PERFIL COMERCIAL (09/12/2026, RA-NOVA-2026-040): o posicionamento cadastrado pela empresa ("…com destaque para a
    // criação gratuita do site…") chegava ao Diretor mas não à conferência do texto. Entra por frase (o corte de 300
    // caracteres perdia o fim do parágrafo), como o resto do cadastro: o que a própria empresa afirma sobre a oferta.
    ...list(String(identity.positioning ?? "").split(/(?<=[.!?])\s+/)).map((fact) => ({ fact, field: "posicionamento" })),
  ];
  const seen = new Set();
  return facts.filter((item) => { const key = item.fact.toLowerCase(); if (seen.has(key)) return false; seen.add(key); return true; })
    .map((item) => ({ fact: item.fact.slice(0, 300), source: "cadastro da empresa (Perfil da Marca)", field: item.field })).slice(0, 20);
}
async function screenCatalogFor(captures, planned, idea) {
  const planIds = new Set(planned.plan.screens.flatMap((screen) => screen.transmitted.map((ref) => ref.id)));
  const planFeatures = new Set(captures.filter((item) => planIds.has(item.candidate.id)).map((item) => item.meta.feature).filter(Boolean));
  const tokens = (text) => new Set(String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 3));
  const ideaWords = tokens([idea?.title, idea?.keyMessage, idea?.category, idea?.visualDirection, idea?.concept].join(" "));
  const relevance = (item) => (planIds.has(item.candidate.id) ? 100 : 0) + (item.meta.feature && planFeatures.has(item.meta.feature) ? 10 : 0)
    + [...tokens(`${item.candidate.name} ${(item.candidate.tags ?? []).join(" ")} ${item.seen ?? ""}`)].filter((word) => ideaWords.has(word)).length;
  const ordered = [...captures].sort((a, b) => relevance(b) - relevance(a)).slice(0, SCREEN_CATALOG_MAX);
  const out = [];
  for (const capture of ordered) {
    try {
      const bytes = await ownedBytes(capture.url);
      const meta = await sharp(bytes).metadata();
      const thumb = await gridThumb(bytes, capture.meta.form === "mobile" ? 320 : 640, `S${out.length + 1}`);
      // Leitura OCR do perfil vale só para o MESMO arquivo (sha256 igual): contador/relógio que mudou é lido de novo.
      const sameFile = capture.stored && createHash("sha256").update(bytes).digest("hex") === capture.stored.sha256;
      out.push({ key: `S${out.length + 1}`, id: capture.candidate.id, label: String(capture.candidate.name ?? "tela").slice(0, 90), form: capture.meta.form, feature: capture.meta.feature, ...(capture.meta.sourceUrl ? { sourceUrl: capture.meta.sourceUrl } : {}),
        ...(capture.seen ? { seen: capture.seen } : {}), ...(sameFile ? { facts: capture.stored.facts } : {}),
        width: meta.width, height: meta.height, devicePixelRatio: capture.meta.devicePixelRatio, ...(capture.meta.focus ? { focus: capture.meta.focus } : {}), thumb: thumb.toString("base64") });
    } catch { /* captura indisponível: fica fora do catálogo */ }
  }
  return out;
}

async function visualHistory(usedRows) {
  const history = [];
  for (const row of usedRows.slice(0, 6)) {
    const stored = row.creative?.fingerprints;
    if (Array.isArray(stored) && stored.length) { history.push(...stored); continue; }
    // Peças anteriores ao motor novo: impressão calculada da primeira arte publicada.
    const url = row.image;
    if (!url) continue;
    try { history.push({ archetype: "legado", textLayout: "top", productCount: 0, palette: [], dHash: await dHash(await ownedBytes(url)) }); } catch { /* arte antiga indisponível: segue sem ela */ }
  }
  return history.slice(0, 8);
}

/** Monta o plano criativo de uma pauta e os arquivos originais das referências escolhidas. */
async function planIdea(idea, creative, context) {
  const titleAndMessage = `${idea.title} ${idea.keyMessage ?? ""}`.normalize("NFD").replace(/\p{M}/gu, "");
  const siteFeature = context.requireRealScreen && /\b(paginas?|sites?|landing pages?)\b/i.test(titleAndMessage)
    ? creative.features?.find(feature => feature.key === "editor_site") : undefined;
  const ideaReferences = [];
  const urls = new Map();
  for (const url of idea.referenceImages ?? []) {
    const photo = context.photosByUrl.get(url);
    // Camiseta com logo de outra marca nunca vai para post, mesmo anexada à pauta: o planejador escolhe uma estampa própria.
    if (photo && creative.blockedProducts?.includes(photo.code)) continue;
    const id = photo ? `produto:${photo.code}:${variantName(photo.color)}` : `pauta:${sha256Prefix(Buffer.from(url))}`;
    urls.set(id, url);
    const bytes = await ownedBytes(url);
    if (photo) ideaReferences.push({ id, source: "catalog", productCode: photo.code, variantLabel: variantName(photo.color), ...(await catalogPhotoSignals(bytes, variantName(photo.color))), ...(ideaReferences.some(item => item.productCode === photo.code) ? { explicitRole: "product_variant" } : {}) });
    else ideaReferences.push({ id, source: "idea_upload", siteCaptureScore: await siteCaptureScore(bytes) });
  }
  // Referência de ESTILO da Biblioteca da marca quando a pauta não trouxe uma (Configurações › Marca › Materiais).
  if (!ideaReferences.some((item) => item.explicitRole === "style_reference")) {
    for (const style of (await brandLibrary().catch(() => ({ styleImages: [] }))).styleImages ?? []) {
      ideaReferences.push(style.candidate);
      urls.set(style.candidate.id, style.url);
    }
  }
  const captureMeta = new Map();
  const libraryCandidates = [];
  if (creative.businessKind === "software") {
    const editorialSiteCaptures = siteFeature && context.captures.some(capture => capture.meta.feature === siteFeature.key && capture.candidate.tags.includes("view:editorial"));
    for (const capture of context.captures) {
      if (context.requireRealScreen && capture.meta.form !== "desktop") continue;
      if (siteFeature && capture.meta.feature !== siteFeature.key) continue;
      if (editorialSiteCaptures && !capture.candidate.tags.includes("view:editorial")) continue;
      libraryCandidates.push(capture.candidate); urls.set(capture.candidate.id, capture.url); captureMeta.set(capture.candidate.id, capture.meta);
    }
  }
  // Produtos liberados para pauta automática, em rodízio: só o primeiro com foto utilizável é medido.
  const editorialProducts = [];
  if (creative.businessKind === "physical_products" && creative.products?.length) {
    // Rodízio, reordenado pelo assunto da pauta. Nenhuma peça atende a ocasião pedida: mede a primeira do
    // rodízio mesmo assim — o planejador recusa e registra o motivo (a pauta vai para revisão).
    // Refação pedida por causa do produto: as peças das versões reprovadas saem do rodízio (se sobrar alguma).
    const kept = (context.keepProducts ?? []).filter(code => creative.products.includes(code) && !context.excludeProducts?.includes(code));
    const allowed = creative.products.filter(code => !context.excludeProducts?.includes(code));
    // Memória da marca: peça reprovada por produto em pautas diferentes vai para o fim do rodízio (não é bloqueada).
    const rotation = applyProductMemory(rotationOrder(allowed.length ? allowed : creative.products, context.used), context.memory);
    const rotated = [...kept, ...rotation.filter(code => !kept.includes(code))].map(code => ({ code, themes: creative.productThemes?.[code] ?? [] }));
    const ranked = rankProductsForIdea(rotated, idea);
    for (const { code, themes } of ranked.length ? ranked : rotated) {
      // Destaque e cores de apoio em rodízio (não mais a ordem alfabética do catálogo).
      const order = heroColorOrder(context.photos.filter(photo => photo.code === code).map(photo => variantName(photo.color)), context.heroColors ?? [], `${code}:${idea.id}`);
      const photos = context.photos.filter(photo => photo.code === code).sort((a, b) => order.indexOf(variantName(a.color)) - order.indexOf(variantName(b.color)));
      const seen = new Set();
      const measured = [];
      for (const photo of photos) {
        const label = variantName(photo.color);
        if (seen.has(label)) continue;
        seen.add(label);
        const signals = await catalogPhotoSignals(await ownedBytes(photo.url), label);
        if (signals.siteCaptureScore >= 0.62 || signals.variantColorCheck?.consistent === false) continue;
        const id = `produto:${code}:${label}`;
        urls.set(id, photo.url);
        measured.push({ id, variantLabel: label, siteCaptureScore: signals.siteCaptureScore, photoKind: signals.photoKind });
        if (measured.length >= 3) break;
      }
      if (measured.length) { editorialProducts.push({ code, themes, photos: measured }); break; }
    }
  }
  const layered = briefLayers ? layersOf(idea) : undefined;
  const plan = planEditorialCreative({
    ...(layered ? { layers: { demonstrative: layered.demonstrative, realCaptureRequired: layered.requirements.some((item) => item.kind === "real_capture") } } : {}),
    workspaceId, brandName: context.brandName, brandIdentity: context.profile?.identity, presentation: creative.presentation, businessKind: creative.businessKind, softwareFeatures: siteFeature ? [siteFeature] : creative.features, ...(creative.coreFeature && !siteFeature ? { coreFeature: creative.coreFeature } : {}), idea,
    ideaReferences, libraryCaptures: libraryCandidates, editorialProducts, history: context.history, allowAi: !context.requireRealScreen,
    avoidArchetypes: context.requireRealScreen ? [...(creative.avoidArchetypes ?? []), "phone_conversation"] : creative.avoidArchetypes,
    ...(context.requireRealScreen ? { explicitMode: "software" } : {}),
    ...(context.memory ? { memory: { archetypeBias: context.memory.archetypeBias, guidance: memoryGuidance(context.memory, "image", { mode: creative.businessKind === "physical_products" ? "physical_product" : "software" }), planRules: context.memory.planRules } } : {}),
    // Telas reais usadas nas peças recentes (rastro de cada peça): a regra "ativo distinto" evita repeti-las.
    recentCaptureIds: [...new Set(context.used.slice(0, 8).flatMap((row) => (row.creative?.trace?.references ?? []).filter((ref) => ref.role === "software_capture").map((ref) => ref.id)))],
  });
  // Cliente pediu tela REAL em todas as artes: a troca por imagem conceitual (telas reais esgotadas) é desfeita — repetir
  // um print é melhor que descumprir o pedido explícito.
  if (context.requireRealScreen) {
    plan.screens = plan.screens.map((item) => (item.assetsExhausted && item.rescue ? { ...item, spec: item.rescue.spec, instruction: item.rescue.instruction, transmitted: item.rescue.transmitted, rescue: undefined, assetsExhausted: false } : item));
  }
  const assets = {};
  const traced = [];
  const screenReferences = [...new Map([...plan.resolved.transmitted, ...plan.screens.flatMap(item => [...item.transmitted, ...(item.rescue?.transmitted ?? [])])].map(reference => [reference.id, reference])).values()];
  for (const reference of screenReferences) {
    const url = urls.get(reference.id);
    if (!url) continue;
    const bytes = reference.role === "software_capture" ? await ownedBytes(url) : await sharp(await ownedBytes(url)).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).png().toBuffer();
    const meta = await sharp(bytes).metadata();
    assets[reference.id] = { data: bytes.toString("base64"), ...(captureMeta.get(reference.id) ?? {}) };
    traced.push({ id: reference.id, source: reference.source, role: reference.role, sha256: sha256Prefix(bytes), bytes: bytes.length, width: meta.width, height: meta.height, ...(reference.productCode ? { productCode: reference.productCode, variantLabel: reference.variantLabel } : {}) });
  }
  if (context.requireRealScreen && !plan.blocked) {
    requireCondition(plan.screens.every(item => item.transmitted.some(ref => ref.role === "software_capture" && assets[ref.id])), "A refação exige captura real em todas as artes.");
    const desktopLayouts = ["device_laptop", "browser_window", "ui_focus"];
    for (const [index, { spec }] of plan.screens.entries()) {
      const archetype = desktopLayouts[index % desktopLayouts.length];
      Object.assign(spec.composition, { archetype, operation: "deterministic_composite",
        alternatives: desktopLayouts.filter(id => id !== archetype) });
    }
  }
  return {
    plan: {
      mode: plan.decision.mode, modeReasons: plan.decision.reasons, feature: plan.decision.feature?.feature.key, autoSelected: plan.autoSelected,
      blockers: plan.resolved.missing, excluded: plan.resolved.excluded.map(entry => ({ id: entry.reference.id, role: entry.reference.role, reason: entry.reason })),
      screens: plan.screens.map(item => ({ screen: item.screen, spec: item.spec, instruction: item.instruction, transmitted: item.transmitted.map(({ id, role, source, productCode, variantLabel }) => ({ id, role, source, productCode, variantLabel })),
        // Carrossel: versão conceitual da tela, usada só se ela for barrada (o piloto refaz só esta tela).
        ...(item.rescue ? { rescue: { spec: item.rescue.spec, instruction: item.rescue.instruction, transmitted: item.rescue.transmitted.map(({ id, role, source }) => ({ id, role, source })) } } : {}) })),
    },
    blocked: plan.blocked, assets, traced, productCodes: [...new Set(plan.resolved.transmitted.map(reference => reference.productCode).filter(Boolean))],
  };
}

function summarizes(post) {
  return { id: post.id, state: post.state, destinations: post.destinations.map(({ network, state, externalUrl, problem }) => ({ network, state, externalUrl, problem })) };
}

function publishedOnBoth(post) {
  return post.destinations.length === 2 && post.destinations.every(destination => destination.state === "PUBLISHED");
}

async function reconcile() {
  const { rows } = await db.query(`select p.id, a.editorial_idea_id from publication_plans p
    cross join lateral (select p.source_artifacts->0->'payload'->>'editorialIdeaId' as editorial_idea_id) a
    join editorial_ideas e on e.id=a.editorial_idea_id and e.workspace_id=p.workspace_id
    where p.tenant_id=$1 and p.workspace_id=$2 and p.idempotency_key like $3 and e.status in ('available','produced','approved') and ${NOT_REMOVED}`,
  [tenantId, workspaceId, `social:${prefix}:%`]);
  for (const row of rows) {
    const post = await c.social.posts.get({ ...scope, postId: row.id });
    if (publishedOnBoth(post)) {
      await db.query(`update editorial_ideas set status='published',status_changed_at=now(),updated_at=now()
        where id=$1 and workspace_id=$2 and tenant_id=$3 and status in ('available','produced','approved')`, [row.editorial_idea_id, workspaceId, tenantId]);
    } else if (["SCHEDULED", "PUBLISHING"].includes(post.state)) {
      // Aprovada por qualquer caminho (WhatsApp, tela, tempo esgotado com publicação): "Produzida" vira "Aprovada".
      await db.query(`update editorial_ideas set status='approved',status_changed_at=now(),updated_at=now()
        where id=$1 and workspace_id=$2 and tenant_id=$3 and status='produced'`, [row.editorial_idea_id, workspaceId, tenantId]);
    }
  }
}

// ---------------------------------------------------------------- refação depois da reprovação no WhatsApp

/** Escopo da refação direcionada (o que muda e o que fica), a partir do motivo e da leitura do Codex. */
function redoScopeFor(idea) {
  if (typeof request.redoReason !== "string" || !request.redoReason.trim()) return undefined;
  return resolveRedoScope({ reason: request.redoReason, screenCount: screensForIdea(idea).length, codex: request.redoCodex && typeof request.redoCodex === "object" ? request.redoCodex : undefined });
}

/** Texto reescrito pelo Codex, mas só nas telas que o motivo criticou: as demais voltam ao texto original. */
function effectiveTextOverride(idea) {
  const scope = redoScopeFor(idea);
  if (!request.textOverride || !scope) return request.textOverride;
  const screens = screensForIdea(idea);
  const original = idea.format === "carousel"
    ? { headline: screens[0]?.headline ?? "", body: screens[0]?.body ?? "", slides: (idea.carouselScript ?? []).map(slide => ({ headline: slide.headline, body: slide.body ?? "" })) }
    : { headline: screens[0]?.headline ?? idea.title, body: screens[0]?.body ?? "" };
  // 07/12/2026 (prova CB5H): o texto que estava NA ARTE (do Diretor) é a base do que se preserva — sem isso, a refação
  // que não mexia no texto voltava ao título da pauta e perdia o apoio.
  const art = idea.format !== "carousel" && request.previousCopy && typeof request.previousCopy.headline === "string" ? { headline: request.previousCopy.headline, body: String(request.previousCopy.body ?? "") } : undefined;
  return art ? redoArtText(original, art, request.textOverride, scope) : scopedText(original, request.textOverride, scope);
}

/** Texto reescrito na refação (título/subtítulo/telas): aplicado só na pauta refeita, sem alterar o Bolsão. */
function withTextOverride(idea) {
  const override = effectiveTextOverride(idea);
  if (!override || !request.onlyIdea || (idea.id !== request.onlyIdea && idea.externalId !== request.onlyIdea)) return idea;
  const clean = (value, max) => String(value ?? "").replace(/[\r\n]+/g, " ").replace(/["“”']/g, "").replace(/\s+/g, " ").trim().slice(0, max);
  if (idea.format === "carousel") {
    if (!Array.isArray(override.slides) || override.slides.length !== (idea.carouselScript ?? []).length) return idea;
    return { ...idea, carouselScript: idea.carouselScript.map((slide, index) => ({ ...slide, headline: clean(override.slides[index]?.headline, 90) || slide.headline, body: clean(override.slides[index]?.body, 220) || slide.body })) };
  }
  const headline = clean(override.headline, 90);
  const body = clean(override.body, 220);
  if (!headline) return idea;
  const prompt = String(idea.creativePrompt ?? "").replace(/TEXTO EXATO DA (?:CAPA\/ARTE|ARTE)\s*:\s*['“"][^\r\n'”"]+['”"]/gi, "").trim();
  return { ...idea, keyMessage: body ? `${headline}\n\n${body}` : headline, creativePrompt: `TEXTO EXATO DA ARTE: "${headline}"${prompt ? `\n${prompt}` : ""}` };
}

/**
 * PAUSA DA REFAÇÃO AUTOMÁTICA DE VÍDEO (12/12/2026, video-redo-pause.mjs no piloto). Só no caminho automático (sem id):
 * pedido pendente de VÍDEO — com a pausa ligada, ou de vídeo experimental (sempre) — fica RETIDO: status continua
 * 'pending', o motivo (reason) não é tocado e o detalhe ganha o prefixo VIDEO_RETIDO, que o claim automático nunca pega
 * (nem depois que a pausa for desligada). Pedido pelo id (refação manual, reprovação pelo operador) não é retido.
 * Imagem e carrossel: nenhum efeito (só publicações com videoVersionId no payload).
 */
// Vídeo que SÓ tem refação manual: experimental ou da arquitetura unificada (sem pacote de refação automática ainda).
const MANUAL_ONLY_VIDEO = `(v.draft #>> '{programmatic,concept,experimental}' is not null or v.draft #>> '{programmatic,concept,redo}' = 'manual'
  or p.source_artifacts->0->'payload'->>'experimental' = 'true')`;
async function retainVideoRedos(videoPause) {
  const { rows } = await db.query(`update publication_redo_requests r set updated_at=now(), detail=left($4 || case
      when ${MANUAL_ONLY_VIDEO} then 'vídeo com refação só manual (experimental ou arquitetura unificada) — nunca refaz sozinho' else 'refação automática de vídeo pausada' end
      || '; refação só manual (codex-social-redo.mjs <marca> --pedido=' || r.id || ')'
      || case when coalesce(r.detail, '') <> '' then ' || antes: ' || r.detail else '' end, 600)
    from publication_plans p left join video_versions v on v.id = p.source_artifacts->0->'payload'->>'videoVersionId'
    where p.id=r.publication_id and r.tenant_id=$1 and r.workspace_id=$2 and r.status='pending'
      and coalesce(r.detail, '') not like ($4 || '%') and p.source_artifacts->0->'payload' ? 'videoVersionId'
      and ($3::boolean or ${MANUAL_ONLY_VIDEO})
    returning r.id, r.detail`, [tenantId, workspaceId, videoPause === true, "VIDEO_RETIDO: "]);
  return rows;
}

/** Espelha a pausa da refação de vídeo (arquivo no servidor do piloto) para a API ler ao responder no WhatsApp. */
async function mirrorVideoRedoPause(active) {
  await db.query(`insert into editorial_runtime_flags (key, value, updated_at) values ('video_redo_pause', $1::jsonb, now())
    on conflict (key) do update set value=excluded.value, updated_at=now()`, [JSON.stringify({ active: active === true })]).catch(() => undefined);
}

async function claimRedo(onlyId, holdIds = [], { videoPause = false } = {}) {
  const retained = onlyId ? [] : await retainVideoRedos(videoPause);
  const result = await claimRedoNow(onlyId, holdIds);
  return retained.length ? { ...result, retained } : result;
}

/** Pega a próxima refação pendente desta marca (com o contexto que o Codex precisa para refazer). */
async function claimRedoNow(onlyId, holdIds = []) {
  await db.query(`update publication_redo_requests set status='failed', detail='A refação foi interrompida.', updated_at=now()
    where workspace_id=$1 and status='running' and updated_at < now() - interval '40 minutes'`, [workspaceId]);
  // Duas reprovações seguidas da mesma ideia: vale a mais recente (o último motivo do cliente); a anterior sai sem
  // aviso de falha.
  await db.query(`update publication_redo_requests r set status='failed', detail='Substituída pela reprovação mais recente desta ideia.', notified_at=now(), updated_at=now()
    where r.tenant_id=$1 and r.workspace_id=$2 and r.status='pending' and exists (select 1 from publication_redo_requests n
      where n.tenant_id=r.tenant_id and n.workspace_id=r.workspace_id and n.idea_id=r.idea_id and n.status='pending' and n.created_at > r.created_at)`, [tenantId, workspaceId]);
  // prev_detail/prev_updated: o estado ANTES de pegar o pedido (retomada de um pedido que aguardava material).
  const { rows: [job] } = await db.query(`update publication_redo_requests r set status='running', updated_at=now() from (
      select id, detail as prev_detail, updated_at as prev_updated from publication_redo_requests where tenant_id=$1 and workspace_id=$2 and status='pending' and ($3::text is null or id=$3)
        -- ESPERA MANUAL (08/12/2026): refação que o responsável mandou segurar (redo-hold.json no host) não é pega.
        and not (id = any($4::text[]))
        -- VÍDEO RETIDO (12/12/2026): pausa da refação automática de vídeo / vídeo experimental — só pelo id (manual).
        and ($3::text is not null or coalesce(detail, '') not like 'VIDEO_RETIDO:%')
        and not ((coalesce(detail, '') like 'COTA_CODEX%' or coalesce(detail, '') like 'COTA_CLAUDE%' or coalesce(detail, '') like 'VALIDACAO_PENDENTE%') and updated_at > now() - interval '30 minutes')
        -- AGUARDANDO MATERIAL (07/12/2026): só volta quando a Biblioteca da marca recebe material novo depois do pedido.
        and not (coalesce(detail, '') like 'MATERIAL_PENDENTE%' and not exists (select 1 from assets a join asset_libraries l on l.id=a.library_id
          where l.workspace_id=publication_redo_requests.workspace_id and a.status='active' and greatest(a.created_at, a.updated_at) > publication_redo_requests.updated_at))
        order by created_at limit 1 for update skip locked) p where r.id = p.id
    returning r.id, r.publication_id, r.idea_id, r.reason, r.attempt, r.slot, p.prev_detail, p.prev_updated`, [tenantId, workspaceId, typeof onlyId === "string" ? onlyId : null, holdIds]);
  if (!job) return { job: null };
  // RETOMADA COM MATERIAL (07/12/2026): o pedido enviado ao cliente e os materiais novos ou atualizados desde então (com a
  // imagem — o nome não diz o que a tela passou a mostrar). A leitura confere se agora dá; nada do resto é refeito à toa.
  let material;
  if (String(job.prev_detail ?? "").startsWith("MATERIAL_PENDENTE")) {
    // RETOMADA INTELIGENTE (08/12/2026): só conta material cujo CONTEÚDO mudou de verdade. Material já perfilado ANTES do
    // pedido e cuja impressão visual continua igual (ex.: captura atualizada só porque o relógio/contador mudou) não
    // reabre a refação. Sem perfil, ou perfilado depois do pedido, ou com mudança real → segue para a checagem de relevância.
    const { rows: fresh } = await db.query(`select a.id, a.name, a.storage_ref->>'objectKey' as key, a.storage_ref->'metadata'->>'contentType' as content_type,
        p.content_print, p.analyzed_at
      from assets a join asset_libraries l on l.id=a.library_id left join asset_visual_profiles p on p.asset_id=a.id
      where l.workspace_id=$1 and a.status='active' and greatest(a.created_at, a.updated_at) > $2 order by greatest(a.created_at, a.updated_at) desc limit 6`, [workspaceId, job.prev_updated])
      .catch(() => db.query(`select a.id, a.name, a.storage_ref->>'objectKey' as key, a.storage_ref->'metadata'->>'contentType' as content_type from assets a join asset_libraries l on l.id=a.library_id
        where l.workspace_id=$1 and a.status='active' and greatest(a.created_at, a.updated_at) > $2 order by greatest(a.created_at, a.updated_at) desc limit 6`, [workspaceId, job.prev_updated]));
    const items = [];
    const unchanged = [];
    for (const row of fresh) {
      let bytes;
      try { bytes = row.key ? Buffer.from(await c.objectStorage.read(row.key, { maxBytes: 25_000_000 })) : undefined; } catch { bytes = undefined; }
      const isImage = bytes && (!row.content_type || String(row.content_type).startsWith("image/"));
      if (isImage && row.content_print && row.analyzed_at && new Date(row.analyzed_at) <= new Date(job.prev_updated)) {
        try {
          const print = Buffer.from(await sharp(bytes).resize(24, 30, { fit: "fill" }).greyscale().raw().toBuffer());
          const stored = Buffer.from(String(row.content_print), "hex");
          let diff = 0;
          for (let index = 0; index < print.length; index += 1) diff += Math.abs(print[index] - (stored[index] ?? 0));
          // Mesmo limiar do perfil (asset-profile.mjs, PROFILE_CHANGE = 6): abaixo disso não é conteúdo novo.
          if (stored.length === print.length && diff / print.length < 6) { unchanged.push(String(row.name ?? "").slice(0, 120)); continue; }
        } catch { /* sem impressão: conta como novo */ }
      }
      let image;
      try { image = isImage ? (await sharp(bytes).resize({ width: 720, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString("base64") : undefined; } catch { image = undefined; }
      if (items.length < 3) items.push({ assetId: row.id, name: String(row.name ?? "").slice(0, 120), ...(image ? { image } : {}) });
    }
    const detail = String(job.prev_detail);
    const text = detail.replace(/^MATERIAL_PENDENTE:\s*/, "");
    const cut = text.indexOf(" || RETORNO");
    // Nada mudou de verdade: volta a esperar (mesmo pedido, sem aviso novo) — o piloto nem abre.
    if (!items.length) {
      await db.query("update publication_redo_requests set status='pending', detail=$2, updated_at=now() where id=$1 and status='running'", [job.id, detail.slice(0, 600)]);
      return { job: null, requeued: { id: job.id, reason: "material sem mudança de conteúdo", unchanged } };
    }
    material = { request: (cut >= 0 ? text.slice(0, cut) : text).trim().slice(0, 500), detail: detail.slice(0, 600), fresh: items, ...(unchanged.length ? { unchanged } : {}) };
  }
  const idea = await c.editorialIdeaRepository.get(workspaceId, job.idea_id);
  // Reprovada com motivo = refazer a MESMA ideia (29/11: a refação desistia porque a pauta estava "aprovada"/"em
  // produção" e a ideia voltava ao Bolsão para ser feita do zero). Só não refaz ideia arquivada ou já publicada.
  if (!idea || ["archived", "published"].includes(idea.status)) {
    await db.query("update publication_redo_requests set status='failed', detail=$2, updated_at=now() where id=$1", [job.id, idea ? "A ideia foi arquivada ou já publicada." : "A ideia não existe mais no Bolsão."]);
    return { job: null };
  }
  if (idea.status !== "available") {
    await db.query("update editorial_ideas set status='available', status_changed_at=now(), updated_at=now() where id=$1 and tenant_id=$2 and workspace_id=$3", [idea.id, tenantId, workspaceId]);
    idea.status = "available";
  }
  const { rows: [plan] } = await db.query("select source_artifacts->0->'payload' as payload from publication_plans where id=$1", [job.publication_id]);
  const { rows: history } = await db.query(`select r.reason, p.source_artifacts->0->'payload'->'catalogProductCodes' as codes from publication_redo_requests r
    join publication_plans p on p.id=r.publication_id where r.idea_id=$1 order by r.created_at`, [job.idea_id]);
  let previousImage;
  const url = plan?.payload?.imageUrls?.[0];
  if (url) {
    try { previousImage = (await sharp(await ownedBytes(url)).resize({ width: 720, withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer()).toString("base64"); } catch { /* sem a arte anterior: o Codex refaz só pelo texto */ }
  }
  // Carrossel: TODAS as telas reprovadas (a reescrita e a prova de correção olham a série inteira, não só a capa).
  const previousImages = [];
  for (const [index, screenUrl] of (Array.isArray(plan?.payload?.imageUrls) ? plan.payload.imageUrls : []).slice(0, 10).entries()) {
    if (index === 0 && previousImage) { previousImages.push(previousImage); continue; }
    try { previousImages.push((await sharp(await ownedBytes(screenUrl)).resize({ width: 560, withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer()).toString("base64")); }
    catch { previousImages.push(null); }
  }
  // Aprendizado da marca para a reescrita (texto, legenda, informação) — só erros recorrentes.
  const memory = await brandMemory().catch(() => undefined);
  // Versão reprovada, tela a tela: a refação direcionada recompõe sobre a base aprovada as telas que o motivo
  // não criticou (sem gerar imagem nova) e garante que as criticadas mudem.
  const creative = plan?.payload?.creative ?? {};
  const screensMeta = Array.isArray(creative.screens) ? creative.screens : [];
  const previousScreens = [];
  for (const [index, archetype] of (Array.isArray(creative.archetypes) ? creative.archetypes : []).entries()) {
    const meta = screensMeta[index] ?? {};
    let base;
    if (meta.baseUrl) {
      try { base = (await ownedBytes(meta.baseUrl)).toString("base64"); } catch { /* base indisponível: esta tela é gerada de novo */ }
    }
    previousScreens.push({ screen: index + 1, archetype: String(archetype), operation: ARCHETYPES[archetype]?.operation, imageSha256: creative.approvals?.[index]?.imageSha256,
      ...(creative.fingerprints?.[index] ? { fingerprint: creative.fingerprints[index] } : {}),
      ...(base ? { base, layout: meta.layout, logoPlacement: meta.logoPlacement, protectedAreas: meta.protectedAreas ?? [], ...(meta.aiReview ? { aiReview: meta.aiReview } : {}), ...(meta.sceneReview ? { sceneReview: meta.sceneReview } : {}) } : {}) });
  }
  const hint = resolveRedoScope({ reason: job.reason, screenCount: screensForIdea(idea).length });
  // Vídeo reprovado: a refação parte da versão exata que foi ao WhatsApp (o orquestrador de vídeo refaz).
  const video = typeof plan?.payload?.videoVersionId === "string" ? { versionId: plan.payload.videoVersionId, projectId: plan.payload.videoProjectId, sha256: plan.payload.videoSha256 } : undefined;
  return { job: {
    ...(video ? { video, brand: (await c.workspaceRepository.getById(workspaceId))?.name } : {}),
    // Reprovação de um pedido SOMENTE APROVAÇÃO: a refação volta também só para aprovação (nunca agenda nem publica).
    ...(video && plan?.payload?.approvalOnly === true ? { approvalOnly: true } : {}),
    ...(material ? { material } : {}),
    id: job.id, reason: job.reason, attempt: job.attempt, slot: job.slot, previousImage, ...(previousImages.length > 1 ? { previousImages } : {}), memory: memoryGuidance(memory, "redo"),
    // Fonte da versão reprovada (do Diretor ou herdada): a refação mantém a tipografia escolhida.
    ...((creative.direction?.typography ?? creative.typography)?.face ? { previousTypography: creative.direction?.typography ?? creative.typography } : {}),
    previousScreens, previousVersionProducts: Array.isArray(plan?.payload?.catalogProductCodes) ? plan.payload.catalogProductCodes.map(String) : [],
    // 06/12/2026: texto que estava NA ARTE quando veio do Diretor (a refação mantém o que o cliente não criticou) e as
    // versões da composição livre (a enviada e as alternativas) — base da refação localizada (VORIX_FREE_LAYOUT_REDO).
    ...(creative.copy?.source === "diretor" && creative.copy.headline ? { previousCopy: { headline: String(creative.copy.headline), body: String(creative.copy.support ?? "") } } : {}),
    ...(Array.isArray(creative.layoutVersions) && creative.layoutVersions.length ? { previousLayouts: creative.layoutVersions.slice(0, 3) } : {}),
    // 07/12/2026: peça feita por estratégia própria (designer programático/híbrida) — a refação volta para ela, com o código
    // guardado da versão reprovada (o piloto carrega pela adoção segura). Só a chave segura viaja; nunca arquivos.
    ...(creative.designSource?.strategy && /^[\w.-]+\/[\w.-]+\/[\w.-]+$/.test(String(creative.designSource.key ?? "")) ? { previousDesign: { strategy: String(creative.designSource.strategy), key: String(creative.designSource.key) } } : {}),
    scopeHint: { text: hint.text, image: hint.image, caption: hint.caption, product: hint.product, logo: hint.logo, unclear: hint.reading.unclear, changed: hint.changed, kept: hint.kept },
    previousArchetypes: Array.isArray(plan?.payload?.creative?.archetypes) ? plan.payload.creative.archetypes.map(String) : [],
    reasons: history.map(row => row.reason), previousProducts: [...new Set(history.flatMap(row => Array.isArray(row.codes) ? row.codes.map(String) : []))],
    idea: { id: idea.id, externalId: idea.externalId, title: idea.title, format: idea.format, category: idea.category, keyMessage: idea.keyMessage, caption: idea.caption,
      cta: idea.cta, visualDirection: idea.visualDirection, screens: screensForIdea(idea), carouselScript: idea.carouselScript ?? [] },
  } };
}

// >>> RAMO DE VÍDEO (Reels) — início do bloco autocontido
// ---------------------------------------------------------------- vídeo (Reels) a partir de pauta "video"

// Chave própria das publicações de vídeo e horário próprio (20h): não ocupa nem desloca os horários das
// 12h/19h das imagens e carrosséis.
const videoPrefix = "codex-editorial-video-v1";
const VIDEO_HOUR = "20";
const VIDEO_MAX_MATERIALS = 6;

// Bloco AUTOCONTIDO: só depende do que existe em qualquer versão deste backend (requireCondition,
// actorForPublish, catalogPhotos, libraryCaptures, ownedBytes, variantName, brands) e carrega o resto do
// dist sob demanda — as rodadas de imagem/carrossel não passam a depender de nada do vídeo.
async function videoModules() {
  const [route, processing, transcript, calendar, memory] = await Promise.all([
    import("./dist/interfaces/api/routes/v1/video-projects.route.js"),
    import("./dist/application/video-editing/process-video-version.js"),
    import("./dist/application/video-editing/transcript-tools.js"),
    import("./dist/application/creative-engine/editorial-calendar.js"),
    import("./dist/application/creative-engine/creative-memory.js"),
  ]);
  const config = loadApiConfig();
  return { service: route.buildVideoProjectsService({ pool: db, objectStorage: c.objectStorage, videoEngine: config.videoEngine }), videoSheetKey: processing.videoSheetKey, videoSourcePreviewKey: processing.videoSourcePreviewKey, buildSentences: transcript.buildSentences, engine: config.videoEngine, rankIdeasForSlot: calendar.rankIdeasForSlot, memory };
}

async function videoMotionModules() {
  const { buildMotionGenerationService } = await import("./dist/infrastructure/video-motion/build-motion-service.js");
  return buildMotionGenerationService({ config: loadApiConfig().videoMotion, pool: db, storage: c.objectStorage });
}

async function videoMotionStatus() {
  const { service, defaults } = await videoMotionModules();
  const config = loadApiConfig().videoMotion;
  const allowed = config.enabled && (config.workspaces.includes("*") || config.workspaces.includes(workspaceId));
  const estimate = service.estimate(defaults.provider, defaults.model, 4);
  const budget = await service.budget(scope);
  return { enabled: allowed && budget.remainingUsd >= estimate.usd, provider: defaults.provider, model: defaults.model, seconds: estimate.seconds, usdPerScene: estimate.usd, maxScenes: Math.max(0, Math.min(2, Math.floor(budget.remainingUsd / Math.max(0.01, estimate.usd)))), ...budget };
}

/** Peças da marca perto do horário (14 dias), para a variedade do calendário. */
async function videoRecentPieces(allIdeas) {
  const byId = new Map(allIdeas.map((idea) => [idea.id, idea]));
  const { rows } = await db.query(`select source_artifacts->0->'payload'->>'editorialIdeaId' as idea_id, coalesce(published_at, scheduled_at, created_at) as at
    from publication_plans where tenant_id=$1 and workspace_id=$2 and state not in ('cancelled','failed','superseded') and ${NOT_EXPERIMENTAL_PLAN} and ${NOT_REMOVED_PLAN}
      and coalesce(published_at, scheduled_at, created_at) > now() - interval '14 days' order by at desc limit 30`, [tenantId, workspaceId]);
  return rows.map((row) => { const idea = row.idea_id ? byId.get(row.idea_id) : undefined;
    return { ...(idea ? { ideaId: idea.id, title: idea.title, category: idea.category, approach: idea.approach, text: idea.keyMessage } : {}), format: idea?.format ?? "single_image", at: new Date(row.at).toISOString() }; });
}

/** Aprovações/reprovações desta marca no WhatsApp (só leitura, só deste workspace). */
async function videoBrandMemory(memory) {
  const { rows } = await db.query(`select q.workspace_id, q.publication_id, q.decision, q.reason, q.decided_at,
      jsonb_build_object('editorialIdeaId', p.source_artifacts->0->'payload'->'editorialIdeaId', 'catalogProductCodes', p.source_artifacts->0->'payload'->'catalogProductCodes',
        'creative', jsonb_build_object('archetypes', p.source_artifacts->0->'payload'->'creative'->'archetypes', 'mode', p.source_artifacts->0->'payload'->'creative'->'mode',
          'direction', jsonb_build_object('name', p.source_artifacts->0->'payload'->'creative'->'direction'->'name', 'language', p.source_artifacts->0->'payload'->'creative'->'direction'->'language',
            'typography', p.source_artifacts->0->'payload'->'creative'->'direction'->'typography'))) as payload
    from publication_approval_requests q join publication_plans p on p.id=q.publication_id and p.tenant_id=q.tenant_id and p.workspace_id=q.workspace_id
    where q.tenant_id=$1 and q.workspace_id=$2 and q.decision is not null and q.decided_at > now() - interval '60 days' and ${NOT_EXPERIMENTAL} order by q.decided_at desc limit 120`, [tenantId, workspaceId]);
  return memory.buildCreativeMemory(memory.feedbackEventsFromRows(rows), { workspaceId });
}

async function keyBytes(key) {
  const response = await fetch(signForExternalPublication(c.objectStorage.resolvePublicUrl(key)), { signal: AbortSignal.timeout(60000) });
  requireCondition(response.ok, `Arquivo do workspace indisponível (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

/** Miniatura JPEG para o diretor criativo (Codex) enxergar o material. */
async function thumbnail(bytes) {
  return (await sharp(bytes).rotate().resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer()).toString("base64");
}

const ownedKey = (url) => {
  const key = parseOwnedObjectUrl(url)?.key;
  const owner = key && classifyObjectKeyOwner(key);
  return owner?.kind === "workspace" && owner.tenantId === tenantId && owner.workspaceId === workspaceId ? key : undefined;
};

/** Texto do pedido do vídeo (vai para a validação: número/preço só se estiver aqui). */
function videoRequestText(idea) {
  return [`Pauta: ${idea.title}`, idea.keyMessage && `Mensagem: ${idea.keyMessage}`, idea.cta && `Chamada: ${idea.cta}`, idea.visualDirection && `Direção visual: ${idea.visualDirection}`, idea.caption && `Legenda: ${idea.caption}`]
    .filter(Boolean).join("\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ").slice(0, 1450);
}

/**
 * Materiais da pauta de vídeo: anexos da pauta (foto, captura, gravação), senão o que a marca tem —
 * fotos oficiais do catálogo (nunca peça com logo de terceiros), capturas reais do software pela
 * funcionalidade da pauta. Sem nada: o diretor criativo cria imagens conceituais (cenário "só a ideia").
 */
async function videoMaterials(idea, creative, modules) {
  const materials = [];
  // O detector de captura de tela erra em captura de CELULAR cheia de fotos de produto: o que a marca cadastrou
  // como "Screenshot do site/app" na biblioteca é tela real, com o nome descritivo do material.
  const libraryScreens = (await brandLibrary().catch(() => ({ screens: new Map() }))).screens ?? new Map();
  const photos = creative.businessKind === "physical_products" ? await catalogPhotos() : [];
  const photosByUrl = new Map(photos.map((photo) => [photo.url, photo]));
  for (const url of idea.referenceImages ?? []) {
    if (materials.length >= VIDEO_MAX_MATERIALS) break;
    const key = ownedKey(url);
    if (!key) continue;
    const photo = photosByUrl.get(url);
    if (photo && creative.blockedProducts?.includes(photo.code)) continue;
    const video = /\.(mp4|mov)$/i.test(key);
    if (video) { materials.push({ objectKey: key, kind: "video", role: "footage", label: "gravação anexada à pauta" }); continue; }
    const bytes = await ownedBytes(url);
    const meta = await sharp(bytes).metadata();
    const registeredScreen = libraryScreens.get(key);
    const site = photo ? 0 : registeredScreen ? 1 : await siteCaptureScore(bytes);
    materials.push({ objectKey: key, kind: "image", role: photo ? "product_photo" : site >= 0.62 ? "screenshot" : "reference",
      label: photo ? `produto ${photo.code} (${variantName(photo.color)})` : registeredScreen ? `captura real: ${registeredScreen}` : site >= 0.62 ? "captura de tela anexada" : "imagem anexada à pauta",
      width: meta.width, height: meta.height, thumb: await thumbnail(bytes), ...(photo ? { productCode: photo.code } : {}) });
  }
  if (!materials.length && creative.businessKind === "physical_products" && creative.products?.length) {
    // Pauta que cita os modelos pelo código (ex.: quiz "000037 e 000043"): exatamente essas peças, até 3 fotos
    // de cores diferentes de cada (só produtos elegíveis pela autorização comercial da empresa).
    const cited = [...new Set(`${idea.title} ${idea.keyMessage ?? ""} ${idea.visualDirection ?? ""} ${idea.creativePrompt ?? ""}`.match(/\b0\d{5}\b/g) ?? [])]
      .filter((code) => creative.products.includes(code) && !creative.blockedProducts?.includes(code)).slice(0, 3);
    for (const code of cited) {
      const seen = new Set();
      for (const photo of photos.filter((item) => item.code === code)) {
        const label = variantName(photo.color);
        const key = ownedKey(photo.url);
        if (!key || seen.has(label) || seen.size >= (cited.length > 1 ? 2 : 3)) continue;
        const bytes = await ownedBytes(photo.url);
        const signals = await catalogPhotoSignals(bytes, label);
        if (signals.siteCaptureScore >= 0.62 || signals.variantColorCheck?.consistent === false) continue;
        seen.add(label);
        const meta = await sharp(bytes).metadata();
        materials.push({ objectKey: key, kind: "image", role: "product_photo", label: `camiseta ${label.toLocaleLowerCase("pt-BR")} — estampa ${code}`, width: meta.width, height: meta.height, thumb: await thumbnail(bytes), productCode: code });
      }
    }
  }
  if (!materials.length && creative.businessKind === "physical_products" && creative.products?.length) {
    // Rodízio de estampas próprias, pelo assunto da pauta: a primeira peça com fotos de cores diferentes.
    const memory = await videoBrandMemory(modules.memory).catch(() => undefined);
    // TODAS as publicações da marca (imagens, carrosséis e vídeos): antes só os vídeos contavam e o vídeo repetia uma estampa
    // que já tinha saído num post de imagem (04/12/2026: "essas já foi utilizado em uma imagem específica").
    const usedRows = (await db.query(`select source_artifacts->0->'payload'->'catalogProductCodes' as codes from publication_plans
      where tenant_id=$1 and workspace_id=$2 and source_artifacts->0->'payload' ? 'catalogProductCodes' and ${NOT_REMOVED_PLAN} order by created_at desc limit 60`, [tenantId, workspaceId])).rows;
    const usedCodes = new Set(usedRows.flatMap((row) => (Array.isArray(row.codes) ? row.codes : []).map(String)));
    const rotated = modules.memory.applyProductMemory(rotationOrder(creative.products.filter((code) => !creative.blockedProducts?.includes(code)), usedRows), memory).map((code) => ({ code, themes: creative.productThemes?.[code] ?? [] }));
    // Estampa INÉDITA primeiro: o assunto da pauta escolhe entre as que nunca saíram; só sem nenhuma inédita volta ao rodízio.
    const fresh = rotated.filter((item) => !usedCodes.has(String(item.code)));
    const pool = fresh.length ? fresh : rotated;
    const ranked = rankProductsForIdea(pool, idea);
    // Pauta de VÁRIAS estampas ("três estampas", "3 estampas", "estampas diferentes"): uma foto de cada produto
    // diferente. Antes vinham 3 cores do MESMO produto e o vídeo "Três estampas em três batidas" mostrou uma só
    // (02/12/2026, reprovado na revisão editorial e pelo cliente).
    const ideaWords = `${idea.title} ${idea.keyMessage ?? ""} ${idea.concept ?? ""}`.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const counted = ideaWords.match(/\b(duas|dois|tres|quatro|2|3|4)\s+estampas?\b/);
    const prints = counted ? ({ duas: 2, dois: 2, tres: 3, quatro: 4 }[counted[1]] ?? Number(counted[1])) : /\bestampas\s+(diferentes|prontas|da colecao)\b|\bvarias\s+estampas\b/.test(ideaWords) ? 3 : 1;
    // VARIEDADE (12/12/2026): o Diretor escolhe entre peças reais elegíveis — a peça principal (até 2 cores) e outras
    // estampas do catálogo autorizado (1 foto cada), até 4 fotos. Pauta de várias estampas: uma foto de cada.
    const maxPhotos = 4;
    for (const { code } of ranked.length ? ranked : pool) {
      const seen = new Set();
      const perProduct = !materials.length && prints === 1 ? 2 : 1;
      for (const photo of photos.filter((item) => item.code === code)) {
        const label = variantName(photo.color);
        const key = ownedKey(photo.url);
        if (!key || seen.has(label) || materials.length >= maxPhotos || seen.size >= perProduct) continue;
        const bytes = await ownedBytes(photo.url);
        const signals = await catalogPhotoSignals(bytes, label);
        if (signals.siteCaptureScore >= 0.62 || signals.variantColorCheck?.consistent === false) continue;
        seen.add(label);
        const meta = await sharp(bytes).metadata();
        materials.push({ objectKey: key, kind: "image", role: "product_photo", label: `camiseta ${label.toLocaleLowerCase("pt-BR")} — estampa ${code}`, width: meta.width, height: meta.height, thumb: await thumbnail(bytes), productCode: code });
      }
      if (materials.length >= maxPhotos) break;
    }
  }
  if (creative.businessKind === "physical_products" && libraryScreens.size) {
    // Telas REAIS do site da empresa (Biblioteca, atualizadas pelo timer de capturas): a loja também é material do vídeo
    // de produto físico (12/12/2026 — antes só software/plataforma recebia telas e a CMKV ficava só com fotos).
    for (const [key, name] of [...libraryScreens].slice(0, 2)) {
      if (materials.length >= VIDEO_MAX_MATERIALS || materials.some((item) => item.objectKey === key)) continue;
      const bytes = await keyBytes(key).catch(() => undefined);
      if (!bytes) continue;
      const meta = await sharp(bytes).metadata();
      materials.push({ objectKey: key, kind: "image", role: "screenshot", label: `captura real do site: ${name}`, width: meta.width, height: meta.height, thumb: await thumbnail(bytes) });
    }
  }
  if (!materials.length && creative.businessKind === "software") {
    // Capturas reais da funcionalidade de que a pauta fala (etiqueta feature: na Biblioteca).
    const text = `${idea.title} ${idea.keyMessage ?? ""} ${idea.visualDirection ?? ""}`.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const feature = (creative.features ?? []).map((item) => ({ item, hits: item.keywords.filter((word) => text.includes(word)).length })).sort((a, b) => b.hits - a.hits)[0];
    const captures = await libraryCaptures();
    const chosen = captures.filter((capture) => !feature?.hits || capture.meta.feature === feature.item.key).slice(0, 4);
    for (const capture of chosen.length ? chosen : captures.slice(0, 4)) {
      const key = ownedKey(capture.url);
      if (!key) continue;
      const bytes = await ownedBytes(capture.url);
      const meta = await sharp(bytes).metadata();
      materials.push({ objectKey: key, kind: "image", role: "screenshot", label: `${capture.candidate.name}${capture.meta.feature ? ` (${capture.meta.feature})` : ""}`, width: meta.width, height: meta.height, thumb: await thumbnail(bytes) });
    }
  }
  if (!materials.length && creative.businessKind !== "physical_products" && libraryScreens.size) {
    // Telas REAIS cadastradas na Biblioteca ("Screenshot do site/app"), para site/plataforma que não é "software" (ex.:
    // comparador de preços): sem isso a pauta sem anexo chegava ao vídeo só com a gravação (02/12: 1 material).
    for (const [key, name] of [...libraryScreens].slice(0, 4)) {
      const bytes = await keyBytes(key).catch(() => undefined);
      if (!bytes) continue;
      const meta = await sharp(bytes).metadata();
      materials.push({ objectKey: key, kind: "image", role: "screenshot", label: `captura real: ${name}`, width: meta.width, height: meta.height, thumb: await thumbnail(bytes) });
    }
  }
  if (materials.length < VIDEO_MAX_MATERIALS) {
    // Gravações próprias da marca na biblioteca (produto, institucional, tela): a pauta não precisa anexá-las.
    const library = await brandLibrary().catch(() => ({ videos: [] }));
    for (const video of library.videos) if (materials.length < VIDEO_MAX_MATERIALS && !materials.some((item) => item.objectKey === video.objectKey)) materials.push(video);
  }
  return materials.map((material, index) => ({ id: `M${index + 1}`, ...material }));
}

function videoPostSummary(post) {
  return { id: post.id, state: post.state, destinations: post.destinations.map(({ network, state, format }) => ({ network, state, format })) };
}

async function videoAction(workspace, brandConfig) {
  const modules = await videoModules();
  const { service, videoSheetKey, videoSourcePreviewKey, buildSentences, engine } = modules;
  const creative = brandConfig.creative ?? { businessKind: "unknown" };
  const date = typeof request.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(request.date) ? request.date : undefined;
  requireCondition(engine.allWorkspaces || engine.enabledWorkspaces.includes(workspaceId), "Motor de vídeo não habilitado para esta marca");

  if (mode === "video_select") {
    requireCondition(date, "Data do vídeo inválida");
    const slot = `${date}T${VIDEO_HOUR}:00`;
    const allIdeas = await c.editorialIdeaRepository.listByWorkspace(workspaceId);
    const ideas = allIdeas.filter((idea) => idea.format === "video" && idea.status === "available" && (!idea.scheduledDate || idea.scheduledDate <= date));
    // Pauta com vídeo em produção (ou pronto e ainda não agendado): retoma em vez de abrir outro.
    const { rows: open } = await db.query(`select p.id as project_id, p.settings->'origin'->>'ideaId' as idea_id, v.id as version_id, v.status, v.stage
      from video_projects p join lateral (select id, status, stage from video_versions where project_id=p.id order by number desc limit 1) v on true
      where p.tenant_id=$1 and p.workspace_id=$2 and p.settings->'origin'->>'kind'='editorial_pilot' and p.created_at > now() - interval '3 days'
      order by p.created_at desc`, [tenantId, workspaceId]);
    const { rows: usedRows } = await db.query(`select source_artifacts->0->'payload'->>'editorialIdeaId' as id, state from publication_plans
      where tenant_id=$1 and workspace_id=$2 and idempotency_key like $3 and ${NOT_REMOVED_PLAN}`, [tenantId, workspaceId, `social:${videoPrefix}:%`]);
    const used = new Set(usedRows.filter((row) => row.state !== "cancelled").map((row) => row.id));
    const { rows: redoing } = await db.query(`select idea_id from publication_redo_requests where workspace_id=$1 and status in ('pending','running')`, [workspaceId]);
    const skip = new Set([...(Array.isArray(request.skipIdeaIds) ? request.skipIdeaIds.map(String) : []), ...redoing.map((row) => row.idea_id)]);
    const only = request.onlyIdea ? String(request.onlyIdea) : undefined;
    const eligible = ideas.filter((idea) => (only ? idea.id === only || idea.externalId === only : !used.has(idea.id) && !skip.has(idea.id)));
    const resume = !only && open.find((row) => eligible.some((idea) => idea.id === row.idea_id) && !["failed", "cancelled", "approved"].includes(row.status));
    const ranking = modules.rankIdeasForSlot(eligible, { slot, recent: await videoRecentPieces(allIdeas) });
    const idea = resume ? eligible.find((item) => item.id === resume.idea_id) : ranking[0]?.idea;
    if (!idea) return { brand: workspace.name, empty: true, videoIdeas: ideas.length };
    const { rows: [brandRow] } = await db.query("select profile from brand_visual_profiles where workspace_id=$1", [workspaceId]);
    const identity = (await brandProfileFor(workspaceId, brandRow?.profile))?.identity;
    const { rows: strategies } = await db.query(`select v.plan->>'strategy' as strategy from video_versions v join video_projects p on p.id=v.project_id
      where p.workspace_id=$1 and v.plan is not null order by v.created_at desc limit 5`, [workspaceId]);
    const memory = await videoBrandMemory(modules.memory).catch(() => undefined);
    const materials = resume ? undefined : await videoMaterials(idea, creative, modules);
    const library = await brandLibrary().catch(() => ({ references: [], videos: [] }));
    const { rows: recentVideos } = await db.query(`select source_artifacts->0->'payload'->'creative'->'video' as creative from publication_plans
      where tenant_id=$1 and workspace_id=$2 and idempotency_key like $3 order by created_at desc limit 8`, [tenantId, workspaceId, `social:${videoPrefix}:%`]);
    const recentConcepts = recentConceptsFrom(recentVideos.map((row) => row.creative));
    const fullIdea = allIdeas.find((item) => item.id === idea.id) ?? idea;
    const brief = briefFromIdea({
      medium: "video", brand: { name: workspace.name, positioning: identity?.positioning, tone: identity?.toneOfVoice ?? identity?.tone, audience: identity?.targetAudience },
      idea: { title: idea.title, objective: fullIdea.commercialObjective, concept: fullIdea.concept, keyMessage: idea.keyMessage, cta: idea.cta, audience: fullIdea.targetAudience },
      instructions: [fullIdea.creativePrompt, fullIdea.visualDirection, fullIdea.approach, fullIdea.narrativeStructure],
      ...(creative.businessKind === "physical_products" ? { restrictions: [CATALOG_CLAIMS_RULE] } : {}),
      inventory: materialInventory({ medium: "video", productPhotos: (materials ?? []).filter((m) => m.role === "product_photo").length, footage: (materials ?? []).filter((m) => m.kind === "video").length,
        screens: (materials ?? []).filter((m) => m.role === "screenshot" || m.role === "screen_recording").length, logo: true, references: library.references.length }),
      recentConcepts, lessons: memory ? modules.memory.memoryGuidance(memory, "video") : [], references: library.references,
    });
    return {
      brand: workspace.name, slot,
      creativeBrief: { prompt: brief.prompt, schema: brief.schema, requestedLanguages: brief.briefing.requestedLanguages, footage: (materials ?? []).some((m) => m.kind === "video"), recentConcepts },
      idea: { id: idea.id, externalId: idea.externalId, title: idea.title, keyMessage: idea.keyMessage, caption: idea.caption, cta: idea.cta, visualDirection: idea.visualDirection, category: idea.category, updatedAt: idea.updatedAt },
      request: videoRequestText(idea),
      ...(resume ? { resume: { projectId: resume.project_id, versionId: resume.version_id, status: resume.status, stage: resume.stage } } : { materials }),
      brandStyle: { name: workspace.name, tone: identity?.toneOfVoice ?? identity?.tone, colors: Array.isArray(identity?.colors) ? identity.colors.slice(0, 6) : undefined },
      businessKind: creative.businessKind, musicAvailable: engine.musicLibraryAvailable,
      // Site da marca: o motor de vídeo pode pedir uma GRAVAÇÃO REAL dele (gravador isolado, só este domínio).
      ...(brands.get(workspaceId)?.site ? { site: brands.get(workspaceId).site } : {}),
      // F3: áudio escolhido na ideia (ou automático). A decisão final (narração/voz) é tomada no piloto pelo material.
      audio: await db.query("select settings from video_idea_audio_settings where tenant_id=$1 and workspace_id=$2 and idea_id=$3", [tenantId, workspaceId, idea.id]).then((r) => r.rows[0]?.settings ?? null).catch(() => null),
      clientMusic: await db.query("select id, object_key, title, rights_statement from client_music_tracks where tenant_id=$1 and workspace_id=$2 and deleted_at is null", [tenantId, workspaceId]).then((r) => r.rows.map((x) => ({ id: x.id, objectKey: x.object_key, title: x.title, license: `música do cliente — ${x.rights_statement}` }))).catch(() => []),
      // Movimento por IA: só informado ao diretor quando liberado para a marca, com custo e saldo do mês.
      motion: await videoMotionStatus().catch(() => ({ enabled: false })),
      recentStrategies: strategies.map((row) => row.strategy).filter(Boolean),
      ...(memory ? { lessons: modules.memory.memoryGuidance(memory, "video") } : {}),
      calendar: ranking.slice(0, 3).map((entry) => ({ idea: entry.idea.externalId, score: Number(entry.score.toFixed(2)), reasons: entry.reasons })),
      // BRIEFING COMPLETO do fluxo programático (antes descartado): pauta inteira, perfil da marca, logo oficial,
      // referências e catálogo musical. Só dados DESTA empresa; o piloto separa o que é do consumidor do que é interno.
      ideaFull: { commercialObjective: fullIdea.commercialObjective, targetAudience: fullIdea.targetAudience, concept: fullIdea.concept, narrativeStructure: fullIdea.narrativeStructure, creativePrompt: fullIdea.creativePrompt, category: fullIdea.category },
      profile: { identity: identity ? { positioning: identity.positioning, targetAudience: identity.targetAudience, toneOfVoice: identity.toneOfVoice ?? identity.tone, businessDescription: identity.businessDescription, differentiators: identity.differentiators, notes: identity.notes, style: identity.style, typography: identity.typography, preferredPatterns: identity.preferredPatterns, forbiddenPatterns: identity.forbiddenPatterns, commercialIntensity: identity.commercialIntensity, imageStyles: identity.imageStyles, colors: identity.colors } : null },
      logo: await (async () => {
        const logoRef = Array.isArray(identity?.logos) ? [...identity.logos].sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9))[0] : undefined;
        if (!logoRef?.assetId) return null;
        const { rows: [asset] } = await db.query("select storage_ref->>'objectKey' as key, name from assets a join asset_libraries l on l.id=a.library_id where a.id=$1 and l.workspace_id=$2 and a.status='active'", [logoRef.assetId, workspaceId]);
        return asset?.key ? { objectKey: asset.key, name: asset.name, backgrounds: logoRef.backgrounds ?? [] } : null;
      })().catch(() => null),
      references: library.references,
      musicCatalog: await readFile("./assets/music-library/catalog.json", "utf8").then((t) => JSON.parse(t).tracks.map((x) => ({ id: x.id, title: x.title, mood: x.mood, bpm: x.bpm, seconds: x.seconds, ...(x.analysis ? { analysis: x.analysis } : {}) }))).catch(() => []),
    };
  }

  if (mode === "video_catalog_inventory") {
    // ARQUITETURA CRIATIVA UNIFICADA (experimental, 12/12/2026) — SÓ LEITURA: o catálogo ELEGÍVEL inteiro (autorização
    // comercial da empresa: creative.products − blockedProducts), uma linha por foto de cor, com a chave no storage DESTA
    // empresa e o preço público (mesma regra da loja). O agente criativo navega por miniaturas e busca o original sob demanda.
    const photos = creative.businessKind === "physical_products" ? await catalogPhotos() : [];
    const eligible = new Set((creative.products ?? []).filter((code) => !creative.blockedProducts?.includes(code)).map(String));
    const facts = await productFactsFor([...eligible]);
    const items = [];
    const seen = new Set();
    for (const photo of photos) {
      const code = String(photo.code), color = variantName(photo.color), key = ownedKey(photo.url);
      if (!eligible.has(code) || !key || seen.has(`${code}|${color}`)) continue;
      seen.add(`${code}|${color}`);
      const price = facts[code]?.prices?.[color] ?? facts[code]?.prices?.["*"];
      items.push({ code, color, key, name: facts[code]?.name ?? "", ...(price ? { priceCents: price.priceCents, priceFrom: price.priceFrom } : {}) });
    }
    return { products: eligible.size, blocked: (creative.blockedProducts ?? []).length, items, scope: "orgânico: Instagram e Facebook (autorização comercial registrada)" };
  }

  if (mode === "video_idea") {
    // Consulta leve (refação): situação atual da pauta.
    const idea = await c.editorialIdeaRepository.get(workspaceId, String(request.ideaId));
    requireCondition(idea?.format === "video", "Pauta de vídeo não encontrada");
    return { id: idea.id, status: idea.status, updatedAt: idea.updatedAt };
  }

  if (mode === "video_motion_generate") {
    // Movimento por IA a partir da FOTO OFICIAL: custo estimado, limite do mês, registro, fidelidade automática.
    // Bloqueado (sem chamada paga) se desligado, sem chave ou sem saldo — o piloto usa a foto original.
    const { service, defaults } = await videoMotionModules();
    const key = String(request.objectKey ?? "");
    requireCondition(classifyObjectKeyOwner(key)?.workspaceId === workspaceId, "Foto fora do workspace");
    const bytes = await keyBytes(key);
    const jpeg = await sharp(bytes).rotate().resize({ width: 1440, height: 1920, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
    const estimate = service.estimate(defaults.provider, defaults.model, Number(request.seconds) || 4);
    const outcome = await service.generate({ scope, provider: defaults.provider, model: defaults.model, source: { objectKey: key, bytes: jpeg, mimeType: "image/jpeg" }, prompt: String(request.prompt ?? "").slice(0, 1500),
      seconds: estimate.seconds, aspect: "9:16", ...(request.region ? { region: request.region } : {}), origin: { ideaId: request.ideaId ?? null, kind: "editorial_pilot" } });
    if (!outcome.ok) return { ok: false, id: outcome.generation.id, status: outcome.generation.status, reason: outcome.reason, estimatedUsd: outcome.generation.estimatedUsd };
    return { ok: true, id: outcome.generation.id, clipObjectKey: outcome.generation.clipObjectKey, seconds: outcome.generation.seconds, estimatedUsd: outcome.generation.estimatedUsd,
      fidelity: outcome.generation.fidelity, fidelitySheet: outcome.fidelitySheet.toString("base64"), original: (await sharp(bytes).rotate().resize({ width: 640, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer()).toString("base64") };
  }

  if (mode === "video_motion_decide") {
    const { service } = await videoMotionModules();
    const decided = await service.decide(scope, String(request.id), { approved: request.approved === true, findings: Array.isArray(request.findings) ? request.findings.map(String).slice(0, 10) : [], reviewer: "codex" });
    return { id: decided.id, status: decided.status, clipObjectKey: decided.clipObjectKey ?? null };
  }

  if (mode === "video_dossier_put") {
    // DOSSIÊ da geração programática (prompts, saídas, prévias, críticas, correções, código): no storage DESTA empresa.
    const runId = String(request.runId ?? ""), name = String(request.name ?? "");
    requireCondition(/^[a-z0-9-]{6,48}$/.test(runId) && /^[\w.-]{1,90}$/.test(name) && !name.includes(".."), "Arquivo do dossiê inválido");
    const types = { json: "application/json", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", txt: "text/plain; charset=utf-8", tsx: "text/plain; charset=utf-8" };
    const contentType = types[name.split(".").pop()?.toLowerCase() ?? ""];
    requireCondition(Boolean(contentType) && typeof request.data === "string", "Tipo de arquivo do dossiê não permitido");
    const body = Buffer.from(request.data, "base64");
    requireCondition(body.length > 0 && body.length <= 8 * 1024 * 1024, "Arquivo do dossiê grande demais");
    const key = `${tenantId}/${workspaceId}/dossie/${runId}/${name}`;
    await c.objectStorage.put({ key, body, contentType });
    return { key };
  }
  if (mode === "video_material_bytes") {
    // Materiais em resolução real para o preparo isolado (fluxo programático). Só chaves DESTA empresa.
    requireCondition(Array.isArray(request.keys) && request.keys.length >= 1 && request.keys.length <= 12, "Materiais inválidos");
    const files = [];
    let total = 0;
    for (const key of request.keys) {
      requireCondition(typeof key === "string" && classifyObjectKeyOwner(key)?.workspaceId === workspaceId, "Material fora do workspace");
      const bytes = await keyBytes(key);
      total += bytes.length;
      requireCondition(total <= 120 * 1024 * 1024, "Materiais grandes demais para o preparo");
      files.push({ key, data: bytes.toString("base64") });
    }
    return { files };
  }

  if (mode === "video_upload_media") {
    // Composição programática renderizada no contêiner isolado (MP4) → storage DESTA empresa (chave de 3 níveis).
    requireCondition(typeof request.data === "string" && typeof request.ideaId === "string", "Upload de mídia inválido");
    const bytes = Buffer.from(request.data, "base64");
    requireCondition(bytes.length > 1000 && bytes.length <= 80 * 1024 * 1024, "Mídia vazia ou grande demais (máx. 80 MB)");
    requireCondition(bytes.subarray(4, 8).toString("latin1") === "ftyp", "A mídia precisa ser MP4");
    const key = `${tenantId}/${workspaceId}/programmatic-${createHash("sha256").update(bytes).digest("hex").slice(0, 24)}.mp4`;
    await c.objectStorage.put({ key, body: bytes, contentType: "video/mp4" });
    return { objectKey: key, sha256: createHash("sha256").update(bytes).digest("hex") };
  }

  if (mode === "video_upload_photo") {
    // Foto REAL trazida pela pesquisa (baixada e conferida pelo piloto): guardada como veio (mesmos bytes e extensão)
    // no storage DESTA empresa — a refação reconstrói o material com o MESMO nome de arquivo que o código do vídeo usa.
    requireCondition(typeof request.data === "string" && typeof request.ideaId === "string", "Upload de foto inválido");
    const bytes = Buffer.from(request.data, "base64");
    requireCondition(bytes.length >= 5_000 && bytes.length <= 8 * 1024 * 1024, "Foto vazia ou grande demais (máx. 8 MB)");
    const ext = bytes[0] === 0xff && bytes[1] === 0xd8 ? "jpg" : bytes.subarray(0, 4).toString("hex") === "89504e47" ? "png" : bytes.subarray(8, 12).toString("latin1") === "WEBP" ? "webp" : "";
    requireCondition(Boolean(ext), "A foto precisa ser JPG, PNG ou WEBP");
    const meta = await sharp(bytes).metadata();
    requireCondition(Boolean(meta.width && meta.height), "Foto ilegível");
    // Chave de 3 níveis (empresa/espaço/arquivo): é o formato que a trava de dono reconhece (subpasta = "fora do workspace").
    const key = `assets/${tenantId}/${workspaceId}/video-web-${String(request.ideaId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60)}-${createHash("sha256").update(bytes).digest("hex").slice(0, 20)}.${ext}`;
    await c.objectStorage.put({ key, body: bytes, contentType: ext === "jpg" ? "image/jpeg" : `image/${ext}` });
    return { objectKey: key, width: meta.width, height: meta.height };
  }

  if (mode === "video_upload") {
    // Imagem conceitual gerada pelo Codex (cenário "só a ideia"): vai para o storage do workspace.
    requireCondition(typeof request.data === "string" && typeof request.ideaId === "string", "Upload de imagem inválido");
    const png = await sharp(Buffer.from(request.data, "base64")).rotate().resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true }).png().toBuffer();
    const meta = await sharp(png).metadata();
    const key = `assets/${tenantId}/${workspaceId}/video-gen-${String(request.ideaId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 60)}-${createHash("sha256").update(png).digest("hex").slice(0, 20)}.png`;
    await c.objectStorage.put({ key, body: png, contentType: "image/png" });
    return { objectKey: key, width: meta.width, height: meta.height };
  }

  const actor = await actorForPublish();

  if (mode === "video_queue") {
    const idea = await c.editorialIdeaRepository.get(workspaceId, request.ideaId);
    requireCondition(idea?.status === "available" && idea.format === "video" && idea.updatedAt === request.updatedAt, "A pauta mudou durante a preparação do vídeo");
    requireCondition(Array.isArray(request.materials) && request.materials.length >= 1 && request.materials.length <= VIDEO_MAX_MATERIALS, "Materiais do vídeo inválidos");
    for (const material of request.materials) requireCondition(typeof material.objectKey === "string" && classifyObjectKeyOwner(material.objectKey)?.workspaceId === workspaceId, "Material fora do workspace");
    const settings = request.settings ?? {};
    const { project, version } = await service.create({
      scope: scope, userId: actor.userId, title: `Pauta ${idea.externalId} — ${idea.title}`.slice(0, 120), aspect: "9:16", request: videoRequestText(idea),
      settings: { targetDurationSeconds: Math.max(8, Math.min(60, Number(settings.targetDurationSeconds) || 20)), editing: ["dinamico", "elegante", "direto"].includes(settings.editing) ? settings.editing : "dinamico",
        transitions: ["suaves", "moderadas", "marcantes"].includes(settings.transitions) ? settings.transitions : "moderadas", captions: settings.captions !== false, music: Boolean(settings.music) && engine.musicLibraryAvailable,
        origin: { kind: "editorial_pilot", ideaId: idea.id, externalId: idea.externalId } },
      materials: request.materials.map((material) => ({ url: c.objectStorage.resolvePublicUrl(material.objectKey), role: material.role, ...(material.label ? { label: String(material.label).slice(0, 80) } : {}) })),
      ...(request.draft ? { presetDraft: request.draft } : {}),
    });
    return { projectId: project.id, versionId: version.id };
  }

  if (mode === "video_status") {
    const { version, project } = await service.pilotVersion(scope, String(request.versionId));
    const done = ["ready_for_review", "needs_revision", "approved"].includes(version.status) && version.outputKey;
    let output;
    if (done && request.withMedia) {
      const bytes = await keyBytes(version.outputKey);
      let sheet;
      try { sheet = (await keyBytes(videoSheetKey(tenantId, workspaceId, version.id))).toString("base64"); } catch { /* prancha não gerada: revisão só pelo relatório */ }
      output = { sha256: createHash("sha256").update(bytes).digest("hex"), sizeBytes: bytes.length, ...(sheet ? { sheet } : {}) };
    }
    const needsSentences = version.stage === "awaiting_draft" || version.plan?.clips.some((clip) => clip.keepSourceAudio);
    const sourcePreviews = request.withMedia && (done || version.stage === "awaiting_draft") ? Object.fromEntries(
      (await Promise.all(project.materials.filter((material) => material.kind === "video").map(async (material) => {
        const key = videoSourcePreviewKey(tenantId, workspaceId, project.id, material.id);
        try { return [material.id, (await keyBytes(key)).toString("base64")]; } catch { return undefined; }
      }))).filter(Boolean)
    ) : undefined;
    return {
      versionId: version.id, projectId: project.id, number: version.number, status: version.status, stage: version.stage, progress: version.progress, message: version.message, error: version.error,
      warnings: version.warnings, gate: version.gate, draft: version.draft, renderMs: version.renderMs,
      plan: version.plan ? { strategy: version.plan.strategy, durationSeconds: version.plan.durationSeconds, clips: version.plan.clips.map((clip) => ({ id: clip.id, purpose: clip.purpose, assetId: clip.assetId, layout: clip.layout ?? "full", motion: clip.motion.type, region: clip.framing.region, transition: clip.transitionIn.type, recordStartSeconds: clip.recordStartSeconds, durationSeconds: clip.durationSeconds, texts: clip.overlays.map((overlay) => overlay.text) })),
        ...(version.plan.narration?.heard?.length ? { speech: version.plan.narration.heard } : {}) } : undefined,
      ...(needsSentences ? { sentences: buildSentences(Object.entries(project.transcripts).map(([materialId, transcript]) => ({ materialId, transcript }))).map((s) => ({ id: s.id, materialId: s.materialId, start: s.start, end: s.end, text: s.text })) } : {}),
      ...(sourcePreviews ? { sourcePreviews } : {}),
      ...(output ? { output } : {}),
      // Fontes de render da fila: a trava reconhece um vídeo programático mesmo se o rascunho perdeu os metadados.
      motionSources: project.materials.filter((m) => m.role === "generated_motion").map((m) => m.objectKey).filter((k) => typeof k === "string"),
      ...(version.draft?.programmatic ? { programmaticSource: (() => {
        const key = version.draft.programmatic.sourceKey ?? project.materials.find((m) => m.role === "generated_motion")?.objectKey;
        return typeof key === "string" && classifyObjectKeyOwner(key)?.workspaceId === workspaceId ? key : undefined;
      })() } : {}),
    };
  }

  if (mode === "video_revise") {
    requireCondition(request.draft && typeof request.reason === "string", "Revisão de vídeo inválida");
    const { version } = await service.pilotVersion(scope, String(request.versionId));
    const next = await service.reviseWithDraft({ scope: scope, userId: actor.userId, projectId: version.projectId, fromVersionId: version.id, reason: request.reason, draft: request.draft });
    return { versionId: next.id, number: next.number };
  }

  if (mode === "video_report") {
    // Falha ou revisão manual de uma pauta de vídeo: um alerta por pauta (e-mail da plataforma).
    const detail = typeof request.detail === "string" ? redactSecrets(request.detail).replace(/[\u0000-\u001f]+/g, " ").slice(0, 600) : "";
    const body = `Marca: ${workspace.name}\nVídeo (Reels) da pauta ${String(request.idea ?? "").slice(0, 80)} não foi agendado e foi para revisão manual.${detail ? `\n${detail}` : ""}`;
    await db.query("select enqueue_platform_email_alert('publication_failed', $1, 'Vídeo do piloto em revisão', $2, $3)", [`editorial-video:${workspaceId}:${String(request.ideaId ?? date ?? "")}`.slice(0, 160), body, `/workspaces/${workspaceId}/ideias`]);
    return { reported: true };
  }

  requireCondition(mode === "video_schedule" || mode === "video_validate", "Operação de vídeo inválida");
  const idea = await c.editorialIdeaRepository.get(workspaceId, request.ideaId);
  requireCondition(idea?.status === "available" && idea.format === "video" && idea.updatedAt === request.updatedAt, "A pauta mudou durante a produção do vídeo");
  const { version, project } = await service.pilotVersion(scope, String(request.versionId));
  requireCondition(project.settings.origin?.ideaId === idea.id, "O vídeo não é desta pauta");
  // Versão APROVADA pela pessoa (pedido "somente aprovação" respondido com sim) também pode ser publicada — 04/12/2026:
  // "aquele vídeo do preço baixo que aprovamos ontem? vai postar quando?".
  requireCondition(["ready_for_review", "approved"].includes(version.status) && version.gate?.status === "ready_for_review" && version.outputKey && version.plan, "O vídeo não passou no controle de qualidade");
  // Trava: só segue o arquivo EXATO que foi revisado (hash conferido aqui, no backend).
  const bytes = await keyBytes(version.outputKey);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  // APROVAÇÃO HUMANA deste arquivo exato (mesma versão, mesmo hash) no WhatsApp: é a autorização que vale para publicar.
  const { rows: [humanApproval] } = await db.query(`select q.code from publication_approval_requests q join publication_plans p on p.id=q.publication_id and p.tenant_id=q.tenant_id and p.workspace_id=q.workspace_id
    where q.tenant_id=$1 and q.workspace_id=$2 and q.decision='approve' and p.source_artifacts->0->'payload'->>'videoVersionId'=$3 and p.source_artifacts->0->'payload'->>'videoSha256'=$4 limit 1`, [tenantId, workspaceId, version.id, sha256]);
  requireCondition(version.status === "ready_for_review" || Boolean(humanApproval), "Versão aprovada sem o pedido de aprovação correspondente (mesmo arquivo)");
  // ÚLTIMA PORTA: vídeo programático (pelo rascunho OU pela fonte na fila) só segue com `publishable: true` ligado a
  // ESTA versão — código, render julgado, fonte, áudio declarado e os bytes deste MP4 final. Vale para o piloto, a
  // refação e o "publicar agora". "Somente aprovação" só cria o pedido à pessoa; "validate" não cria nada.
  // A pessoa que assistiu e aprovou ESTE arquivo substitui o veredito automático (refação e modo terminal não têm juiz).
  if (mode === "video_schedule" && request.approvalOnly !== true && !humanApproval) {
    const blocked = versionPublishBlock(version.draft, { sourceKeys: [version.draft?.programmatic?.sourceKey, ...project.materials.filter((m) => m.role === "generated_motion").map((m) => m.objectKey)], finalSha: sha256 });
    requireCondition(!blocked, blocked ?? "");
  }
  requireCondition(typeof request.sha256 === "string" && request.sha256 === sha256, "O vídeo mudou depois da revisão — publicação bloqueada");
  requireCondition(version.plan.aspect === "9:16" && version.plan.durationSeconds >= 5 && version.plan.durationSeconds <= 90, "Vídeo fora do formato do Reels");
  const slot = request.slot;
  requireCondition(typeof slot === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:00$/.test(slot), "Horário do vídeo inválido");
  const options = await c.social.posts.composerOptions(scope);
  const selected = brandConfig.accounts.map((id) => options.find((account) => account.accountId === id));
  requireCondition(selected.every((account) => account?.publishable), "Conta social da marca indisponível");
  // Reels só nas redes cuja conta aceita o formato (ex.: Página do Facebook sem Reels habilitado fica de fora e é registrada).
  const reelAccounts = selected.filter((account) => account.formats.some((item) => item.format === "reel"));
  requireCondition(reelAccounts.some((account) => account.network === "instagram"), "O Instagram da marca não aceita Reels");
  const skippedNetworks = selected.filter((account) => !reelAccounts.includes(account)).map((account) => account.network);
  // Endereço pelo conteúdo (hash no nome): a mídia publicada nunca é trocada por outra versão.
  const key = `assets/${tenantId}/${workspaceId}/${idea.id}-video-${sha256.slice(0, 20)}.mp4`;
  const { url } = await c.objectStorage.put({ key, body: bytes, contentType: "video/mp4" });
  let coverUrl;
  if (version.posterKey) {
    const poster = await keyBytes(version.posterKey);
    coverUrl = (await c.objectStorage.put({ key: `assets/${tenantId}/${workspaceId}/${idea.id}-video-${sha256.slice(0, 20)}.jpg`, body: poster, contentType: "image/jpeg" })).url;
  }
  const media = [{ url, kind: "video", width: 1080, height: 1920, mimeType: "video/mp4", sizeBytes: bytes.length, durationSec: Math.round(version.plan.durationSeconds * 10) / 10, hasAudio: true, ...(coverUrl ? { coverUrl } : {}) }];
  const scopeRedo = typeof request.redoJobId === "string";
  const campaignCta = creative.presentation === "fashion_campaign" && idea.cta && !idea.caption.includes(idea.cta) ? idea.cta : undefined;
  const caption = campaignCta ? `${idea.caption}\n\n${campaignCta}` : idea.caption;
  const input = { ...scope, base: { caption, media }, destinations: reelAccounts.map((account) => ({ accountId: account.accountId, format: "reel" })) };
  const checks = await c.social.posts.validate(input);
  for (const check of checks) requireCondition(!check.issues.length && !check.warnings.length, `${check.network}: ${[...check.issues.map((issue) => issue.message), ...check.warnings].join(". ")}`);
  if (mode === "video_validate") return { validated: true, idea: idea.externalId, sha256, sizeBytes: bytes.length, durationSeconds: version.plan.durationSeconds, networks: checks.map((check) => check.network), skippedNetworks, format: "reel" };
  // Vídeo que o cliente já reprovou (mesmo arquivo, mesma legenda) nunca volta.
  const { rows: rejectedRows } = await db.query(`select p.id, p.source_artifacts->0->'payload'->>'videoSha256' as sha,
      (select d.caption from social_post_destinations d where d.publication_id=p.id order by d.created_at limit 1) as caption
    from publication_approval_requests q join publication_plans p on p.id=q.publication_id and p.tenant_id=q.tenant_id and p.workspace_id=q.workspace_id
    where q.tenant_id=$1 and q.workspace_id=$2 and q.decision='reject' and p.source_artifacts->0->'payload'->>'editorialIdeaId'=$3 and ${NOT_EXPERIMENTAL}`, [tenantId, workspaceId, idea.id]);
  requireCondition(!rejectedRows.some((row) => row.sha === sha256), "Este é o mesmo vídeo que o cliente reprovou — publicação bloqueada.");
  // SOMENTE APROVAÇÃO (campanha de prova): o post é só o veículo do pedido no WhatsApp — nunca agenda nem publica.
  // Exige a regra de aprovação ligada (sem ela o post nasceria agendado) e confere o estado depois de criar.
  const approvalOnly = request.approvalOnly === true;
  // Voz/mixagem são subjetivas: vídeo programático com áudio só segue com APROVAÇÃO HUMANA (regra do WhatsApp ligada ou
  // pedido "somente aprovação"). Sem a regra, o post nasceria agendado sem ninguém ouvir — bloqueado.
  const humanAudio = humanReviewRequired(version.draft?.programmatic);
  if (humanAudio && !approvalOnly) {
    const { rows: [audioRule] } = await db.query(`select enabled, approver_phone from whatsapp_approval_rules where tenant_id=$1 and workspace_id=$2`, [tenantId, workspaceId]);
    requireCondition(audioRule?.enabled === true && Boolean(audioRule.approver_phone), `${humanAudio} — ligue a aprovação pelo WhatsApp desta marca ou envie só para aprovação`);
  }
  if (approvalOnly) {
    requireCondition(request.publishNow !== true, "Somente aprovação nunca publica agora");
    const { rows: [rule] } = await db.query(`select enabled, approver_phone from whatsapp_approval_rules where tenant_id=$1 and workspace_id=$2`, [tenantId, workspaceId]);
    requireCondition(rule?.enabled === true && Boolean(rule.approver_phone), "Aprovação pelo WhatsApp desligada para esta marca — envio bloqueado (sem ela o vídeo seria agendado)");
  }
  // Refação em somente aprovação: chave própria por pedido (a do pedido anterior foi cancelada após a decisão).
  let idempotencyKey = approvalOnly ? `${videoPrefix}:${slot}:aprovacao:${idea.id}${scopeRedo ? `:refeita:${request.redoJobId}` : ""}` : `${videoPrefix}:${slot}`;
  if (!approvalOnly && (scopeRedo || request.onlyIdea)) {
    const base = `${videoPrefix}:${slot}:refeita:${idea.id}`;
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      idempotencyKey = attempt === 1 ? base : `${base}:${attempt}`;
      const found = await c.publicationRepository.getPlanByIdempotency({ ...scope, idempotencyKey: `social:${idempotencyKey}` });
      if (found?.state !== "cancelled") break;
    }
  }
  const existing = await c.publicationRepository.getPlanByIdempotency({ ...scope, idempotencyKey: `social:${idempotencyKey}` });
  if (existing && existing.state !== "cancelled") return { existing: videoPostSummary(await c.social.posts.get({ ...scope, postId: existing.id })) };
  const publishNow = request.publishNow === true;
  // Registro do motor (estratégia, composições, Quality Gate, revisão visual do Codex), limitado em tamanho.
  const recordText = redactSecrets(JSON.stringify({ strategy: version.plan.strategy, durationSeconds: version.plan.durationSeconds, layouts: version.plan.clips.map((clip) => clip.layout ?? "full"), gate: version.gate.status, review: request.review ?? null, direction: request.direction && typeof request.direction === "object" ? request.direction : null, trace: request.trace ?? null }));
  const videoRecord = { video: recordText.length < 60000 ? JSON.parse(recordText) : { strategy: version.plan.strategy, gate: version.gate.status } };
  const post = await c.social.posts.create({ ...input, actor, idempotencyKey, when: publishNow ? { mode: "now" } : { mode: "schedule", localDateTime: slot, timezone }, source: {
    artifacts: [{ artifactId: idea.id, artifactType: "video", schemaId: "social.post", schemaVersion: 1, checksum: sha256,
      payload: { editorialIdeaId: idea.id, externalId: idea.externalId, videoUrl: url, videoVersionId: version.id, videoProjectId: project.id, videoSha256: sha256,
        creative: videoRecord,
        ...(approvalOnly ? { approvalOnly: true, ideaTitle: idea.title, durationSeconds: Math.round(version.plan.durationSeconds * 10) / 10, concept: String(request.concept ?? "").slice(0, 400),
          // Programático: reprovar com motivo refaz e devolve SÓ para aprovação (operação assistida).
          ...(version.draft?.programmatic ? { programmatic: true } : {}) } : {}),
        ...(scopeRedo ? { redoJobId: request.redoJobId } : {}) } }],
  } });
  if (approvalOnly && post.state !== "AWAITING_APPROVAL") {
    // Nunca deixa um post de prova agendado: cancela na hora e para.
    await c.social.posts.cancel({ ...scope, postId: post.id, actor }).catch(() => undefined);
    throw new Error(`Post de aprovação nasceu em ${post.state} (esperado AWAITING_APPROVAL) — cancelado, nada será publicado`);
  }
  if (scopeRedo) {
    await db.query(`update publication_redo_requests set status='done', result_publication_id=$2, change_summary=$4, updated_at=now() where id=$1 and workspace_id=$3`,
      [request.redoJobId, post.id, workspaceId, typeof request.changeSummary === "string" ? request.changeSummary.slice(0, 300) : null]);
  }
  if (approvalOnly) return { awaitingApproval: videoPostSummary(post), idea: idea.externalId, sha256, durationSeconds: version.plan.durationSeconds, skippedNetworks };
  await db.query(`update editorial_ideas set status='approved',status_changed_at=now(),updated_at=now() where id=$1 and workspace_id=$2 and tenant_id=$3 and status='available'`, [idea.id, workspaceId, tenantId]);
  return { [publishNow ? "submitted" : "scheduled"]: videoPostSummary(post), idea: idea.externalId, slot, sha256, skippedNetworks };
}
// <<< RAMO DE VÍDEO (Reels) — fim do bloco autocontido

/**
 * VERSÃO JÁ PRODUZIDA NO LUGAR DA ENVIADA (07/12/2026, RAA-036). A r2 foi produzida, renderizada, aprovada pelo Quality
 * Gate e pela revisão, mas a regra de melhor versão manteve a r1. Antes, usar a r2 exigia reprovar a r1 e abrir uma refação
 * (nova sessão do designer). Agora a versão guardada (imagem exata + veredito do Gate pelo SHA-256) substitui a que aguarda
 * aprovação: mesma pauta, legenda, redes e horário. Recuperar NÃO é reprovar: o pedido antigo do WhatsApp expira como
 * "mudou fora do WhatsApp" (nenhuma decisão em nome do cliente, a pauta não volta ao Bolsão) e a nova versão vai para a
 * aprovação humana. Travas: só AWAITING_APPROVAL, mesma pauta, Gate pelo SHA, peça reprovada não volta, legenda única.
 */
async function swapVersion() {
  requireCondition(typeof request.publicationId === "string" && typeof request.image === "string" && typeof request.ideaId === "string", "Troca de versão inválida");
  const { rows: [plan] } = await db.query(`select id, idempotency_key, source_artifacts from publication_plans where id=$1 and tenant_id=$2 and workspace_id=$3`,
    [request.publicationId, tenantId, workspaceId]);
  const artifact = Array.isArray(plan?.source_artifacts) ? plan.source_artifacts[0] : undefined;
  const payload = artifact?.payload;
  requireCondition(Boolean(payload?.editorialIdeaId), "Publicação editorial não encontrada nesta marca");
  requireCondition(payload.editorialIdeaId === request.ideaId, "A versão recuperada é de outra pauta");
  const post = await c.social.posts.get({ ...scope, postId: plan.id });
  requireCondition(post.state === "AWAITING_APPROVAL", `Só a publicação que aguarda aprovação troca de versão (estado atual: ${post.state})`);
  requireCondition(!post.scheduledAt || Date.parse(post.scheduledAt) - Date.now() > 20 * 60000, "Faltam menos de 20 minutos para o horário — a troca não teria tempo de aprovação");
  const { rows: [rule] } = await db.query(`select enabled, approver_phone from whatsapp_approval_rules where tenant_id=$1 and workspace_id=$2`, [tenantId, workspaceId]);
  requireCondition(rule?.enabled === true && Boolean(rule.approver_phone), "Aprovação pelo WhatsApp desligada para esta marca — troca bloqueada (a versão seria agendada sem aprovação)");
  const body = Buffer.from(request.image, "base64");
  const guard = verifyApprovedArt([body], request.approvals);
  requireCondition(guard.ok, guard.ok ? "" : guard.reason);
  const { width, height, format: codec } = await sharp(body).metadata();
  requireCondition(width === 1080 && height === 1350 && codec === "jpeg", "A arte final deve ser JPEG 1080 x 1350 (4:5)");
  const sha = createHash("sha256").update(body).digest("hex");
  const currentSha = Array.isArray(payload.creative?.approvals) ? payload.creative.approvals.map((item) => String(item?.imageSha256 ?? "")) : [];
  requireCondition(!currentSha.includes(sha), "Esta versão já é a que aguarda aprovação");
  const caption = post.destinations[0]?.caption ?? "";
  const { rows: rejectedRows } = await db.query(`select p.id, p.source_artifacts->0->'payload'->'creative'->'approvals' as approvals,
      (select d.caption from social_post_destinations d where d.publication_id=p.id order by d.created_at limit 1) as caption
    from publication_approval_requests q join publication_plans p on p.id=q.publication_id and p.tenant_id=q.tenant_id and p.workspace_id=q.workspace_id
    where q.tenant_id=$1 and q.workspace_id=$2 and q.decision='reject' and p.source_artifacts->0->'payload'->>'editorialIdeaId'=$3 and ${NOT_EXPERIMENTAL}`, [tenantId, workspaceId, payload.editorialIdeaId]);
  const rejectedPieces = rejectedRows.map((row) => ({ id: row.id, caption: row.caption ?? "", imageSha256: Array.isArray(row.approvals) ? row.approvals.map((item) => String(item?.imageSha256 ?? "")) : [] }));
  requireCondition(!matchesRejectedPiece({ imageSha256: [sha], caption }, rejectedPieces), "Esta é a mesma peça que o cliente reprovou — troca bloqueada.");
  const slot = String(plan.idempotency_key ?? "").match(/\d{4}-\d{2}-\d{2}T(?:12|19):00/)?.[0];
  requireCondition(Boolean(slot), "Horário editorial da publicação não identificado");
  const { url } = await c.objectStorage.put({ key: `assets/${tenantId}/${workspaceId}/${payload.editorialIdeaId}-${sha.slice(0, 20)}.jpg`, body, contentType: "image/jpeg" });
  const media = [{ url, kind: "image", width, height, mimeType: "image/jpeg", sizeBytes: body.length }];
  const input = { ...scope, base: { caption, media }, destinations: post.destinations.map((item) => ({ accountId: item.accountId, format: item.format })) };
  const checks = await c.social.posts.validate(input);
  for (const check of checks) requireCondition(!check.issues.length && !check.warnings.length, `${check.network}: ${[...check.issues.map((issue) => issue.message), ...check.warnings].join(". ")}`);
  const given = request.recovery && typeof request.recovery === "object" ? request.recovery : {};
  const text = (value, max) => redactSecrets(String(value ?? "")).replace(/[\u0000-\u001f]+/g, " ").slice(0, max);
  const recovery = { round: Number(given.round) || null, strategy: text(given.strategy, 60), reason: text(given.reason, 400),
    review: { mean: Number(given.review?.mean) || null, art: Number(given.review?.art) || null },
    checks: Array.isArray(given.checks) ? given.checks.slice(0, 12).map((item) => text(item, 200)) : [] };
  const creative = { ...(payload.creative ?? {}), approvals: request.approvals, versionRecovery: { from: plan.id, fromImageSha256: currentSha, imageSha256: sha, at: new Date().toISOString(), ...recovery } };
  const actor = await actorForPublish();
  // A legenda é única por pauta: o post anterior sai antes (cancelado pelo operador — não é reprovação do cliente).
  await c.social.posts.cancel({ ...scope, postId: plan.id, actor });
  const idempotencyKey = `${String(plan.idempotency_key).replace(/^social:/, "")}:versao:${sha.slice(0, 12)}`;
  const created = await c.social.posts.create({ ...input, actor, idempotencyKey, when: { mode: "schedule", localDateTime: slot, timezone }, source: {
    artifacts: [{ ...artifact, checksum: createHash("sha256").update(url).digest("hex"), payload: { ...payload, imageUrls: [url], creative } }] } });
  if (created.state !== "AWAITING_APPROVAL") {
    // Nunca agenda sem aprovação: encerra a nova e devolve a pauta ao Bolsão (sem perder a ideia).
    await c.social.posts.cancel({ ...scope, postId: created.id, actor }).catch(() => undefined);
    await db.query(`update editorial_ideas set status='available', status_changed_at=now(), updated_at=now() where id=$1 and tenant_id=$2 and workspace_id=$3 and status in ('produced','approved')`,
      [payload.editorialIdeaId, tenantId, workspaceId]);
    throw new Error(`A nova versão nasceu em ${created.state} (esperado AWAITING_APPROVAL) — cancelada; a pauta voltou ao Bolsão`);
  }
  return { replaced: plan.id, awaitingApproval: summarizes(created), imageSha256: sha, slot };
}

/**
 * PROVEDORES DO MOTOR (08/12/2026, migração 0217): política do painel, chave da API (só para o login do piloto, nunca em
 * log), reserva/acerto do gasto com TRAVA (chamadas concorrentes não furam os limites) e o estado em uso para o painel.
 */
const EDITORIAL_OPENAI_SECRET = "editorial:openai-api";
const money = (value) => Math.round(Number(value ?? 0) * 1e6) / 1e6;
async function aiSettings() {
  const { rows: [row] } = await db.query("select * from editorial_ai_settings where id='default'");
  return row;
}
/** Usado + reservado (aberto) por janela: execução, dia e mês (fuso do banco, o mesmo do painel). */
async function aiWindows(client, runId) {
  const { rows: [row] } = await client.query(`select
      coalesce(sum(case when run_id=$1 then (case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end) end), 0)::float as run,
      coalesce(sum(case when created_at >= date_trunc('day', now()) then (case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end) end), 0)::float as day,
      coalesce(sum(case when created_at >= date_trunc('month', now()) then (case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end) end), 0)::float as month
    from editorial_ai_spend where created_at >= date_trunc('month', now()) or run_id=$1`, [runId ?? ""]);
  return row;
}
/**
 * PERFIL DE PRODUÇÃO (10/12/2026, migração 0221): linha do banco → perfil validado pelo domínio (a única validação).
 * Inválido nunca é "corrigido": volta o motivo e a marca não roda com outro motor.
 */
function checkedProfile(row) {
  const valid = validateProfileConfig(row.config);
  if (!valid.ok) return { invalid: `perfil ${row.profile_key}@v${row.version} inválido: ${valid.errors.join("; ")}`.slice(0, 600) };
  return { id: row.id, workspaceId: row.workspace_id, profileKey: row.profile_key, version: row.version, name: row.name, status: row.status, config: valid.config };
}
async function profileResolve() {
  requireCondition(typeof workspaceId === "string" && workspaceId, "Perfil sem a marca");
  const select = "select id, workspace_id, profile_key, version, name, status, config from editorial_production_profiles";
  let row, source;
  if (typeof request.profileId === "string" && request.profileId) {
    // Indicado pelo operador (uma execução avulsa): rascunho, sombra ou ativo da MESMA marca.
    ({ rows: [row] } = await db.query(`${select} where id=$1 and workspace_id=$2 and status <> 'retired'`, [request.profileId, workspaceId]));
    requireCondition(row, "Perfil indicado não existe nesta marca (ou está aposentado)");
    source = "explicito";
  } else if (typeof request.redoJobId === "string" && request.redoJobId) {
    // REFAÇÃO: o perfil gravado na peça original (mesmo aposentado depois). Peça feita sem perfil = refação sem perfil.
    const { rows: [origin] } = await db.query(`select p.source_artifacts->0->'payload'->'productionProfile'->>'id' as profile_id from publication_redo_requests r
      join publication_plans p on p.id=r.publication_id where r.id=$1 and r.workspace_id=$2`, [request.redoJobId, workspaceId]);
    if (!origin?.profile_id) return { profile: null, source: "refacao-sem-perfil" };
    ({ rows: [row] } = await db.query(`${select} where id=$1 and workspace_id=$2`, [origin.profile_id, workspaceId]));
    if (!row) return { error: `perfil ${origin.profile_id} da peça original não encontrado` };
    source = "refacao";
  } else {
    ({ rows: [row] } = await db.query(`${select} where workspace_id=$1 and status in ('active','shadow') order by (status='active') desc limit 1`, [workspaceId]));
    source = row?.status === "active" ? "ativo" : "sombra";
  }
  if (!row) return { profile: null };
  const profile = checkedProfile(row);
  if (profile.invalid) return { error: profile.invalid };
  let contingency;
  if (profile.config.contingency.mode === "profile" && source !== "sombra") {
    // Contingência DECLARADA: a versão ativa do perfil alternativo; sem ativa, a mais nova não aposentada.
    const { rows: [alt] } = await db.query(`${select} where workspace_id=$1 and profile_key=$2 and status <> 'retired' order by (status='active') desc, version desc limit 1`,
      [workspaceId, profile.config.contingency.profileKey]);
    const checked = alt ? checkedProfile(alt) : undefined;
    contingency = checked && !checked.invalid ? { profile: checked } : { unavailable: checked?.invalid ?? `perfil de contingência ${profile.config.contingency.profileKey} não encontrado` };
  }
  return { profile, source, ...(contingency ? { contingency } : {}) };
}

async function aiAction() {
  if (mode === "ai_profile_resolve") return profileResolve();
  // FILA DE REVISÃO COM SAÍDA (10/12/2026, failure-kind.mjs): fatos do banco para decidir se uma pauta retida volta —
  // quando a pauta foi editada e quando a Biblioteca da empresa recebeu material novo. Só leitura.
  if (mode === "ai_review_facts") {
    requireCondition(typeof workspaceId === "string" && workspaceId, "Fila de revisão sem a marca");
    const ids = (Array.isArray(request.ideaIds) ? request.ideaIds : []).map(String).filter(Boolean).slice(0, 200);
    const { rows: ideas } = ids.length ? await db.query("select id, updated_at, status from editorial_ideas where workspace_id=$1 and id = any($2::text[])", [workspaceId, ids]) : { rows: [] };
    const { rows: [library] } = await db.query(`select max(greatest(a.created_at, a.updated_at)) as changed_at from assets a join asset_libraries l on l.id=a.library_id
      where l.workspace_id=$1 and a.status='active'`, [workspaceId]);
    const libraryChangedAt = library?.changed_at ? new Date(library.changed_at).toISOString() : null;
    return { facts: Object.fromEntries(ideas.map((row) => [row.id, { ideaUpdatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null, libraryChangedAt, status: row.status }])) };
  }
  if (mode === "ai_db_session") {
    // Sonda da regressão (12/12/2026): a sessão deste backend está somente leitura? (PGOPTIONS do docker exec)
    const { rows: [row] } = await db.query("show transaction_read_only");
    return { readOnly: row?.transaction_read_only === "on" };
  }
  if (mode === "ai_provider_policy") {
    const row = await aiSettings().catch(() => undefined);
    if (!row) return { available: false };
    const used = await aiWindows(db, "");
    const runLimit = Number(row.limit_run_usd);
    const budgetOk = used.day + runLimit <= Number(row.limit_day_usd) + 1e-9 && used.month + runLimit <= Number(row.limit_month_usd) + 1e-9;
    // API DIRETA DE IMAGENS (08/12/2026, migração 0218): ligada só pelo painel; modelo e qualidade escolhidos lá.
    return { available: true, contingency: row.api_contingency_enabled === true, priority: row.provider_priority, keyStatus: row.key_status,
      imagesEnabled: row.api_images_enabled === true, imageModel: row.image_model ?? null, imageQuality: row.image_quality ?? null,
      limits: { run: runLimit, day: Number(row.limit_day_usd), month: Number(row.limit_month_usd) }, used: { day: money(used.day), month: money(used.month) }, budgetOk,
      ...(budgetOk ? {} : { budgetReason: `usado/reservado hoje US$ ${used.day.toFixed(2)}, no mês US$ ${used.month.toFixed(2)}` }) };
  }
  if (mode === "ai_openai_key") {
    // Só o piloto pede (host do servidor). PROVA: uma pauta, somente aprovação. CONTINGÊNCIA: só com a opção ligada no painel.
    const row = await aiSettings();
    requireCondition(row?.key_status === "active", "Chave da API do motor não está ativa no painel");
    if (request.purpose === "contingencia") requireCondition(row.api_contingency_enabled === true, "Contingência pela API desligada no painel");
    // IMAGENS (08/12/2026): a chave vai ao piloto SÓ para a rota direta de imagens, e só com a opção ligada no painel.
    else if (request.purpose === "imagens") requireCondition(row.api_images_enabled === true, "Imagens pela API direta desligadas no painel");
    // PERFIL (10/12/2026): a autorização é o perfil da marca — ativo, ou outro (rascunho/sombra/o da peça original na refação)
    // só numa execução de UMA pauta indicada. O perfil precisa declarar a API direta de imagens.
    else if (request.purpose === "perfil") {
      requireCondition(typeof workspaceId === "string" && workspaceId && typeof request.profileId === "string" && request.profileId, "Uso da chave pelo perfil sem a marca ou o perfil");
      const { rows: [profileRow] } = await db.query("select id, workspace_id, profile_key, version, name, status, config from editorial_production_profiles where id=$1 and workspace_id=$2", [request.profileId, workspaceId]);
      requireCondition(profileRow, "Perfil de produção não encontrado nesta marca");
      const checked = checkedProfile(profileRow);
      // A chave da OpenAI vai para a API direta de imagens OU para o Codex por chave (perfil Codex "api"/"hybrid", 10/12/2026).
      const codexKeyed = checked.config && checked.config.director.provider === "codex" && checked.config.director.access !== "subscription";
      requireCondition(!checked.invalid && (checked.config.image.provider === "openai_images" || codexKeyed), checked.invalid ?? "O perfil não autoriza a chave da OpenAI (nem imagens pela API nem Codex por chave)");
      requireCondition(profileRow.status === "active" || (typeof request.onlyIdea === "string" && request.onlyIdea), "Perfil não ativo: a chave só vai para uma pauta indicada");
    }
    else requireCondition(request.purpose === "prova" && typeof request.onlyIdea === "string" && request.onlyIdea && request.approvalOnly === true, "Uso da chave fora da prova autorizada (uma pauta, somente aprovação)");
    const stored = await c.secretManager.get(EDITORIAL_OPENAI_SECRET).catch(() => undefined);
    requireCondition(typeof stored?.value?.apiKey === "string" && stored.value.apiKey.startsWith("sk-"), "Chave da API do motor ausente no cofre");
    return { apiKey: stored.value.apiKey };
  }
  // VALIDAÇÃO DA CHAVE DA OPENAI (10/12/2026, credentials-check.mjs): só leitura e sem crédito — GET /v1/models/<modelo>
  // para os modelos pedidos (imagem e texto). Devolve só o status de cada modelo; a chave nunca sai do contêiner.
  if (mode === "ai_credentials_check") {
    const stored = await c.secretManager.get(EDITORIAL_OPENAI_SECRET).catch(() => undefined);
    const apiKey = stored?.value?.apiKey;
    if (typeof apiKey !== "string" || !apiKey.startsWith("sk-")) return { openai: { key: "ausente", models: [] } };
    const models = (Array.isArray(request.models) ? request.models : []).map(String).filter((id) => /^[a-z0-9.-]{3,60}$/i.test(id)).slice(0, 6);
    const checked = [];
    for (const id of models) {
      const response = await fetch(`https://api.openai.com/v1/models/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(15000) }).catch((error) => ({ status: 0, error }));
      checked.push({ model: id, status: response.status, available: response.status === 200 });
    }
    return { openai: { key: "presente", models: checked } };
  }
  if (mode === "ai_spend_reserve") {
    const estimate = money(request.estimate);
    requireCondition(Number.isFinite(estimate) && estimate > 0 && estimate <= 50, "Reserva inválida");
    const client = await db.connect();
    try {
      await client.query("begin");
      // Trava única do gasto: reservas concorrentes (marcas em paralelo, refação) são decididas uma de cada vez.
      await client.query("select pg_advisory_xact_lock(hashtext('editorial_ai_spend'))");
      const { rows: [row] } = await client.query("select limit_run_usd, limit_day_usd, limit_month_usd, limit_month_openai_usd, limit_month_anthropic_usd from editorial_ai_settings where id='default'");
      const used = await aiWindows(client, request.runId);
      const limits = { run: Number(row.limit_run_usd), day: Number(row.limit_day_usd), month: Number(row.limit_month_usd) };
      // LIMITE DE IMAGENS PAGAS DA EXECUÇÃO (08/12/2026): decidido sob a MESMA trava das reservas. Conta toda reserva de imagem
      // desta execução que não terminou provando "nenhuma imagem e nenhum custo" (em andamento, com imagem, resultado
      // desconhecido) — só a recusa da API (acerto 0, sem imagem) libera a vaga.
      const maxImages = request.provider === "openai_images" && Number.isInteger(request.maxPaidImages) && request.maxPaidImages >= 0 ? request.maxPaidImages : undefined;
      if (maxImages !== undefined) {
        const runId = String(request.runId ?? "").slice(0, 120);
        requireCondition(runId, "Limite de imagens sem a execução");
        const { rows: [counted] } = await client.query(`select count(*)::int as n from editorial_ai_spend where run_id=$1 and provider='openai_images'
          and not (status='settled' and coalesce(images,0)=0 and coalesce(cost_usd,0)=0)`, [runId]);
        if (counted.n >= maxImages) {
          await client.query("rollback");
          return { ok: false, window: "images", used: { images: counted.n }, reason: `limite de ${maxImages} imagem(ns) paga(s) da execução: ${counted.n} já usada(s) ou com resultado desconhecido` };
        }
      }
      for (const [window, label] of [["run", "da execução"], ["day", "do dia"], ["month", "do mês"]]) {
        if (used[window] + estimate > limits[window] + 1e-9) {
          await client.query("rollback");
          return { ok: false, window, used: { run: money(used.run), day: money(used.day), month: money(used.month) }, reason: `limite ${label} (US$ ${limits[window].toFixed(2)}): já usado/reservado US$ ${used[window].toFixed(4)} + esta chamada até US$ ${estimate.toFixed(2)}` };
        }
      }
      // LIMITE MENSAL DO PROVEDOR (10/12/2026, migração 0222): OpenAI (Codex por chave + imagens) e Anthropic (Claude por
      // chave) têm teto próprio, conferido junto com o da plataforma e o da empresa — sob a mesma trava.
      const vendor = request.provider === "anthropic" ? "anthropic" : "openai";
      const vendorLimit = Number(vendor === "anthropic" ? row.limit_month_anthropic_usd : row.limit_month_openai_usd);
      if (Number.isFinite(vendorLimit)) {
        const { rows: [vendorUsed] } = await client.query(`select coalesce(sum(case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end), 0)::float as month
          from editorial_ai_spend where created_at >= date_trunc('month', now()) and ${vendor === "anthropic" ? "provider = 'anthropic'" : "provider in ('codex', 'openai_images')"}`);
        if (vendorUsed.month + estimate > vendorLimit + 1e-9) {
          await client.query("rollback");
          return { ok: false, window: "provider", reason: `limite do mês da ${vendor === "anthropic" ? "Anthropic" : "OpenAI"} (US$ ${vendorLimit.toFixed(2)}): já usado/reservado US$ ${vendorUsed.month.toFixed(4)} + esta chamada até US$ ${estimate.toFixed(2)}` };
        }
      }
      // LIMITES DO PERFIL DA EMPRESA (10/12/2026): somados aos globais (que continuam o teto da plataforma), sob a mesma trava.
      // Execução = a mesma conta acima; dia e mês = só o gasto DESTA empresa.
      if (typeof request.profileId === "string" && request.profileId) {
        const { rows: [profileRow] } = await client.query("select id, workspace_id, profile_key, version, name, status, config from editorial_production_profiles where id=$1 and workspace_id=$2", [request.profileId, workspaceId ?? ""]);
        const checked = profileRow ? checkedProfile(profileRow) : { invalid: "perfil de produção não encontrado nesta marca" };
        if (checked.invalid) { await client.query("rollback"); return { ok: false, window: "profile", reason: checked.invalid }; }
        const { rows: [company] } = await client.query(`select
            coalesce(sum(case when created_at >= date_trunc('day', now()) then (case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end) end), 0)::float as day,
            coalesce(sum(case when status='reserved' then estimate_usd else coalesce(cost_usd, estimate_usd) end), 0)::float as month
          from editorial_ai_spend where workspace_id=$1 and created_at >= date_trunc('month', now())`, [workspaceId]);
        const own = checked.config.limits;
        for (const [window, label, spent, limit] of [["run", "da execução (perfil)", used.run, own.runUsd], ["day", "do dia da empresa (perfil)", company.day, own.dayUsd], ["month", "do mês da empresa (perfil)", company.month, own.monthUsd]]) {
          if (spent + estimate > limit + 1e-9) {
            await client.query("rollback");
            return { ok: false, window, reason: `limite ${label} (US$ ${limit.toFixed(2)}): já usado/reservado US$ ${spent.toFixed(4)} + esta chamada até US$ ${estimate.toFixed(2)}` };
          }
        }
      }
      const id = `aispend-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      // Provedor real da chamada (08/12/2026): Codex por chave ou a API direta de imagens (com qualidade e tamanho pedidos).
      const spendProvider = request.provider === "openai_images" ? "openai_images" : request.provider === "anthropic" ? "anthropic" : "codex";
      const quality = spendProvider === "openai_images" && ["low", "medium", "high", "xhigh", "max"].includes(request.imageQuality) ? request.imageQuality : null;
      const size = spendProvider === "openai_images" && /^\d{3,4}x\d{3,4}$/.test(String(request.imageSize ?? "")) ? request.imageSize : null;
      await client.query(`insert into editorial_ai_spend (id, run_id, workspace_id, idea_id, provider, auth_mode, model, step, format, status, estimate_usd, redo, experimental, image_quality, image_size)
        values ($1,$2,$3,$4,$11,'api',$5,$6,$7,'reserved',$8,$9,$10,$12,$13)`,
        [id, String(request.runId ?? "").slice(0, 120) || null, workspaceId ?? null, request.ideaId ?? null, String(request.model ?? "").slice(0, 60) || null, String(request.step ?? "").slice(0, 80) || null, request.format ?? null, estimate, request.redo === true, request.experimental === true, spendProvider, quality, size]);
      await client.query("commit");
      return { ok: true, id, used: { run: money(used.run + estimate), day: money(used.day + estimate), month: money(used.month + estimate) } };
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
  // ALTERNÂNCIAS E BLOQUEIOS (10/12/2026, migração 0222): o piloto registra assinatura → API, retorno, limite, saldo e
  // modelo indisponível, com o motivo — o painel lista. Sem chave, sem segredo: só o texto já sem credenciais.
  if (mode === "ai_auth_event") {
    const kinds = ["alternancia", "retorno", "limite", "saldo", "modelo", "erro"];
    requireCondition(["anthropic", "openai"].includes(request.provider) && kinds.includes(request.kind), "Evento de acesso inválido");
    const reason = String(request.reason ?? "").replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-…").slice(0, 400);
    requireCondition(reason, "Evento de acesso sem motivo");
    const route = (value) => (["subscription", "api"].includes(value) ? value : null);
    const id = `aiauth-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await db.query("insert into editorial_ai_auth_events (id, workspace_id, run_id, provider, kind, from_route, to_route, reason) values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [id, typeof workspaceId === "string" && workspaceId ? workspaceId : null, request.runId ? String(request.runId).slice(0, 120) : null, request.provider, request.kind, route(request.from), route(request.to), reason]);
    return { recorded: true, id };
  }
  if (mode === "ai_spend_settle") {
    const usage = request.usage && typeof request.usage === "object" ? request.usage : {};
    const int = (value) => Number.isFinite(Number(value)) ? Math.round(Number(value)) : null;
    const cost = money(request.costUsd);
    requireCondition(typeof request.id === "string" && Number.isFinite(cost) && cost >= 0, "Acerto inválido");
    const { rowCount } = await db.query(`update editorial_ai_spend set status='settled', cost_usd=$2, cost_basis=$3, input_tokens=$4, cached_input_tokens=$5, output_tokens=$6, reasoning_tokens=$7,
        images=$8, duration_ms=$9, error=$10, settled_at=now() where id=$1 and status='reserved'`,
      [request.id, cost, String(request.costBasis ?? "").slice(0, 300) || null, int(usage.inputTokens), int(usage.cachedInputTokens), int(usage.outputTokens), int(usage.reasoningTokens), int(request.images) ?? 0, int(request.durationMs), request.error ? String(request.error).slice(0, 300) : null]);
    return { settled: rowCount === 1 };
  }
  if (mode === "ai_spend_outcome") {
    requireCondition(typeof request.runId === "string" && request.runId, "Execução inválida");
    const { rowCount } = await db.query("update editorial_ai_spend set outcome=$2, outcome_publication_id=coalesce($3, outcome_publication_id) where run_id=$1",
      [request.runId, String(request.outcome ?? "").slice(0, 120) || null, typeof request.publicationId === "string" ? request.publicationId : null]);
    return { updated: rowCount };
  }
  // REGISTRO UNIFICADO DE CONSUMO (10/12/2026, migração 0220, usage-registry.mjs): uma linha por chamada de IA da execução.
  // Idempotente (id determinístico + on conflict do nothing): reenvio não duplica; a empresa dona é a da execução (o
  // tenant vem do cadastro do workspace, nunca do pedido). Valores não medidos chegam null e ficam null.
  if (mode === "ai_usage_record") {
    const rows = Array.isArray(request.rows) ? request.rows : [];
    requireCondition(workspaceId && rows.length <= 400, "Registro de consumo inválido");
    const text = (value, max) => (value === undefined || value === null || value === "" ? null : String(value).slice(0, max));
    const whole = (value) => (value === undefined || value === null || value === "" || !Number.isFinite(Number(value)) ? null : Math.round(Number(value)));
    const usdOrNull = (value) => (value === undefined || value === null || value === "" || !Number.isFinite(Number(value)) ? null : money(Number(value)));
    let inserted = 0;
    for (const row of rows) {
      if (!row || typeof row !== "object" || row.workspace_id !== workspaceId) continue;
      if (!["original", "ensaio", "retomada", "refacao"].includes(row.run_kind) || !["assinatura", "api", "gravada"].includes(row.auth_mode)
        || !["por_chamada", "assinatura", "reutilizada", "sem_custo"].includes(row.charge_kind) || !row.id || !row.run_id || !row.step || !row.provider) continue;
      const { rowCount } = await db.query(`insert into editorial_ai_usage (id, tenant_id, workspace_id, idea_id, idea_external_id, run_id, parent_run_id, run_kind, engine_profile, engine_version,
          provider, auth_mode, model, step, call_index, calls, turns, input_tokens, cached_input_tokens, cache_write_tokens, output_tokens, reasoning_tokens, tool_uses, images, duration_ms,
          charge_kind, charged_usd, charge_basis, equivalent_usd, equivalent_basis, reused_from, measured, outcome, outcome_publication_id)
        values ($1, (select tenant_id from workspaces where id=$2), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24,
          $25, $26, $27, $28, $29, $30, $31, $32, $33)
        on conflict (id) do nothing`,
        [text(row.id, 240), workspaceId, text(row.idea_id, 120), text(row.idea_external_id, 120), text(row.run_id, 120), text(row.parent_run_id, 120), row.run_kind, text(row.engine_profile, 300), text(row.engine_version, 60),
          text(row.provider, 60), row.auth_mode, text(row.model, 120), text(row.step, 120), whole(row.call_index) ?? 1, whole(row.calls) ?? 1, whole(row.turns), whole(row.input_tokens), whole(row.cached_input_tokens),
          whole(row.cache_write_tokens), whole(row.output_tokens), whole(row.reasoning_tokens), whole(row.tool_uses), whole(row.images), whole(row.duration_ms),
          row.charge_kind, row.charge_kind === "por_chamada" || row.charge_kind === "reutilizada" ? usdOrNull(row.charged_usd) : null, text(row.charge_basis, 300), usdOrNull(row.equivalent_usd), text(row.equivalent_basis, 200),
          text(row.reused_from, 120), text(row.measured, 160), text(row.outcome, 160), text(row.outcome_publication_id, 120)]);
      inserted += rowCount;
    }
    return { inserted, received: rows.length };
  }
  if (mode === "ai_runtime_report") {
    const runtime = request.runtime && typeof request.runtime === "object" ? request.runtime : {};
    const text = JSON.stringify(runtime);
    requireCondition(text.length <= 8000, "Estado em uso grande demais");
    await db.query("update editorial_ai_settings set runtime=$1::jsonb where id='default'", [text]);
    return { reported: true };
  }
  throw new Error("Operação de provedores inválida");
}

async function run() {
  // Provedores do motor: não dependem de uma marca (a reserva registra a marca quando informada).
  if (typeof mode === "string" && mode.startsWith("ai_")) return aiAction();
  // Capturas do site AO VIVO (12/12/2026): toda empresa da automação com site cadastrado (não depende de uma marca).
  if (mode === "site_capture_targets") return { targets: [...brands].filter(([, item]) => item.site).map(([id, item]) => ({ workspaceId: id, site: item.site, businessKind: item.creative?.businessKind ?? "unknown" })) };
  const brandConfig = brands.get(workspaceId);
  requireCondition(brandConfig, "Workspace fora da automação editorial");
  const accounts = brandConfig.accounts;
  const workspace = await c.workspaceRepository.getById(workspaceId);
  requireCondition(workspace?.tenantId === tenantId && workspace.status === "active", "Workspace editorial indisponível");
  // Produto físico: o catálogo elegível vem da autorização comercial da empresa (imagem, carrossel e vídeo).
  if (brandConfig.creative?.businessKind === "physical_products") brandConfig.creative = { ...brandConfig.creative, ...(await catalogScope()) };
  if (mode === "catalog_scope") return { brand: workspace.name, ...(brandConfig.creative?.businessKind === "physical_products" ? { products: brandConfig.creative.products, blocked: brandConfig.creative.blockedProducts, scope: brandConfig.creative.catalogScope, excluded: brandConfig.creative.catalogExcluded } : { products: [], scope: "sem catálogo físico" }) };
  if (mode === "screen_fit") {
    // TELA REAL NA PEÇA (09/12/2026, RA-NOVA-2026-040b): a MESMA conta (layout-spec.ts) para o Diretor (conteúdo de cada
    // tela), a pré-checagem antes do gasto (tela planejada) e a colagem (tela realmente desenhada). Sem IA, sem banco.
    const num = (value) => Number(value);
    const boxOf = (b) => (b && [b.x, b.y, b.w, b.h].every((v) => Number.isFinite(num(v))) ? { x: num(b.x), y: num(b.y), w: num(b.w), h: num(b.h) } : undefined);
    const wordsOf = (list) => (Array.isArray(list) ? list : []).slice(0, 2500).map((w) => (boxOf(w) ? { word: String(w.word ?? "").slice(0, 40), ...boxOf(w) } : undefined)).filter(Boolean);
    if (request.fit === "regions") {
      const screens = (Array.isArray(request.screens) ? request.screens : []).slice(0, 8).map((item) => ({ key: String(item?.key ?? "").slice(0, 12), width: num(item?.width), height: num(item?.height), devicePixelRatio: num(item?.devicePixelRatio) || 1, form: item?.form === "mobile" ? "mobile" : "desktop", words: wordsOf(item?.words),
        images: (Array.isArray(item?.images) ? item.images : []).slice(0, 12).map(boxOf).filter(Boolean) }));
      return { lines: screenContentLines(screens), ...(request.feasibility === true ? { feasibility: screenFeasibilityLines(screens.map((item) => ({ key: item.key, id: item.key, width: item.width, height: item.height, devicePixelRatio: item.devicePixelRatio, form: item.form }))) } : {}) };
    }
    const capture = request.capture ?? {};
    const region = boxOf(request.region);
    const plan = planScreenInsert({ capture: { width: num(capture.width), height: num(capture.height), devicePixelRatio: num(capture.devicePixelRatio) || 1 }, viewport: { w: num(request.viewport?.w), h: num(request.viewport?.h) },
      ...(region && region.w > 0 && region.h > 0 ? { region } : {}),
      essential: (Array.isArray(request.essential) ? request.essential : []).slice(0, 4).map((item) => ({ text: String(item?.text ?? "").slice(0, 160), ...(boxOf(item?.box) ? { box: boxOf(item.box) } : {}) })),
      words: wordsOf(request.words), elements: (Array.isArray(request.elements) ? request.elements : []).slice(0, 40).map(boxOf).filter(Boolean),
      images: (Array.isArray(request.images) ? request.images : []).slice(0, 12).map(boxOf).filter(Boolean), ...(["demonstracao", "prova"].includes(request.purpose) ? { purpose: request.purpose } : {}) });
    return { plan };
  }
  if (mode === "creative_direction") {
    // Diretor Criativo: confere e escolhe entre os conceitos que o Codex concebeu (regras objetivas no dist).
    const direction = selectCreativeDirection(request.raw, { inventory: { footage: request.footage === true },
      recentConcepts: Array.isArray(request.recentConcepts) ? request.recentConcepts : [], requestedLanguages: Array.isArray(request.requestedLanguages) ? request.requestedLanguages.map(String) : [],
      screens: Array.isArray(request.screens) ? request.screens.filter((item) => item && typeof item.key === "string" && typeof item.id === "string") : [], slides: Number(request.slides) || 1, serifOnly: request.serifOnly === true,
      recentFaces: Array.isArray(request.recentFaces) ? request.recentFaces.map(String).slice(0, 4) : [],
      // Texto da peça redigido pelo Diretor: conferido contra o que a pauta (e os fatos) permitem dizer.
      ...(typeof request.copySource === "string" ? { copySource: request.copySource.slice(0, 12000), originalCaption: typeof request.originalCaption === "string" ? request.originalCaption : undefined } : {}),
      // Texto exigido literalmente pela pauta (aviso obrigatório incluído): nunca é tirado como instrução interna.
      ...(Array.isArray(request.requiredTexts) ? { requiredTexts: request.requiredTexts.map(String).slice(0, 8) } : {}),
      // Composição livre: conferida com o tamanho real das telas, a chamada da pauta e a obrigatoriedade da tela real.
      ...(request.layout && typeof request.layout === "object" ? { layout: { screens: Array.isArray(request.screens) ? request.screens.filter((item) => item && typeof item.key === "string" && typeof item.id === "string") : [], ...(layoutProductsOf(request) ? { products: layoutProductsOf(request) } : {}), requireInterface: request.layout.requireInterface === true, ...(typeof request.layout.cta === "string" && request.layout.cta ? { cta: request.layout.cta } : {}) } } : {}) });
    if (!direction) return { direction: null };
    const allowed = Array.isArray(request.allowed) ? request.allowed.map((list) => (Array.isArray(list) ? list.map(String) : [])) : [];
    return { direction, record: directionRecord(direction), imageLines: directionImageLines(direction), videoLines: directionVideoLines(direction), preferred: allowed.map((list, index) => preferredArchetypes(direction, list, index > 0 ? direction.staging?.slides?.[index]?.scene : undefined)),
      // Composição livre: o pedido da FOTO (só a camada dela, com as áreas que ficam calmas) e o resumo para a revisão.
      ...(direction.layout?.spec ? { layoutScene: sceneInstructionLines(direction.layout.spec), layoutSummary: layoutSummary(direction.layout.spec) } : {}) };
  }
  if (mode === "layout_check") {
    // EDIÇÃO DE COMPOSIÇÃO (06/12/2026, prova 028d): a composição corrigida (pelo ajuste determinístico ou pelo editor de
    // layout) passa pela MESMA conferência da composição do Diretor. Texto e rótulos não mudam aqui (já conferidos).
    const screens = Array.isArray(request.screens) ? request.screens.filter((item) => item && typeof item.key === "string" && typeof item.id === "string") : [];
    const layout = sanitizeLayoutSpec(request.raw, { screens, ...(layoutProductsOf(request) ? { products: layoutProductsOf(request) } : {}), requireInterface: request.requireInterface === true, ...(typeof request.cta === "string" && request.cta ? { cta: request.cta } : {}), checkLabel: () => undefined });
    return { layout, ...(layout.spec ? { layoutScene: sceneInstructionLines(layout.spec), layoutSummary: layoutSummary(layout.spec) } : {}) };
  }
  if (mode === "capture_asset") {
    // Tela escolhida pelo Diretor fora do plano: a captura em resolução cheia (só desta empresa, da Biblioteca).
    const capture = (await libraryCaptures()).find((item) => item.candidate.id === request.id);
    requireCondition(Boolean(capture), "Captura não encontrada na Biblioteca desta empresa");
    const bytes = await ownedBytes(capture.url);
    return { id: capture.candidate.id, data: bytes.toString("base64"), ...capture.meta };
  }
  if (mode === "reconcile") {
    await reconcile();
    return { brand: workspace.name, reconciled: true };
  }
  if (mode === "claim_redo") {
    // Refação manual de UM pedido (--pedido=<redo-id> no executor): pega só ele, mesmo retido pela pausa de vídeo.
    const manual = typeof request.redoId === "string" && /^redo-[a-z0-9-]{4,60}$/.test(request.redoId) ? request.redoId : undefined;
    if (typeof request.videoPause === "boolean") await mirrorVideoRedoPause(request.videoPause);
    return claimRedo(manual, Array.isArray(request.holdIds) ? request.holdIds.map(String).slice(0, 50) : [], { videoPause: request.videoPause === true });
  }
  // AUTORIZAÇÃO ARTÍSTICA EXCEPCIONAL (10/12/2026, migração 0219): o piloto só REGISTRA o pedido (peça retida SÓ pela nota
  // artística) e CONSOME a autorização que uma pessoa deu no painel — nunca decide. Tudo preso à imagem exata (sha256).
  if (mode === "art_exception_request") {
    const sha = String(request.sha256 ?? "");
    const mean = Number(request.artMean), minimum = Number(request.artMinimum);
    requireCondition(/^[0-9a-f]{64}$/.test(sha) && typeof request.ideaExternalId === "string" && request.ideaExternalId && typeof request.runId === "string" && request.runId, "Pedido de exceção artística inválido");
    requireCondition(Number.isFinite(mean) && Number.isFinite(minimum) && mean < minimum, "Exceção artística só existe para nota de arte abaixo do piso");
    const preview = typeof request.preview === "string" && request.preview ? Buffer.from(request.preview, "base64") : null;
    requireCondition(!preview || preview.length <= 400000, "Prévia da exceção artística grande demais");
    return requestArtException(db, { tenantId, workspaceId }, { sha256: sha, ideaExternalId: request.ideaExternalId, runId: request.runId, ideaId: request.ideaId, ideaTitle: request.ideaTitle,
      versionLabel: request.versionLabel, width: request.width, height: request.height, preview, caption: request.caption, artMean: mean, artMinimum: minimum, artDetail: request.artDetail,
      retentionReason: request.retentionReason, dimensions: request.dimensions }, () => `artx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);
  }
  if (mode === "art_exception_claim") {
    const sha = String(request.sha256 ?? "");
    requireCondition(/^[0-9a-f]{64}$/.test(sha) && typeof request.runId === "string" && request.runId && typeof request.ideaExternalId === "string", "Consumo de exceção artística inválido");
    return claimArtException(db, { tenantId, workspaceId }, { sha256: sha, runId: request.runId, ideaExternalId: request.ideaExternalId });
  }
  if (mode === "art_exception_release") {
    requireCondition(typeof request.id === "string" && typeof request.runId === "string", "Liberação de exceção artística inválida");
    return releaseArtException(db, { tenantId, workspaceId }, { id: request.id, runId: request.runId });
  }
  if (mode === "operator_reject") {
    // REPROVAÇÃO PELO OPERADOR (07/12/2026): o cliente avaliou a peça fora do WhatsApp ("não quero publicar uma arte cuja
    // demonstração contradiz a mensagem") depois de já ter aprovado. Mesmo efeito da reprovação com motivo no WhatsApp:
    // cancela a publicação (nada sai no horário), abre a refação da MESMA ideia com o motivo e devolve a ideia ao Bolsão
    // sem perdê-la. `claim: true` já reivindica ESTA refação (o timer de refação não a disputa).
    const reason = typeof request.reason === "string" ? request.reason.trim() : "";
    requireCondition(typeof request.publicationId === "string" && reason.length >= 10, "Reprovação do operador inválida");
    const { rows: [plan] } = await db.query(`select id, idempotency_key, source_artifacts->0->'payload'->>'editorialIdeaId' as idea_id from publication_plans
      where id=$1 and tenant_id=$2 and workspace_id=$3`, [request.publicationId, tenantId, workspaceId]);
    requireCondition(Boolean(plan?.idea_id), "Publicação editorial não encontrada nesta marca");
    const post = await c.social.posts.get({ ...scope, postId: plan.id });
    requireCondition(["AWAITING_APPROVAL", "SCHEDULED"].includes(post.state), `A publicação não pode ser reprovada no estado ${post.state}`);
    await c.social.posts.cancel({ ...scope, postId: plan.id, actor: await actorForPublish() });
    const { rows: [count] } = await db.query(`select count(*)::int as total from publication_redo_requests where idea_id=$1 and created_at > now() - interval '2 days' and status <> 'failed'`, [plan.idea_id]);
    const slotOf = String(plan.idempotency_key ?? "").match(/\d{4}-\d{2}-\d{2}T(?:12|19):00/)?.[0] ?? null;
    const id = `redo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await db.query(`insert into publication_redo_requests (id, tenant_id, workspace_id, publication_id, idea_id, reason, attempt, slot)
      values ($1,$2,$3,$4,$5,$6,$7,$8) on conflict (publication_id) do nothing`, [id, tenantId, workspaceId, plan.id, plan.idea_id, reason.length <= 12000 ? reason : `${reason.slice(0, 12000)} [MOTIVO ENCURTADO PELO LIMITE TÉCNICO: ${reason.length} caracteres no original]`, (count?.total ?? 0) + 1, slotOf]);
    await db.query(`update editorial_ideas set status='available', status_changed_at=now(), updated_at=now()
      where id=$1 and tenant_id=$2 and workspace_id=$3 and status in ('approved','produced')`, [plan.idea_id, tenantId, workspaceId]);
    return { cancelled: plan.id, redoId: id, ...(request.claim === true ? await claimRedo(id) : {}) };
  }
  if (mode === "swap_version") return swapVersion();
  // Vídeo (Reels) a partir de pauta "video" do Bolsão: ramo próprio, sem tocar no fluxo de imagem/carrossel.
  if (typeof mode === "string" && mode.startsWith("video_")) return videoAction(workspace, brandConfig);
  // Consulta (só leitura): o que a marca já ensinou ao piloto.
  if (mode === "memory") return { brand: workspace.name, memory: memorySummary(await brandMemory()) };
  // INVENTÁRIO DE MATERIAIS (07/12/2026, viabilidade antes da produção): o que a Biblioteca da marca tem — nome, tipo e a
  // orientação que o cliente escreveu. Só leitura; a leitura da refação confere com ele se o pedido pode ser atendido.
  if (mode === "asset_inventory") {
    // Perfil visual (0216) quando existe: o que o material MOSTRA. Sem a tabela (antes da migração), segue só com o cadastro.
    const { rows } = await db.query(`select a.id, a.name, a.kind, a.material_type, a.tags, a.ai_instructions, a.usage_rule, p.summary, p.semantic
      from assets a join asset_libraries l on l.id=a.library_id left join asset_visual_profiles p on p.asset_id=a.id
      where l.workspace_id=$1 and a.status='active' order by a.created_at desc limit 80`, [workspaceId]).catch(() => db.query(`select a.id, a.name, a.kind, a.material_type, a.tags, a.ai_instructions, a.usage_rule
      from assets a join asset_libraries l on l.id=a.library_id where l.workspace_id=$1 and a.status='active' order by a.created_at desc limit 80`, [workspaceId]));
    return { assets: rows.map((row) => ({ id: row.id, name: String(row.name ?? "").slice(0, 90), kind: row.kind ?? "", type: row.material_type ?? "", tags: (row.tags ?? []).filter((tag) => !/^(?:focus|dpr|url|anchor):/.test(tag)).slice(0, 12),
      notes: [row.ai_instructions, row.usage_rule].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 160),
      ...(row.summary ? { seen: String(row.summary).slice(0, 400) } : {}), ...(row.semantic ? { semantic: row.semantic } : {}) })) };
  }
  // INTELIGÊNCIA VISUAL (08/12/2026): varredura determinística dos materiais de IMAGEM — impressão do conteúdo, sha256,
  // dimensões, brilho, nitidez, cores, área vazia (capturas) — e o perfil gravado, para o host decidir o que (re)analisar.
  if (mode === "asset_profile_scan") {
    const only = Array.isArray(request.assetIds) ? request.assetIds.map(String) : undefined;
    const { rows } = await db.query(`select a.id, a.name, a.kind, a.material_type, a.tags, a.ai_instructions, a.usage_rule, a.storage_ref->>'objectKey' as key,
      a.storage_ref->'metadata'->>'contentType' as content_type, p.version, p.content_print, p.content_sha256, p.reading
      from assets a join asset_libraries l on l.id=a.library_id left join asset_visual_profiles p on p.asset_id=a.id
      where l.workspace_id=$1 and a.status='active' and ($2::text[] is null or a.id = any($2)) order by a.created_at`, [workspaceId, only ?? null]);
    const out = [];
    for (const row of rows) {
      if (!row.key || (row.content_type && !String(row.content_type).startsWith("image/"))) continue;
      try {
        const bytes = Buffer.from(await c.objectStorage.read(row.key, { maxBytes: 40_000_000 }));
        const meta = await sharp(bytes).metadata();
        const print = Buffer.from(await sharp(bytes).resize(24, 30, { fit: "fill" }).greyscale().raw().toBuffer()).toString("hex");
        const texture = await textureStats(bytes).catch(() => undefined);
        const colors = (await dominantColors(bytes, { k: 4 }).catch(() => [])).map((item) => `${rgbHex(item.rgb)} ${Math.round(item.share * 100)}%`);
        const empty = /^screenshot_/.test(row.material_type ?? "") ? await assessCaptureQuality(bytes).catch(() => undefined) : undefined;
        out.push({ assetId: row.id, name: String(row.name ?? "").slice(0, 120), kind: row.kind, materialType: row.material_type, tags: row.tags ?? [],
          notes: String(row.ai_instructions ?? "").slice(0, 400), rules: String(row.usage_rule ?? "").slice(0, 400),
          sha256: createHash("sha256").update(bytes).digest("hex"), print,
          raw: { width: meta.width, height: meta.height, format: meta.format, bytes: bytes.length, sharpness: texture?.edgeDensity, brightness: texture?.mean, colors, emptyAreaRatio: empty?.emptyAreaRatio },
          ...(row.content_print ? { stored: { version: row.version, print: row.content_print, sha256: row.content_sha256, reading: row.reading } } : {}) });
      } catch (error) { out.push({ assetId: row.id, name: String(row.name ?? "").slice(0, 120), error: String(error?.message ?? error).slice(0, 160) }); }
    }
    return { assets: out };
  }
  // Imagem do material para a leitura (OCR no host) e a classificação: miniatura (lado maior 1024) e, se pedido, o original.
  if (mode === "asset_profile_image") {
    const { rows: [row] } = await db.query(`select a.storage_ref->>'objectKey' as key from assets a join asset_libraries l on l.id=a.library_id
      where l.workspace_id=$1 and a.id=$2 and a.status='active'`, [workspaceId, String(request.assetId ?? "")]);
    requireCondition(Boolean(row?.key), "Material não encontrado nesta marca");
    const bytes = Buffer.from(await c.objectStorage.read(row.key, { maxBytes: 40_000_000 }));
    const thumb = await sharp(bytes).rotate().resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true }).flatten({ background: "#ffffff" }).jpeg({ quality: 82 }).toBuffer();
    return { thumb: thumb.toString("base64"), ...(request.original === true ? { original: (await sharp(bytes).rotate().flatten({ background: "#ffffff" }).png().toBuffer()).toString("base64") } : {}) };
  }
  // Grava o perfil (um por material). `checkedOnly`: conteúdo conferido sem mudança relevante (só a data da conferência).
  if (mode === "asset_profile_save") {
    const items = Array.isArray(request.profiles) ? request.profiles.slice(0, 40) : [];
    let saved = 0;
    for (const item of items) {
      const { rows: [owned] } = await db.query(`select a.id from assets a join asset_libraries l on l.id=a.library_id where l.workspace_id=$1 and a.id=$2`, [workspaceId, String(item.assetId ?? "")]);
      if (!owned) continue;
      if (item.checkedOnly === true) { await db.query("update asset_visual_profiles set checked_at=now(), content_sha256=coalesce($2, content_sha256) where asset_id=$1", [owned.id, item.sha256 ?? null]); saved += 1; continue; }
      requireCondition(typeof item.print === "string" && typeof item.sha256 === "string", "Perfil sem impressão do conteúdo");
      await db.query(`insert into asset_visual_profiles (asset_id, workspace_id, version, content_sha256, content_print, technical, reading, semantic, summary, origin, analyzer, analyzed_at, checked_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now(),now())
        on conflict (asset_id) do update set version=excluded.version, content_sha256=excluded.content_sha256, content_print=excluded.content_print, technical=excluded.technical,
          reading=excluded.reading, semantic=excluded.semantic, summary=excluded.summary, origin=excluded.origin, analyzer=excluded.analyzer, analyzed_at=now(), checked_at=now()`,
        [owned.id, workspaceId, Number(item.version) || 1, item.sha256, item.print, item.technical ?? {}, item.reading ?? {}, item.semantic ?? null, item.summary ? String(item.summary).slice(0, 600) : null, item.origin ? String(item.origin).slice(0, 300) : null, item.analyzer ?? {}]);
      saved += 1;
    }
    return { saved };
  }
  if (mode === "metrics") {
    // Somente leitura: aprovações decididas + refações desta marca na janela pedida (padrão 30 dias, máx. 120).
    const days = Math.min(120, Math.max(1, Number(request.days) || 30));
    const { rows } = await db.query(`select q.workspace_id, q.publication_id, q.decision, q.decided_at, p.source_artifacts->0->'payload'->'creative' as creative
      from publication_approval_requests q join publication_plans p on p.id=q.publication_id and p.tenant_id=q.tenant_id and p.workspace_id=q.workspace_id
      where q.tenant_id=$1 and q.workspace_id=$2 and q.decision is not null and q.decided_at > now() - make_interval(days => $3) and ${NOT_EXPERIMENTAL}`, [tenantId, workspaceId, days]);
    const { rows: redos } = await db.query(`select workspace_id, publication_id, result_publication_id, status from publication_redo_requests
      where tenant_id=$1 and workspace_id=$2 and created_at > now() - make_interval(days => $3)`, [tenantId, workspaceId, days]);
    const { creativeMetrics } = await import("./dist/application/creative-engine/creative-metrics.js");
    const metrics = creativeMetrics(rows.map((row) => ({ workspaceId: row.workspace_id, publicationId: row.publication_id, decision: row.decision, decidedAt: row.decided_at, creative: row.creative })),
      redos.map((row) => ({ workspaceId: row.workspace_id, publicationId: row.publication_id, resultPublicationId: row.result_publication_id, status: row.status })));
    return { brand: workspace.name, days, metrics: metrics[workspaceId] ?? null };
  }
  if (mode === "finish_redo") {
    // "pending" = sem cota do Codex ou validação pendente (revisor indisponível, arte guardada): a refação volta para a
    // fila (sem aviso de falha ao cliente) e é retomada a cada 30 min.
    requireCondition(typeof request.jobId === "string" && (["done", "failed"].includes(request.status) || (request.status === "pending" && /^(?:COTA_CODEX|COTA_CLAUDE|VALIDACAO_PENDENTE|MATERIAL_PENDENTE)/.test(String(request.detail ?? "")))), "Conclusão de refação inválida");
    // Pedido de material: o aviso no WhatsApp sai UMA vez por refação (notified_at) — uma nova leitura que reescreve o pedido
    // com outras palavras não duplica a mensagem ao cliente.
    // RETORNO SOBRE O MATERIAL (08/12/2026): material relevante mas insuficiente libera UMA nova mensagem — só quando o
    // detalhe traz o retorno de um material DIFERENTE do último retorno já avisado (o id do material vai no detalhe).
    const detail = typeof request.detail === "string" ? redactSecrets(request.detail).slice(0, 600) : null;
    const returnOf = (text) => String(text ?? "").match(/ \|\| RETORNO\[([^\]]+)\]/)?.[1];
    const { rows: [current] } = await db.query("select detail from publication_redo_requests where id=$1 and workspace_id=$2", [request.jobId, workspaceId]);
    const notifyAgain = request.notifyAgain === true && request.status === "pending" && Boolean(returnOf(detail)) && returnOf(detail) !== returnOf(current?.detail);
    await db.query(`update publication_redo_requests set status=$3, detail=$4, updated_at=now(), notified_at=case when $5 then null else notified_at end
      where id=$1 and workspace_id=$2 and status='running'`,
      [request.jobId, workspaceId, request.status, detail, notifyAgain]);
    return { finished: true };
  }
  const slot = request.slot;
  requireCondition(/^\d{4}-\d{2}-\d{2}T(?:12|19):00$/.test(slot), "Horário editorial inválido");
  // Pauta refeita à mão (onlyIdea) tem chave própria: não ocupa nem bloqueia o horário regular.
  // Tentativa anterior cancelada (recusada no WhatsApp) não trava a próxima: usa a chave seguinte (:2, :3…).
  let idempotencyKey = `${prefix}:${slot}`;
  let existing = await c.publicationRepository.getPlanByIdempotency({ ...scope, idempotencyKey: `social:${idempotencyKey}` });
  if (request.onlyIdea) {
    const base = `${prefix}:${slot}:refeita:${String(request.onlyIdea).slice(0, 80)}`;
    for (let attempt = 1; attempt <= 20; attempt += 1) {
      idempotencyKey = attempt === 1 ? base : `${base}:${attempt}`;
      existing = await c.publicationRepository.getPlanByIdempotency({ ...scope, idempotencyKey: `social:${idempotencyKey}` });
      if (existing?.state !== "cancelled") break;
    }
  }
  if (existing) return { existing: summarizes(await c.social.posts.get({ ...scope, postId: existing.id })) };
  if (mode === "report_failure") {
    if (!request.code || !["codex_auth", "preparation", "quality_review"].includes(request.code)) throw new Error("Categoria de falha editorial inválida");
    const ideas = await c.editorialIdeaRepository.listByWorkspace(workspaceId);
    if (request.code !== "quality_review" && workspaceId !== cmkvWorkspaceId && !ideas.some(idea => idea.status === "available" && ["single_image", "carousel"].includes(idea.format)
      && (!idea.scheduledDate || idea.scheduledDate <= slot.slice(0, 10)))) return { reported: false };
    const detail = typeof request.detail === "string" ? redactSecrets(request.detail).replace(/[\u0000-\u001f]+/g, " ").slice(0, 600) : "";
    const cause = request.code === "codex_auth" ? "O Codex do servidor precisa ser autorizado novamente."
      : request.code === "quality_review" ? `Uma pauta foi encaminhada para revisão manual e não será publicada automaticamente.${detail ? `\n${detail}` : ""}`
      : `A automação não conseguiu preparar ou agendar a pauta para esse horário.${detail ? `\nMotivo: ${detail}` : ""}`;
    const localDate = slot.slice(0, 10).split("-").reverse().join("/");
    const body = `Marca: ${workspace.name}\nHorário: ${localDate} às ${slot.slice(11)} (Brasília)\n${cause}`;
    const dedupe = request.code === "quality_review" && request.ideaId ? `editorial-review:${workspaceId}:${String(request.ideaId).slice(0, 80)}` : `editorial:${workspaceId}:${slot}`;
    await db.query("select enqueue_platform_email_alert('publication_failed', $1, 'Falha na automação editorial', $2, $3)",
      [dedupe, body, `/workspaces/${workspaceId}/ideias`]);
    return { reported: true };
  }
  const actor = await actorForPublish();
  const options = await c.social.posts.composerOptions(scope);
  const selected = accounts.map(id => options.find(account => account.accountId === id));
  // REGRESSÃO DETERMINÍSTICA (10/12/2026, deploy 1ec73a8a revertido): a bateria reproduz respostas gravadas e nunca
  // publica — o estado DO DIA da conta social (ex.: Instagram em "reconectar") não pode decidir o veredito de um caso.
  const regressionSelect = mode === "select" && request.regression === true;
  requireCondition(regressionSelect || selected.every(account => account?.publishable), "Conta social da marca indisponível");

  if (mode === "select") {
    const allIdeas = await c.editorialIdeaRepository.listByWorkspace(workspaceId);
    // MODO REGRESSÃO (10/12/2026, regression-mode.mjs): a pauta indicada é reproduzida mesmo já publicada (a referência
    // positiva foi ao ar) e a(s) publicação(ões) DELA não contam como vizinhas/repetição — senão a peça seria comparada com
    // ela mesma. Só com a pauta indicada; sem o modo, nada muda.
    const regressionIdea = request.regression === true && request.onlyIdea
      ? allIdeas.find(item => item.id === String(request.onlyIdea) || item.externalId === String(request.onlyIdea)) : undefined;
    const ideas = allIdeas.filter(idea => (idea.status === "available" && (!idea.scheduledDate || idea.scheduledDate <= slot.slice(0,10))) || idea === regressionIdea);
    const usedQuery = await db.query(`select source_artifacts->0->'payload'->>'editorialIdeaId' as id,
      source_artifacts->0->'payload'->'catalogProductCodes' as codes, source_artifacts->0->'payload'->'creative' as creative,
      source_artifacts->0->'payload'->'imageUrls'->>0 as image, state from publication_plans
      where tenant_id=$1 and workspace_id=$2 and idempotency_key like $3 and ${NOT_REMOVED_PLAN} order by created_at desc`, [tenantId,workspaceId,`social:${prefix}:%`]);
    const used = regressionIdea ? { rows: usedQuery.rows.filter(row => row.id !== regressionIdea.id) } : usedQuery;
    // Publicação cancelada (recusada no WhatsApp ou sem resposta) devolve a pauta ao Bolsão — ela volta a ser
    // candidata. Antes (26/11/2026) qualquer plano contava como "usado" e a pauta devolvida nunca mais saía.
    const usedIds = new Set(used.rows.filter(row => row.state !== "cancelled").map(row => row.id));
    // Pautas na fila de revisão manual (reprovadas ou sem material) não voltam sozinhas para a automação.
    const reviewIds = new Set(Array.isArray(request.skipIdeaIds) ? request.skipIdeaIds.map(String) : []);
    // Pauta indicada pelo operador (id ou código externo): só ela é considerada.
    const only = request.onlyIdea ? String(request.onlyIdea) : undefined;
    // Pauta com refação aberta (reprovada no WhatsApp com motivo) só sai pela própria refação.
    const { rows: redoing } = await db.query(`select idea_id from publication_redo_requests where workspace_id=$1 and status in ('pending','running')`, [workspaceId]);
    const redoIds = new Set(redoing.map(row => row.idea_id));
    // Formato pedido pelo operador (VORIX_EDITORIAL_FORMAT): filtrado aqui, antes de qualquer chamada de IA.
    const format = ["single_image", "carousel"].includes(request.format) ? request.format : undefined;
    // VALIDADE (10/12/2026, pautas promocionais): vencida para o dia do horário = não concorre (fica no Bolsão, intacta).
    const slotDate = slot.slice(0, 10);
    const expiredIds = new Set(ideas.filter(item => briefExpired(layersOf(item), slotDate) && item !== regressionIdea).map(item => item.id));
    const eligible = ideas.filter(item => !usedIds.has(item.id) && !reviewIds.has(item.id) && !expiredIds.has(item.id) && ["single_image", "carousel"].includes(item.format)
      && (!format || item.format === format) && (only ? item.id === only || item.externalId === only : !redoIds.has(item.id)));
    if (only && !eligible.length && ideas.some(item => expiredIds.has(item.id) && (item.id === only || item.externalId === only))) throw new Error(`PAUTA_VENCIDA: ${only} passou da validade — nada é produzido`);
    // Calendário inteligente: data marcada pelo cliente na frente; entre as demais, variedade em relação ao que
    // já foi ao ar ou está agendado perto do horário (categoria, abordagem, formato, assunto). Nada é descartado.
    // A validade entra no desempate: a que vence em até 3 dias ganha a vez.
    const eligibleById = new Map(eligible.map(item => [item.id, item]));
    const ranking = rankIdeasForSlot(eligible.map(item => { const validUntil = layersOf(item)?.validUntil; return validUntil ? { ...item, validUntil } : item; }), { slot, recent: await nearbyPieces(allIdeas) })
      .map(entry => ({ ...entry, idea: eligibleById.get(entry.idea.id) ?? entry.idea }));
    const candidates = ranking.map(entry => entry.idea).map(withTextOverride);
    // Refação: o escopo decide se a peça do catálogo muda (motivo falou do produto) ou fica a mesma.
    const redoScope = only && candidates[0] ? redoScopeFor(candidates[0]) : undefined;
    if (redoScope && Array.isArray(request.previousProducts)) {
      request.excludeProducts = redoScope.product ? request.previousProducts : [];
      request.keepProducts = redoScope.product ? [] : Array.isArray(request.previousVersionProducts) ? request.previousVersionProducts : [];
    }
    const calendar = ranking.slice(0, 3).map(entry => ({ idea: entry.idea.externalId, score: Number(entry.score.toFixed(2)), reasons: entry.reasons }));
    const creative = brandConfig.creative ?? { businessKind: "unknown" };
    const { rows: [brandRow] } = await db.query("select profile from brand_visual_profiles where workspace_id=$1", [workspaceId]);
    const photos = creative.businessKind === "physical_products" ? await catalogPhotos() : [];
    const context = {
      brandName: workspace.name, profile: await brandProfileFor(workspaceId, brandRow?.profile), used: used.rows, photos, photosByUrl: new Map(photos.map(photo => [photo.url, photo])),
      requireRealScreen: creative.businessKind === "software" && Boolean(only) &&
        /\b(?:telas?|capturas?|prints?|interfaces?)\s+(?:(?:do|da|de)\s+\w+\s+)?(?:reais?|originais?|verdadeiras?)\b/i.test(String(request.redoReason ?? "").normalize("NFD").replace(/\p{M}/gu, "")),
      captures: creative.businessKind === "software" ? await libraryCaptures() : [], // Peça cancelada (reprovada no WhatsApp) nunca foi ao ar: não conta como repetição — senão a refação reprova
      // a tela que ficou igual à da versão reprovada (26/11/2026).
      history: await visualHistory(used.rows.filter(row => row.state !== "cancelled")),
      excludeProducts: Array.isArray(request.excludeProducts) ? request.excludeProducts.map(String) : [],
      // Refação que não criticou o produto: a mesma peça da versão anterior (o rodízio não troca o que estava certo).
      keepProducts: Array.isArray(request.keepProducts) ? request.keepProducts.map(String) : [],
      heroColors: await recentHeroColors().catch(() => []),
      // Sem a memória (consulta falhou) o piloto segue como antes: ela só orienta, nunca é obrigatória.
      memory: await brandMemory().catch(() => undefined),
      businessKind: creative.businessKind, presentation: creative.presentation,
    };
    // Primeira pauta viável: as bloqueadas (falta referência obrigatória) ficam no Bolsão com a orientação.
    const blocked = [];
    const tryIdea = async (idea) => {
      // Texto de orientação de produção no lugar do texto da arte ("Mostre…", "Registre…"): nunca vai para a peça.
      const instructions = instructionScreens(screensForIdea(idea));
      if (instructions.length) { blocked.push({ ideaId: idea.id, idea: idea.externalId, reason: "TEXT_IS_INSTRUCTION", guidance: instructions.map(item => `Tela ${item.screen}: "${item.text}" é orientação de produção, não texto para o público — reescreva no Bolsão.`) }); return undefined; }
      let planned;
      try {
        planned = await planIdea(idea, creative, context);
      } catch (error) {
        // Referência que não carrega: esta pauta não segue (nunca gera sem o material); vai para revisão.
        blocked.push({ ideaId: idea.id, idea: idea.externalId, reason: "REFERENCE_LOAD_FAILED", guidance: [redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 300)] });
        return undefined;
      }
      if (planned.blocked) { blocked.push({ ideaId: idea.id, idea: idea.externalId, mode: planned.plan.mode, reason: "REFERENCE_MISSING", guidance: planned.plan.blockers.filter(item => item.blocking).map(item => item.message) }); return undefined; }
      // Pauta em camadas: na peça única de software que ficou conceitual, as telas reais continuam DISPONÍVEIS ao Diretor
      // (composição livre) — usar ou não é decisão da estratégia dele, nunca obrigação da palavra "sistema" na pauta.
      // Estratégias com kit próprio (designer, peça completa, híbrida; o piloto manda `ownKit`/`strategyProducts`): as telas
      // também vão ao KIT — antes só iam com a composição livre ligada, e uma pauta de software que o plano tornou
      // conceitual chegava ao designer sem nenhuma tela real (auditoria de 07/12/2026, após a CMKV-020 sem o produto).
      const ownKit = request.ownKit === true || request.strategyProducts === true;
      const offerScreens = planned.plan.mode === "software" || (creative.businessKind === "software" && planned.plan.mode === "conceptual" && idea.format !== "carousel" && ((briefLayers && request.freeLayout === true) || ownKit));
      const screenCatalog = context.captures.length && offerScreens ? await screenCatalogFor(context.captures, planned, idea).catch(() => []) : [];
      // Produto físico na composição livre: só quando o piloto pede (VORIX_FREE_LAYOUT_PRODUCTS) e a pauta é peça única.
      // Estratégias com kit próprio (designer, peça completa, híbrida): as fotos oficiais vão para o KIT — sem elas o designer
      // compõe sem o produto (07/12/2026, CMKV-020). O briefing do Diretor só muda com a composição livre (imageBrief).
      const singleProduct = planned.plan.mode === "physical_product" && idea.format !== "carousel" && planned.plan.screens.length === 1;
      const productCatalog = singleProduct && ((request.freeLayout === true && request.freeLayoutProducts === true && (!request.textOverride || request.freeLayoutRedo === true)) || request.strategyProducts === true)
        ? await productCatalogFor(planned).catch(() => []) : [];
      const creativeBrief = await imageBrief(idea, planned, context, await brandLibrary().catch(() => ({ references: [], videos: [] })), screenCatalog, productCatalog).catch(() => undefined);
      const productFacts = planned.plan.mode === "physical_product" ? await productFactsFor(planned.productCodes ?? planned.plan.screens.flatMap((screen) => screen.transmitted.map((ref) => ref.productCode))).catch(() => ({})) : {};
      const registeredFacts = registeredFactsFrom(context.profile?.identity);
      const layers = layersOf(idea);
      // O que a pauta EXIGE e PROÍBE, para o contrato e a revisão final do piloto (sempre; não depende da chave).
      const ideaBrief = layers ? { restrictions: layers.restrictions.map((item) => item.text), requiredTexts: layers.requirements.filter((item) => item.kind === "literal_text").map((item) => item.literal ?? item.text),
        requirements: layers.requirements.map(({ kind, text }) => ({ kind, text })), mandatoryInfo: layers.mandatoryInfo ?? [], ctaLiteral: layers.ctaLiteral, ctaDestination: layers.ctaDestination, noUrl: forbidsUrl(idea), layered: briefLayers, summary: briefSummary(layers), colors: colorGuidance(layers) } : undefined;
      return { idea, brand: await brandFor(workspace, brandConfig, context.profile), plan: planned.plan, ...(registeredFacts.length ? { registeredFacts } : {}), ...(ideaBrief ? { ideaBrief } : {}), assets: planned.assets, trace: { references: planned.traced }, productCodes: planned.productCodes, history: context.history, archetypes: ARCHETYPES, blocked,
        ...(Object.keys(productFacts).length ? { productFacts } : {}),
        ...(creativeBrief ? { creativeBrief } : {}), ...(screenCatalog.length ? { screenCatalog } : {}), ...(productCatalog.length ? { productCatalog } : {}), calendar, ...(brandConfig?.site ? { site: brandConfig.site } : {}),
        ...(redoScope ? { redoScope: { text: redoScope.text, image: redoScope.image, caption: redoScope.caption, product: redoScope.product, logo: redoScope.logo, changed: redoScope.changed, kept: redoScope.kept } } : {}),
        ...(context.memory ? { memory: memorySummary(context.memory) } : {}) };
    };
    for (const idea of candidates.filter(item => !item.externalId.startsWith("CMKV-AUTO-"))) {
      const chosen = await tryIdea(idea);
      if (chosen) return chosen;
    }
    if (workspaceId === cmkvWorkspaceId && !only) {
      // CMKV sem pauta viável: cria (ou retoma) a pauta automática do horário, com fotos oficiais do catálogo.
      const { idea } = await selectCmkvIdea({ slot, ideas, candidates: candidates.filter(item => item.externalId.startsWith("CMKV-AUTO-")), used: used.rows, allowCreate: request.allowCreate });
      const chosen = idea && await tryIdea(idea);
      if (chosen) return chosen;
    }
    return { brand: workspace.name, empty: true, blocked, calendar, videoIdeas: ideas.filter(item => item.format === "video").length };
  }

  // Publicar na hora: recuperação da CMKV ou pauta refeita/indicada (passa pela aprovação da marca, quando ligada).
  const publishNow = mode === "publish" && (workspaceId === cmkvWorkspaceId || Boolean(request.onlyIdea));
  requireCondition(mode === "validate" || mode === "schedule" || publishNow, "Operação editorial inválida");
  const idea = await c.editorialIdeaRepository.get(workspaceId, request.ideaId);
  requireCondition(idea?.status === "available" && idea.updatedAt === request.updatedAt, "A pauta mudou durante a geração");
  // Produtos efetivamente usados na arte (rodízio do catálogo) e o registro do motor criativo
  // (modo, arquétipos, referências por hash, veredito do Quality Gate, impressões visuais).
  const catalogProductCodes = Array.isArray(request.productCodes) && request.productCodes.length ? request.productCodes.map(String).slice(0, 10) : undefined;
  // Registro limitado em tamanho sem quebrar o JSON: se passar do limite, mantém tudo menos a lista de operações.
  const creativeText = request.creative ? redactSecrets(JSON.stringify(request.creative)) : undefined;
  const creativeRecord = creativeText ? JSON.parse(creativeText.length <= 60000 ? creativeText
    : redactSecrets(JSON.stringify({ ...request.creative, trace: { ...request.creative.trace, operations: [], operationsOmitted: true } }))) : undefined;
  const format = idea.format === "carousel" ? "carousel" : "feed_image";
  const count = format === "carousel" ? idea.carouselScript?.length : 1;
  requireCondition(count && request.images.length === count, "Quantidade de artes diferente do roteiro da pauta");
  // Trava: só segue para o agendador/publicação a imagem exata que o Quality Gate aprovou, tela por tela.
  if (mode === "schedule" || mode === "publish") {
    const guard = verifyApprovedArt(request.images.map(image => Buffer.from(image, "base64")), request.creative?.approvals);
    requireCondition(guard.ok, guard.ok ? "" : guard.reason);
  }
  // EXCEÇÃO ARTÍSTICA (10/12/2026): a peça retida só pela nota artística segue SOMENTE com a autorização humana consumida
  // por ESTA execução para ESTA imagem e ESTA pauta — e somente para a aprovação explícita no WhatsApp (sem prazo: nunca
  // publica sozinha pela regra de tempo esgotado). Marca sem aprovação por WhatsApp ligada: não segue.
  const artException = request.artException && typeof request.artException === "object" ? request.artException : undefined;
  if (artException) {
    requireCondition(mode === "schedule" || mode === "publish", "Exceção artística só no agendamento/publicação");
    requireCondition(request.images.length === 1, "Exceção artística vale para uma única imagem");
    const sha = createHash("sha256").update(Buffer.from(request.images[0], "base64")).digest("hex");
    const granted = await consumedArtExceptionMatches(db, { tenantId, workspaceId }, { id: String(artException.id ?? ""), runId: String(artException.runId ?? ""), sha256: sha, ideaExternalId: idea.externalId });
    requireCondition(granted, "Autorização artística excepcional não confere com esta imagem, pauta ou execução");
    const { rows: [rule] } = await db.query("select enabled from whatsapp_approval_rules where tenant_id=$1 and workspace_id=$2", [tenantId, workspaceId]);
    requireCondition(rule?.enabled === true, "Exceção artística exige a aprovação por WhatsApp ligada nesta marca — sem ela a peça publicaria sem aprovação explícita");
  }
  requireCondition(selected.every(account => account.formats.some(item => item.format === format && item.maxItems >= count)), "Formato da pauta incompatível com uma das redes da marca");
  const media = [];
  for (const png of request.images) {
    const body = Buffer.from(png, "base64");
    const { width, height, format: codec } = await sharp(body).metadata();
    requireCondition(width === 1080 && height === 1350 && codec === "jpeg", "A arte final deve ser JPEG 1080 x 1350 (4:5)");
    const checksum = createHash("sha256").update(body).digest("hex");
    // The regular assets path is signed for Conteúdos and for external provider downloads.
    const key = `assets/${tenantId}/${workspaceId}/${idea.id}-${checksum.slice(0,20)}.jpg`;
    const { url } = await c.objectStorage.put({ key, body, contentType: "image/jpeg" });
    media.push({ url, kind: "image", width, height, mimeType: "image/jpeg", sizeBytes: body.length });
  }
  // Refação: a legenda reescrita pelo Codex substitui a da pauta só quando o motivo falou da legenda.
  const pieceRedoScope = typeof request.redoJobId === "string" ? redoScopeFor(idea) : undefined;
  const captionAllowed = !pieceRedoScope || pieceRedoScope.caption;
  const baseCaption = captionAllowed && typeof request.captionOverride === "string" && request.captionOverride.trim() ? request.captionOverride.trim().slice(0, 2200) : idea.caption;
  // Legenda AUTORIZADA pelo cliente (11/12/2026, CMKV-030b): vai como ele escreveu — a chamada da pauta não é anexada por cima
  // da chamada dele (ficaria com duas chamadas). As travas de fato/promessa já correram no piloto (conferência do texto).
  const clientCaption = request.captionSource === "cliente" && captionAllowed && typeof request.captionOverride === "string" && request.captionOverride.trim();
  const campaignCta = !clientCaption && brandConfig.creative?.presentation === "fashion_campaign" && idea.cta && !baseCaption.includes(idea.cta) ? idea.cta : undefined;
  const joinedCaption = campaignCta ? `${baseCaption}\n\n${campaignCta}` : baseCaption;
  // Pauta que PROÍBE URL na legenda (06/12/2026: o Preço Baixo escreve "Nenhuma URL…"): endereço sai da legenda aqui, no
  // último ponto antes de publicar — vale para piloto, refação e recuperação. Restrição da pauta não é preferência.
  const strippedCaption = forbidsUrl(idea) ? stripCaptionUrls(joinedCaption) : undefined;
  const caption = strippedCaption?.removed.length && strippedCaption.caption.length >= 10 ? strippedCaption.caption : joinedCaption;
  const input = { ...scope, base: { caption, media }, destinations: accounts.map(accountId => ({ accountId, format })) };
  const checks = await c.social.posts.validate(input);
  for (const check of checks) requireCondition(!check.issues.length && !check.warnings.length, `${check.network}: ${[...check.issues.map(issue => issue.message), ...check.warnings].join(". ")}`);
  // PROVA OPERACIONAL (06/12/2026): arte EXPERIMENTAL enviada SÓ PARA APROVAÇÃO no WhatsApp (mesmo fluxo dos vídeos de prova).
  // O post é só o veículo do pedido: nasce aguardando aprovação, a decisão o encerra sem agendar nem publicar (ver
  // whatsapp-approval-service: approvalOnly), a pauta continua disponível e a decisão não ensina a memória (NOT_EXPERIMENTAL).
  if (mode === "validate" && request.approvalOnly === true) {
    requireCondition(request.experimental === true, "Somente aprovação de imagem é exclusiva da prova experimental");
    const guard = verifyApprovedArt(request.images.map(image => Buffer.from(image, "base64")), request.creative?.approvals);
    requireCondition(guard.ok, guard.ok ? "" : guard.reason);
    const { rows: [rule] } = await db.query(`select enabled, approver_phone from whatsapp_approval_rules where tenant_id=$1 and workspace_id=$2`, [tenantId, workspaceId]);
    requireCondition(rule?.enabled === true && Boolean(rule.approver_phone), "Aprovação pelo WhatsApp desligada para esta marca — envio bloqueado (sem ela o post seria agendado)");
    // Rodada explícita (06/12/2026): a MESMA arte experimental pode voltar ao WhatsApp como novo pedido (ex.: teste de
    // refação depois de um pedido já decidido) — só quando o operador pede a rodada; sem ela, nada muda.
    const round = Number.isInteger(request.experimentRound) && request.experimentRound > 1 ? `:r${request.experimentRound}` : "";
    const experimentKey = `editorial:experimental:${idea.id}:${createHash("sha256").update(request.images.join("")).digest("hex").slice(0, 16)}${round}`;
    const sent = await c.publicationRepository.getPlanByIdempotency({ ...scope, idempotencyKey: `social:${experimentKey}` });
    requireCondition(!sent || sent.state === "cancelled", "Esta arte experimental já foi enviada para aprovação");
    // Horário só de referência, 7 dias à frente: o pedido "somente aprovação" nunca agenda (nem por prazo).
    const testSlot = `${new Intl.DateTimeFormat("sv-SE", { timeZone: timezone, dateStyle: "short" }).format(new Date(Date.now() + 7 * 86400000))}T23:00`;
    const post = await c.social.posts.create({ ...input, actor, idempotencyKey: experimentKey, when: { mode: "schedule", localDateTime: testSlot, timezone }, source: {
      artifacts: [{ artifactId: idea.id, artifactType: "image", schemaId: "social.post", schemaVersion: 1,
        checksum: createHash("sha256").update(media.map(item => item.url).join("\n")).digest("hex"),
        payload: { editorialIdeaId: idea.id, externalId: idea.externalId, imageUrls: media.map(item => item.url), ...(creativeRecord ? { creative: creativeRecord } : {}),
          approvalOnly: true, experimental: true, ideaTitle: `[teste] ${idea.title}`.slice(0, 120) } }],
    } });
    if (post.state !== "AWAITING_APPROVAL") {
      await c.social.posts.cancel({ ...scope, postId: post.id, actor }).catch(() => undefined);
      throw new Error(`Post de aprovação nasceu em ${post.state} (esperado AWAITING_APPROVAL) — cancelado, nada será publicado`);
    }
    return { awaitingApproval: summarizes(post), idea: idea.externalId, experimental: true, caption };
  }
  if (mode === "validate") return { validated: true, idea: idea.externalId, screens: media.length, networks: checks.map(check => check.network) };
  // Nenhuma peça reprovada volta: a mesma sequência de imagens com a mesma legenda de uma versão que o cliente
  // reprovou é bloqueada aqui, no backend, para qualquer origem (piloto, refação, recuperação).
  const imageSha256 = request.images.map(image => createHash("sha256").update(Buffer.from(image, "base64")).digest("hex"));
  const { rows: rejectedRows } = await db.query(`select p.id, p.source_artifacts->0->'payload'->'creative'->'approvals' as approvals,
      (select d.caption from social_post_destinations d where d.publication_id=p.id order by d.created_at limit 1) as caption
    from publication_approval_requests q join publication_plans p on p.id=q.publication_id and p.tenant_id=q.tenant_id and p.workspace_id=q.workspace_id
    where q.tenant_id=$1 and q.workspace_id=$2 and q.decision='reject' and p.source_artifacts->0->'payload'->>'editorialIdeaId'=$3 and ${NOT_EXPERIMENTAL}`, [tenantId, workspaceId, idea.id]);
  const rejectedPieces = rejectedRows.map(row => ({ id: row.id, caption: row.caption ?? "", imageSha256: Array.isArray(row.approvals) ? row.approvals.map(item => String(item?.imageSha256 ?? "")) : [] }));
  requireCondition(!matchesRejectedPiece({ imageSha256, caption }, rejectedPieces), "Esta é a mesma peça que o cliente reprovou (mesmas imagens e mesma legenda) — publicação bloqueada.");
  if (pieceRedoScope) {
    // Refação direcionada: toda tela que o motivo criticou precisa ter mudado em relação à versão reprovada.
    const { rows: [job] } = await db.query("select publication_id from publication_redo_requests where id=$1 and workspace_id=$2", [request.redoJobId, workspaceId]);
    const previous = rejectedPieces.find(piece => piece.id === job?.publication_id);
    const violations = previous ? redoScopeViolations(pieceRedoScope, previous.imageSha256, imageSha256) : [];
    requireCondition(!violations.length, violations.join(" "));
    if (!pieceRedoScope.text.length && !pieceRedoScope.image.length && !pieceRedoScope.logo && caption.trim() === (previous?.caption ?? "").trim()) {
      throw new Error("A refação não mudou nada do que foi criticado.");
    }
  }
  // Bases aprovadas (imagem antes do texto) das telas geradas pela IA: uma refação futura recompõe sobre elas
  // as telas que o cliente não criticar, sem gerar de novo.
  if (creativeRecord && Array.isArray(request.bases)) {
    const screens = [];
    for (const [index, entry] of request.bases.slice(0, count).entries()) {
      if (!entry || typeof entry.data !== "string") { screens.push(null); continue; }
      const jpeg = await sharp(Buffer.from(entry.data, "base64")).rotate().jpeg({ quality: 92 }).toBuffer();
      const key = `assets/${tenantId}/${workspaceId}/bases/${idea.id}-${index + 1}-${createHash("sha256").update(jpeg).digest("hex").slice(0, 20)}.jpg`;
      const { url } = await c.objectStorage.put({ key, body: jpeg, contentType: "image/jpeg" });
      const pick = (value, allowed) => (allowed.includes(value) ? value : undefined);
      screens.push({ baseUrl: url, layout: pick(entry.layout, ["top", "left", "bottom"]), logoPlacement: pick(entry.logoPlacement, ["top_left", "top_center", "top_right", "bottom_left", "bottom_center", "bottom_right"]),
        protectedAreas: Array.isArray(entry.protectedAreas) ? entry.protectedAreas.slice(0, 12) : [],
        ...(entry.aiReview?.verdict === "approve" ? { aiReview: { verdict: "approve" } } : {}), ...(entry.sceneReview?.verdict === "approve" ? { sceneReview: { verdict: "approve" } } : {}) });
    }
    creativeRecord.screens = screens;
  }
  const seen = await db.query(`select count(*)::int as total from social_post_destinations d join publication_targets t on t.id=d.target_id
    where d.tenant_id=$1 and d.workspace_id=$2 and t.status not in ('cancelled','failed') and d.caption=$3 and d.created_at >= $4 and ${NOT_EXPERIMENTAL_DESTINATION}`, [tenantId, workspaceId, caption, idea.createdAt]);
  requireCondition(seen.rows[0].total === 0, "Já existe uma publicação com a mesma legenda desta pauta");
  const when = publishNow || artException ? { mode: "now" } : { mode: "schedule", localDateTime: slot, timezone };
  const post = await c.social.posts.create({ ...input, actor, idempotencyKey, when, source: {
    artifacts: [{ artifactId: idea.id, artifactType: "image", schemaId: "social.post", schemaVersion: 1,
      checksum: createHash("sha256").update(media.map(item => item.url).join("\n")).digest("hex"),
      payload: { editorialIdeaId: idea.id, externalId: idea.externalId, imageUrls: media.map(item => item.url),
        ...(catalogProductCodes ? { catalogProductCodes } : {}), ...(creativeRecord ? { creative: creativeRecord } : {}),
        ...(typeof request.redoJobId === "string" ? { redoJobId: request.redoJobId } : {}),
        // Perfil de produção que fez a peça (10/12/2026) — a refação usa o mesmo.
        ...(request.productionProfile && typeof request.productionProfile.id === "string" ? { productionProfile: {
          id: request.productionProfile.id.slice(0, 80), label: String(request.productionProfile.label ?? "").slice(0, 80) || null, source: String(request.productionProfile.source ?? "").slice(0, 40) || null,
          ...(request.productionProfile.contingency ? { contingency: String(request.productionProfile.contingency).slice(0, 300) } : {}) } } : {}) } }],
  } });
  if (artException) {
    // A autorização fica ligada à publicação criada (auditoria) — e nunca mais vale para outra.
    await linkArtExceptionPublication(db, { tenantId, workspaceId }, { id: String(artException.id), publicationId: post.id });
    if (post.state !== "AWAITING_APPROVAL") {
      // Nunca publica sem a aprovação explícita: cancela na hora e para (a autorização fica gasta nesta publicação cancelada).
      await c.social.posts.cancel({ tenantId, workspaceId, postId: post.id, actor }).catch(() => undefined);
      throw new Error(`Exceção artística: a publicação ${post.id} nasceu em ${post.state} (esperado AWAITING_APPROVAL) — cancelada, nada será publicado`);
    }
  }
  if (typeof request.redoJobId === "string") {
    // O que mudou e o que ficou: vai na mensagem de aprovação da nova versão.
    const summary = pieceRedoScope ? `Mudou: ${pieceRedoScope.changed}.${pieceRedoScope.kept ? ` Mantive: ${pieceRedoScope.kept}.` : ""}` : null;
    await db.query(`update publication_redo_requests set status='done', result_publication_id=$2, change_summary=$4, updated_at=now() where id=$1 and workspace_id=$3`, [request.redoJobId, post.id, workspaceId, summary]);
  }
  await db.query(`update editorial_ideas set status=$4,status_changed_at=now(),updated_at=now()
    where id=$1 and workspace_id=$2 and tenant_id=$3 and status='available'`,
  // AGUARDANDO APROVAÇÃO = "Produzida" (07/12/2026): antes a pauta já aparecia "Aprovada" no Bolsão antes da decisão do
  // cliente no WhatsApp. "Aprovada" só depois da aprovação (API) ou quando não há regra de aprovação.
  [idea.id, workspaceId, tenantId, publishedOnBoth(post) ? "published" : post.state === "AWAITING_APPROVAL" ? "produced" : "approved"]);
  // Refação que deu certo: o texto reescrito pelo Codex fica gravado na pauta do Bolsão — se esta versão também
  // for cancelada, a pauta não volta com a frase reprovada (26/11/2026: "Peito ou costas?" voltaria às 19h).
  if (typeof request.redoJobId === "string" && request.textOverride) {
    const rewritten = withTextOverride(idea);
    const captionOverride = captionAllowed && typeof request.captionOverride === "string" && request.captionOverride.trim() ? request.captionOverride.trim().slice(0, 2200) : null;
    if (rewritten !== idea || captionOverride) {
      await db.query(`update editorial_ideas set key_message=$4, creative_prompt=coalesce($5, creative_prompt), carousel_script=coalesce($6::jsonb, carousel_script), caption=coalesce($7, caption), updated_at=now()
        where id=$1 and workspace_id=$2 and tenant_id=$3`,
      [idea.id, workspaceId, tenantId, rewritten.keyMessage, rewritten.creativePrompt ?? null, rewritten !== idea && rewritten.carouselScript ? JSON.stringify(rewritten.carouselScript) : null, captionOverride]);
    }
  }
  return { [publishNow ? "submitted" : "scheduled"]: summarizes(post), idea: idea.externalId, slot };
}

try {
  console.log(JSON.stringify(await run()));
} catch (error) {
  console.error(error.message.replace(/([?&]sig=)[^&\s]+/g, "$1[redacted]"));
  process.exitCode = 1;
} finally {
  await db?.end();
  await c.identity?.pool?.end().catch(() => undefined);
}
