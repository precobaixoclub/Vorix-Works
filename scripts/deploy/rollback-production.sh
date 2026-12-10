#!/bin/sh
# Rollback manual de produção para um deploy anterior (sem rebuild): re-etiqueta as imagens
# `:rollback-<stamp>` como `:latest`, restaura o código do backup correspondente e reinicia.
# O banco NÃO é revertido (migrations são aditivas e compatíveis com a versão anterior); o dump
# `deploy_backups/db-pre-<sha>-<stamp>.sql.gz` existe para recuperação de desastre.
#
# Uso: sh scripts/deploy/rollback-production.sh <stamp> [api|web|all]
#   (o <stamp> e o backup aparecem no log do deploy: /var/log/vorix-deploy-<sha>-<stamp>.log)
# PILOTO (10/12/2026): se o deploy desse <stamp> também trocou o piloto editorial (backup
# /var/backups/vorix-editorial-pre-<sha>-<stamp>), o piloto volta junto — API e piloto nunca ficam incompatíveis.
set -eu
umask 077
STAMP="$1"; TARGET="${2:-api}"
ROOT=/opt/zuno
cd "$ROOT"
COMPOSE="docker compose --env-file .env.zuno -f docker-compose.zuno.yml"
case "$TARGET" in
  api) SERVICES="zuno-api vorix-worker" ;;
  web) SERVICES="zuno-web" ;;
  all) SERVICES="zuno-api vorix-worker zuno-web" ;;
  *) echo "alvo inválido"; exit 2 ;;
esac
image_of() { case "$1" in zuno-api) echo zuno-zuno-api ;; vorix-worker) echo zuno-vorix-worker ;; marketplaces-worker) echo zuno-marketplaces-worker ;; zuno-web) echo zuno-zuno-web ;; social-provider-gateway) echo zuno-social-provider-gateway ;; esac; }
if [ "$TARGET" != web ]; then
  if docker image inspect "zuno-marketplaces-worker:rollback-$STAMP" >/dev/null 2>&1; then
    SERVICES="$SERVICES marketplaces-worker"
  else
    $COMPOSE stop marketplaces-worker >/dev/null 2>&1 || true
  fi
fi
if [ "$TARGET" = all ]; then
  if docker image inspect "zuno-social-provider-gateway:rollback-$STAMP" >/dev/null 2>&1; then
    SERVICES="$SERVICES social-provider-gateway"
  else
    $COMPOSE stop social-provider-gateway >/dev/null 2>&1 || true
  fi
fi
BACKUP=$(ls deploy_backups/pre-*-"$STAMP".tgz 2>/dev/null | head -1)
# Piloto do mesmo deploy: o script de restauração é copiado ANTES do código voltar (a versão anterior pode não tê-lo).
PILOT_BACKUP=""
if [ "$TARGET" != web ]; then PILOT_BACKUP=$(ls -d /var/backups/vorix-editorial-pre-*-"$STAMP" 2>/dev/null | head -1); fi
PILOT_TOOL="/var/tmp/vorix-pilot-rollback-$STAMP.sh"
if [ -n "$PILOT_BACKUP" ]; then
  [ -f scripts/deploy/deploy-pilot.sh ] || { echo "backup do piloto existe, mas scripts/deploy/deploy-pilot.sh não"; exit 1; }
  cp scripts/deploy/deploy-pilot.sh "$PILOT_TOOL"
fi
[ -n "$BACKUP" ] || { echo "backup de código do stamp $STAMP não encontrado"; exit 1; }
for service in $SERVICES; do
  image=$(image_of "$service")
  docker image inspect "$image:rollback-$STAMP" >/dev/null 2>&1 || { echo "imagem $image:rollback-$STAMP ausente"; exit 1; }
done
ENV_BEFORE=$(md5sum .env.zuno | cut -c1-12)
RESTORE_DIR="$ROOT/deploy_backups/manual-restore-$STAMP"
mkdir -p "$RESTORE_DIR"
# Keep current source intact if the complete extraction fails (including disk exhaustion).
if ! tar -xzf "$BACKUP" -C "$RESTORE_DIR"; then
  rm -rf -- "$RESTORE_DIR"
  echo "ROLLBACK_EXTRACTION_FAILED: current source preserved"
  exit 1
fi
for entry in assets db docs examples scripts src tests web .dockerignore .editorconfig .env.example .env.zuno.example .gitignore CHANGELOG.md Dockerfile README.md docker-compose.zuno.yml package.json package-lock.json tsconfig.json scratch-creative-benchmark.mjs; do
  [ -e "$RESTORE_DIR/$entry" ] || continue
  rm -rf -- "$ROOT/$entry"
  mv -- "$RESTORE_DIR/$entry" "$ROOT/$entry"
done
rm -rf -- "$RESTORE_DIR"
[ "$(md5sum .env.zuno | cut -c1-12)" = "$ENV_BEFORE" ] || echo "AVISO: .env.zuno do backup difere do atual — conferir"
for service in $SERVICES; do
  image=$(image_of "$service")
  docker tag "$image:rollback-$STAMP" "$image:latest"
done
$COMPOSE up -d --no-build $SERVICES
for _ in $(seq 1 50); do
  sleep 6
  curl -s https://api.vorixworks.com/readyz | grep -q '"ready":true' && break
done
READY=$(curl -fsS --max-time 15 https://api.vorixworks.com/readyz | grep -o '"ready":[a-z]*')
echo "READYZ $READY"
[ "$READY" = '"ready":true' ] || { echo ROLLBACK_HEALTH_FAILED; exit 1; }
if [ -n "$PILOT_BACKUP" ]; then
  PILOT_SHA=$(echo "$PILOT_BACKUP" | sed 's#.*/vorix-editorial-pre-##; s#-'"$STAMP"'$##')
  if VORIX_DEPLOY_STAMP="$STAMP" sh "$PILOT_TOOL" "$PILOT_BACKUP" "$PILOT_SHA" rollback; then
    echo "PILOT_ROLLBACK_DONE ($PILOT_BACKUP)"
  else
    tail -5 /var/log/vorix-pilot-deploy-"$PILOT_SHA"-"$STAMP"-rollback.log 2>/dev/null
    rm -f "$PILOT_TOOL"; echo PILOT_ROLLBACK_FAILED; exit 1
  fi
  rm -f "$PILOT_TOOL"
fi
echo ROLLBACK_DONE
