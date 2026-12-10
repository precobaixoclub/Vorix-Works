-- 0220 — REGISTRO UNIFICADO DE CONSUMO DO MOTOR (10/12/2026, fase 1, item 4.3 da consolidação): UMA linha por chamada de
-- IA do motor criativo (Diretor, revisões, conferências, geração de imagem…), de qualquer provedor e modalidade, com o
-- contexto da execução. Complementa editorial_ai_spend (que continua sendo o CONTROLE de orçamento das chamadas pagas,
-- com reserva antes e acerto depois) — o painel de consumo lê só esta tabela, então nada é somado duas vezes.
-- Regras gravadas na própria estrutura:
--   • o que não foi medido fica NULL (nunca zero) e `measured` diz o que foi medido;
--   • dinheiro cobrado (charged_usd) e custo equivalente de API (equivalent_usd) são colunas separadas; a modalidade da
--     cobrança (charge_kind) diz o que cada uma significa — assinatura nunca vira "gasto";
--   • resposta GRAVADA reaproveitada (retomada) entra como charge_kind 'reutilizada', sem custo, apontando para a execução
--     de origem (reused_from) — o custo continua só na execução original;
--   • id determinístico (execução + etapa + ordem da chamada): reenvio do mesmo registro não duplica nada.
-- Aditiva. Reversão: drop table editorial_ai_usage.

create table if not exists editorial_ai_usage (
  id text primary key,
  tenant_id text,
  workspace_id text not null,
  idea_id text,
  idea_external_id text,
  run_id text not null,
  parent_run_id text,
  -- original | ensaio | retomada | refacao
  run_kind text not null,
  -- Perfil de produção (configuração do motor nesta execução) e a versão do piloto (SHA implantado).
  engine_profile text,
  engine_version text,
  provider text not null,
  -- assinatura | api | gravada
  auth_mode text not null,
  model text,
  step text not null,
  call_index integer not null default 1,
  -- Linha que agrega chamadas além das detalhadas (o piloto detalha até 20 por etapa): quantas chamadas ela representa.
  calls integer not null default 1,
  turns integer,
  input_tokens bigint,
  cached_input_tokens bigint,
  cache_write_tokens bigint,
  output_tokens bigint,
  reasoning_tokens bigint,
  tool_uses integer,
  images integer,
  duration_ms integer,
  -- por_chamada (API: cobrado por uso) | assinatura (valor fixo do plano; sem cobrança por chamada) | reutilizada | sem_custo
  charge_kind text not null,
  charged_usd numeric(12, 6),
  charge_basis text,
  equivalent_usd numeric(12, 6),
  equivalent_basis text,
  reused_from text,
  measured text,
  outcome text,
  outcome_publication_id text,
  created_at timestamptz not null default now(),
  constraint editorial_ai_usage_run_kind_check check (run_kind in ('original', 'ensaio', 'retomada', 'refacao')),
  constraint editorial_ai_usage_auth_mode_check check (auth_mode in ('assinatura', 'api', 'gravada')),
  constraint editorial_ai_usage_charge_kind_check check (charge_kind in ('por_chamada', 'assinatura', 'reutilizada', 'sem_custo')),
  -- Assinatura e resposta reutilizada nunca têm "valor cobrado" por chamada.
  constraint editorial_ai_usage_charged_check check (charge_kind = 'por_chamada' or charged_usd is null or charged_usd = 0)
);
create index if not exists editorial_ai_usage_created_idx on editorial_ai_usage (created_at);
create index if not exists editorial_ai_usage_workspace_idx on editorial_ai_usage (workspace_id, created_at);
create index if not exists editorial_ai_usage_run_idx on editorial_ai_usage (run_id);
