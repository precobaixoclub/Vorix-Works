import test from "node:test";
import assert from "node:assert/strict";

test("filtro do estúdio: só HTTPS para a API do Claude; internet, IPs internos e bancos recusados", async () => {
  const { allowedTarget } = await import("../scripts/editorial/studio/egress-proxy.mjs");
  for (const ok of ["api.anthropic.com:443", "statsig.anthropic.com:443", "claude.ai:443", "platform.claude.com:443"]) assert.equal(allowedTarget(ok), true, ok);
  for (const no of ["api.anthropic.com:80", "evil.com:443", "anthropic.com.evil.com:443", "172.17.0.1:5432", "127.0.0.1:443", "zuno-zuno-postgres-1:5432", "precobaixoclub.com.br:443", "", "api.anthropic.com"]) assert.equal(allowedTarget(no), false, no);
});

test("estúdio: contêiner sem privilégios, rede interna, raiz só leitura, credencial só por variável", async () => {
  const { studioDockerArgs, STUDIO } = await import("../scripts/editorial/programmatic-studio.mjs");
  const a = studioDockerArgs({ id: "x", kit: "/j/kit", out: "/j/out", home: "/j/home", image: "zuno-video-worker:latest", cpus: "4" });
  const s = a.join(" ");
  assert.ok(a.includes("--read-only") && s.includes("--cap-drop ALL") && s.includes("no-new-privileges") && s.includes(`--network ${STUDIO.network}`));
  assert.ok(s.includes(`HTTPS_PROXY=${STUDIO.proxy}`));
  assert.ok(a.includes("CLAUDE_CODE_OAUTH_TOKEN"), "token passado pelo ambiente, nunca no comando");
  assert.ok(!/sk-ant|oauth-token|\.env/.test(s), "nenhum segredo ou arquivo de credencial no comando");
  assert.ok(s.includes("/opt/vorix-claude/tools:/opt/claude-tools:ro"));
  assert.ok(!s.includes("/var/run/docker.sock") && !s.includes("/opt/zuno") && !s.includes("/etc/"), "sem docker, código do Vorix ou /etc");
  assert.match(s, /--disallowedTools WebSearch,WebFetch,Task,Agent/);
});

test("estúdio: instrução traz fatos, locução e problemas medidos e proíbe mexer nos tempos", async () => {
  const { studioPrompt } = await import("../scripts/editorial/programmatic-studio.mjs");
  const p = studioPrompt({ brief: { brand: { name: "CMKV" }, idea: { title: "t" }, facts: ["R$ 89,90 (fonte: x)"], seconds: 15 }, measured: ["texto cortado"], words: [{ word: "olá", start: 0, end: 0.4 }] });
  assert.match(p, /R\$ 89,90/); assert.match(p, /texto cortado/); assert.match(p, /olá 0\.00–0\.40/); assert.match(p, /NÃO altere/);
});

test("estúdio econômico como no terminal: teto 30 min/50 passos, prancha de até 12 quadros, 2–4 rodadas (04/12/2026)", async () => {
  const { studioDockerArgs, studioPrompt, STUDIO } = await import("../scripts/editorial/programmatic-studio.mjs");
  assert.equal(STUDIO.minutes, 30);
  assert.equal(STUDIO.maxTurns, 50);
  const a = studioDockerArgs({ id: "x", kit: "/k", out: "/o", home: "/h", image: "img" });
  assert.equal(a[a.indexOf("--max-turns") + 1], "50");
  const p = studioPrompt({ brief: { seconds: 20, brand: { name: "Marca" }, idea: {}, facts: [] }, seconds: 20 });
  assert.match(p, /até 12 por vez/);
  assert.match(p, /nunca passe de 4/);
  assert.match(p, /POUCAS edições/);
  assert.doesNotMatch(p, /pelo menos 3 rodadas/, "a rodada mínima obrigatória saiu");
});

test("consumo do estúdio entra no registro da versão, fora do orçamento das chamadas avulsas", async () => {
  const { studioCall } = await import("../dist/application/video-editing/programmatic/programmatic-production.js");
  const { usageSummary } = await import("../dist/application/video-editing/programmatic/programmatic-brief.js");
  assert.equal(studioCall("estudio", undefined, 5), undefined);
  const st = studioCall("estudio", { inputTokens: 900_000, cachedInputTokens: 850_000, outputTokens: 20_000, ms: 1_200_000, turns: 30 }, 1);
  assert.deepEqual(st, { stage: "estudio", ms: 1_200_000, inputTokens: 900_000, cachedInputTokens: 850_000, outputTokens: 20_000 });
  const u = usageSummary([{ stage: "direcao", ms: 1, inputTokens: 100_000, cachedInputTokens: 60_000, outputTokens: 30_000 }, st]);
  assert.equal(u.inputTokens, 1_000_000, "o total mostra tudo o que foi gasto");
  assert.equal(u.studio.sessions, 1);
  assert.equal(u.studio.outputTokens, 20_000);
  assert.equal(u.withinBudget, true, "o estúdio tem teto próprio: não estoura o orçamento das chamadas avulsas");
});

test("com o estúdio, a direção entrega a base enxuta (o polimento é feito uma vez, olhando o render)", async () => {
  const { directionPrompt, STUDIO_BASE } = await import("../dist/application/video-editing/programmatic/programmatic-brief.js");
  const b = { brand: { name: "M", tone: "t", palette: {} }, idea: { title: "x", message: "y", cta: "z" }, facts: [], materials: [], seconds: 20, narration: true };
  assert.ok(!directionPrompt(b).includes(STUDIO_BASE));
  assert.ok(directionPrompt({ ...b, studio: true }).includes(STUDIO_BASE));
});
