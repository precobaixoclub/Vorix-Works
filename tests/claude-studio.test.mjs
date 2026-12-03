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
