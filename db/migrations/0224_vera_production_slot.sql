-- Vera × piloto (12/12/2026): a fila production_requests passa a ter consumidor (scripts/editorial/vera-production.mjs).
--   • target_local: dia/horário em que o cliente quer publicar, se aprovar (horário local da empresa, AAAA-MM-DDTHH:mm).
--   • planned_slot: horário editorial (12h/19h) que o consumidor reservou para a peça — a peça nasce aguardando aprovação.
--   • detail: resumo legível do andamento (ex.: "em produção no Diretor Criativo"), para a Vera responder sem adivinhar.
alter table production_requests add column if not exists target_local text;
alter table production_requests add column if not exists planned_slot text;
alter table production_requests add column if not exists detail text;
