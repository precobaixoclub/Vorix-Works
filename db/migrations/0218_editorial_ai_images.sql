-- 0218 — API DIRETA DE IMAGENS do MOTOR CRIATIVO (08/12/2026). O Codex autenticado por chave não oferece a ferramenta
-- nativa de imagem (diagnóstico de 08/12); a geração/edição passa a poder ir direto à rota oficial /v1/images, como
-- capacidade independente do provedor do raciocínio (GPT ou Claude). DESLIGADA por padrão: nada pago roda
-- automaticamente até o administrador ligar no painel. Modelo e qualidade escolhidos no painel (sem troca silenciosa).
-- Aditiva. Reversão: drop das três colunas.

alter table editorial_ai_settings add column if not exists api_images_enabled boolean not null default false;
alter table editorial_ai_settings add column if not exists image_model text not null default 'gpt-image-2.6-sunburst';
alter table editorial_ai_settings add column if not exists image_quality text not null default 'high';
