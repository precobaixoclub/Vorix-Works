-- 0217 — Provedores de IA do MOTOR CRIATIVO (08/12/2026): assinatura do Codex (padrão), API da OpenAI por chave
-- (contingência paga, DESLIGADA por padrão) e Claude do servidor. A chave da API fica SÓ no cofre cifrado
-- (operational_secrets, referência `editorial:openai-api`, AES-256-GCM) — aqui só a identificação mascarada.
-- O controle financeiro reserva o custo ANTES de cada chamada paga (com o pior caso estimado) e acerta depois com o
-- consumo medido; limites por execução, dia e mês somam reservas abertas + acertos (chamadas concorrentes e atraso
-- da contabilização do provedor não furam o teto). Aditiva. Reversão: drop das duas tabelas.

create table if not exists editorial_ai_settings (
  id text primary key default 'default',
  -- Contingência automática: assinatura do Codex sem cota → API da OpenAI (só com a chave ativa e esta opção ligada).
  api_contingency_enabled boolean not null default false,
  -- Ordem de preferência dos provedores das produções automáticas.
  provider_priority text[] not null default array['codex_subscription', 'openai_api', 'claude_server'],
  limit_run_usd numeric(10, 4) not null default 1.0000,
  limit_day_usd numeric(10, 4) not null default 2.0000,
  limit_month_usd numeric(10, 4) not null default 6.0000,
  key_status text not null default 'missing',
  key_masked text,
  key_updated_at timestamptz,
  key_checked_at timestamptz,
  key_check_message text,
  -- Estado reportado pelo piloto (provedor/modalidade em uso, cotas e renovação) — só leitura no painel.
  runtime jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into editorial_ai_settings (id) values ('default') on conflict (id) do nothing;

create table if not exists editorial_ai_spend (
  id text primary key,
  run_id text,
  workspace_id text,
  idea_id text,
  provider text not null,
  auth_mode text not null,
  model text,
  step text,
  format text,
  status text not null default 'reserved',
  estimate_usd numeric(12, 6) not null default 0,
  cost_usd numeric(12, 6),
  cost_basis text,
  input_tokens integer,
  cached_input_tokens integer,
  output_tokens integer,
  reasoning_tokens integer,
  images integer,
  image_quality text,
  image_size text,
  duration_ms integer,
  outcome text,
  -- Pedido de aprovação gerado pela execução: a decisão (aprovada/reprovada) vem de publication_approval_requests.
  outcome_publication_id text,
  redo boolean not null default false,
  experimental boolean not null default false,
  error text,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists editorial_ai_spend_created_idx on editorial_ai_spend (created_at);
create index if not exists editorial_ai_spend_run_idx on editorial_ai_spend (run_id);
