-- 0221 — PERFIS DE PRODUÇÃO DO MOTOR CRIATIVO (10/12/2026, consolidação do motor de imagens): a configuração que produziu
-- as peças aprovadas deixa de existir só em scripts do operador e vira um perfil VERSIONADO por empresa, editado pelo
-- painel do Motor Criativo e lido pelo piloto no início de cada execução. A validação do conteúdo (config) é UMA só:
-- src/domain/editorial/production-profile.ts (validateProfileConfig).
-- Regras gravadas na própria estrutura:
--   • uma versão gravada nunca muda: editar = nova versão (workspace + chave + versão é único);
--   • estados draft (rascunho) → shadow (sombra: o piloto registra o que faria, sem usar) → active (usado) → retired;
--   • no máximo UM perfil ativo e UM em sombra por empresa (índices únicos parciais);
--   • toda mudança fica no histórico (editorial_production_profile_events), com de → para e quem fez.
-- Semente: "Peça completa por IA" v1 em SOMBRA para as 4 empresas das peças aprovadas (só as que existirem), idempotente.
-- O JSON da semente é cópia EXATA de PECA_COMPLETA_V1 (tests/editorial-production-profiles.test.mjs confere).
-- Aditiva. Reversão: drop table editorial_production_profile_events; drop table editorial_production_profiles.

create table if not exists editorial_production_profiles (
  id text primary key,
  tenant_id text not null,
  workspace_id text not null,
  profile_key text not null,
  version integer not null,
  name text not null,
  status text not null,
  config jsonb not null,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  activated_by text,
  activated_at timestamptz,
  retired_at timestamptz,
  constraint editorial_production_profiles_status_check check (status in ('draft', 'shadow', 'active', 'retired')),
  constraint editorial_production_profiles_version_check check (version >= 1),
  constraint editorial_production_profiles_version_unique unique (workspace_id, profile_key, version)
);
-- Um ativo e um em sombra por empresa.
create unique index if not exists editorial_production_profiles_one_active on editorial_production_profiles (workspace_id) where status = 'active';
create unique index if not exists editorial_production_profiles_one_shadow on editorial_production_profiles (workspace_id) where status = 'shadow';

create table if not exists editorial_production_profile_events (
  id text primary key,
  profile_id text not null,
  workspace_id text not null,
  -- criado | em_sombra | ativado | aposentado | rascunho
  action text not null,
  from_status text,
  to_status text,
  actor text,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists editorial_production_profile_events_workspace_idx on editorial_production_profile_events (workspace_id, created_at);

-- Semente: "Peça completa por IA" v1 (PECA_COMPLETA_V1), em sombra, só para as empresas que existem neste banco.
insert into editorial_production_profiles (id, tenant_id, workspace_id, profile_key, version, name, status, config, notes, created_by)
select 'prof-0221-' || w.id, w.tenant_id, w.id, 'peca-completa', 1, 'Peça completa por IA', 'shadow',
  '{"schema":1,"director":{"provider":"claude","model":"claude-opus-5-5","access":"subscription","effort":null},"review":{"provider":"claude","model":"claude-sonnet-5-5","access":"subscription","effort":null},"image":{"provider":"openai_images","model":"gpt-image-2.6-sunburst","quality":"high","access":"api"},"strategy":{"allowed":["peca_completa_ia"],"rounds":1,"fallback":false},"brief":{"layers":true},"formats":["single_image"],"limits":{"runUsd":1,"dayUsd":1,"monthUsd":10,"maxPaidImagesPerRun":1,"maxAiCallsPerRun":10},"contingency":{"mode":"wait","profileKey":null}}'::jsonb,
  'Cópia exata da configuração das peças aprovadas (CMKV-030b/023, PBC-036c/044, RA-051, IDEIA-004). Em sombra: o piloto registra, não usa.',
  'migracao-0221'
from workspaces w
where w.id in ('workspace-mwmumsxd-fmvh3h', 'workspace-mscc9pi2-jkvwbo', 'workspace-mwmu8kgf-uhe66l', 'workspace-cee-prelaunch-mv47cmfh')
on conflict do nothing;

insert into editorial_production_profile_events (id, profile_id, workspace_id, action, from_status, to_status, actor, detail)
select 'pevt-0221-' || p.workspace_id, p.id, p.workspace_id, 'criado', null, 'shadow', 'migracao-0221', '{"versao": 1}'::jsonb
from editorial_production_profiles p
where p.id = 'prof-0221-' || p.workspace_id
on conflict do nothing;
