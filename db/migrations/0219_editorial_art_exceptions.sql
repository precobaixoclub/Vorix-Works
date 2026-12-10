-- 0219 — AUTORIZAÇÃO ARTÍSTICA EXCEPCIONAL (10/12/2026). Uma peça que passou em TODAS as validações (Quality Gate,
-- revisão técnica, criativa, comercial e do consumidor) e ficou retida SÓ pela nota artística do motor pode receber uma
-- autorização humana explícita, de quem tem permissão de aprovar publicações naquela empresa, válida só para a imagem
-- exata (sha256) daquela versão. O piso artístico global (7,0) não muda; a nota original do motor e o motivo da retenção
-- ficam preservados; a autorização não publica nada — a peça segue para a aprovação explícita no WhatsApp.
-- Um registro por imagem exata em cada empresa (sem duplicidade); imagem modificada = outro sha256, a autorização não vale.
-- Aditiva. Reversão: drop table editorial_art_exceptions.

create table if not exists editorial_art_exceptions (
  id text primary key,
  tenant_id text not null,
  workspace_id text not null,
  idea_id text,
  idea_external_id text not null,
  idea_title text,
  run_id text not null,
  version_label text not null,
  image_sha256 text not null check (image_sha256 ~ '^[0-9a-f]{64}$'),
  image_width integer,
  image_height integer,
  preview_jpeg bytea,
  caption text,
  engine_art_mean numeric(4, 2) not null,
  art_minimum numeric(4, 2) not null,
  engine_art_detail text,
  retention_reason text not null,
  dimensions jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'authorized', 'declined', 'consumed', 'invalidated')),
  requested_at timestamptz not null default now(),
  decided_by_user_id text,
  decided_by_name text,
  decided_at timestamptz,
  decision_channel text,
  decision_reason text,
  consumed_at timestamptz,
  consumed_run_id text,
  publication_id text,
  invalidated_at timestamptz,
  invalidated_reason text,
  check (status <> 'authorized' or (decided_by_user_id is not null and decided_at is not null and length(coalesce(decision_reason, '')) >= 3))
);
create unique index if not exists editorial_art_exceptions_image on editorial_art_exceptions (workspace_id, image_sha256);
create index if not exists editorial_art_exceptions_workspace_status on editorial_art_exceptions (tenant_id, workspace_id, status);
