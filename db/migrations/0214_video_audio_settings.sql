-- 0214 — F3: áudio do vídeo por IDEIA do Bolsão (narração, voz, música) e músicas enviadas pelo cliente.
-- Tudo preso a tenant + workspace (uma empresa nunca vê a configuração ou a música de outra).
-- A música do cliente só entra com a confirmação de direitos registrada (quem, quando e o texto aceito).

create table if not exists video_idea_audio_settings (
  tenant_id     text not null,
  workspace_id  text not null references workspaces (id) on delete cascade,
  idea_id       text not null references editorial_ideas (id) on delete cascade,
  settings      jsonb not null,
  updated_by    text not null,
  updated_at    timestamptz not null default now(),
  primary key (workspace_id, idea_id)
);
create index if not exists video_idea_audio_settings_tenant_idx on video_idea_audio_settings (tenant_id, workspace_id);

create table if not exists client_music_tracks (
  id                   text primary key,
  tenant_id            text not null,
  workspace_id         text not null references workspaces (id) on delete cascade,
  object_key           text not null,
  title                text not null,
  content_type         text not null check (content_type in ('audio/mpeg', 'audio/wav', 'audio/mp4')),
  size_bytes           integer not null check (size_bytes > 0),
  sha256               text not null,
  rights_statement     text not null,
  rights_confirmed_by  text not null,
  rights_confirmed_at  timestamptz not null,
  created_at           timestamptz not null default now(),
  deleted_at           timestamptz
);
create index if not exists client_music_tracks_workspace_idx on client_music_tracks (tenant_id, workspace_id, created_at desc) where deleted_at is null;
create unique index if not exists client_music_tracks_hash_idx on client_music_tracks (workspace_id, sha256) where deleted_at is null;
