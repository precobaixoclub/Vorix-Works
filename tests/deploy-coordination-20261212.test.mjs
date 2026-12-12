// COORDENAÇÃO DEPLOY × PILOTO × VERA (12/12/2026). Incidente: o deploy 7567fa68 foi revertido porque um pedido REAL da Vera
// (cliente no WhatsApp) gravou em editorial_ideas no meio da bateria de regressão, que comparava o banco inteiro.
// Correção: (1) a bateria abre o banco SOMENTE LEITURA e prova isso por sonda; escrita de terceiros vira "concorrente";
// (2) o deploy segura a trava do piloto do começo ao fim (herdada pelo deploy-pilot), e os pedidos ficam pendentes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { containerEnvArgs, READ_ONLY_DB } from "../scripts/editorial/regression-mode.mjs";
import { isolationVerdict } from "../scripts/editorial/regression-run.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("regressão: docker exec do backend só fica somente leitura em modo regressão", () => {
  assert.equal(READ_ONLY_DB, "PGOPTIONS=-c default_transaction_read_only=on");
  assert.deepEqual(containerEnvArgs({ VORIX_REGRESSION: "1" }), ["-e", READ_ONLY_DB]);
  assert.deepEqual(containerEnvArgs({}), [], "produção normal: sessão de escrita como antes");
  assert.deepEqual(containerEnvArgs({ VORIX_REGRESSION: "0" }), []);
});

test("regressão: TODA chamada do agendador ao contêiner da API passa pelo banco somente leitura", async () => {
  const schedule = await read("scripts/editorial/codex-social-schedule.mjs");
  const calls = [...schedule.matchAll(/processOutput\("docker", \[("exec"[^\]]*)\]/g)].map((m) => m[1]);
  assert.ok(calls.length >= 3, "as três pontes ao backend");
  for (const call of calls) assert.match(call, /^"exec", "-i", \.\.\.containerEnvArgs\(\)/, call);
});

test("isolamento: com o banco comprovadamente somente leitura, escrita de terceiros é concorrente e não reprova", () => {
  const touched = ["banco:ideias", "escrita:editorial_ideas"];
  const verdict = isolationVerdict(touched, { dbReadOnly: true });
  assert.equal(verdict.ok, true);
  assert.deepEqual(verdict.concorrente, touched);
  assert.equal(verdict.bancoSomenteLeitura, true);
  assert.equal(verdict.alterado, undefined);
});

test("isolamento: arquivo do piloto alterado continua reprovando; sem a prova do banco, tudo reprova como antes", () => {
  const withFile = isolationVerdict(["banco:ideias", "arquivo:/var/lib/vorix-codex/review-queue.json"], { dbReadOnly: true });
  assert.equal(withFile.ok, false);
  assert.deepEqual(withFile.alterado, ["arquivo:/var/lib/vorix-codex/review-queue.json"]);
  assert.deepEqual(withFile.concorrente, ["banco:ideias"]);
  const unproven = isolationVerdict(["banco:ideias"], { dbReadOnly: false });
  assert.equal(unproven.ok, false);
  assert.deepEqual(unproven.alterado, ["banco:ideias"]);
  assert.deepEqual(isolationVerdict([], { dbReadOnly: true }), { ok: true, bancoSomenteLeitura: true });
});

test("bateria: sonda do banco ANTES da primeira fotografia; sem prova, a bateria não roda", async () => {
  const runner = await read("scripts/editorial/regression-run.mjs");
  const probe = runner.indexOf("const dbReadOnly = await dbReadOnlyProbe(DIR);");
  const snapshot = runner.indexOf("const before = await productionSnapshot();");
  assert.ok(probe > 0 && snapshot > probe, "sonda antes da fotografia");
  assert.match(runner, /if \(!dbReadOnly\) throw new Error\("isolamento do banco não comprovado/);
  assert.match(runner, /"exec", "-i", "-e", READ_ONLY_DB, "zuno-zuno-api-1"/);
  assert.match(runner, /isolamento: isolationVerdict\(touched, \{ dbReadOnly \}\)/);
  const backend = await read("scripts/editorial/codex-social-backend.mjs");
  // A ação precisa ser alcançável SEM marca: só as "ai_*" vão para aiAction() antes da exigência do workspace (a 1ª versão,
  // "db_session", caía em "Workspace fora da automação editorial" e a sonda reprovou no servidor — corrigido 12/12).
  assert.match(backend, /if \(typeof mode === "string" && mode\.startsWith\("ai_"\)\) return aiAction\(\);/);
  assert.ok(backend.indexOf('mode.startsWith("ai_")) return aiAction()') < backend.indexOf('requireCondition(brandConfig, "Workspace fora da automação editorial")'));
  assert.match(runner, /action: "ai_db_session"/);
  assert.match(backend, /if \(mode === "ai_db_session"\) \{\n[^\n]*\n    const \{ rows: \[row\] \} = await db\.query\("show transaction_read_only"\);/);
});

test("deploy da API: trava do piloto do começo ao fim, com espera limitada, herdada pelo deploy do piloto", async () => {
  const deploy = await read("scripts/deploy/deploy-production.sh");
  const lock = deploy.indexOf("exec 8>/run/vorix-editorial.lock");
  assert.ok(lock > 0);
  // antes de qualquer troca: deploy só do piloto, backup, build e troca do código
  for (const marker of ['if [ "$TARGET" = pilot ]; then\n  if VORIX_DEPLOY_STAMP', "# 1. preflight", "# 4. troca do código"]) assert.ok(deploy.indexOf(marker) > lock, marker);
  assert.match(deploy, /flock -w "\$\{VORIX_DEPLOY_LOCK_WAIT:-900\}" 8/);
  assert.match(deploy, /EDITORIAL_LOCK_TIMEOUT: [^"]*nada foi tocado/);
  assert.match(deploy, /export VORIX_EDITORIAL_LOCK_FD=8/);
  // VORIX_PILOT_SKIP=1 (deploy só da API): a janela dos timers ainda é respeitada antes de segurar a trava
  assert.match(deploy, /"\$SHA" janela; then/);
  assert.ok(deploy.indexOf('"$SHA" janela; then') < lock);
});

test("deploy do piloto: reconhece a trava herdada (deploy e rollback) e oferece o modo janela", async () => {
  const pilot = await read("scripts/deploy/deploy-pilot.sh");
  assert.match(pilot, /take_lock\(\) \{\n  if \[ "\$\{VORIX_EDITORIAL_LOCK_FD:-\}" = 8 \] && \{ true >&8; \} 2>\/dev\/null; then\n    flock -n 8 \|\| return 1/);
  assert.match(pilot, /take_lock 900 \|\| fail "trava do piloto ocupada há 15 min/);
  assert.match(pilot, /take_lock 120 \|\| fail "trava do piloto ocupada \(produção em andamento\)"/);
  assert.equal((pilot.match(/exec 9>"\$LOCK"/g) ?? []).length, 1, "só dentro de take_lock");
  assert.match(pilot, /if \[ "\$MODE" = janela \]; then\n  why=\$\(busy_reason\)/);
});

test("deploy do motor de vídeo: imagem e lib só trocam com a trava do piloto (pedidos ficam pendentes)", async () => {
  const video = await read("scripts/deploy/deploy-video-engine.sh");
  const lock = video.indexOf("exec 7>/run/vorix-editorial.lock");
  assert.ok(lock > 0 && video.indexOf("# 6) troca") > lock && video.indexOf("# 5b) backup") > lock);
  assert.match(video, /flock -w 900 7 \|\| \{[^\n]*fail "trava do piloto ocupada há 15 min \(produção em andamento\): nada foi trocado"/);
});

test("ao sair (sucesso, falha ou rollback) a trava é solta e conferida: filho vivo com o fd herdado aparece no log", async () => {
  const deploy = await read("scripts/deploy/deploy-production.sh");
  const cleanup = deploy.slice(deploy.indexOf("cleanup_run_files() {"), deploy.indexOf("trap cleanup_run_files EXIT"));
  assert.match(cleanup, /exec 8>&-\n    if flock -n \/run\/vorix-editorial\.lock true; then echo "LOCK_LIVRE"/);
  assert.match(cleanup, /LOCK_AINDA_OCUPADA: \$\(lslocks/);
  const video = await read("scripts/deploy/deploy-video-engine.sh");
  assert.match(video, /release_editorial_lock\(\) \{\n  exec 7>&-/);
  assert.ok(video.indexOf("trap release_editorial_lock EXIT") > video.indexOf("exec 7>/run/vorix-editorial.lock"));
});

test("fila da Vera e refação esperam a trava sem perder pedido (units versionadas)", async () => {
  assert.match(await read("scripts/editorial/vera-production.service"), /flock --nonblock --conflict-exit-code 75 \/run\/vorix-editorial\.lock/);
  assert.match(await read("scripts/editorial/codex-social-redo.service"), /flock --nonblock \/run\/vorix-editorial\.lock/);
});
