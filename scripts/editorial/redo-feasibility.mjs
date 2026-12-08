// VIABILIDADE DA REFAÇÃO (07/12/2026, refação RAA-049): a leitura do motivo confere, na MESMA chamada, se o pedido pode
// ser atendido com os materiais da Biblioteca e as ferramentas desta execução. Puro (testado). JavaScript puro (host).
import { relevantAssets } from "./asset-profile.mjs";

/**
 * Linhas de VIABILIDADE da leitura da refação (puro, testado): materiais da Biblioteca e ferramentas desta execução. Vale
 * para qualquer marca e formato — o inventário e as capacidades vêm do cadastro e do provedor, nada é fixo por pauta.
 */
export function feasibilityLines(inventory, { imageGeneration, focus = "" }) {
  // INTELIGÊNCIA VISUAL (08/12/2026): só os materiais RELEVANTES ao motivo/pauta vão com o perfil (o que mostram); os
  // demais, só pelo nome — a Biblioteca inteira não entra em toda chamada.
  const { relevant, others } = relevantAssets(Array.isArray(inventory) ? inventory : [], focus, 12);
  const items = [...relevant.map((item) => `- ${item.name}${item.type ? ` (${item.type})` : ""}${item.seen ? ` — MOSTRA: ${item.seen}` : item.notes ? ` — ${item.notes}` : ""}`),
    ...(others.length ? [`- outros ${others.length} materiais: ${others.slice(0, 30).map((item) => item.name).join("; ")}`] : [])];
  return [
    ``,
    `VIABILIDADE — antes de qualquer produção, confira se a correção pedida PODE ser feita por inteiro com o que existe:`,
    items.length ? [`Materiais da Biblioteca da marca:`, ...items].join("\n") : `Materiais da Biblioteca da marca: nenhum cadastrado.`,
    `Também disponíveis: a própria arte reprovada (e o código dela), o logo oficial e as fotos oficiais dos produtos do catálogo da marca.`,
    `Ferramentas desta execução: gerar fotografia nova: ${imageGeneration ? "sim" : "NÃO"}; desenhar em código (ilustração vetorial, formas, tipografia, recorte e composição com os materiais): sim; editar o conteúdo de uma captura real do produto (trocar a foto, o texto ou os dados dentro da tela): não — a tela real é sempre a captura; banco de imagens licenciadas: não configurado. Uma foto que aparece DENTRO de uma captura é parte da tela: pode aparecer na arte como a própria tela real, mas não pode ser recortada e usada como foto avulsa nem levada para outra tela (sem autorização registrada).`,
    `- needs: o que a correção EXIGE para atender o pedido por inteiro (1 a 4 itens, no sentido literal do cliente — se ele pediu "foto", desenho não atende; se pediu "mais destaque", nenhum material novo é exigido). Para cada item: what, available (true se um material listado ou uma ferramenta disponível entrega exatamente isso) e source (o nome do material ou da ferramenta; "" se nenhum).`,
    `- blocked: "" quando tudo em needs está disponível; senão, uma frase com o impedimento. Não bloqueie por gosto nem quando um material ou uma ferramenta disponível atende ao pedido por inteiro; nunca proponha trocar o pedido por outra ideia.`,
    `- materialRequest: se blocked, a mensagem curta ao cliente pedindo exatamente o que falta (o que é e as características essenciais, ex.: "uma fotografia realista de um casal feliz vestido de noivos, na vertical"); senão "".`,
  ];
}

/** Impedimento comprovado pela leitura (puro): só vale com um item exigido indisponível e o pedido ao cliente escrito. */
export function redoImpediment(output) {
  const needs = Array.isArray(output?.needs) ? output.needs : [];
  const blocked = typeof output?.blocked === "string" ? output.blocked.trim() : "";
  const request = typeof output?.materialRequest === "string" ? output.materialRequest.trim() : "";
  if (!blocked || !request || !needs.some((item) => item?.available === false)) return undefined;
  return { blocked: blocked.slice(0, 300), request: request.replace(/\s+/g, " ").slice(0, 400), missing: needs.filter((item) => item?.available === false).map((item) => String(item.what ?? "").slice(0, 160)) };
}

/**
 * RETOMADA COM MATERIAL (puro, testado): a refação esperava material e a Biblioteca recebeu material novo ou atualizado.
 * A leitura recebe o pedido feito ao cliente e as imagens desses materiais (anexadas depois da arte reprovada, na ordem),
 * para conferir se AGORA a correção pode ser feita — o nome do material não diz o que a tela passou a mostrar.
 */
export function materialResumeLines(material, firstImage) {
  const fresh = Array.isArray(material?.fresh) ? material.fresh : [];
  if (!material?.request) return [];
  let index = firstImage;
  const listed = fresh.map((item) => `- ${item.name}${item.image ? ` (imagem ${index++} anexada)` : " (sem imagem)"}`);
  return [
    ``,
    `RETOMADA: esta refação estava parada esperando material. Pedido feito ao cliente: "${material.request}".`,
    listed.length ? [`Materiais novos ou atualizados na Biblioteca desde o pedido:`, ...listed].join("\n") : `Nenhum material novo identificado.`,
    `Olhe as imagens desses materiais: se uma delas atende ao pedido (ex.: a captura real agora mostra o que o cliente pediu), use-a em needs (available true, source = o nome) e não bloqueie; bloqueie de novo só se ainda faltar o essencial.`,
  ];
}

/**
 * RETOMADA INTELIGENTE (08/12/2026). Material novo/atualizado na Biblioteca não reabre a refação às cegas:
 *   1) determinístico — só conta material cujo CONTEÚDO mudou de verdade (perfil visual; relógio/contador não conta);
 *   2) relevância — uma checagem curta, em texto, compara o pedido feito ao cliente com o PERFIL do material novo.
 * Relevante e suficiente → a refação segue (a leitura confere de novo). Relevante e insuficiente → UMA mensagem
 * contextualizada ao cliente sobre aquele material. Irrelevante → volta a esperar, sem mensagem e sem designer.
 */
export const relevanceSchema = {
  type: "object", additionalProperties: false, required: ["decisions"],
  properties: { decisions: { type: "array", items: { type: "object", additionalProperties: false, required: ["ref", "relevant", "sufficient", "feedback"],
    properties: { ref: { type: "string" }, relevant: { type: "boolean" }, sufficient: { type: "boolean" }, feedback: { type: "string" } } } } },
};

export function relevancePrompt(request, items) {
  return [
    `Uma refação de arte está parada esperando um material do cliente. Pedido feito ao cliente: "${String(request).slice(0, 500)}".`,
    `Materiais que chegaram ou mudaram na Biblioteca desde o pedido (perfil visual de cada um):`,
    ...items.map((item) => `- ${item.ref} "${String(item.name ?? "").slice(0, 100)}": ${String(item.seen ?? "sem perfil").slice(0, 500)}`),
    `Para cada material: relevant = ele tem a ver com o que foi pedido (não é só uma atualização qualquer, como um relógio ou contador que mudou); sufficient = ele atende ao pedido por inteiro (o que foi pedido, nas características essenciais); feedback = se relevante mas insuficiente, uma frase curta e educada ao cliente dizendo o que ainda falta nesse material (ex.: "a foto chegou, mas está na horizontal e pequena; preciso dela na vertical"); senão "".`,
    `Uma foto que aparece DENTRO de uma captura de tela é parte da tela: não atende a um pedido de foto avulsa (não pode ser recortada nem reutilizada fora da tela).`,
    `Não invente o que o perfil não diz. Responda o JSON.`,
  ].join("\n");
}

/** Decisão (pura): "seguir" | "aguardar" | "retorno" (com o material e a frase). */
export function relevanceDecision(output, items) {
  const decisions = new Map((Array.isArray(output?.decisions) ? output.decisions : []).map((item) => [item.ref, item]));
  const judged = items.map((item) => ({ item, decision: decisions.get(item.ref) })).filter((entry) => entry.decision);
  if (judged.some((entry) => entry.decision.relevant && entry.decision.sufficient)) return { action: "seguir", by: judged.find((entry) => entry.decision.relevant && entry.decision.sufficient).item };
  const partial = judged.find((entry) => entry.decision.relevant && String(entry.decision.feedback ?? "").trim().length >= 8);
  if (partial) return { action: "retorno", by: partial.item, feedback: String(partial.decision.feedback).replace(/\s+/g, " ").trim().slice(0, 300) };
  return { action: "aguardar" };
}

/** Detalhe gravado na fila (puro): o pedido original + o retorno sobre UM material (o id evita repetir a mensagem). */
export const RETURN_MARK = " || RETORNO";
export function materialDetail(request, feedback) {
  return `MATERIAL_PENDENTE: ${String(request).slice(0, 380)}${feedback ? `${RETURN_MARK}[${feedback.assetId}]: ${String(feedback.text).slice(0, 200)}` : ""}`.slice(0, 600);
}
export function parseMaterialDetail(detail) {
  const text = String(detail ?? "").replace(/^MATERIAL_PENDENTE:\s*/, "");
  const at = text.indexOf(RETURN_MARK);
  if (at < 0) return { request: text.trim() };
  const tail = text.slice(at + RETURN_MARK.length).match(/^\[([^\]]+)\]:\s*([\s\S]*)$/);
  return { request: text.slice(0, at).trim(), ...(tail ? { returnFor: tail[1], feedback: tail[2].trim() } : {}) };
}

/**
 * Portão da retomada (dependências injetadas, testado): perfila só o material novo, compara o PERFIL com o pedido e decide.
 * Material sem perfil (ex.: vídeo, ou o perfil falhou) → "seguir": a leitura da refação, que vê as imagens, decide.
 * Retorno repetido sobre o MESMO material → "aguardar" (nenhuma mensagem duplicada).
 */
export async function materialGate({ material, profile, inventory, ask }) {
  const fresh = Array.isArray(material?.fresh) ? material.fresh : [];
  if (!material?.request || !fresh.length) return { action: "seguir", reason: "sem material novo listado" };
  await profile(fresh.map((item) => item.assetId).filter(Boolean));
  const seen = new Map((await inventory()).map((item) => [item.id, item.seen]));
  const items = fresh.map((item, index) => ({ ref: `M${index + 1}`, assetId: item.assetId, name: item.name, seen: seen.get(item.assetId) }));
  if (items.some((item) => !item.seen)) return { action: "seguir", reason: "material sem perfil: a leitura com as imagens decide", items };
  const decision = relevanceDecision(await ask(relevancePrompt(material.request, items)), items);
  if (decision.action === "retorno" && parseMaterialDetail(material.detail).returnFor === decision.by.assetId) return { action: "aguardar", repeated: true, items };
  return { ...decision, items };
}

/** O que gravar na fila quando o portão não libera (puro): o detalhe e se libera UM novo aviso ao cliente. */
export function gateRequeue(material, decision) {
  if (decision.action === "retorno") return { detail: materialDetail(material.request, { assetId: decision.by.assetId, text: decision.feedback }), notifyAgain: true };
  return { detail: String(material.detail ?? `MATERIAL_PENDENTE: ${material.request}`).slice(0, 600), notifyAgain: false };
}
