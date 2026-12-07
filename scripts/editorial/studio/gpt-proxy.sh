#!/bin/sh
# (Re)cria o FILTRO DE SAÍDA do estúdio do GPT a partir do arquivo IMPLANTADO (07/12/2026). Antes o contêiner montava o
# filtro de /var/tmp/arte-poc (pasta temporária da prova de conceito) e não voltava sozinho após reinício.
# Mesmas proteções do filtro do Claude (vorix-estudio-proxy): raiz só leitura, usuário 1000, sem capacidades,
# no-new-privileges, memória e processos limitados, reinício automático. A rede do estúdio (vorix-estudio-gpt) é INTERNA:
# a única saída dela é este filtro, que só abre túnel HTTPS (443) para domínios da OpenAI/ChatGPT.
#   sh gpt-proxy.sh            (idempotente; não mexe no filtro nem na rede do estúdio do Claude)
set -eu
FILE=/opt/vorix-editorial/studio/egress-openai.mjs
NET=vorix-estudio-gpt
NAME=vorix-estudio-gpt-proxy
IMAGE=zuno-video-worker:latest
[ -f "$FILE" ] || { echo "falta $FILE"; exit 1; }
if ! docker network inspect "$NET" >/dev/null 2>&1; then docker network create --internal "$NET" >/dev/null; fi
[ "$(docker network inspect "$NET" --format '{{.Internal}}')" = "true" ] || { echo "a rede $NET não é interna — recuse"; exit 1; }
docker rm -f "$NAME" >/dev/null 2>&1 || true
docker run -d --name "$NAME" --restart unless-stopped --read-only --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges \
  --memory 256m --pids-limit 256 --network bridge -v "$FILE:/proxy/egress-openai.mjs:ro" --entrypoint node "$IMAGE" /proxy/egress-openai.mjs >/dev/null
docker network connect "$NET" "$NAME"
echo "$NAME recriado a partir de $FILE"
