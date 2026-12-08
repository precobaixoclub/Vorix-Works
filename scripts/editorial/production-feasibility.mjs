// VIABILIDADE NA PRODUÇÃO INICIAL (08/12/2026). A refação já conferia a viabilidade na leitura do motivo
// (redo-feasibility.mjs); a produção inicial tinha só travas determinísticas (referência obrigatória ausente, texto que é
// instrução, kit incompleto, estratégia sem capacidade do provedor, limite de ampliação). Agora o Diretor declara, NA MESMA
// chamada do conceito, o que a pauta exige e se dá para fazer — e o motor distingue:
//   material  → falta um material do CLIENTE (nunca um que já está na Biblioteca) → revisão manual com o pedido;
//   provedor  → o provedor DESTA execução não tem a capacidade (ex.: foto gerada sem o Codex) → a pauta espera o provedor
//               voltar, sem revisão manual e sem gastar o Diretor de novo enquanto ele não volta;
//   tecnico   → nenhuma ferramenta da plataforma faz o que a pauta pede → revisão manual.
// Bloqueio só quando NENHUM conceito fiel à pauta cabe no que existe. Puro (testado), JavaScript do host.
import { relevantAssets } from "./asset-profile.mjs";

export const BLOCK_KINDS = ["material", "provedor", "tecnico"];

/** Esquema do Diretor + o campo de viabilidade (cópia; o original não muda). */
export function withFeasibility(schema) {
  if (!schema) return schema;
  const copy = structuredClone(schema);
  copy.properties = { ...(copy.properties ?? {}), feasibility: { type: "object", additionalProperties: false, required: ["needs", "blocked", "blockKind", "materialRequest"], properties: {
    needs: { type: "array", maxItems: 4, items: { type: "object", additionalProperties: false, required: ["what", "available", "source"], properties: { what: { type: "string" }, available: { type: "boolean" }, source: { type: "string" } } } },
    blocked: { type: "string" }, blockKind: { type: "string", enum: ["", ...BLOCK_KINDS] }, materialRequest: { type: "string" } } } };
  copy.required = [...new Set([...(copy.required ?? []), "feasibility"])];
  return copy;
}

/**
 * Linhas para o Diretor (puro): os materiais RELEVANTES à pauta com o que mostram (perfil visual), os demais só pelo nome,
 * as ferramentas desta execução e a regra de bloqueio. A Biblioteca inteira não entra no pedido.
 */
export const VIDEO_MATERIAL = /\b(video|v[ií]deo|screen_recording|gravac\w*|grava[cç][aã]o)\b/i;
export function productionFeasibilityLines(inventory, { imageGeneration, focus = "", provider = "", attached = new Map(), still = false } = {}) {
  // 08/12/2026 (contexto do Diretor): material já anexado como tela (S1…) vai só com a chave — a descrição já está acima; em
  // peça estática, vídeo e gravação não entram (não viram imagem nesta execução).
  const list = (Array.isArray(inventory) ? inventory : []).filter((item) => !still || !VIDEO_MATERIAL.test(`${item.type ?? ""} ${item.kind ?? ""}`));
  const { relevant, others } = relevantAssets(list, focus, 10);
  const line = (item) => attached.has(item.id) ? `- ${item.name} = ${attached.get(item.id)} (anexada e descrita acima)`
    : `- ${item.name}${item.type ? ` (${item.type})` : ""}${item.seen ? ` — MOSTRA: ${String(item.seen).slice(0, 260)}` : item.notes ? ` — ${String(item.notes).slice(0, 160)}` : ""}`;
  const items = [...relevant.map(line),
    ...(others.length ? [`- outros ${others.length} materiais: ${others.slice(0, 25).map((item) => attached.has(item.id) ? `${item.name} (= ${attached.get(item.id)})` : item.name).join("; ")}`] : [])];
  return [
    ``,
    `VIABILIDADE DA PAUTA — confira junto com o conceito (campo feasibility):`,
    items.length ? [`Materiais da Biblioteca da marca:`, ...items].join("\n") : `Materiais da Biblioteca da marca: nenhum cadastrado.`,
    `Ferramentas desta execução${provider ? ` (${provider})` : ""}: fotografia gerada: ${imageGeneration ? "sim" : "NÃO (temporário: depende do provedor)"}; desenho em código, tipografia, composição com os materiais e as fotos oficiais do catálogo: sim; editar o conteúdo de uma captura real: não. Foto que aparece DENTRO de uma captura é parte da tela — não pode ser recortada e usada como foto avulsa.`,
    `- needs: o que a pauta EXIGE de fato (1 a 4 itens; se a pauta permite várias soluções, só o essencial). available = true se um material listado ou uma ferramenta disponível entrega isso; source = o nome do material ou da ferramenta.`,
    `- blocked: "" na grande maioria dos casos. Só bloqueie quando NENHUM conceito fiel à pauta cabe no que existe — se houver uma alternativa criativa válida, escolha-a nos conceitos e deixe blocked "". Nunca bloqueie por gosto.`,
    `- blockKind: "material" (falta um material que só o cliente tem e que NÃO está na lista acima), "provedor" (a ferramenta existe na plataforma mas não nesta execução, ex.: fotografia gerada), "tecnico" (nenhuma ferramenta da plataforma faz isso); "" sem bloqueio.`,
    `- materialRequest: só com blockKind "material": o pedido curto ao cliente (o que é e as características essenciais). Nunca peça um material que já aparece na lista acima.`,
  ];
}

const norm = (text) => String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Impedimento comprovado (puro): só com bloqueio + um item exigido indisponível + tipo válido. Rejeita contradições:
 * pedido de material que cita um material que JÁ existe na Biblioteca, item "indisponível" cuja fonte é um material
 * listado, e bloqueio "provedor" quando o provedor desta execução tem a capacidade.
 */
export function productionImpediment(feasibility, { inventory = [], imageGeneration = true } = {}) {
  const needs = Array.isArray(feasibility?.needs) ? feasibility.needs : [];
  const blocked = typeof feasibility?.blocked === "string" ? feasibility.blocked.trim() : "";
  const kind = BLOCK_KINDS.includes(feasibility?.blockKind) ? feasibility.blockKind : "";
  const missing = needs.filter((item) => item?.available === false);
  if (!blocked || !kind || !missing.length) return undefined;
  const names = (Array.isArray(inventory) ? inventory : []).map((item) => norm(item.name)).filter((name) => name.length >= 4);
  const request = typeof feasibility.materialRequest === "string" ? feasibility.materialRequest.replace(/\s+/g, " ").trim() : "";
  const existing = names.find((name) => missing.some((item) => norm(item.source) === name) || (request && norm(request).includes(name)));
  if (existing) return { ignored: `contradição: o material "${existing}" já está na Biblioteca` };
  if (kind === "material" && !request) return { ignored: "falta de material sem o pedido ao cliente" };
  if (kind === "provedor" && imageGeneration) return { ignored: "bloqueio de provedor com a capacidade disponível nesta execução" };
  return { kind, blocked: blocked.slice(0, 300), ...(kind === "material" ? { request: request.slice(0, 400) } : {}), missing: missing.map((item) => String(item.what ?? "").slice(0, 160)) };
}

/**
 * PAUTAS ESPERANDO O PROVEDOR (puro): ficam fora da seleção enquanto o provedor desta execução não tem a capacidade; voltam
 * sozinhas quando ele volta (ex.: cota do Codex). Entradas com mais de 14 dias saem (a pauta volta a ser considerada).
 */
export const PROVIDER_WAIT_DAYS = 14;
export function providerWaitIds(waits, workspaceId, capabilities = {}, now = Date.now()) {
  return (Array.isArray(waits) ? waits : []).filter((item) => item?.workspaceId === workspaceId && capabilities[item.capability] === false
    && now - Date.parse(item.at) < PROVIDER_WAIT_DAYS * 86400000).map((item) => item.ideaId);
}
export function addProviderWait(waits, entry, now = Date.now()) {
  const kept = (Array.isArray(waits) ? waits : []).filter((item) => now - Date.parse(item.at) < PROVIDER_WAIT_DAYS * 86400000 && !(item.workspaceId === entry.workspaceId && item.ideaId === entry.ideaId));
  return [...kept, { ...entry, at: new Date(now).toISOString() }];
}
