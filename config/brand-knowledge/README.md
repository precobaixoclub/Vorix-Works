# Inventário de conhecimento das marcas

Base verificável do que o motor criativo pode afirmar sobre cada empresa, para não depender de pesquisa completa na web a cada publicação. Levantamento feito em 06/12/2026 em modo somente leitura (servidor, banco e sites públicos).

| Arquivo | Marca | Workspace |
|---|---|---|
| `vorix-works.json` | Vorix Works | workspace-mscc9pi2-jkvwbo |
| `rumo-ao-altar.json` | Rumo ao Altar | workspace-mwmumsxd-fmvh3h |
| `preco-baixo-club.json` | Preço Baixo Club | workspace-mwmu8kgf-uhe66l |
| `cmkv-wears.json` | CMKV Wears | workspace-cee-prelaunch-mv47cmfh |

## Formato

```json
{"version":1,"workspaceId":"...","brand":"...","checkedAt":"2026-12-06",
 "items":[{"id":"...","category":"...","text":"...","commercial":true,
           "source":{"kind":"...","ref":"...","checkedAt":"2026-12-06"}}],
 "nao_confirmado_comercialmente":[ /* mesmo formato, commercial:false */ ],
 "gaps":["..."]}
```

- `category`: `produto`, `servico`, `funcionalidade`, `diferencial`, `publico`, `problema_resolvido`, `beneficio`, `restricao` (ressalvas comerciais: limites de plano, disponibilidade, o que NÃO prometer), `preco` (preço vigente com a fonte: fato de referência, vai ao Diretor só em pauta de preço — desde 06/12/2026 separado das restrições, que antes perdiam espaço para as tabelas de preço) e `ativo_oficial` (logos, paleta, capturas e fotos, referenciados por id do asset, sem o conteúdo dos arquivos).
- `commercial: true` só quando o item foi confirmado no site público, no Perfil da Marca ou no catálogo oficial. Itens que vêm só da biblioteca ou de código ficam com `false`. Em `ativo_oficial` o campo não indica oferta, só se o asset está referenciado no Perfil da Marca (`true`) ou apenas na biblioteca (`false`).
- `beneficio` é sempre derivado de uma funcionalidade ou fato listado e cita a mesma fonte.
- `nao_confirmado_comercialmente` (só na Vorix): itens que existem no código, mas não aparecem no site nem no perfil. **Não anunciar.**
- O texto foi escrito sem inventar nada. Quando havia dúvida, a dúvida foi para `gaps`.

## Fontes (`source.kind`)

| kind | Origem |
|---|---|
| `site_publico` | Páginas públicas abertas em 06/12/2026: vorixworks.com (/, /precos, /empresa, /produtos/conversas, /produtos/marketing, /produtos/site, /produtos/meetings), rumoaoaltar.com.br (/, /precos, /criar-site, /demo), precobaixoclub.com.br (/, /canais, /relampago, uma página /oferta) e vorixworks.com/s/cmkv-wears (+ /sobre, /como-personalizar, /duvidas-frequentes, /trocas-e-devolucoes, /tabela-de-medidas). A URL exata vai em `ref`. |
| `perfil_marca` | Perfil da Marca em texto (Clara: `/app/uploads/vorix-tenant-data/knowledge.json` no container da API, registros `knowledge-XXXX`) e perfil visual (`brand_visual_profiles.profile.identity`: notas, cores, logos). |
| `catalogo` | Tabelas `products`, `product_variants` e `product_categories` (CMKV). |
| `biblioteca` | Tabela `assets` (somente metadados: nome, tipo, regra de uso e instruções). |
| `codigo` | Repositório local (`src/application/...`, `scripts/editorial/codex-social-backend.mjs`). |
| `cliente` | Declaração direta do cliente (ex.: benefícios do Preço Baixo Club listados no chat em 08/12/2026). O que o próprio cliente afirma sobre a empresa dele, com a data. |
| `fatos_verificados` | Não foi usada: o diretório de fatos do piloto (`/var/lib/vorix-codex/brand-facts/`) ainda não existe no servidor. |

## Contagens (itens em `items`)

| Categoria | Vorix Works | Rumo ao Altar | Preço Baixo Club | CMKV Wears |
|---|---:|---:|---:|---:|
| produto | 5 | 2 | 2 | 25 |
| servico | 1 | 0 | 0 | 3 |
| funcionalidade | 20 | 16 | 8 | 7 |
| diferencial | 5 | 6 | 7 | 4 |
| publico | 2 | 3 | 3 | 7 |
| problema_resolvido | 3 | 3 | 2 | 2 |
| beneficio | 5 | 4 | 4 | 3 |
| restricao | 14 | 11 | 8 | 11 |
| ativo_oficial | 16 | 16 | 13 | 4 |
| **Total** | **71** | **61** | **47** | **66** |
| commercial: true | 58 | 47 | 35 | 63 |
| nao_confirmado_comercialmente | 6 | 0 | 0 | 0 |

Na CMKV, 21 dos 25 produtos são as estampas próprias liberadas para posts. A existência e o preço vêm do catálogo; o tema de cada estampa vem da conferência interna das fotos registrada no código.

## Principais lacunas

- **Fatos verificados do piloto:** nenhum armazenado ainda, para nenhuma das marcas.
- **Perfil da Marca com defeitos:** o brandName do Rumo ao Altar está como "Vorix Works". O tom de voz do Preço Baixo Club está cortado em 500 caracteres. As notas visuais da Vorix estão cortadas no meio da frase. Vorix e Rumo ao Altar não têm diferenciais (ProductContext). O perfil visual da CMKV proíbe caixa alta, mas define títulos em caixa alta.
- **Perfil e site divergem:**
  - O perfil da Vorix fala em desenvolvimento sob medida, mas o site vende 4 módulos SaaS.
  - CMKV e perfil citam linha infantil, mas o catálogo não tem nenhuma.
  - DTF só aparece no perfil da CMKV.
  - O perfil do PBC cita AliExpress, que não foi visto no site.
- **CMKV:** o catálogo não nomeia as estampas (todas se chamam "Camisa") e não controla estoque, então "pronta entrega" não é verificável por peça. A venda é por carrinho enviado ao WhatsApp, sem checkout.
- **Preço Baixo Club:** o site é renderizado no navegador, então ofertas, busca e filtros só foram vistos nas capturas de 28/11. A API está bloqueada no robots.txt e não foi consultada.
- **Rumo ao Altar:** o /demo diz "ativação a partir de R$ 49,90", enquanto a promoção vigente começa em R$ 29,90. O preço depois de 31/12/2026 não está declarado.
- **Vorix:** Marketing e Site estão sob consulta, sem preço nem limites públicos.

Para refazer o levantamento, use as mesmas fontes e atualize `checkedAt`. Preços e promoções têm validade curta, então revise-os primeiro.
