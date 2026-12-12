import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RETAINED_PREFIX, VIDEO_REDO_PAUSE_FILE, redoArgs, videoRedoPaused } from "../scripts/editorial/video-redo-pause.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("pausa de vídeo: arquivo ausente desliga; presente liga; active:false desliga; ilegível fica LIGADA", () => {
  assert.equal(VIDEO_REDO_PAUSE_FILE, "video-redo-pause.json");
  assert.equal(videoRedoPaused(undefined), false);
  assert.equal(videoRedoPaused(null), false);
  assert.equal(videoRedoPaused('{"active":true,"motivo":"investigação"}'), true);
  assert.equal(videoRedoPaused("{}"), true);
  assert.equal(videoRedoPaused('{"active":false}'), false);
  assert.equal(videoRedoPaused("não é json"), true);
});

test("argumentos do executor: marca opcional; --pedido exige marca e id válido", () => {
  assert.deepEqual(redoArgs([]), { workspace: undefined });
  assert.deepEqual(redoArgs(["workspace-x"]), { workspace: "workspace-x" });
  assert.deepEqual(redoArgs(["workspace-x", "--pedido=redo-mxkerq0e-yu3gs3"]), { workspace: "workspace-x", redoId: "redo-mxkerq0e-yu3gs3" });
  assert.ok(redoArgs(["--pedido=redo-mxkerq0e-yu3gs3"]).error);
  assert.ok(redoArgs(["workspace-x", "--pedido=; rm -rf /"]).error);
});

test("backend: retenção só de VÍDEO, só no caminho automático, motivo intacto, status pendente", () => {
  const backend = read("../scripts/editorial/codex-social-backend.mjs");
  const retain = backend.slice(backend.indexOf("const MANUAL_ONLY_VIDEO"), backend.indexOf("async function mirrorVideoRedoPause"));
  assert.match(retain, /set updated_at=now\(\), detail=/);
  assert.doesNotMatch(retain, /reason\s*=/, "o motivo da reprovação nunca é reescrito");
  assert.doesNotMatch(retain, /status\s*=\s*'(failed|done|running)'/, "o pedido continua pendente");
  assert.match(retain, /\? 'videoVersionId'/, "só publicações de vídeo");
  assert.match(retain, /\{programmatic,concept,experimental\}/, "vídeo experimental retido sempre");
  assert.match(retain, /\{programmatic,concept,redo\}' = 'manual'/, "vídeo da arquitetura unificada (refação só manual) retido sempre");
  assert.match(retain, /\$3::boolean or/, "pausa ligada retém qualquer vídeo");
  assert.match(retain, /"VIDEO_RETIDO: "/);
  assert.equal(RETAINED_PREFIX, "VIDEO_RETIDO: ");
  const claim = backend.slice(backend.indexOf("async function claimRedo("), backend.indexOf("async function claimRedoNow"));
  assert.match(claim, /onlyId \? \[\] : await retainVideoRedos\(videoPause\)/, "pedido pelo id (manual) não é retido");
  const now = backend.slice(backend.indexOf("async function claimRedoNow"), backend.indexOf("async function claimRedoNow") + 3000);
  assert.match(now, /\(\$3::text is not null or coalesce\(detail, ''\) not like 'VIDEO_RETIDO:%'\)/, "o automático nunca pega pedido retido, nem depois da pausa");
  assert.match(backend, /claimRedo\(manual, Array\.isArray\(request\.holdIds\)[^\n]*\{ videoPause: request\.videoPause === true \}\)/);
  // Reprovação pelo operador continua pegando o próprio pedido (manual).
  assert.match(backend, /request\.claim === true \? await claimRedo\(id\)/);
});

test("executor: lê o arquivo de pausa a cada execução e manda junto com o claim; manual roda uma vez", () => {
  const redo = read("../scripts/editorial/codex-social-redo.mjs");
  assert.match(redo, /import \{ VIDEO_REDO_PAUSE_FILE, redoArgs, videoRedoPaused \} from "\.\/video-redo-pause\.mjs"/);
  assert.match(redo, /videoRedoPaused\(await readFile\(join\(agentHome, VIDEO_REDO_PAUSE_FILE\), "utf8"\)\.catch\(\(\) => undefined\)\)/);
  assert.match(redo, /action: "claim_redo", holdIds: await heldRedos\(\), videoPause, \.\.\.\(manualRedo \? \{ redoId: manualRedo \} : \{\}\)/);
  assert.match(redo, /round < \(manualRedo \? 1 : 3\)/);
  // Imagem/carrossel: o mesmo caminho de antes (schedule) — a pausa não muda nada fora do vídeo.
  assert.match(redo, /video \? \[new URL\("codex-social-video\.mjs", basedir\)\.pathname, "redo", workspaceId\] : \[new URL\("codex-social-schedule\.mjs", basedir\)\.pathname, hour, mode, workspaceId\]/);
});
