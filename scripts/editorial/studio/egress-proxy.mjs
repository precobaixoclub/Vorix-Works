// Filtro de saída do ESTÚDIO do Claude (03/12/2026). O estúdio roda numa rede Docker interna, sem rota para fora;
// a única saída é este proxy, que só abre túnel HTTPS (CONNECT :443) para os domínios da API do Claude. Qualquer
// outro destino (internet, IPs internos, bancos, o próprio servidor) é recusado. Sem dependências.
import { createServer } from "node:http";
import { connect } from "node:net";

const ALLOWED = [/^api\.anthropic\.com$/, /^([a-z0-9-]+\.)*anthropic\.com$/, /^([a-z0-9-]+\.)*claude\.ai$/, /^([a-z0-9-]+\.)*claude\.com$/];
export const allowedTarget = (target) => {
  const m = /^([a-z0-9.-]+):(\d+)$/i.exec(String(target ?? ""));
  return Boolean(m && m[2] === "443" && ALLOWED.some((re) => re.test(m[1].toLowerCase())));
};

if (process.argv[1]?.endsWith("egress-proxy.mjs")) {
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
  server.listen(port, "0.0.0.0", () => console.log(JSON.stringify({ proxy: "estúdio", port })));
}
