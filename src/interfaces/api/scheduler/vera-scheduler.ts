import type { FastifyInstance } from "fastify";
import type { ApiContainer } from "../di/container.js";

/**
 * Vera: processa as conversas com mensagens pendentes (o worker só grava), confirma vínculos de telefone e avança as
 * tarefas encadeadas (produção → aprovação → agenda). Cada conversa tem lease no banco: com mais de uma instância da
 * API, a mesma conversa nunca é processada em paralelo.
 */
export function registerVeraScheduler(app: FastifyInstance, container: ApiContainer, intervalMs = 3_000): void {
  const service = container.vera;
  if (!service) return;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const result = await service.tick();
      if (result.linked || result.turns || result.tasks) app.log.info(result, "vera");
    } catch (error) {
      app.log.error({ err: error }, "vera scheduler failed");
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  app.addHook("onClose", async () => { clearInterval(timer); });
}
