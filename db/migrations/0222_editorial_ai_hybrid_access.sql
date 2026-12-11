-- 0222 — ACESSO HÍBRIDO DO MOTOR CRIATIVO (10/12/2026): assinatura primeiro e, com a cota esgotada, a MESMA chamada pela
-- chave de API (Claude pela API da Anthropic ou GPT pela API da OpenAI), dentro dos limites financeiros.
--   • Limite MENSAL POR PROVEDOR, somado aos que já existem (execução, dia e mês globais; limites do perfil da empresa):
--     OpenAI = gasto com provider 'codex' + 'openai_images'; Anthropic = provider 'anthropic' em editorial_ai_spend.
--     Mesma conta das janelas do piloto: reserva aberta conta a estimativa; acertada conta coalesce(custo, estimativa).
--   • Teto global mensal (limit_month_usd) passa a US$ 15,00 — autorizado pelo usuário em 10/12/2026, é a SOMA dos dois
--     provedores; sem recarga automática de créditos.
--   • editorial_ai_auth_events: alternâncias assinatura ↔ API do modo híbrido e bloqueios de chamadas pagas (limite, saldo
--     insuficiente, modelo indisponível), gravados pelo piloto; o painel do Motor Criativo lista os mais recentes.
-- Aditiva e idempotente. Reversão: drop table editorial_ai_auth_events; alter table editorial_ai_settings drop column
-- limit_month_openai_usd, drop column limit_month_anthropic_usd; update editorial_ai_settings set limit_month_usd = 6.0000
-- where id = 'default' (valor anterior padrão — conferir o valor real antes de reverter).

alter table editorial_ai_settings add column if not exists limit_month_openai_usd numeric(10, 4) not null default 15.0000;
alter table editorial_ai_settings add column if not exists limit_month_anthropic_usd numeric(10, 4) not null default 10.0000;

-- Teto global mensal de US$ 15,00 autorizado pelo usuário em 10/12/2026 (soma dos dois provedores; sem recarga automática).
insert into editorial_ai_settings (id) values ('default') on conflict (id) do nothing;
update editorial_ai_settings set limit_month_usd = 15.0000 where id = 'default';

-- Alternâncias assinatura ↔ API do modo híbrido e bloqueios de chamadas pagas (limite, saldo insuficiente, modelo
-- indisponível), gravados pelo piloto; o painel lista.
create table if not exists editorial_ai_auth_events (
  id text primary key,
  workspace_id text,
  run_id text,
  provider text not null,
  -- alternancia (assinatura → API) | retorno (API → assinatura) | limite | saldo | modelo | erro
  kind text not null,
  -- Rota de onde saiu e para onde foi (ex.: assinatura → api); nula quando a chamada só foi bloqueada.
  from_route text,
  to_route text,
  reason text not null,
  created_at timestamptz not null default now(),
  constraint editorial_ai_auth_events_provider_check check (provider in ('anthropic', 'openai')),
  constraint editorial_ai_auth_events_kind_check check (kind in ('alternancia', 'retorno', 'limite', 'saldo', 'modelo', 'erro'))
);
create index if not exists editorial_ai_auth_events_created_idx on editorial_ai_auth_events (created_at desc);
