/**
 * CONSUMIDOR DA FILA production_requests — produção sob demanda pedida pela Vera no WhatsApp (12/12/2026).
 *
 * Roda pelo timer vera-production.timer (a cada 2 min), sob a MESMA trava do piloto (/run/vorix-editorial.lock): nunca
 * produz junto com o piloto diário ou com uma refação. A cada execução pega UM pedido e chama o piloto oficial para aquela
 * ideia (VORIX_EDITORIAL_IDEA + VORIX_EDITORIAL_FORMAT, modo "schedule"), num horário editorial reservado (12h/19h, até 7
 * dias). A peça passa pelo mesmo Diretor Criativo, Quality Gates e limites de gasto do piloto e nasce AGUARDANDO APROVAÇÃO
 * no WhatsApp (regra da marca obrigatória). Este arquivo não conhece o motor: trocar o motor de imagem ou de vídeo não
 * muda nada aqui. O resultado (peça criada ou motivo da falha) volta para a fila, e a Vera avisa o cliente.
 *
 * Fora daqui: vídeo sob demanda pausado (investigação do motor de vídeo) — o pedido de vídeo é recusado com o motivo.
 */
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const container = "zuno-zuno-api-1";
const timezone = "America/Sao_Paulo";
/** Mesmas marcas do piloto (codex-social-schedule.mjs). */
export const PILOT_WORKSPACES = ["workspace-mwmumsxd-fmvh3h", "workspace-mscc9pi2-jkvwbo", "workspace-mwmu8kgf-uhe66l", "workspace-cee-prelaunch-mv47cmfh"];
/** Folga mínima entre agora e o horário reservado (produção ~15–45 min + tempo para aprovar). */
export const MIN_LEAD_MINUTES = 90;
/** Janelas do piloto diário (11:15 e 18:15): nenhuma produção começa perto delas (a do piloto espera a trava só 5 min). */
export const PILOT_WINDOWS = [[10 * 60 + 20, 12 * 60 + 30], [17 * 60 + 20, 19 * 60 + 30]];

/** "AAAA-MM-DDTHH:mm" local de um instante. */
export function localStamp(date, tz = timezone) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: tz, dateStyle: "short", timeStyle: "short", hour12: false }).format(date).replace(" ", "T");
}

export function inPilotWindow(stamp) {
  const minutes = Number(stamp.slice(11, 13)) * 60 + Number(stamp.slice(14, 16));
  return PILOT_WINDOWS.some(([from, to]) => minutes >= from && minutes < to);
}

const addDays = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const plusMinutes = (stamp, minutes) => new Date(Date.parse(`${stamp}:00Z`) + minutes * 60_000).toISOString().slice(0, 16);

/**
 * Horário editorial para a peça (puro). Sem horário pedido: o primeiro 12h/19h com folga. Com horário pedido (publicarEm):
 * o primeiro 12h/19h a partir dele — mais tempo para aprovar; aprovada, a Vera agenda no horário pedido. Respeita a data da
 * ideia e o limite do piloto (hoje até 7 dias). Nada cabe → undefined.
 */
export function planSlot({ now, target, ideaDate }) {
  const today = now.slice(0, 10);
  let earliest = plusMinutes(now, MIN_LEAD_MINUTES);
  if (ideaDate && `${ideaDate}T00:00` > earliest) earliest = `${ideaDate}T00:00`;
  if (target && target > earliest) earliest = target;
  for (let day = 0; day <= 7; day += 1) {
    for (const hour of ["12", "19"]) {
      const slot = `${addDays(today, day)}T${hour}:00`;
      if (slot >= earliest) return slot;
    }
  }
  return undefined;
}

function run(program, args, { stdin = "", timeout, env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"], ...(env ? { env } : {}) });
    const out = [];
    const err = [];
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on("data", (bytes) => out.push(bytes));
    child.stderr.on("data", (bytes) => err.push(bytes));
    child.stdin.on("error", () => undefined);
    child.once("close", (code) => { clearTimeout(timer); resolve({ code, stdout: Buffer.concat(out).toString("utf8"), stderr: Buffer.concat(err).toString("utf8") }); });
    child.stdin.end(stdin);
  });
}

async function main() {
  const backend = await readFile(new URL("vera-production-backend.mjs", import.meta.url), "utf8");
  const call = async (request) => {
    const result = await run("docker", ["exec", "-i", container, "node", "--input-type=module"], { stdin: `const request = ${JSON.stringify(request)};\n${backend}`, timeout: 120000 });
    if (result.code !== 0) throw new Error(result.stderr.trim().split("\n").slice(-3).join(" ") || `código ${result.code}`);
    return JSON.parse(result.stdout.trim().split("\n").at(-1));
  };
  const log = (entry) => console.log(JSON.stringify({ time: new Date().toISOString(), ...entry }));
  const now = localStamp(new Date());
  if (inPilotWindow(now)) return;
  const claim = await call({ action: "claim", workspaces: PILOT_WORKSPACES });
  if (claim.stale?.length) log({ interrompidos: claim.stale });
  if (claim.refused) log({ pedido: claim.refused.id, recusado: claim.refused.reason });
  const request = claim.request;
  if (!request) return;
  const slot = planSlot({ now, target: request.targetLocal, ideaDate: request.ideaDate });
  if (!slot) {
    await call({ action: "fail", id: request.id, reason: "não há horário editorial livre nos próximos 7 dias para esta peça" });
    log({ pedido: request.id, falhou: "sem horário" });
    return;
  }
  await call({ action: "planned", id: request.id, slot });
  log({ pedido: request.id, empresa: request.workspaceId, ideia: request.ideaCode || request.ideaId, formato: request.format, horario: slot });
  const env = { ...process.env, VORIX_EDITORIAL_IDEA: request.ideaId, VORIX_EDITORIAL_FORMAT: request.format, ...(slot.slice(0, 10) !== now.slice(0, 10) ? { VORIX_SLOT_DATE: slot.slice(0, 10) } : {}) };
  const started = Date.now();
  const result = await run(process.execPath, [new URL("codex-social-schedule.mjs", import.meta.url).pathname, slot.slice(11, 13), "schedule", request.workspaceId], { env, timeout: 50 * 60_000 });
  const finished = await call({ action: "finish", id: request.id, exitCode: result.code, output: `${result.stdout.slice(-4000)}\n${result.stderr.slice(-8000)}` });
  log({ pedido: request.id, resultado: finished.status, ...(finished.publications ? { publicacoes: finished.publications } : {}), ...(finished.reason ? { motivo: finished.reason } : {}), minutos: Math.round((Date.now() - started) / 6000) / 10 });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error) => {
    console.error(JSON.stringify({ time: new Date().toISOString(), error: `vera-production: ${String(error?.message ?? error)}`.slice(0, 500) }));
    process.exitCode = 1;
  });
}
