#!/bin/sh
# DEPLOY DO MOTOR DE VÍDEO (11/12/2026). O deploy-production troca API/web/piloto, mas NÃO a imagem do worker de vídeo
# (zuno-video-worker:latest, usada pelo serviço video-worker e pelos contêineres isolados do piloto), nem o lib/ compilado
# do piloto, nem o kit de composição — eles eram mantidos à mão. Este script faz os três a partir do MESMO commit:
#  1. trava: recusa se houver vídeo em andamento (trava do vídeo, contêiner isolado, unidade do piloto rodando);
#  2. build da imagem CANDIDATA a partir do tarball do commit (nunca do /opt/zuno, que pode estar em outro commit);
#  3. voz: camada fina sobre vorix-voz:voxcpm2 com o speak.py do commit (nenhuma locução é gerada);
#  4. PROVA REAL na candidata (video-engine-smoke.mjs): respace com áudio real + ajuste de layout renderizado no Chromium;
#  5. backup do lib/ e do kit do piloto + etiquetas de rollback das imagens (1 de cada é mantida);
#  6. troca: lib/ (módulos compilados da candidata), kit (só os arquivos versionados que mudaram), imagens, serviço;
#  7. conferência depois da troca; falhou = rollback automático.
# Uso (root, no servidor):
#   sh deploy-video-engine.sh <tarball-do-commit.tgz> <sha> [deploy|check]
#   sh deploy-video-engine.sh <backup.tgz> <stamp> rollback
set -eu
umask 022
ARG="${1:?tarball}"; SHA="${2:?sha}"; MODE="${3:-deploy}"
ROOT=/opt/zuno
PILOT=/opt/vorix-editorial
COMPOSE="docker compose --env-file .env.zuno -f docker-compose.zuno.yml"
WORKER=zuno-video-worker
VOZ=vorix-voz
VOICE_REF=/opt/vorix-voz/referencias/preco-baixo-club.wav
STAMP="$(date -u +%Y%m%d%H%M%S)"
SRC="/var/tmp/vorix-video-src-$SHA-$STAMP"
LOG="/var/log/vorix-video-deploy-$SHA-$STAMP-$MODE.log"
# Arquivos do kit gerenciados por este deploy (o resto do kit fica como está; nada novo entra sem ser pedido).
KIT_FILES="src/index.tsx src/lib/vorix/fit.ts check.mjs capture.mjs"
exec >>"$LOG" 2>&1
echo "VIDEO-ENGINE $MODE sha=$SHA stamp=$STAMP $(date -u +%FT%TZ)"
fail() { echo "VIDEO_ENGINE_FAILED: $1"; rm -rf -- "$SRC"; echo VIDEO_ENGINE_DEPLOY_FAILED; exit 1; }

restore() { # $1 = backup.tgz  $2 = stamp das etiquetas de rollback
  B="$1"; S="$2"
  tar -xzf "$B" -C "$PILOT" || return 1
  docker image inspect "$WORKER:rollback-$S" >/dev/null 2>&1 && docker tag "$WORKER:rollback-$S" "$WORKER:latest"
  docker image inspect "$VOZ:voxcpm2-rollback-$S" >/dev/null 2>&1 && docker tag "$VOZ:voxcpm2-rollback-$S" "$VOZ:voxcpm2"
  (cd "$ROOT" && $COMPOSE --profile video up -d --no-deps --no-build video-worker) || return 1
}

if [ "$MODE" = rollback ]; then
  restore "$ARG" "$SHA" || { echo VIDEO_ENGINE_ROLLBACK_FAILED; exit 1; }
  echo VIDEO_ENGINE_ROLLBACK_DONE; exit 0
fi

# 1) trava: nunca durante um vídeo
[ -f "$ARG" ] || fail "tarball ausente"
exec 9>/run/vorix-editorial-video.lock
flock -n 9 || fail "vídeo do piloto em andamento (trava ocupada)"
docker ps --format '{{.Names}}' | grep -q '^vorix-sbx-' && fail "contêiner isolado de vídeo rodando"
for u in $(systemctl list-units --type=service --state=active --no-legend 'codex-social*' 2>/dev/null | awk '{print $1}'); do fail "unidade do piloto rodando: $u"; done

# 2) candidata a partir do commit
mkdir -p "$SRC"
tar -xzf "$ARG" -C "$SRC"
[ -f "$SRC/docker/video-worker.Dockerfile" ] || fail "tarball sem docker/video-worker.Dockerfile"
docker build -q -f "$SRC/docker/video-worker.Dockerfile" -t "$WORKER:candidate-$SHA" "$SRC" || fail "build da imagem do worker"
mkdir -p "$SRC/voz"; cp "$SRC/scripts/voice/voxcpm/speak.py" "$SRC/voz/speak.py"
printf 'FROM %s:voxcpm2\nCOPY speak.py /speak.py\n' "$VOZ" > "$SRC/voz/Dockerfile"
docker build -q -t "$VOZ:candidate-$SHA" "$SRC/voz" || fail "build da camada de voz"
docker run --rm --network none --entrypoint python "$VOZ:candidate-$SHA" -c "import ast;ast.parse(open('/speak.py').read());print('speak.py ok')" || fail "speak.py inválido"

# 3) módulos compilados da candidata (os mesmos que o worker usa)
CID="$(docker create "$WORKER:candidate-$SHA")"
docker cp "$CID:/app/dist/application/video-editing/programmatic" "$SRC/newlib"; docker rm -f "$CID" >/dev/null
[ -f "$SRC/newlib/layout-fit.js" ] || fail "lib compilada sem layout-fit.js"

# 4) prova real (sem IA, sem rede, sem locução nova)
SMOKE="$(node "$SRC/scripts/deploy/video-engine-smoke.mjs" --image "$WORKER:candidate-$SHA" --kit "$SRC/assets/video-kit" --fonts "$PILOT/video-kit/public/fonts" --lib "$SRC/newlib" --voice "$VOICE_REF" --work "/var/tmp/vorix-video-prova-$STAMP" || true)"
echo "PROVA $SMOKE"
echo "$SMOKE" | grep -q '"ok":true' || { docker rmi "$WORKER:candidate-$SHA" "$VOZ:candidate-$SHA" >/dev/null 2>&1 || true; fail "prova real reprovou: nada foi trocado"; }
if [ "$MODE" = check ]; then docker rmi "$WORKER:candidate-$SHA" "$VOZ:candidate-$SHA" >/dev/null 2>&1 || true; rm -rf -- "$SRC"; echo VIDEO_ENGINE_CHECK_DONE; exit 0; fi

# 5) trava do piloto (12/12/2026): a imagem do worker e o lib/ só trocam sem produção de imagem/Vera em andamento; os pedidos
#    que chegarem ficam pendentes e retomam quando a trava sair (o kernel solta a trava mesmo se este processo cair).
exec 7>/run/vorix-editorial.lock
flock -w 900 7 || { docker rmi "$WORKER:candidate-$SHA" "$VOZ:candidate-$SHA" >/dev/null 2>&1 || true; fail "trava do piloto ocupada há 15 min (produção em andamento): nada foi trocado"; }
echo "EDITORIAL_LOCK_OK"
release_editorial_lock() {
  exec 7>&-
  if flock -n /run/vorix-editorial.lock true; then echo "LOCK_LIVRE"
  else echo "LOCK_AINDA_OCUPADA: $(lslocks -n -o PID,COMMAND,PATH 2>/dev/null | grep vorix-editorial.lock | tr '\n' ' ')"; fi
}
trap release_editorial_lock EXIT

# 5b) backup (lib + arquivos do kit gerenciados) e etiquetas de rollback
BACKUP="/var/backups/vorix-video-pre-$SHA-$STAMP.tgz"
KIT_BK=""; for f in $KIT_FILES; do [ -f "$PILOT/video-kit/$f" ] && KIT_BK="$KIT_BK video-kit/$f"; done
tar -czf "$BACKUP" -C "$PILOT" lib $KIT_BK || fail "backup"
docker tag "$WORKER:latest" "$WORKER:rollback-$STAMP"
docker tag "$VOZ:voxcpm2" "$VOZ:voxcpm2-rollback-$STAMP"

# 6) troca
rollback() { echo "ROLLBACK: $1"; restore "$BACKUP" "$STAMP" && echo VIDEO_ENGINE_ROLLED_BACK; rm -rf -- "$SRC"; echo VIDEO_ENGINE_DEPLOY_FAILED; exit 1; }
for f in "$SRC"/newlib/*.js; do cp "$f" "$PILOT/lib/$(basename "$f")" || rollback "cópia do lib"; done
for f in $KIT_FILES; do mkdir -p "$(dirname "$PILOT/video-kit/$f")"; cp "$SRC/assets/video-kit/$f" "$PILOT/video-kit/$f" || rollback "cópia do kit"; done
docker tag "$WORKER:candidate-$SHA" "$WORKER:latest"
docker tag "$VOZ:candidate-$SHA" "$VOZ:voxcpm2"
(cd "$ROOT" && $COMPOSE --profile video up -d --no-deps --no-build video-worker) || rollback "serviço video-worker não subiu"

# 7) conferência
sleep 8
[ "$(docker inspect -f '{{.State.Running}}' zuno-video-worker-1 2>/dev/null || echo false)" = true ] || rollback "video-worker não está rodando"
docker exec zuno-video-worker-1 node -e "import('/app/dist/application/video-editing/programmatic/layout-fit.js').then((m)=>{if(typeof m.planLayoutFit!=='function')process.exit(1);console.log('worker ok')})" || rollback "worker sem o módulo novo"
(cd "$PILOT" && node --input-type=module -e "const h=await import('./programmatic-video-host.mjs'); if (typeof h.programmaticDraft!=='function') process.exit(1); console.log('piloto ok')") || rollback "piloto não carrega o lib novo"
for f in $KIT_FILES; do cmp -s "$SRC/assets/video-kit/$f" "$PILOT/video-kit/$f" || rollback "kit diferente do commit: $f"; done

# limpeza: 1 rollback de cada (o desta troca), nada de candidata pendurada, só o backup desta troca
for t in $(docker images "$WORKER" --format '{{.Tag}}' | grep '^rollback-' | grep -v "^rollback-$STAMP$"); do docker rmi "$WORKER:$t" >/dev/null 2>&1 || true; done
for t in $(docker images "$VOZ" --format '{{.Tag}}' | grep '^voxcpm2-rollback-' | grep -v "^voxcpm2-rollback-$STAMP$"); do docker rmi "$VOZ:$t" >/dev/null 2>&1 || true; done
docker rmi "$WORKER:candidate-$SHA" "$VOZ:candidate-$SHA" >/dev/null 2>&1 || true
for b in /var/backups/vorix-video-pre-*.tgz; do [ "$b" = "$BACKUP" ] || rm -f -- "$b"; done
rm -rf -- "$SRC"
echo "$SHA $STAMP" > "$PILOT/.deploy/VIDEO_ENGINE" 2>/dev/null || true
echo "DEPLOYED $SHA (motor de vídeo) backup=$BACKUP rollback=$STAMP"
echo VIDEO_ENGINE_DEPLOY_DONE
