-- Vera — contabilização completa do consumo (12/12/2026).
--   • cache_write_tokens: tokens GRAVADOS no cache do provedor numa chamada. A OpenAI cobra a gravação acima do preço
--     normal de entrada (1,25× na retenção padrão de 30 min); sem esta coluna o custo equivalente ficava subestimado.
--   • tenant_id sempre preenchido: chamadas feitas antes de o cliente escolher uma empresa (transcrição do áudio,
--     conversa geral) ficavam sem conta e saíam do consumo da conta. Correção retroativa, sem criar nem duplicar linhas:
--       1) a empresa da própria interação (todas as linhas de um turno são da empresa tratada nele, quando é uma só);
--       2) a conta do usuário, quando ele pertence a uma única conta.
--     O que continuar sem empresa é "geral" (conversa sem empresa em contexto), mas sempre dentro da conta.
-- Reversão: alter table vera_usage drop column cache_write_tokens (o preenchimento de tenant/workspace é só atribuição).

alter table vera_usage add column if not exists cache_write_tokens bigint;

update vera_usage u set workspace_id = t.workspace_id, tenant_id = coalesce(u.tenant_id, t.tenant_id)
from (
  select turn_id, min(workspace_id) as workspace_id, min(tenant_id) as tenant_id
  from vera_usage where turn_id is not null and workspace_id is not null
  group by turn_id having count(distinct workspace_id) = 1
) t
where u.turn_id = t.turn_id and u.workspace_id is null;

update vera_usage u set tenant_id = m.tenant_id
from (
  select user_id, min(tenant_id) as tenant_id from tenant_members group by user_id having count(distinct tenant_id) = 1
) m
where u.tenant_id is null and u.user_id = m.user_id;

create index if not exists vera_usage_created_idx on vera_usage (created_at);
create index if not exists vera_usage_turn_idx on vera_usage (turn_id);
