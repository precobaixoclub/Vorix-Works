// Envia imagens da prova SÓ PARA AVALIAÇÃO ao aprovador da marca (mesma conexão e número dos pedidos de aprovação), sem
// criar publicação nem pedido de aprovação. Executado no contêiner da API com `const payload = { tenantId, workspaceId,
// items: [{ image (base64 jpeg), caption }] };` antes do código.
import { buildApiContainer } from "./dist/interfaces/api/di/container.js";
import { loadApiConfig } from "./dist/interfaces/api/config/api-config.js";
const c = buildApiContainer(loadApiConfig());
const svc = c.whatsappApprovals;
if (!svc) throw new Error("serviço de aprovação por WhatsApp indisponível");
const settings = await svc.deps.repository.getSettings(payload.tenantId);
const rule = await svc.deps.repository.getRule(payload.tenantId, payload.workspaceId);
if (!settings?.connectionId || !rule?.approverPhone) throw new Error("aprovador do WhatsApp não configurado para esta marca");
const { provider, session } = await svc.session(settings.connectionId);
let sent = 0;
for (const item of payload.items) {
  await svc.deliver(settings.connectionId, rule.approverPhone, (to) => provider.sendImage({ externalSessionId: session, to, mediaUrl: `data:image/jpeg;base64,${item.image}`, caption: item.caption }));
  sent += 1;
}
console.log(JSON.stringify({ ok: true, sent }));
process.exit(0);
