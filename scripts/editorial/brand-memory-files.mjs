import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Memória em arquivo por empresa do piloto editorial (09/12/2026). Sem dependência do piloto: testável isolada.

/**
 * FATOS VERIFICADOS ARMAZENADOS (09/12/2026, prova 028c: a pesquisa ficou fora — cota do Claude esgotada — e a peça saiu
 * "só com a pauta"). Cada pesquisa que CONFIRMA fatos (página aberta, com fonte) guarda-os por empresa; quando a pesquisa
 * falha ou não acha nada, os já confirmados (até 120 dias) entram no lugar, marcados com a data em que foram vistos.
 */
export const FACTS_TTL_DAYS = 120;
export async function saveBrandFacts(workspaceId, facts, root) {
  if (!/^[\w-]{4,80}$/.test(String(workspaceId ?? "")) || !facts?.length) return;
  const file = join(root, `${workspaceId}.json`);
  let stored = [];
  try { stored = JSON.parse(await readFile(file, "utf8")); } catch { stored = []; }
  const savedAt = new Date().toISOString();
  const fresh = facts.filter((item) => item?.fact && /^https?:\/\//.test(String(item.source ?? ""))).map((item) => ({ fact: String(item.fact).slice(0, 300), source: String(item.source).slice(0, 300), seenAt: String(item.seenAt ?? savedAt).slice(0, 20), savedAt }));
  const key = (item) => item.fact.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\W+/g, " ").trim();
  const merged = [...fresh, ...(Array.isArray(stored) ? stored : []).filter((old) => !fresh.some((item) => key(item) === key(old)))].slice(0, 24);
  await mkdir(root, { recursive: true, mode: 0o700 });
  await writeFile(file, JSON.stringify(merged, null, 2), { mode: 0o600 });
}
export async function storedBrandFacts(workspaceId, { root, now = Date.now() } = {}) {
  if (!/^[\w-]{4,80}$/.test(String(workspaceId ?? ""))) return [];
  try {
    const stored = JSON.parse(await readFile(join(root, `${workspaceId}.json`), "utf8"));
    return (Array.isArray(stored) ? stored : []).filter((item) => item?.fact && item.source && now - Date.parse(item.savedAt ?? item.seenAt) <= FACTS_TTL_DAYS * 86400000).slice(0, 8);
  } catch { return []; }
}

/**
 * RÉGUA REAL DO CLIENTE (09/12/2026): calibration/<workspace>/index.json = [{ file, grade, note, date }] com as imagens
 * na mesma pasta — peças desta marca que o cliente avaliou com nota. Copiadas para a pasta do job (o revisor lê de lá).
 * Sem pasta: lista vazia (a régua escrita continua valendo).
 */
export async function loadCalibration(workspaceId, jobDir, root) {
  if (!/^[\w-]{4,80}$/.test(String(workspaceId ?? ""))) return [];
  const dir = join(root, workspaceId);
  let index;
  try { index = JSON.parse(await readFile(join(dir, "index.json"), "utf8")); } catch { return []; }
  const out = [];
  for (const [position, item] of (Array.isArray(index) ? index : []).entries()) {
    const grade = Number(item?.grade);
    const file = String(item?.file ?? "");
    if (!Number.isFinite(grade) || grade < 1 || grade > 10 || !/^[\w.-]+\.(jpe?g|png)$/i.test(file)) continue;
    try {
      const target = join(jobDir, `regua-${position + 1}${file.slice(file.lastIndexOf("."))}`);
      await writeFile(target, await readFile(join(dir, file)), { mode: 0o644 });
      out.push({ path: target, grade, note: String(item.note ?? "").slice(0, 200), date: String(item.date ?? "").slice(0, 10) });
    } catch { /* imagem ausente: fica fora */ }
  }
  return out;
}

/**
 * TENTATIVAS DE PESQUISA (06/12/2026, auditoria financeira: a mesma pauta foi pesquisada 3 vezes no mesmo dia porque
 * pesquisa vazia, com poucos fatos ou que falhou não deixava registro). Grava cada tentativa por empresa + pauta; o
 * limite semanal do Claude vira um bloqueio da empresa inteira. A pesquisa é opcional: pular nunca derruba a peça.
 * Arquivo: <root>/<workspace>.pesquisas.json = { "<ideaId>": { at, outcome, facts }, "__limite__": { at, until } }.
 */
export const RESEARCH_RETRY_HOURS = 24;
export const RESEARCH_LIMIT_HOURS = 12;
const attemptsFile = (root, workspaceId) => join(root, `${workspaceId}.pesquisas.json`);

export async function recordResearchAttempt(workspaceId, ideaId, { outcome, facts = 0, detail = "" }, { root, now = Date.now() } = {}) {
  if (!/^[\w-]{4,80}$/.test(String(workspaceId ?? "")) || !ideaId) return;
  let stored = {};
  try { stored = JSON.parse(await readFile(attemptsFile(root, workspaceId), "utf8")); } catch { stored = {}; }
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) stored = {};
  const at = new Date(now).toISOString();
  stored[String(ideaId).slice(0, 120)] = { at, outcome, facts };
  if (/weekly limit|limite semanal|hit your .*limit|usage limit|rate limit/i.test(String(detail))) stored.__limite__ = { at, until: new Date(now + RESEARCH_LIMIT_HOURS * 3600000).toISOString() };
  // Só as tentativas dos últimos 7 dias ficam (o arquivo não cresce).
  for (const [key, value] of Object.entries(stored)) if (key !== "__limite__" && now - Date.parse(value?.at) > 7 * 86400000) delete stored[key];
  await mkdir(root, { recursive: true, mode: 0o700 });
  await writeFile(attemptsFile(root, workspaceId), JSON.stringify(stored, null, 1), { mode: 0o600 });
}

/** Motivo para NÃO pesquisar de novo (ou undefined): mesma pauta há menos de N horas, ou limite da conta em vigor. */
export async function researchSkipReason(workspaceId, ideaId, { root, now = Date.now(), hours = RESEARCH_RETRY_HOURS } = {}) {
  if (!/^[\w-]{4,80}$/.test(String(workspaceId ?? ""))) return undefined;
  let stored;
  try { stored = JSON.parse(await readFile(attemptsFile(root, workspaceId), "utf8")); } catch { return undefined; }
  if (stored?.__limite__?.until && Date.parse(stored.__limite__.until) > now) return `limite da conta de pesquisa em vigor até ${stored.__limite__.until.slice(0, 16)}Z`;
  const last = ideaId ? stored?.[String(ideaId).slice(0, 120)] : undefined;
  if (last?.at && now - Date.parse(last.at) < hours * 3600000) return `esta pauta já foi pesquisada às ${last.at.slice(11, 16)}Z (${last.outcome}, ${last.facts ?? 0} fato(s)) — nova tentativa só depois de ${hours} h`;
  return undefined;
}
