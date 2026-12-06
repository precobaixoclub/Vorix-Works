-- 0215 — Pauta em camadas (06/12/2026): classificação EXPLÍCITA e opcional de cada ideia do Bolsão — o que é
-- obrigatório, requisito, restrição comercial, destino da chamada, benefícios verificáveis e o que é só sugestão.
-- Aditiva e retrocompatível: ideias existentes ficam com brief nulo e continuam lidas pelos campos antigos
-- (src/domain/editorial/idea-brief.ts, interpretLegacyBrief). Nenhuma ideia é reescrita. Reversão: a coluna pode ser
-- ignorada (o código trata nulo) ou removida com `alter table editorial_ideas drop column brief`.

alter table editorial_ideas add column if not exists brief jsonb;
