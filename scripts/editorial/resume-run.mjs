// RETOMADA GRAVADA (11/12/2026, peça CMKV-030b aprovada pelo cliente depois da reprovação do Gate): uma execução já feita é
// REPRODUZIDA pelo mesmo motor sem nenhuma chamada nova — as respostas de IA (Diretor, revisões) vêm da auditoria dela e a
// imagem do gerador é a ORIGINAL gravada (sha256 conferido). Tudo o que é determinístico roda de novo: enquadramento, logo,
// OCR, leitura do texto, Quality Gate, trava de arte aprovada, agendamento e aprovação no WhatsApp.
// Guardas: a arte recomposta precisa ser byte a byte a arte gravada (senão a revisão gravada não vale para ela e a retomada
// para); etapa sem resposta gravada não chama IA nenhuma (falha); a imagem não é gerada de novo (nada pago).
// AUTORIZAÇÃO DE TEXTO DO CLIENTE (VORIX_TEXT_AUTHORIZATION): textos complementares que o cliente aprovou e a legenda dele —
// entram como texto DECLARADO e passam pelas MESMAS travas (fato, preço, promessa, instrução interna, URL) no backend.
// JavaScript puro (host).

import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

/**
 * Lê a auditoria de uma execução: índice, imagens originais do gerador (sha256 conferido), composições e as respostas de IA
 * gravadas (arquivos JSON com `step` e `response`). `readFileImpl`/`readdirImpl`: injetáveis nos testes.
 */
export async function loadRecordedRun(dir, { readFileImpl = readFile, readdirImpl = readdir, requireImage = true } = {}) {
  if (!dir) throw new Error("RETOMADA: pasta da auditoria não informada");
  let index;
  // RETOMADA COM GERAÇÃO (requireImage false): execução que parou antes do gerador não tem índice de imagens.
  try { index = JSON.parse(await readFileImpl(join(dir, "indice.json"), "utf8")); } catch { if (requireImage) throw new Error(`RETOMADA: auditoria sem indice.json legível (${dir})`); index = []; }
  const originals = new Map();
  const compositions = [];
  for (const entry of Array.isArray(index) ? index : []) {
    if (!entry?.file) continue;
    const bytes = await readFileImpl(join(dir, entry.file)).catch(() => undefined);
    if (entry.kind === "original_do_gerador") {
      if (!bytes) throw new Error(`RETOMADA: imagem original ausente (${entry.file})`);
      if (entry.sha256 && sha256(bytes) !== entry.sha256) throw new Error(`RETOMADA: a imagem original ${entry.file} não confere com o sha256 gravado`);
      originals.set(entry.step, { file: entry.file, bytes, sha256: sha256(bytes), model: entry.model, quality: entry.quality, sizeRequested: entry.sizeRequested, sizeReturned: entry.sizeReturned, requestId: entry.requestId ?? null });
    } else if (bytes && /\.(jpe?g|png)$/i.test(entry.file)) {
      compositions.push({ file: entry.file, sha256: sha256(bytes), screen: entry.screen ?? null, failures: entry.failures ?? [], reviewVerdict: entry.reviewVerdict ?? null });
    }
  }
  const responses = [];
  for (const name of (await readdirImpl(dir)).filter((file) => file.endsWith(".json") && file !== "indice.json").sort()) {
    let value;
    try { value = JSON.parse(await readFileImpl(join(dir, name), "utf8")); } catch { continue; }
    if (value && typeof value.step === "string" && value.response && typeof value.response === "object") responses.push({ file: name, step: value.step, model: value.model ?? null, response: value.response, usage: value.usage ?? null });
  }
  if (!originals.size && requireImage) throw new Error("RETOMADA: a auditoria não tem imagem original do gerador — nada a retomar sem gerar de novo");
  if (!requireImage && !responses.length) throw new Error(`RETOMADA: a auditoria não tem resposta de IA gravada (${dir})`);
  return { dir, runId: dir.split(/[\\/]/).filter(Boolean).at(-1), originals, compositions, responses };
}

/**
 * Provedor de IA da retomada (mesmo contrato do relay: ask → { output, meta }): devolve a resposta GRAVADA da etapa, na
 * ordem, uma vez cada. Etapa sem resposta gravada → erro "RETOMADA:" (nenhuma chamada nova; a etapa fica sem resposta).
 * `transform(step, output)`: ajuste declarado sobre a resposta (ex.: autorização de texto do cliente), registrado à parte.
 */
export function recordedProvider(recorded, { transform, live, recordedOnly } = {}) {
  const used = new Set();
  const log = [];
  let calls = 0;
  return {
    server: true, resumed: true, ...(live ? { recompose: true } : {}),
    get calls() { return calls + (live?.calls ?? 0); },
    get remaining() { return live ? live.remaining : 0; },
    log,
    async ask(args) {
      const { step } = args;
      const record = recorded.responses.find((item, position) => item.step === step && !used.has(position));
      // RECOMPOSIÇÃO (09/12/2026, RA-NOVA-2026-040b): a arte é NOVA (mesma imagem original, montagem corrigida) — a revisão
      // gravada não vale para ela; etapa sem resposta gravada (as revisões) é feita AO VIVO pelo provedor da execução.
      // Diretor e texto continuam os gravados; a imagem continua a original (recordedImage — o gerador nunca é chamado).
      // RETOMADA COM GERAÇÃO (09/12/2026, RA-NOVA-2026-043): etapas de recordedOnly (o Diretor) NUNCA vão ao vivo — sem
      // resposta gravada, a etapa falha (nenhum conceito novo); as demais (revisões) seguem ao vivo.
      if (!record && live && recordedOnly instanceof RegExp && recordedOnly.test(String(step))) throw new Error(`RETOMADA: etapa "${step}" só com a resposta gravada em ${recorded.runId} — o Diretor não é chamado de novo nesta retomada`);
      if (!record && live) {
        const res = await live.ask(args);
        const meta = { ...res.meta, live: true };
        log.push(meta);
        return { output: res.output, meta };
      }
      if (!record) throw new Error(`RETOMADA: etapa "${step}" sem resposta gravada em ${recorded.runId} — nenhuma chamada de IA nova nesta retomada`);
      used.add(recorded.responses.indexOf(record));
      calls += 1;
      const output = transform ? transform(step, structuredClone(record.response)) : structuredClone(record.response);
      // Sem chamada = zero MEDIDO (nenhum token foi gasto), não "indisponível"; o consumo original fica no registro dela.
      const meta = { id: `${String(calls).padStart(2, "0")}-${step}`, step, model: `${record.model ?? "modelo"} (resposta gravada)`, durationMs: 0, resumedFrom: `${recorded.runId}/${record.file}`,
        inputTokens: 0, cachedInputTokens: 0, outputTokens: 0, totalTokens: 0, costUSD: 0, originalUsage: record.usage ?? null };
      log.push(meta);
      return { output, meta };
    },
  };
}

/** A imagem ORIGINAL do gerador gravada para a etapa (ex.: "imagem-api-peca-r1"), escrita na pasta de trabalho. */
export async function recordedImage(recorded, step, dir, { writeFileImpl = writeFile } = {}) {
  const original = recorded.originals.get(step);
  if (!original) throw Object.assign(new Error(`RETOMADA: sem imagem original gravada para "${step}" — a retomada não gera imagem`), { kind: "permissao" });
  const asset = join(dir, `retomada-${original.sha256.slice(0, 12)}.png`);
  await writeFileImpl(asset, original.bytes, { mode: 0o644 });
  return { asset, model: original.model, quality: original.quality, size: original.sizeRequested, returnedSize: original.sizeReturned, requestId: original.requestId, sha256: original.sha256,
    ms: 0, cost: { usd: 0, basis: `retomada: imagem original gravada em ${recorded.runId} (${original.file}) — nenhuma chamada ao gerador` }, resumed: true };
}

/** A arte recomposta é a mesma arte gravada (byte a byte)? Só então a revisão gravada vale para ela. */
/**
 * A revisão gravada vale para a arte recomposta? Igualdade BYTE A BYTE com uma composição gravada — da arte final ou, nas
 * auditorias de produção que guardam só a PRÉVIA (10/12/2026, CMKV-023), da prévia recomposta: é exatamente a imagem que a
 * revisão julgou. Prévia diferente ou ausente = não vale (nada é aproximado).
 */
export function recordedArtMatches(recorded, imageBase64, previewBase64) {
  const sha = sha256(Buffer.from(String(imageBase64 ?? ""), "base64"));
  const previewSha = previewBase64 ? sha256(Buffer.from(String(previewBase64), "base64")) : undefined;
  const full = recorded.compositions.find((item) => item.sha256 === sha);
  const preview = full ? undefined : previewSha && recorded.compositions.find((item) => item.sha256 === previewSha);
  const match = full ?? preview;
  return { ok: Boolean(match), sha256: sha, ...(preview ? { via: "prévia", previewSha256: previewSha } : {}), recorded: match?.file ?? null, known: recorded.compositions.map((item) => `${item.file} ${item.sha256.slice(0, 12)}`) };
}

/**
 * AUTORIZAÇÃO DE TEXTO DO CLIENTE: { texts: [{ text, kind, meaning }], caption?, authorizedBy, authorizedAt, channel, note? }.
 * Só formato — o conteúdo é conferido pelas travas do backend, como qualquer texto declarado.
 */
export function parseTextAuthorization(raw) {
  const value = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (!value || typeof value !== "object") throw new Error("AUTORIZACAO: arquivo inválido");
  const texts = (Array.isArray(value.texts) ? value.texts : []).map((item) => ({ text: String(item?.text ?? "").replace(/\s+/g, " ").trim(), kind: String(item?.kind ?? ""), meaning: String(item?.meaning ?? "").trim().slice(0, 240) })).filter((item) => item.text);
  const caption = typeof value.caption === "string" && value.caption.trim() ? value.caption.replace(/\r\n/g, "\n").trim() : undefined;
  if (!texts.length && !caption) throw new Error("AUTORIZACAO: nenhum texto nem legenda autorizados");
  if (!String(value.authorizedBy ?? "").trim() || !String(value.authorizedAt ?? "").trim()) throw new Error("AUTORIZACAO: falta quem autorizou e quando");
  return { texts, ...(caption ? { caption } : {}), authorizedBy: String(value.authorizedBy).trim().slice(0, 120), authorizedAt: String(value.authorizedAt).trim().slice(0, 40),
    channel: String(value.channel ?? "").trim().slice(0, 80), note: String(value.note ?? "").trim().slice(0, 400), ...(value.ideaExternalId ? { ideaExternalId: String(value.ideaExternalId) } : {}) };
}

/**
 * A resposta do Diretor com o que o cliente autorizou: os textos entram em copy.extras (source "cliente", com o sentido
 * declarado) e a legenda em copy.caption — a MESMA conferência do backend decide se passam. Nada do resto muda.
 */
export function withAuthorizedTexts(direction, authorization) {
  if (!direction || typeof direction !== "object" || !authorization) return direction;
  const copy = { ...(direction.copy ?? {}) };
  const own = Array.isArray(copy.extras) ? copy.extras : [];
  const plain = (text) => String(text ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const authorized = authorization.texts.map((item) => ({ text: item.text, kind: item.kind, purpose: `autorizado pelo cliente (${authorization.authorizedBy}, ${authorization.authorizedAt})${item.meaning ? `: ${item.meaning}` : ""}`.slice(0, 160), source: "cliente" }));
  copy.extras = [...authorized, ...own.filter((item) => !authorized.some((entry) => plain(entry.text) === plain(item?.text)))];
  if (authorization.caption) copy.caption = authorization.caption;
  return { ...direction, copy };
}

/** A legenda autorizada sobreviveu à conferência do backend (sem descarte)? O texto conferido é o mesmo, sem as quebras. */
export function authorizedCaptionCleared(authorization, checkedCopy) {
  if (!authorization?.caption) return { applies: false };
  const flat = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
  const rejected = (checkedCopy?.rejected ?? []).filter((item) => item.field === "caption").map((item) => item.reason);
  if (rejected.length) return { applies: true, ok: false, reason: rejected.join("; ") };
  if (flat(checkedCopy?.caption) !== flat(authorization.caption)) return { applies: true, ok: false, reason: "a legenda conferida pelo backend não é a autorizada" };
  return { applies: true, ok: true };
}
