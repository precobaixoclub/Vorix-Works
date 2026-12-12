#!/bin/sh
# Deploy de produção do Vorix (host único, docker compose) — procedimento OFICIAL e automatizado.
#
# Uso (no host, como root):
#   sh scripts/deploy/deploy-production.sh <tarball-do-commit.tgz> <sha> [api|web|publishing|meetings|all|pilot]
#     api (padrão) = zuno-api + vorix-worker + marketplaces-worker; web = zuno-web;
#     pilot = só o piloto editorial (/opt/vorix-editorial), conferido contra a API no ar;
#     publishing = api + web, sem reiniciar gateway ou Meetings;
#     meetings = meetings-worker + meetings-recorder; all = todos (em sequência).
#     Com gravação ou conexão de conta em andamento, `meetings` aborta e `all` pula os dois.
#
# Etapas (qualquer falha antes do restart aborta sem tocar no que está no ar):
#  1. preflight: espaço em disco, .env presente, compose válido;
#  2. backup: código atual (tgz), .env.zuno e BANCO (pg_dump comprimido) em deploy_backups/;
#  3. imagens atuais re-etiquetadas `:rollback-<stamp>` (rollback instantâneo, sem rebuild);
#  4. troca do código pelo tarball do commit (o .env.zuno nunca é tocado; hash conferido);
#  5. build SEQUENCIAL, um serviço por vez — o build conjunto (web + api + worker) estoura a memória
#     do host (achado operacional);
#  6. migrations em processo temporário com a imagem nova; falhas impedem a troca dos serviços;
#  7. restart dos serviços com as imagens novas (`--no-build`);
#  8. health: containers healthy, /readyz, web 200, logs sem fatal/uncaught;
#  9. se o health falhar: ROLLBACK automático para as imagens `:rollback-<stamp>` e código anterior.
# 10. PILOTO EDITORIAL (10/12/2026, scripts/deploy/deploy-pilot.sh): todo alvo com a zuno-api também implanta o piloto
#     do MESMO commit — janela e deriva conferidas ANTES do build (fora da janela nada é tocado), troca depois da API
#     saudável, com compatibilidade, bateria de regressão, backup e smoke. Piloto reprovado = a API também volta (API e
#     piloto nunca ficam em versões incompatíveis). VORIX_PILOT_SKIP=1: a API segue sem trocar o piloto SÓ se o piloto
#     instalado for compatível com ela.
set -eu
umask 077
# O passo 4 substitui scripts/: o sh lê o arquivo aos poucos, então nunca executa a partir do repo.
case "$0" in
  /tmp/vorix-deploy-run-*) ;;
  *) RUN_COPY="/tmp/vorix-deploy-run-$$.sh"; cp "$0" "$RUN_COPY"; exec sh "$RUN_COPY" "$@" ;;
esac
TARBALL="$1"; SHA="$2"; TARGET="${3:-api}"
# O /tmp do servidor é RAM (tmpfs). Cada pacote tem ~380 MB e ficava lá para sempre, até a memória
# acabar e derrubar os outros serviços da máquina. O pacote de entrada e esta cópia do script só
# servem a este deploy (a cópia que fica é deploy_backups/release-$SHA.tgz, em disco): apaga ao sair,
# com sucesso, falha ou rollback.
cleanup_run_files() {
  case "$TARBALL" in /tmp/zuno-*.tgz|/var/tmp/zuno-*.tgz) rm -f "$TARBALL" ;; esac
  case "$0" in /tmp/vorix-deploy-run-*) rm -f "$0" ;; esac
  if [ -n "${PILOT_SRC:-}" ]; then rm -rf -- "$PILOT_SRC"; fi
  # Trava compartilhada (12/12/2026): solta e confere — um filho vivo com o fd 8 herdado a seguraria depois do deploy.
  if [ -n "${VORIX_EDITORIAL_LOCK_FD:-}" ]; then
    exec 8>&-
    if flock -n /run/vorix-editorial.lock true; then echo "LOCK_LIVRE"
    else echo "LOCK_AINDA_OCUPADA: $(lslocks -n -o PID,COMMAND,PATH 2>/dev/null | grep vorix-editorial.lock | tr '\n' ' ')"; fi
  fi
}
trap cleanup_run_files EXIT
ROOT=/opt/zuno
COMPOSE="docker compose --env-file .env.zuno -f docker-compose.zuno.yml"
STAMP="$(date +%Y%m%d%H%M%S)"
LOG="/var/log/vorix-deploy-$SHA-$STAMP.log"
# Servidor só com produção: 1 imagem de rollback por serviço (a do deploy anterior).
KEEP_ROLLBACK_IMAGES=1
exec > "$LOG" 2>&1
echo "DEPLOY $SHA target=$TARGET stamp=$STAMP"
cd "$ROOT"

case "$TARGET" in
  api) SERVICES="zuno-api vorix-worker marketplaces-worker" ;;
  web) SERVICES="zuno-web" ;;
  publishing) SERVICES="zuno-api vorix-worker marketplaces-worker zuno-web" ;;
  meetings) SERVICES="meetings-worker meetings-recorder" ;;
  all) SERVICES="zuno-api vorix-worker marketplaces-worker social-provider-gateway zuno-web meetings-worker meetings-recorder" ;;
  pilot) SERVICES="" ;;
  *) echo "alvo inválido: $TARGET"; echo DEPLOY_FAILED; exit 2 ;;
esac

# PILOTO: scripts do commit extraídos à parte (o /opt/zuno ainda é a versão no ar). Commit sem deploy-pilot.sh = piloto
# não gerenciado (comportamento anterior).
PILOT_SRC="/var/tmp/vorix-pilot-src-$SHA-$STAMP"
PILOT_TOOL="$PILOT_SRC/scripts/deploy/deploy-pilot.sh"
PILOT_MANAGED=0
cleanup_pilot_src() { rm -rf -- "$PILOT_SRC"; }
if [ "$TARGET" = pilot ] || echo "$SERVICES" | grep -q zuno-api; then
  mkdir -p "$PILOT_SRC"
  if tar -xzf "$TARBALL" -C "$PILOT_SRC" scripts/editorial scripts/deploy/deploy-pilot.sh 2>/dev/null && [ -f "$PILOT_TOOL" ]; then
    PILOT_MANAGED=1
  else
    echo "PILOT_NAO_GERENCIADO: commit sem scripts/deploy/deploy-pilot.sh"
    [ "$TARGET" = pilot ] && { cleanup_pilot_src; echo DEPLOY_FAILED; exit 1; }
  fi
fi
pilot_log() { for f in $(ls -1t /var/log/vorix-pilot-deploy-"$SHA"-"$STAMP"-*.log 2>/dev/null); do echo "--- $f"; cat "$f"; done; }
if [ "$PILOT_MANAGED" = 1 ] && [ "${VORIX_PILOT_SKIP:-0}" != 1 ]; then
  # Janela maior quando a API também é trocada: o build leva até ~20 min antes da troca do piloto.
  PILOT_WINDOW="${VORIX_PILOT_WINDOW_MIN:-45}"; [ "$TARGET" = pilot ] || PILOT_WINDOW="${VORIX_PILOT_WINDOW_MIN:-75}"
  if ! VORIX_PILOT_WINDOW_MIN="$PILOT_WINDOW" VORIX_DEPLOY_STAMP="$STAMP" sh "$PILOT_TOOL" "$PILOT_SRC/scripts/editorial" "$SHA" preflight; then
    pilot_log; cleanup_pilot_src; echo "PILOT_PREFLIGHT_FAILED: nada foi tocado"; echo DEPLOY_FAILED; exit 1
  fi
  pilot_log
fi
# TRAVA COMPARTILHADA DO DEPLOY (12/12/2026). Todo deploy que troca a API ou o piloto segura a trava do piloto
# (/run/vorix-editorial.lock — a mesma das units codex-social, refação, capturas e da fila de produção da Vera) do começo
# ao fim, inclusive no rollback. Enquanto isso o WhatsApp continua sendo recebido e gravado pela API, os pedidos de
# produção ficam PENDENTES no banco e nenhuma produção começa no meio da troca; ao terminar (sucesso, falha, rollback ou
# queda do processo — o kernel solta a trava), os timers retomam sozinhos, cada pedido reivindicado uma única vez.
# Uma produção em andamento não é interrompida: o deploy espera até VORIX_DEPLOY_LOCK_WAIT segundos (padrão 900) e,
# se ela não terminar, desiste sem tocar em nada. O deploy-pilot.sh herda a mesma trava (VORIX_EDITORIAL_LOCK_FD=8).
if [ "$TARGET" = pilot ] || echo "$SERVICES" | grep -q zuno-api; then
  if [ "$PILOT_MANAGED" = 1 ] && [ "${VORIX_PILOT_SKIP:-0}" = 1 ]; then
    # Sem o preflight do piloto: ao menos a janela (a trava seguraria a produção das 12h/19h durante o deploy).
    if ! VORIX_PILOT_WINDOW_MIN="${VORIX_PILOT_WINDOW_MIN:-45}" VORIX_DEPLOY_STAMP="$STAMP" sh "$PILOT_TOOL" "$PILOT_SRC/scripts/editorial" "$SHA" janela; then
      pilot_log; cleanup_pilot_src; echo "PILOT_JANELA_FAILED: nada foi tocado"; echo DEPLOY_FAILED; exit 1
    fi
  fi
  exec 8>/run/vorix-editorial.lock
  if ! flock -w "${VORIX_DEPLOY_LOCK_WAIT:-900}" 8; then
    cleanup_pilot_src; echo "EDITORIAL_LOCK_TIMEOUT: produção do piloto/Vera em andamento além da espera — nada foi tocado"; echo DEPLOY_FAILED; exit 1
  fi
  export VORIX_EDITORIAL_LOCK_FD=8
  echo "EDITORIAL_LOCK_OK (pedidos de produção ficam pendentes até o fim do deploy)"
fi
if [ "$TARGET" = pilot ]; then
  if VORIX_DEPLOY_STAMP="$STAMP" sh "$PILOT_TOOL" "$PILOT_SRC/scripts/editorial" "$SHA" deploy; then
    pilot_log; cleanup_pilot_src; echo "DEPLOYED $SHA (piloto)"; echo DEPLOY_DONE; exit 0
  fi
  pilot_log; cleanup_pilot_src; echo DEPLOY_FAILED; exit 1
fi
image_of() { case "$1" in zuno-api) echo zuno-zuno-api ;; vorix-worker) echo zuno-vorix-worker ;; marketplaces-worker) echo zuno-marketplaces-worker ;; zuno-web) echo zuno-zuno-web ;; social-provider-gateway) echo zuno-social-provider-gateway ;; meetings-worker) echo zuno-meetings-worker ;; meetings-recorder) echo zuno-meetings-recorder ;; esac; }

# Reiniciar o recorder no meio de uma gravação (ou de um login Google) derruba a sessão.
if echo "$SERVICES" | grep -q meetings-recorder; then
  BUSY=$(docker exec zuno-zuno-postgres-1 psql -U zuno -d zuno -Atc "select (select count(*) from meeting_recorder_runs where state in ('starting','waiting_admission','recording','processing')) + (select count(*) from recorder_provisioning_sessions where status in ('starting','live') and expires_at > now())" 2>/dev/null || echo 0)
  if [ "${BUSY:-0}" != "0" ]; then
    if [ "$TARGET" = "meetings" ]; then echo "MEETINGS_BUSY: $BUSY gravação(ões)/conexão(ões) em andamento"; echo DEPLOY_FAILED; exit 1; fi
    SERVICES=$(echo "$SERVICES" | sed "s/ meetings-worker meetings-recorder//")
    echo "MEETINGS_SKIPPED_BUSY: $BUSY gravação(ões)/conexão(ões) em andamento; Meetings fica na versão atual"
  fi
fi

# 1. preflight
[ -f "$TARBALL" ] || { echo "tarball ausente"; echo DEPLOY_FAILED; exit 1; }
[ -f .env.zuno ] || { echo ".env.zuno ausente"; echo DEPLOY_FAILED; exit 1; }
$COMPOSE config -q || { echo COMPOSE_INVALID; echo DEPLOY_FAILED; exit 1; }
FREE_MB=$(df -Pm / | awk 'NR==2{print $4}')
# The API/gateway/web build can consume more than 4 GiB before exporting its images. Reserve
# enough space for the builds AND a fully extracted source backup if rollback is needed.
MIN_FREE_MB=8192
[ "$FREE_MB" -ge "$MIN_FREE_MB" ] || { echo "PREFLIGHT_DISK: só ${FREE_MB}MB livres (mínimo ${MIN_FREE_MB})"; echo DEPLOY_FAILED; exit 1; }
tar -tzf "$TARBALL" docker-compose.zuno.yml Dockerfile >/dev/null || { echo "tarball sem compose/Dockerfile"; echo DEPLOY_FAILED; exit 1; }
echo "PREFLIGHT_OK free=${FREE_MB}MB"

# 2. backup
mkdir -p deploy_backups
ENV_BEFORE=$(md5sum .env.zuno | cut -c1-12)
cp .env.zuno "/root/.env.zuno.pre-$SHA-$STAMP"
tar -czf "deploy_backups/pre-$SHA-$STAMP.tgz" --exclude=./deploy_backups --exclude=./node_modules --exclude=./web/node_modules --exclude=./web/.next --exclude=./dist .
umask 077
DB_DUMP="deploy_backups/db-pre-$SHA-$STAMP.sql"
docker exec zuno-zuno-postgres-1 sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' > "$DB_DUMP" || { echo "BACKUP_DB_FAILED"; echo DEPLOY_FAILED; exit 1; }
[ -s "$DB_DUMP" ] || { echo "BACKUP_DB_EMPTY"; echo DEPLOY_FAILED; exit 1; }
gzip "$DB_DUMP"
gzip -t "$DB_DUMP.gz"
echo "BACKUP code=deploy_backups/pre-$SHA-$STAMP.tgz db=deploy_backups/db-pre-$SHA-$STAMP.sql.gz env=/root/.env.zuno.pre-$SHA-$STAMP"
if docker volume inspect zuno_social_gateway >/dev/null 2>&1; then
  docker run --rm --user 0:0 --network none -v zuno_social_gateway:/data:ro -v "$ROOT/deploy_backups:/backup" \
    --entrypoint tar zuno-social-provider-gateway:latest -czf "/backup/social-sessions-pre-$SHA-$STAMP.tgz" -C /data . \
    || { echo "BACKUP_SOCIAL_SESSIONS_FAILED"; echo DEPLOY_FAILED; exit 1; }
  chmod 600 "$ROOT/deploy_backups/social-sessions-pre-$SHA-$STAMP.tgz"
fi

# 3. imagens atuais → :rollback-<stamp>
for service in $SERVICES; do
  image=$(image_of "$service")
  docker image inspect "$image:latest" >/dev/null 2>&1 && docker tag "$image:latest" "$image:rollback-$STAMP" && echo "ROLLBACK_TAG $image:rollback-$STAMP"
done

rollback() {
  echo "ROLLBACK: $1"
  # On the first gateway rollout there is no previous gateway image to restore. Stop the new
  # service before restoring the old compose; retain the encrypted volume for investigation.
  if echo "$SERVICES" | grep -q social-provider-gateway && ! docker image inspect "zuno-social-provider-gateway:rollback-$STAMP" >/dev/null 2>&1; then
    $COMPOSE stop social-provider-gateway >/dev/null 2>&1 || true
  fi
  # Same for the first marketplaces worker rollout: nothing older to restore, so it is stopped.
  if echo "$SERVICES" | grep -q marketplaces-worker && ! docker image inspect "zuno-marketplaces-worker:rollback-$STAMP" >/dev/null 2>&1; then
    $COMPOSE stop marketplaces-worker >/dev/null 2>&1 || true
  fi
  if echo "$SERVICES" | grep -q meetings-worker && ! docker image inspect "zuno-meetings-worker:rollback-$STAMP" >/dev/null 2>&1; then
    $COMPOSE stop meetings-worker >/dev/null 2>&1 || true
  fi
  # Extract and validate the complete source backup before replacing ANY current source path.
  # A full disk used to leave the host tree half-restored and abort before restoring image tags.
  RESTORE_DIR="$ROOT/deploy_backups/restore-$STAMP"
  if mkdir -p "$RESTORE_DIR" && tar -xzf "deploy_backups/pre-$SHA-$STAMP.tgz" -C "$RESTORE_DIR"; then
    # Remove a newly introduced versioned config directory if the previous release had none.
    [ -e "$RESTORE_DIR/config" ] || rm -rf -- "$ROOT/config"
    for entry in assets config db docs examples scripts src tests web .dockerignore .editorconfig .env.example .env.zuno.example .gitignore CHANGELOG.md Dockerfile README.md docker-compose.zuno.yml package.json package-lock.json tsconfig.json scratch-creative-benchmark.mjs; do
      [ -e "$RESTORE_DIR/$entry" ] || continue
      rm -rf -- "$ROOT/$entry"
      mv -- "$RESTORE_DIR/$entry" "$ROOT/$entry"
    done
    rm -rf -- "$RESTORE_DIR"
  else
    # Release any space consumed by partial extraction before asking Docker to restore images.
    rm -rf -- "$RESTORE_DIR"
    echo "ROLLBACK_CODE_RESTORE_FAILED: current source preserved; restoring running images"
  fi
  for service in $SERVICES; do
    image=$(image_of "$service")
    docker image inspect "$image:rollback-$STAMP" >/dev/null 2>&1 && docker tag "$image:rollback-$STAMP" "$image:latest"
  done
  RESTORE_SERVICES="zuno-api vorix-worker zuno-web"
  if docker image inspect "zuno-marketplaces-worker:rollback-$STAMP" >/dev/null 2>&1; then RESTORE_SERVICES="$RESTORE_SERVICES marketplaces-worker"; fi
  if docker image inspect "zuno-social-provider-gateway:rollback-$STAMP" >/dev/null 2>&1; then RESTORE_SERVICES="$RESTORE_SERVICES social-provider-gateway"; fi
  for service in meetings-worker meetings-recorder; do
    echo "$SERVICES" | grep -q "$service" && docker image inspect "$(image_of "$service"):rollback-$STAMP" >/dev/null 2>&1 && RESTORE_SERVICES="$RESTORE_SERVICES $service"
  done
  case "$TARGET" in api) RESTORE_SERVICES="zuno-api vorix-worker$(docker image inspect zuno-marketplaces-worker:rollback-$STAMP >/dev/null 2>&1 && echo ' marketplaces-worker')" ;; web) RESTORE_SERVICES="zuno-web" ;; publishing) RESTORE_SERVICES="zuno-api vorix-worker marketplaces-worker zuno-web" ;; meetings) RESTORE_SERVICES=$(echo "$RESTORE_SERVICES" | grep -o "meetings-[a-z]*" | tr '\n' ' ') ;; esac
  [ -n "$(echo "$RESTORE_SERVICES" | tr -d " ")" ] || { echo "ROLLED_BACK (nada anterior a restaurar)"; echo DEPLOY_FAILED; exit 1; }
  $COMPOSE up -d --no-build $RESTORE_SERVICES
  cleanup_pilot_src
  echo "ROLLED_BACK (banco não é revertido: migrations são aditivas; dump em deploy_backups/db-pre-$SHA-$STAMP.sql.gz)"
  echo DEPLOY_FAILED
  exit 1
}

# 4. troca do código
rm -rf assets config db docs examples scripts src tests web .dockerignore .editorconfig .env.example .env.zuno.example .gitignore CHANGELOG.md Dockerfile README.md docker-compose.zuno.yml package.json package-lock.json tsconfig.json scratch-creative-benchmark.mjs
tar -xzf "$TARBALL" -C "$ROOT"
chown -R root:root "$ROOT"
ENV_AFTER=$(md5sum .env.zuno | cut -c1-12)
echo "ENV before=$ENV_BEFORE after=$ENV_AFTER"
[ "$ENV_BEFORE" = "$ENV_AFTER" ] || rollback "ENV_CHANGED: .env.zuno mudou durante a troca de código"


# 5. build sequencial (memória do host)
for service in $SERVICES; do
  echo "BUILD $service"
  $COMPOSE build "$service" || rollback "build de $service falhou"
done

# 6. Valida/aplica migrations com a imagem nova ANTES de trocar processos ativos.
# Saídas em arquivo preservam o exit code real: em /bin/sh, `cmd | tail` pode esconder falhas.
if echo "$SERVICES" | grep -q zuno-api; then
  MIGRATION_LOG="/var/log/vorix-migrations-$SHA-$STAMP.log"
  $COMPOSE run --rm --no-deps zuno-api node scripts/migrate.mjs status > "$MIGRATION_LOG" 2>&1 || rollback "consulta de migrations falhou"
  if grep -q "CHECKSUM DIVERGENTE" "$MIGRATION_LOG"; then rollback "divergência de checksum de migration"; fi
  echo "MIGRATIONS_BEFORE $(tail -1 "$MIGRATION_LOG")"
  $COMPOSE run --rm --no-deps zuno-api node scripts/migrate.mjs >> "$MIGRATION_LOG" 2>&1 || rollback "migration falhou; consultar $MIGRATION_LOG"
  $COMPOSE run --rm --no-deps zuno-api node scripts/migrate.mjs status >> "$MIGRATION_LOG" 2>&1 || rollback "verificação final de migrations falhou"
  echo "MIGRATIONS_AFTER $(tail -1 "$MIGRATION_LOG")"
fi

$COMPOSE up -d --no-build $SERVICES || rollback "restart falhou"

# 8 (parcial). espera healthy antes de migrar
wait_healthy() {
  for _ in $(seq 1 50); do
    ok=1
    for service in $SERVICES; do
      [ "$service" = "zuno-web" ] && continue
      # Sem healthcheck (meetings-worker): basta estar rodando.
      status=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "zuno-$service-1" 2>/dev/null || echo none)
      [ "$status" = "healthy" ] || [ "$status" = "running" ] || ok=0
    done
    [ "$ok" = 1 ] && return 0
    sleep 6
  done
  return 1
}
wait_healthy || rollback "containers não ficaram healthy"

# 8. health final
# O proxy pode responder vazio logo após recriar os containers: repete antes de concluir que falhou.
READY=""
for _ in $(seq 1 12); do
  BODY=$(curl -s -m 10 https://api.vorixworks.com/readyz || true)
  READY=$(printf '%s' "$BODY" | grep -o '"ready":[a-z]*' || true)
  [ "$READY" = '"ready":true' ] && break
  sleep 5
done
[ "$READY" = '"ready":true' ] || echo "READYZ_BODY $(printf '%s' "$BODY" | head -c 600)"
WEB="000"
for _ in $(seq 1 12); do
  WEB=$(curl -s -o /dev/null -w '%{http_code}' https://vorixworks.com/ || true)
  [ "$WEB" = "200" ] && break
  sleep 5
done
ERRORS=$(for service in $SERVICES; do docker logs --since 3m "zuno-$service-1" 2>&1; done | grep -icE 'fatal|uncaught|unhandled' || true)
echo "READYZ $READY WEB $WEB LOG_ERRORS $ERRORS"
[ "$READY" = '"ready":true' ] || rollback "readyz falhou"
[ "$WEB" = "200" ] || rollback "web não respondeu 200"
[ "$ERRORS" = "0" ] || rollback "erros fatais nos logs"

# 10. piloto editorial do mesmo commit (ver o cabeçalho). Falhou = a API volta (o piloto se restaura sozinho).
if [ "$PILOT_MANAGED" = 1 ]; then
  if [ "${VORIX_PILOT_SKIP:-0}" = 1 ]; then
    VORIX_DEPLOY_STAMP="$STAMP" sh "$PILOT_TOOL" "$PILOT_SRC/scripts/editorial" "$SHA" compat || { pilot_log; rollback "VORIX_PILOT_SKIP: o piloto instalado não é compatível com a API nova"; }
    pilot_log; echo "PILOT_SKIPPED (compatível com a API nova; piloto continua na versão anterior)"
  else
    VORIX_DEPLOY_STAMP="$STAMP" sh "$PILOT_TOOL" "$ROOT/scripts/editorial" "$SHA" deploy || { pilot_log; rollback "piloto não implantado — API volta para manter as duas versões compatíveis"; }
    pilot_log
  fi
fi
cleanup_pilot_src

# limpeza: mantém só as últimas N imagens de rollback por serviço
for service in $SERVICES; do
  image=$(image_of "$service")
  docker images --format '{{.Tag}}' "$image" | grep '^rollback-' | sort -r | tail -n +$((KEEP_ROLLBACK_IMAGES + 1)) | while read -r tag; do docker rmi "$image:$tag" >/dev/null 2>&1 || true; done
done
# Preserve the exact deployed source alongside the database/config recovery chain.
cp "$TARBALL" "deploy_backups/release-$SHA.tgz"
chmod 600 "deploy_backups/release-$SHA.tgz"
# Servidor só com produção: fica o conjunto de backup DESTE deploy (código, banco, sessões) e o pacote da release
# anterior; os demais saem (antes acumulava um conjunto por deploy — 80 arquivos/16 GB em 29/11). .env: só o último.
PREV_RELEASE=$(ls -1t deploy_backups/release-*.tgz 2>/dev/null | grep -v "release-$SHA.tgz" | head -1)
for f in deploy_backups/*; do case "$f" in *"$SHA"*|"$PREV_RELEASE") ;; *) rm -f -- "$f" ;; esac; done
ls -1t /root/.env.zuno.pre-* 2>/dev/null | tail -n +2 | while read -r f; do rm -f -- "$f"; done
echo "DEPLOYED $SHA"
echo DEPLOY_DONE
