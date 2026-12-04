#!/bin/sh
# Executor da prova ampliada (ISOLADA). Marca a marca, estratégia a estratégia; o que já terminou não roda de novo.
# Proteção da PRODUÇÃO: a cota do Codex é a mesma do piloto de imagens (11:15 e 18:15) — a prova não roda nas janelas
# do piloto (10:45–12:15 e 17:45–19:15, horário de Brasília) e, ao bater na cota, espera 30 min e tenta de novo.
cd /var/tmp/arte-poc
BRANDS="${BRANDS:-workspace-mwmu8kgf-uhe66l workspace-cee-prelaunch-mv47cmfh workspace-mwmumsxd-fmvh3h workspace-mscc9pi2-jkvwbo}"
ENGINES="${ENGINES:-BC C BG A avaliar}"
pilot_window() { h=$(TZ=America/Sao_Paulo date +%H%M); { [ "$h" -ge 1045 ] && [ "$h" -lt 1215 ]; } || { [ "$h" -ge 1745 ] && [ "$h" -lt 1915 ]; }; }
for ws in $BRANDS; do
  for e in $ENGINES; do
    f=resultados/$ws/suite/$e/relatorio.json
    if [ -f resultados/$ws/suite/$e/.ok ]; then continue; fi
    tries=0
    while :; do
      while pilot_window; do echo "$(date -u +%T) aguardando a janela do piloto passar"; sleep 300; done
      node scripts/editorial/art-studio/suite.mjs $ws $e > resultados/$ws/suite-$e.log 2>&1
      if grep -q '"ok":true' resultados/$ws/suite-$e.log && ! grep -q "COTA" resultados/$ws/suite-$e.log; then touch resultados/$ws/suite/$e/.ok; echo "$(date -u +%T) $ws $e ok"; break; fi
      tries=$((tries+1))
      if grep -q "COTA" resultados/$ws/suite-$e.log && [ $tries -lt 12 ]; then echo "$(date -u +%T) $ws $e cota esgotada; nova tentativa em 30 min"; sleep 1800; continue; fi
      echo "$(date -u +%T) $ws $e falhou"; break
    done
  done
done
echo FIM > /var/tmp/arte-poc/fim-suite
