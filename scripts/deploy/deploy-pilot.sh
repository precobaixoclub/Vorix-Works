#!/bin/sh
# DEPLOY DO PILOTO EDITORIAL (/opt/vorix-editorial), versionado com a API: fase 1, item 4.2 da consolidação (10/12/2026).
# Antes, os scripts do piloto eram copiados à mão. Agora entram pelo mesmo commit da API, com estas garantias:
#  - versão: o SHA implantado fica em DEPLOYED_SHA e em .deploy/DEPLOYED. A integridade dos arquivos fica em
#    .deploy/MANIFEST.sha256 e é conferida no próximo deploy. Um arquivo alterado à mão no servidor (deriva) para o deploy;
#  - compatibilidade: os scripts que rodam DENTRO do contêiner da API (backend e renderizador) passam por
#    check-pilot-compat.mjs contra o dist/ da API que está no ar;
#  - trava: nunca durante uma produção. A trava do piloto (/run/vorix-editorial.lock) é tomada e o deploy é recusado se
#    alguma unidade do piloto estiver rodando ou se um timer do piloto (produção, conferências, capturas, vídeo) disparar
#    dentro da janela de segurança;
#  - dados e configuração intocados: só arquivos versionados que o piloto usa são copiados. Ficam fora: library/ (capturas do servidor),
#    tools/ (CLI), lib/, arquivos exclusivos do servidor, units e overrides do systemd (diferenças só são relatadas),
#    e todo o /var/lib/vorix-codex;
#  - ensaio antes da troca: cópia completa do piloto com os arquivos novos, node --check e a bateria de regressão
#    (regression-run.mjs, sem IA e sem gasto) contra essa cópia;
#  - backup e rollback: cópia do piloto atual em /var/backups/vorix-editorial-pre-<sha>-<stamp> (1 só é mantida). Se
#    qualquer etapa depois da troca falhar, os arquivos anteriores voltam e a integridade é conferida;
#  - smoke: depois da troca, conferência dos hashes instalados, node --check e compatibilidade, sem produção nem publicação.
#
# Uso (root, no servidor):
#   sh deploy-pilot.sh <pasta-dos-scripts-novos> <sha> [deploy|preflight|check]
#     deploy    (padrão): faz tudo e troca os arquivos;
#     preflight: só a janela e a deriva (o deploy da API chama antes do build);
#     check:     tudo até o ensaio, sem trocar nada.
#   sh deploy-pilot.sh <pasta-dos-scripts-novos> <sha> compat
#     Só a compatibilidade do piloto INSTALADO com a API no ar (usa o verificador da pasta indicada).
#   sh deploy-pilot.sh <pasta-do-backup> <sha> rollback
#     Restaura o piloto do backup indicado. É o que rollback-production.sh usa.
#   sh deploy-pilot.sh <pasta-dos-scripts-novos> <sha> janela
#     Só a janela de segurança (nenhum timer do piloto perto, nada rodando): o deploy da API com VORIX_PILOT_SKIP=1 usa.
# Trava herdada (12/12/2026): o deploy da API segura /run/vorix-editorial.lock do começo ao fim no descritor 8 e exporta
# VORIX_EDITORIAL_LOCK_FD=8; aqui a MESMA trava é reconhecida (reabrir o arquivo travaria contra o próprio deploy).
# Variáveis:
#   VORIX_PILOT_REGRESSION=rapida|completa|off  bateria antes da troca (padrão: rapida; off fica registrado no log);
#   VORIX_PILOT_WINDOW_MIN=<minutos>            janela de segurança antes de um timer do piloto (padrão: 45);
#   VORIX_DEPLOY_STAMP                          carimbo do deploy da API, para o backup e o rollback coordenados.
set -eu
umask 022
SRC="${1:?pasta dos scripts}"; SHA="${2:?sha}"; MODE="${3:-deploy}"
PILOT=/opt/vorix-editorial
LOCK=/run/vorix-editorial.lock
API=zuno-zuno-api-1
STAMP="${VORIX_DEPLOY_STAMP:-$(date -u +%Y%m%d%H%M%S)}"
WINDOW_MIN="${VORIX_PILOT_WINDOW_MIN:-45}"
REGRESSION="${VORIX_PILOT_REGRESSION:-rapida}"
BACKUP="/var/backups/vorix-editorial-pre-$SHA-$STAMP"
STAGE="/var/tmp/vorix-pilot-stage-$SHA-$STAMP"
REG_OUT="/var/tmp/vorix-regressao-deploy-$SHA-$STAMP"
DEPLOY_DIR="$PILOT/.deploy"
LOG="/var/log/vorix-pilot-deploy-$SHA-$STAMP-$MODE.log"
exec >>"$LOG" 2>&1
echo "PILOT $MODE sha=$SHA stamp=$STAMP src=$SRC $(date -u +%FT%TZ)"

fail() { echo "PILOT_FAILED: $1"; echo "PILOT_DEPLOY_FAILED"; exit 1; }

# Pontos de entrada do piloto: units do systemd, scripts levados ao contêiner da API, bateria e verificador.
# vera-production.mjs (12/12/2026): consumidor da fila de produção pedida pela Vera (timer vera-production.timer).
ENTRIES="codex-social-schedule.mjs codex-social-backend.mjs codex-social-redo.mjs codex-social-render.mjs codex-social-video.mjs refresh-site-captures.mjs regression-run.mjs check-pilot-compat.mjs regression/casos.json regression/perfil-peca-completa-v1.json credentials-check.mjs vera-production.mjs"

# Arquivos versionados que o deploy instala (caminhos relativos à pasta de scripts): os que os pontos de entrada usam
# (fechamento das referências "./x.mjs"/"x.json" entre os próprios arquivos) e os que já existem no piloto. Ferramentas de
# desenvolvimento e de prova do repositório que o piloto não usa nunca chegam ao servidor ("servidor só com produção").
deployable() {
  (cd "$1" && find . -type f \
    ! -path './library/*' ! -path './tools/*' ! -path './lib/*' ! -path '*/node_modules/*' ! -path './.deploy/*' \
    ! -name '*.service' ! -name '*.timer' ! -name 'DEPLOYED_SHA' | sed 's#^\./##' | LC_ALL=C sort) |
  node -e '
    const fs = require("fs"), path = require("path");
    const [src, pilot, ...entries] = process.argv.slice(1);
    const files = fs.readFileSync(0, "utf8").split("\n").filter(Boolean);
    const known = new Set(files), used = new Set(), queue = [...entries];
    while (queue.length) {
      const file = queue.pop();
      if (used.has(file) || !known.has(file)) continue;
      used.add(file);
      if (!/\.(mjs|cjs|js|sh)$/.test(file)) continue;
      const text = fs.readFileSync(path.join(src, file), "utf8");
      for (const m of text.matchAll(/["\x27`]((?:\.{1,2}\/)?[A-Za-z0-9_\/.-]+\.(?:mjs|cjs|js|json|sh))["\x27`]/g)) {
        const ref = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1]));
        if (known.has(ref)) queue.push(ref);
      }
    }
    for (const file of files) if (used.has(file) || fs.existsSync(path.join(pilot, file))) console.log(file);
  ' "$1" "$PILOT" $ENTRIES
}

# Motivo para NÃO mexer agora (vazio = livre).
busy_reason() {
  # A refação (a cada 2 min) usa a mesma trava em modo não bloqueante: coberta pela trava, não pela janela.
  for unit in codex-social.service codex-social-video.service vorix-site-captures.service; do
    if systemctl is-active --quiet "$unit"; then echo "$unit em execução"; return; fi
  done
  transient=$(systemctl list-units --state=active --no-legend --plain 'vorix-retomada*' 'vorix-regressao*' 'vorix-prova*' 2>/dev/null | awk '{print $1}' | head -3 | tr '\n' ' ')
  if [ -n "$transient" ]; then echo "execução avulsa do motor ativa: $transient"; return; fi
  now=$(date +%s)
  for timer in codex-social.timer vorix-site-captures.timer codex-social-video.timer; do
    systemctl is-active --quiet "$timer" || continue
    next=$(systemctl show "$timer" -p NextElapseUSecRealtime --value 2>/dev/null || true)
    case "$next" in ""|n/a|0) continue ;; esac
    at=$(date -d "$next" +%s 2>/dev/null) || continue
    if [ $((at - now)) -lt $((WINDOW_MIN * 60)) ]; then echo "$timer dispara em $(((at - now) / 60)) min ($next)"; return; fi
  done
  return 0
}

# Trava do piloto: a herdada do deploy da API (descritor 8 aberto) ou uma nova no descritor 9. $1 = espera em segundos.
take_lock() {
  if [ "${VORIX_EDITORIAL_LOCK_FD:-}" = 8 ] && { true >&8; } 2>/dev/null; then
    flock -n 8 || return 1
    echo "LOCK_HERDADA (trava do deploy da API)"
    return 0
  fi
  exec 9>"$LOCK"
  flock -w "$1" 9
}

# Arquivos do piloto alterados fora do deploy (deriva) desde o último deploy gerenciado.
drift() {
  [ -f "$DEPLOY_DIR/MANIFEST.sha256" ] || return 0
  (cd "$PILOT" && sha256sum -c --quiet "$DEPLOY_DIR/MANIFEST.sha256" 2>/dev/null | sed -n 's/: FAILED.*$//p')
}

# Compatibilidade dos scripts que rodam no contêiner da API contra o dist/ que está no ar.
compat() {
  dir="$1"; tool="$2"; tmp="/tmp/vorix-pilot-compat-$STAMP"
  files=$(cd "$dir" && grep -l -E 'from "\./dist/|await dist\("' ./*.mjs 2>/dev/null | sed 's#^\./##' | tr '\n' ' ')
  [ -n "$files" ] || { echo "COMPAT sem scripts com import do dist"; return 0; }
  docker exec "$API" mkdir -p "$tmp" || return 1
  docker cp "$tool" "$API:$tmp/check-pilot-compat.mjs" >/dev/null || return 1
  targets=""
  for f in $files; do docker cp "$dir/$f" "$API:$tmp/$f" >/dev/null || return 1; targets="$targets $tmp/$f"; done
  if docker exec -w /app "$API" node "$tmp/check-pilot-compat.mjs" $targets; then rc=0; else rc=1; fi
  docker exec "$API" rm -rf "$tmp" || true
  return $rc
}

# Restaura o piloto a partir de um backup (arquivos do backup de volta; arquivos novos deste deploy removidos).
restore_from() {
  from="$1"
  [ -d "$from" ] || { echo "RESTORE_SEM_BACKUP $from"; return 1; }
  if [ -f "$DEPLOY_DIR/MANIFEST.sha256" ]; then
    sed 's/^[0-9a-f]*  //' "$DEPLOY_DIR/MANIFEST.sha256" | while IFS= read -r f; do
      [ -e "$from/$f" ] || { rm -f -- "$PILOT/$f"; echo "RESTORE_REMOVIDO $f"; }
    done
  fi
  (cd "$from" && tar -cf - .) | (cd "$PILOT" && tar -xpf -)
  # .deploy/ e DEPLOYED_SHA voltam exatamente ao estado do backup (ausentes no backup = ausentes agora).
  [ -d "$from/.deploy" ] || rm -rf -- "$DEPLOY_DIR"
  [ -e "$from/DEPLOYED_SHA" ] || rm -f -- "$PILOT/DEPLOYED_SHA"
  # Conferência: todo arquivo do backup igual no piloto.
  bad=$(cd "$from" && find . -type f | while IFS= read -r f; do cmp -s "$from/$f" "$PILOT/$f" || echo "$f"; done | head -5)
  [ -z "$bad" ] || { echo "RESTORE_DIVERGENTE $bad"; return 1; }
  echo "RESTORED_FROM $from"
}

# ---------------------------------------------------------------- rollback (pedido pelo rollback-production.sh)
if [ "$MODE" = rollback ]; then
  take_lock 900 || fail "trava do piloto ocupada há 15 min — rollback do piloto não feito"
  why=$(busy_reason | grep -v 'dispara em' || true)
  [ -z "$why" ] || fail "rollback recusado: $why"
  restore_from "$SRC" || fail "rollback do piloto falhou — conferir $PILOT contra $SRC"
  echo "PILOT_ROLLBACK_DONE"
  exit 0
fi

# ---------------------------------------------------------------- compatibilidade do piloto INSTALADO com a API no ar
# (deploy da API com VORIX_PILOT_SKIP=1: o piloto fica, mas só se for compatível — senão a API volta).
if [ "$MODE" = compat ]; then
  compat "$PILOT" "$SRC/check-pilot-compat.mjs" || fail "COMPAT: o piloto instalado não é compatível com a API no ar"
  echo "PILOT_COMPAT_DONE"
  exit 0
fi

# ---------------------------------------------------------------- janela (deploy da API que não troca o piloto)
if [ "$MODE" = janela ]; then
  why=$(busy_reason)
  [ -z "$why" ] || fail "JANELA: $why — deploy recusado (nenhum arquivo foi tocado)"
  echo "PILOT_JANELA_OK"
  exit 0
fi

# ---------------------------------------------------------------- 1. preflight: origem, janela, deriva
[ -f "$SRC/codex-social-schedule.mjs" ] && [ -f "$SRC/codex-social-backend.mjs" ] || fail "origem sem os scripts do piloto: $SRC"
[ -d "$PILOT" ] || fail "$PILOT ausente"
why=$(busy_reason)
[ -z "$why" ] || fail "JANELA: $why — deploy do piloto recusado (nenhum arquivo foi tocado)"
DRIFT=$(drift)
[ -z "$DRIFT" ] || fail "DERIVA: arquivos do piloto alterados fora do deploy: $(echo "$DRIFT" | tr '\n' ' ')"
if [ ! -f "$DEPLOY_DIR/MANIFEST.sha256" ]; then
  echo "PRIMEIRO_DEPLOY_GERENCIADO: sem manifesto anterior; diferenças entre o piloto atual e o commit:"
  deployable "$SRC" | while IFS= read -r f; do
    if [ ! -e "$PILOT/$f" ]; then echo "  novo: $f"; elif ! cmp -s "$SRC/$f" "$PILOT/$f"; then echo "  muda: $f"; fi
  done
fi
for unit in "$SRC"/*.service "$SRC"/*.timer; do
  [ -e "$unit" ] || continue
  name=$(basename "$unit")
  if [ -e "/etc/systemd/system/$name" ] && ! cmp -s "$unit" "/etc/systemd/system/$name"; then echo "UNIT_DIFERENTE $name (não instalada pelo deploy: timers e overrides são preservados)"; fi
done
echo "PREFLIGHT_OK"
[ "$MODE" = preflight ] && { echo "PILOT_PREFLIGHT_DONE"; exit 0; }

# ---------------------------------------------------------------- 2. trava do piloto (até o fim)
take_lock 120 || fail "trava do piloto ocupada (produção em andamento)"
why=$(busy_reason)
[ -z "$why" ] || fail "JANELA: $why"
echo "LOCK_OK"

# ---------------------------------------------------------------- 3. ensaio: cópia completa + arquivos novos
cleanup() { rm -rf -- "$STAGE" "$STAGE.files"; }
trap cleanup EXIT
rm -rf -- "$STAGE"; mkdir -p "$STAGE"
(cd "$PILOT" && tar --exclude=./tools -cf - .) | (cd "$STAGE" && tar -xpf -)
ln -s "$PILOT/tools" "$STAGE/tools"
deployable "$SRC" > "$STAGE.files" || fail "lista de arquivos do deploy"
for f in codex-social-schedule.mjs codex-social-backend.mjs regression-run.mjs; do grep -qx "$f" "$STAGE.files" || fail "lista de arquivos sem $f"; done
COUNT=$(wc -l < "$STAGE.files")
while IFS= read -r f; do mkdir -p "$STAGE/$(dirname "$f")"; cp -p "$SRC/$f" "$STAGE/$f"; done < "$STAGE.files"
for f in $(grep '\.mjs$' "$STAGE.files"); do node --check "$STAGE/$f" || fail "node --check $f"; done
echo "STAGE_OK arquivos=$COUNT"
compat "$STAGE" "$SRC/check-pilot-compat.mjs" || fail "COMPAT: scripts novos incompatíveis com o dist da API no ar"
echo "COMPAT_OK"

# ---------------------------------------------------------------- 4. bateria de regressão (sem IA, sem gasto)
case "$REGRESSION" in
  off) echo "REGRESSAO_DESLIGADA (VORIX_PILOT_REGRESSION=off) — registrado" ;;
  rapida|completa)
    [ -f "$STAGE/regression-run.mjs" ] || fail "bateria ausente no commit"
    FLAG=""; [ "$REGRESSION" = rapida ] && FLAG="--rapida"
    if node "$STAGE/regression-run.mjs" --dir "$STAGE" --casos "$STAGE/regression/casos.json" --saida "$REG_OUT" $FLAG; then
      echo "REGRESSAO_OK ($REGRESSION)"
    else
      cp "$REG_OUT/resultado.json" "/var/log/vorix-pilot-regressao-$SHA-$STAMP.json" 2>/dev/null || true
      fail "REGRESSAO: bateria reprovada — ver /var/log/vorix-pilot-regressao-$SHA-$STAMP.json"
    fi
    cp "$REG_OUT/resultado.json" "/var/log/vorix-pilot-regressao-$SHA-$STAMP.json"
    rm -rf -- "$REG_OUT" ;;
  *) fail "VORIX_PILOT_REGRESSION inválida: $REGRESSION" ;;
esac
[ "$MODE" = check ] && { echo "PILOT_CHECK_DONE"; exit 0; }

# ---------------------------------------------------------------- 5. backup do piloto atual
mkdir -p "$BACKUP"
(cd "$PILOT" && tar --exclude=./tools -cf - .) | (cd "$BACKUP" && tar -xpf -)
PREV_SHA=$(cat "$PILOT/DEPLOYED_SHA" 2>/dev/null || echo "manual")
echo "BACKUP $BACKUP (versão anterior: $PREV_SHA)"

# ---------------------------------------------------------------- 6. troca (arquivo a arquivo, atômica por arquivo)
swap_failed() {
  echo "ROLLBACK_PILOTO: $1"
  restore_from "$BACKUP" || { echo "PILOT_RESTORE_FAILED — piloto pode estar misto; backup em $BACKUP"; echo "PILOT_DEPLOY_FAILED"; exit 3; }
  fail "$1 (piloto restaurado na versão $PREV_SHA)"
}
while IFS= read -r f; do
  mkdir -p "$PILOT/$(dirname "$f")"
  cp -p "$STAGE/$f" "$PILOT/$f.deploy-new" && mv -f "$PILOT/$f.deploy-new" "$PILOT/$f" || swap_failed "cópia de $f"
done < "$STAGE.files"
mkdir -p "$DEPLOY_DIR"
(cd "$PILOT" && xargs -d '\n' sha256sum < "$STAGE.files") > "$DEPLOY_DIR/MANIFEST.sha256" || swap_failed "manifesto"
API_IMAGE=$(docker inspect -f '{{.Image}}' "$API" 2>/dev/null | cut -c8-19)
API_SHA=$(ls -1t /opt/zuno/deploy_backups/release-*.tgz 2>/dev/null | head -1 | sed 's#.*/release-##; s#\.tgz$##')
printf 'sha=%s\nstamp=%s\nanterior=%s\napi_imagem=%s\napi_release=%s\nem=%s\nregressao=%s\n' "$SHA" "$STAMP" "$PREV_SHA" "$API_IMAGE" "${API_SHA:-?}" "$(date -u +%FT%TZ)" "$REGRESSION" > "$DEPLOY_DIR/DEPLOYED"
echo "$SHA" > "$PILOT/DEPLOYED_SHA"
echo "SWAP_OK"

# ---------------------------------------------------------------- 7. smoke (sem produção nem publicação)
(cd "$PILOT" && sha256sum -c --quiet "$DEPLOY_DIR/MANIFEST.sha256") || swap_failed "integridade dos arquivos instalados"
for f in $(grep '\.mjs$' "$STAGE.files"); do node --check "$PILOT/$f" || swap_failed "node --check $f instalado"; done
compat "$PILOT" "$PILOT/check-pilot-compat.mjs" || swap_failed "compatibilidade do piloto instalado"
echo "SMOKE_OK"

# ---------------------------------------------------------------- 8. limpeza: 1 backup do piloto (o deste deploy)
for old in /var/backups/vorix-editorial-*; do
  [ "$old" = "$BACKUP" ] && continue
  [ -d "$old" ] && rm -rf -- "$old" && echo "BACKUP_ANTIGO_REMOVIDO $old"
done
ls -1t /var/log/vorix-pilot-deploy-*.log 2>/dev/null | tail -n +11 | while IFS= read -r f; do rm -f -- "$f"; done
ls -1t /var/log/vorix-pilot-regressao-*.json 2>/dev/null | tail -n +6 | while IFS= read -r f; do rm -f -- "$f"; done
echo "PILOT_DEPLOYED $SHA"
echo "PILOT_DEPLOY_DONE"
