// Filtro de saída do estúdio do GPT (04/12/2026; implantado em /opt/vorix-editorial/studio desde 07/12/2026 — antes rodava
// de uma pasta temporária da prova, /var/tmp/arte-poc): mesmo desenho do filtro do estúdio do Claude
// (studio/egress-proxy.mjs), mas só abre túnel HTTPS para os domínios da OpenAI/ChatGPT. Roda num contêiner PRÓPRIO, numa
// rede Docker interna própria — o filtro e a rede do estúdio de vídeo ficam intocados.
import { createServer } from "node:http";
import { connect } from "node:net";

const ALLOWED = [/^([a-z0-9-]+\.)*openai\.com$/, /^([a-z0-9-]+\.)*chatgpt\.com$/, /^([a-z0-9-]+\.)*oaistatic\.com$/, /^([a-z0-9-]+\.)*oaiusercontent\.com$/];
export const allowedTarget = (target) => {
  const m = /^([a-z0-9.-]+):(\d+)$/i.exec(String(target ?? ""));
  return Boolean(m && m[2] === "443" && ALLOWED.some((re) => re.test(m[1].toLowerCase())));
};

if (process.argv[1]?.endsWith("egress-openai.mjs")) {
  const port = Number(process.env.PORT ?? 3128);
  const server = createServer((req, res) => { res.writeHead(403); res.end("somente CONNECT\n"); });
  server.on("connect", (req, socket, head) => {
    if (!allowedTarget(req.url)) { socket.end("HTTP/1.1 403 Forbidden\r\n\r\n"); console.log(JSON.stringify({ t: new Date().toISOString(), deny: req.url })); return; }
    const [host] = req.url.split(":");
    const upstream = connect(443, host, () => { socket.write("HTTP/1.1 200 Connection Established\r\n\r\n"); if (head?.length) upstream.write(head); upstream.pipe(socket); socket.pipe(upstream); });
    const close = () => { upstream.destroy(); socket.destroy(); };
    upstream.on("error", close); socket.on("error", close);
    upstream.setTimeout(15 * 60_000, close);
  });
  server.listen(port, "0.0.0.0", () => console.log(JSON.stringify({ proxy: "estúdio-gpt", port })));
}
