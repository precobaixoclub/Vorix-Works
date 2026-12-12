-- 0223 — VERA, ASSISTENTE OPERACIONAL PELO WHATSAPP CENTRAL (12/12/2026).
-- Só acréscimos: nenhuma tabela existente muda. A Vera fica desligada até VERA_ENABLED=true e VERA_CONNECTION_IDS.
--   • vera_phone_links: vínculo telefone ↔ usuário. Só vale VERIFICADO (código gerado no painel autenticado e enviado
--     do próprio telefone ao número central). O telefone de uma mensagem nunca concede acesso por si só.
--   • vera_conversations / vera_inbound / vera_messages / vera_outbound: conversa persistente (sobrevive a reinício),
--     mensagens recebidas idempotentes por (conexão, id externo) e ecos das mensagens que a própria Vera mandou.
--   • vera_materials: arquivos recebidos (originais preservados, deduplicados por sha256 por usuário), interpretação
--     (descrição, transcrição, texto) e vínculos posteriores (ideia, biblioteca).
--   • vera_memories: memória de longo prazo (preferências, decisões, pendências, referências a registros reais),
--     separada da inteligência permanente da empresa (que continua no Perfil da Marca).
--   • vera_tasks: tarefas de várias etapas que dependem de processamento assíncrono (produção → aprovação → agenda).
--   • vera_actions: auditoria + idempotência de cada ferramenta executada.
--   • vera_usage: consumo por chamada de IA (tokens, custo equivalente, custo cobrado quando mensurável).
--   • production_requests: fila de pedidos de produção sob demanda para o piloto (Diretor Criativo).
--   • vera_outbox: mensagens a enviar (retentativa controlada, sem duplicar: chave única por turno e parte; envio de
--     resultado incerto NUNCA é repetido automaticamente).
--   • vera_phone_links.lid_key: identificador interno do WhatsApp (LID) associado ao telefone VERIFICADO — gravado só
--     quando o próprio WhatsApp entrega telefone e LID na MESMA mensagem de um telefone já verificado.
-- Reversão: drop table das tabelas abaixo (nenhuma outra depende delas).

create table if not exists vera_phone_links (
  id text primary key,
  user_id text not null,
  phone_e164 text not null,
  phone_key text not null,
  status text not null default 'pending' check (status in ('pending', 'verified', 'revoked', 'expired')),
  code_hash text,
  code_expires_at timestamptz,
  attempts integer not null default 0,
  verified_at timestamptz,
  revoked_at timestamptz,
  lid_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Um telefone verificado pertence a um único usuário.
create unique index if not exists vera_phone_links_verified_phone_idx on vera_phone_links (phone_key) where status = 'verified';
create index if not exists vera_phone_links_user_idx on vera_phone_links (user_id, status);
create unique index if not exists vera_phone_links_verified_lid_idx on vera_phone_links (lid_key) where status = 'verified' and lid_key is not null;

create table if not exists vera_conversations (
  id text primary key,
  user_id text not null,
  connection_id text not null,
  phone_key text not null,
  active_tenant_id text,
  active_workspace_id text,
  summary text,
  summarized_until timestamptz,
  pending_confirmation jsonb,
  lease_owner text,
  lease_until timestamptz,
  last_inbound_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, connection_id)
);

create table if not exists vera_inbound (
  id text primary key,
  connection_id text not null,
  external_message_id text not null,
  phone_key text not null,
  phone_e164 text,
  user_id text,
  conversation_id text,
  kind text not null check (kind in ('message', 'link_attempt')),
  message_type text not null,
  body text,
  caption text,
  file_name text,
  mime_type text,
  media_ref jsonb,
  quoted_external_message_id text,
  sent_at timestamptz not null,
  received_at timestamptz not null default now(),
  status text not null default 'received' check (status in ('received', 'processing', 'processed', 'failed', 'ignored')),
  attempts integer not null default 0,
  error text,
  processed_at timestamptz,
  unique (connection_id, external_message_id)
);
create index if not exists vera_inbound_pending_idx on vera_inbound (status, conversation_id, sent_at);

create table if not exists vera_messages (
  id text primary key,
  conversation_id text not null,
  turn_id text not null,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content text,
  tool_calls jsonb,
  tool_call_id text,
  tool_name text,
  material_ids text[] not null default '{}',
  inbound_ids text[] not null default '{}',
  external_message_ids text[] not null default '{}',
  workspace_id text,
  created_at timestamptz not null default now()
);
create index if not exists vera_messages_conversation_idx on vera_messages (conversation_id, created_at);

create table if not exists vera_outbound (
  connection_id text not null,
  external_message_id text not null,
  conversation_id text not null,
  created_at timestamptz not null default now(),
  primary key (connection_id, external_message_id)
);

create table if not exists vera_outbox (
  id text primary key,
  conversation_id text,
  connection_id text not null,
  phone_key text not null,
  -- turno + parte (ou aviso + id): repetir o mesmo envio não cria outra mensagem.
  dedupe_key text not null unique,
  body text not null,
  -- pending → sending → sent | failed (desistiu depois das tentativas) | uncertain (caiu no meio: não repete sozinho)
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'uncertain')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  claimed_at timestamptz,
  last_error text,
  external_message_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists vera_outbox_pending_idx on vera_outbox (status, next_attempt_at);

create table if not exists vera_materials (
  id text primary key,
  user_id text not null,
  conversation_id text not null,
  inbound_id text,
  -- Empresa em contexto quando chegou (pista, não posse): o vínculo real nasce quando o material é usado.
  context_tenant_id text,
  context_workspace_id text,
  kind text not null check (kind in ('image', 'video', 'audio', 'document', 'link')),
  mime_type text,
  size_bytes bigint,
  sha256 text,
  storage_key text,
  url text,
  original_name text,
  caption text,
  received_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'used', 'discarded')),
  analysis jsonb,
  analysis_status text not null default 'pending' check (analysis_status in ('pending', 'done', 'failed', 'skipped')),
  links jsonb not null default '[]'::jsonb,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists vera_materials_user_idx on vera_materials (user_id, received_at desc);
create unique index if not exists vera_materials_dedup_idx on vera_materials (user_id, sha256) where sha256 is not null and deleted_at is null;

create table if not exists vera_memories (
  id text primary key,
  user_id text not null,
  tenant_id text,
  workspace_id text,
  kind text not null check (kind in ('preference', 'decision', 'pending', 'note', 'entity')),
  text text not null,
  ref_type text,
  ref_id text,
  source_message_id text,
  importance integer not null default 1,
  expires_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists vera_memories_user_idx on vera_memories (user_id, created_at desc) where deleted_at is null;

create table if not exists vera_tasks (
  id text primary key,
  conversation_id text not null,
  user_id text not null,
  tenant_id text not null,
  workspace_id text not null,
  status text not null default 'waiting' check (status in ('waiting', 'done', 'failed', 'cancelled')),
  description text not null,
  waiting_for jsonb not null,
  action jsonb not null,
  authorization_quote text,
  result jsonb,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz
);
create index if not exists vera_tasks_status_idx on vera_tasks (status, updated_at);

create table if not exists vera_actions (
  id text primary key,
  idempotency_key text not null unique,
  conversation_id text,
  turn_id text,
  user_id text not null,
  tenant_id text,
  workspace_id text,
  tool text not null,
  args jsonb,
  status text not null check (status in ('ok', 'error', 'denied', 'needs_confirmation', 'invalid')),
  result jsonb,
  error text,
  latency_ms integer,
  created_at timestamptz not null default now()
);
create index if not exists vera_actions_user_idx on vera_actions (user_id, created_at desc);
create index if not exists vera_actions_workspace_idx on vera_actions (workspace_id, created_at desc);

create table if not exists vera_usage (
  id text primary key,
  conversation_id text,
  turn_id text,
  user_id text,
  tenant_id text,
  workspace_id text,
  -- turno | resumo | visao | transcricao | video
  operation text not null,
  provider text not null,
  model text,
  reasoning_effort text,
  image_inputs integer,
  input_tokens bigint,
  cached_input_tokens bigint,
  output_tokens bigint,
  reasoning_tokens bigint,
  audio_seconds numeric(10, 2),
  -- Mesmas regras do registro do motor (0220): o que não foi medido fica NULL; custo equivalente e cobrado são separados.
  equivalent_usd numeric(12, 6),
  equivalent_basis text,
  charged_usd numeric(12, 6),
  charge_kind text not null default 'por_chamada' check (charge_kind in ('por_chamada', 'assinatura', 'sem_custo')),
  latency_ms integer,
  tools text[] not null default '{}',
  outcome text,
  created_at timestamptz not null default now()
);
create index if not exists vera_usage_tenant_idx on vera_usage (tenant_id, created_at);
create index if not exists vera_usage_created_idx on vera_usage (created_at);

create table if not exists production_requests (
  id text primary key,
  tenant_id text not null,
  workspace_id text not null,
  idea_id text not null,
  format text not null check (format in ('single_image', 'carousel', 'video')),
  quantity integer not null default 1 check (quantity between 1 and 3),
  notes text,
  requested_by text not null,
  source text not null default 'vera',
  approval_only boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'claimed', 'done', 'failed', 'cancelled')),
  publication_ids text[] not null default '{}',
  error text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  completed_at timestamptz
);
-- Um pedido aberto por ideia e formato: repetir o pedido não produz duas vezes.
create unique index if not exists production_requests_open_idx on production_requests (workspace_id, idea_id, format) where status in ('pending', 'claimed');
create index if not exists production_requests_status_idx on production_requests (status, created_at);
