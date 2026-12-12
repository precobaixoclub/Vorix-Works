# IMAGEM EXPERIMENTAL — ARQUITETURA CRIATIVA UNIFICADA (12/12/2026).
# Deriva da imagem do worker em produção SEM alterá-la (tag própria: zuno-video-worker:exp-unificado). Acrescenta:
#  - pacotes OFICIAIS do Remotion na MESMA versão do núcleo (4.0.547): transições, motion blur, 3D (three.js + react-three-
#    fiber), trajetórias/formas vetoriais, ruído e utilitários de áudio. Licença: transitions = licença do Remotion (a mesma
#    do núcleo já em uso — ver docs/remotion-motion-design.md); os demais MIT; three.js e react-three-fiber MIT.
#  - segmentação LOCAL de imagens (rembg 2.0.91, MIT; modelos u2net_cloth_seg — só a peça de roupa — e birefnet-general-lite
#    — pessoa/objeto, MIT), embutidos na imagem: o contêiner do estúdio continua SEM rede. O original nunca é alterado:
#    o recorte é um PNG novo com os MESMOS pixels da foto e transparência fora da máscara.
# Lottie NÃO entra: sem arquivos .json de animação disponíveis (e sem rede no contêiner) não seria capacidade real.
# Uso: docker build -f docker/experimental/video-unified.Dockerfile -t zuno-video-worker:exp-unificado .
ARG BASE=zuno-video-worker:latest
FROM ${BASE}
USER root
RUN cd /app/motion-graphics && npm install --omit=dev --no-save --no-audit --no-fund \
      @remotion/transitions@4.0.547 @remotion/motion-blur@4.0.547 @remotion/three@4.0.547 \
      @remotion/paths@4.0.547 @remotion/shapes@4.0.547 @remotion/noise@4.0.547 @remotion/media-utils@4.0.547 \
      three@0.187.0 @react-three/fiber@9.8.2 \
    && npm cache clean --force && chown -R node:node /app/motion-graphics
ENV U2NET_HOME=/opt/vorix-seg/modelos NUMBA_CACHE_DIR=/tmp/numba OMP_NUM_THREADS=3
RUN python3 -m venv /opt/vorix-seg && /opt/vorix-seg/bin/pip install --no-cache-dir "rembg[cpu]==2.0.91" \
    && mkdir -p /opt/vorix-seg/modelos \
    && /opt/vorix-seg/bin/python -c "from rembg import new_session; [new_session(m) for m in ('u2net_cloth_seg', 'birefnet-general-lite')]" \
    && chmod -R a+rX /opt/vorix-seg
COPY docker/experimental/recortar.py /opt/vorix-seg/recortar.py
RUN printf '#!/bin/sh\nexec /opt/vorix-seg/bin/python /opt/vorix-seg/recortar.py "$@"\n' > /usr/local/bin/recortar && chmod 755 /usr/local/bin/recortar
USER node
