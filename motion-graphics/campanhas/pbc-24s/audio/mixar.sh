#!/bin/sh
# Mixagem do comercial: voz tratada + trilha com ducking pela voz + efeitos → master −14 LUFS / −1 dBTP (2 passagens).
# Uso: sh mixar.sh <voz.wav> <trilha.wav> <efeitos.wav> <saida-dir>
set -e
V="$1"; M="$2"; F="$3"; O="$4"; mkdir -p "$O"
VOZ="aformat=sample_rates=48000:channel_layouts=mono,highpass=f=85,lowpass=f=15000,equalizer=f=220:t=q:w=1.2:g=-1.5,equalizer=f=3200:t=q:w=1:g=2.5,equalizer=f=7500:t=q:w=1.5:g=-1.2,acompressor=threshold=-21dB:ratio=3:attack=6:release=140:makeup=4dB,aformat=channel_layouts=stereo"
# stems medidos separadamente (para a verificação voz × trilha)
ffmpeg -v error -y -i "$V" -af "$VOZ" -ar 48000 "$O/voz-tratada.wav"
ffmpeg -v error -y -i "$M" -i "$O/voz-tratada.wav" -filter_complex "[0:a]volume=-9.5dB[m];[m][1:a]sidechaincompress=threshold=0.02:ratio=8:attack=18:release=380:makeup=1[d]" -map "[d]" -ar 48000 "$O/trilha-duck.wav"
ffmpeg -v error -y -i "$F" -i "$O/voz-tratada.wav" -filter_complex "[0:a]volume=-6dB[f];[f][1:a]sidechaincompress=threshold=0.05:ratio=3:attack=10:release=200[d]" -map "[d]" -ar 48000 "$O/efeitos-nivel.wav"
ffmpeg -v error -y -i "$O/voz-tratada.wav" -i "$O/trilha-duck.wav" -i "$O/efeitos-nivel.wav" -filter_complex "[0:a][1:a][2:a]amix=inputs=3:normalize=0:duration=longest,atrim=0:24,apad=whole_dur=24[mix]" -map "[mix]" -ar 48000 "$O/mix-pre.wav"
# master: loudnorm com controle de pico VERDADEIRO (sobreamostrado), alvo −14 LUFS / −1,5 dBTP
ffmpeg -v error -y -i "$O/mix-pre.wav" -af "loudnorm=I=-14:TP=-1.5:LRA=11" -ar 48000 -c:a pcm_s24le "$O/mix-final.wav"
