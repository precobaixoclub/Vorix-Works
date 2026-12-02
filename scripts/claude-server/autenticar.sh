#!/bin/sh
# Autenticação do Claude no servidor (passo manual, uma vez por ano). Rode do seu computador:
#   ssh -t rumoaoaltar-netcup /opt/vorix-claude/autenticar.sh
# 1) Gera o token de 1 ano da SUA assinatura (abre um link: entre na sua conta Claude e cole o código aqui).
# 2) Pede o token (não aparece na tela) e grava em /etc/vorix-claude/oauth-token (só o root lê).
# 3) Testa uma chamada mínima. O token nunca vai para a linha de comando nem para o Codex.
set -e
BIN=/opt/vorix-claude/tools/node_modules/.bin/claude
echo "== 1/3 Gerando o token da sua assinatura (siga o link, autorize e cole o código quando pedir) =="
runuser -u vorix-claude -- env -i PATH=/usr/local/bin:/usr/bin:/bin HOME=/var/lib/vorix-claude CLAUDE_CONFIG_DIR=/var/lib/vorix-claude/.claude TERM="${TERM:-xterm}" "$BIN" setup-token
echo
printf "== 2/3 Cole aqui o token exibido acima (começa com sk-ant-) e tecle Enter: "
stty -echo 2>/dev/null || true; read -r T; stty echo 2>/dev/null || true; echo
case "$T" in sk-ant-*) ;; *) echo "Formato inesperado — nada foi gravado."; exit 1 ;; esac
umask 077; printf '%s' "$T" > /etc/vorix-claude/oauth-token; chmod 600 /etc/vorix-claude/oauth-token; chown root:root /etc/vorix-claude/oauth-token
echo "Token gravado em /etc/vorix-claude/oauth-token (root, 600)."
echo "== 3/3 Testando =="
printf '{"id":"teste-autenticacao","instrucao":"Responda apenas: conectado.","ferramentas":[],"maxTurns":1,"timeoutMs":120000}' > /tmp/vorix-claude-teste.json
node /opt/vorix-claude/claude-job.mjs /tmp/vorix-claude-teste.json && echo "OK: o Claude está conectado ao servidor." || echo "Falhou: veja o erro acima."
rm -f /tmp/vorix-claude-teste.json
