# Voz VoxCPM2 na CPU (03/12/2026): imagem só para gerar a locução. Sem rede no uso; o modelo vem montado só leitura
# em /modelo (baixado uma vez em /opt/vorix-voz/modelo). O alinhamento e a revisão de áudio continuam no worker.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends libsndfile1 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchaudio \
 && pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu voxcpm soundfile numpy
COPY speak.py /speak.py
ENTRYPOINT ["python", "-I", "/speak.py"]
