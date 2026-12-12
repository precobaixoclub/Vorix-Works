/**
 * PAUSA DA REFAÇÃO AUTOMÁTICA DE VÍDEO (12/12/2026) — configuração simples e reversível, só no servidor.
 *
 *   Ligar:    /var/lib/vorix-codex/video-redo-pause.json  →  { "active": true, "motivo": "…" }
 *   Desligar: apagar o arquivo (ou gravar { "active": false }).
 *
 * Com a pausa ligada, o pedido de refação de um VÍDEO (reprovação com motivo no WhatsApp) fica RETIDO: continua pendente,
 * com o motivo intacto, e o timer de refação nunca o executa — nem depois que a pausa for desligada. Vídeo experimental
 * fica retido SEMPRE, com ou sem pausa. Imagem e carrossel não mudam.
 * Refação manual de um pedido (retido ou não):  node codex-social-redo.mjs <workspace> --pedido=<redo-id>
 */
export const VIDEO_REDO_PAUSE_FILE = "video-redo-pause.json";
export const RETAINED_PREFIX = "VIDEO_RETIDO: ";

/** Conteúdo do arquivo de pausa → pausa ligada? Ausente = desligada; ilegível = LIGADA (na dúvida, não refaz sozinho). */
export function videoRedoPaused(raw) {
  if (raw === undefined || raw === null) return false;
  try {
    const value = JSON.parse(String(raw));
    return !(value && typeof value === "object" && value.active === false);
  } catch {
    return true;
  }
}

/** Argumentos do executor de refação: [workspace] [--pedido=<redo-id>]. */
export function redoArgs(argv) {
  const list = Array.isArray(argv) ? argv.map(String) : [];
  const workspace = list.find((item) => !item.startsWith("--"));
  const flag = list.find((item) => item.startsWith("--pedido="));
  const redoId = flag ? flag.slice("--pedido=".length).trim() : undefined;
  if (flag && !(workspace && /^redo-[a-z0-9-]{4,60}$/.test(redoId))) return { workspace, error: "uso: node codex-social-redo.mjs <workspace> --pedido=<redo-id>" };
  return { workspace, ...(redoId ? { redoId } : {}) };
}
