-- 0225 — Estado operacional do piloto visível para a API (12/12/2026).
-- A pausa da refação automática de vídeo é ligada/desligada por um arquivo no servidor do piloto
-- (/var/lib/vorix-codex/video-redo-pause.json). A API (contêiner) não lê esse arquivo — e não deve montar a pasta do
-- piloto. O executor de refação (a cada 2 min) ESPELHA o estado aqui; a API consulta ao registrar uma reprovação de vídeo
-- para não prometer "vou refazer" quando a refação está pausada. Fonte de verdade continua sendo o arquivo.
create table if not exists editorial_runtime_flags (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
