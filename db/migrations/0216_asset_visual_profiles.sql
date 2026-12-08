-- 0216 — Inteligência visual da Biblioteca (08/12/2026): perfil de cada material da marca, feito UMA vez e refeito só
-- quando o conteúdo muda de verdade (impressão visual). Fatos técnicos determinísticos (dimensões, orientação, nitidez,
-- cores, área vazia), leitura de texto (OCR local) e classificação semântica (modelo com visão). Lido pelo Diretor, pelo
-- designer, pela viabilidade e pela refação (scripts/editorial/asset-profile.mjs). Aditiva: nenhum material muda; sem
-- perfil, tudo funciona como antes. Reversão: `drop table asset_visual_profiles`.

create table if not exists asset_visual_profiles (
  asset_id text primary key references assets(id) on delete cascade,
  workspace_id text not null,
  version integer not null default 1,
  content_sha256 text not null,
  content_print text not null,
  technical jsonb not null default '{}'::jsonb,
  reading jsonb not null default '{}'::jsonb,
  semantic jsonb,
  summary text,
  origin text,
  analyzer jsonb not null default '{}'::jsonb,
  analyzed_at timestamptz not null default now(),
  checked_at timestamptz not null default now()
);

create index if not exists asset_visual_profiles_workspace_idx on asset_visual_profiles (workspace_id);
