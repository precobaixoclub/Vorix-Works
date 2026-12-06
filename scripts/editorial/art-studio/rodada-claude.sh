#!/bin/bash
# Rodada única da prova comparativa (autorizada pelo usuário em 06/12/2026): 07/12, 19h20 de Brasília, após a cota do Claude.
# Nunca concorre com o piloto: espera o serviço do piloto terminar e a trava dele ficar livre antes de começar.
cd /var/tmp/arte-comparativa/codigo/scripts/editorial/art-studio || exit 1
for i in $(seq 1 120); do systemctl is-active --quiet codex-social.service || break; sleep 30; done
/usr/bin/flock --wait 3600 /run/vorix-editorial.lock true || { echo "piloto ainda com a trava — rodada não iniciada"; exit 1; }
echo "início $(date -u)"
node comparativa.mjs claudecode
node comparativa.mjs hibrido
node comparativa.mjs legenda claudecode
node comparativa.mjs legenda hibrido
node comparativa.mjs letras
node comparativa.mjs enviar
node comparativa.mjs avaliar gpt
node comparativa.mjs avaliar claude
node comparativa.mjs historico
echo "fim $(date -u)"
