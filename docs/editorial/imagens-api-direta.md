# API direta de imagens da OpenAI (GPT Image)

Atualizado em 08/12/2026.

## Por que existe

O Codex autenticado **por chave** não oferece a ferramenta nativa de imagem. Isso foi comprovado no diagnóstico de 08/12. Por isso a produção pela API gerava a peça sem a foto.

A partir de agora, a geração e a edição de imagem podem ir direto à rota oficial `/v1/images`. Essa rota é uma capacidade **independente do provedor do raciocínio**: o GPT (Codex) ou o Claude dirige, e o GPT Image gera.

## Rota de imagem de cada execução

A rota é decidida no início da execução, antes de qualquer pauta, pela função `openai-images.mjs#resolveImageRoute`. Depois ela é aplicada às capacidades do provedor por `ai-providers.mjs#applyImageRoute`. Assim, o Diretor só recebe as estratégias que a execução consegue executar.

| Execução | Rota | Custo por imagem |
|---|---|---|
| Codex pela assinatura | ferramenta nativa (como antes) | cota da assinatura |
| Codex por chave: prova de uma pauta ou contingência ligada | API direta, pela mesma autorização | pago, reservado antes |
| Claude do servidor ou relay | API direta, só com a opção do painel ligada | pago, reservado antes |
| Opção do painel desligada (padrão), chave inativa, sem folga no orçamento ou modelo fora da lista | nenhuma: o Diretor não recebe "foto" | nenhum |
| `VORIX_IMAGE_ROUTE=off` | nenhuma | nenhum |
| `VORIX_IMAGE_ROUTE=openai` na assinatura | API direta, só se autorizada | pago |

## Painel

O controle fica no **Motor Criativo → Contingência e prioridade**:

- **Imagens pela API direta (GPT Image):** desligada por padrão. Só liga com a chave ativa.
- **Modelo:** `gpt-image-2.6-sunburst` (padrão), `2.6-flare`, `2.5-sunburst`, `2.5-flare` ou `gpt-image-2`.
- **Qualidade:** `low`, `medium`, `high` (padrão), `xhigh` ou `max`.

Um modelo fora da lista não é trocado por outro em silêncio. Nesse caso a rota fica fechada e a execução registra o motivo.

## Como a imagem é usada

- **Foto da cena** (compositor, composição livre, produção híbrida):
  - O pedido declara a composição do Diretor, porque o gerador não responde JSON.
  - Sem foto de produto, a chamada vai a `/images/generations`.
  - Com foto de produto, a chamada vai a `/images/edits` com as referências, no máximo 4.
- **Peça completa (método da Arte D, nota 8,5):**
  1. O provedor do raciocínio faz a direção de arte e escreve o pedido. O prompt é `fullAdDirectorPrompt` e o contrato é `fullAdDirectorSchema`.
  2. O GPT Image gera o anúncio inteiro.
  3. O motor aplica depois só o que precisa: o logo oficial e, se declarada, a tela real. O OCR confere o texto.

  Essa estratégia **não é obrigatória**. O Diretor escolhe entre as estratégias oferecidas, e cada uma tem o seu interruptor (`VORIX_STRATEGY_FULL_AD`, `_HYBRID`, `_DESIGNER`).

## Ativo essencial indisponível

Quando a fotografia que o conceito exige não pode ser produzida:

- A peça **para antes do designer**, com o erro `ATIVO_ESSENCIAL`.
- Não há nova rodada nem volta ao compositor.
- Na produção híbrida, a única alternativa automática seria a foto real do catálogo. Foi exatamente essa alternativa que produziu a YJ6G reprovada, por isso ela não conta como compatível.
- Se a execução não tem a capacidade, a pauta entra na espera do provedor e volta quando a geração estiver disponível.
- O registro da execução marca `ativo_essencial` como retomável. O e-mail genérico de falha não é enviado.

Erros definitivos da API, como autenticação, permissão, verificação ou saldo:

- bloqueiam as próximas gerações da execução;
- retiram "foto" das capacidades da execução.

Erros temporários (rede, 5xx ou limite de taxa) têm uma nova tentativa.

## Revisão

- O critério "fotografia" depende do **conceito desenhado pelo Diretor** (fundo ou camada de foto), não do fato de a foto existir.
- Se o conceito pede foto e a peça saiu sem ela, a fotografia recebe nota 1 e o defeito é grave, então a peça é reprovada.
- A régua do cliente reúne as avaliações desta marca, as avaliações **gerais** (`calibration/_geral`) e as peças **reprovadas** (`verdict: "reprovada"`).
- A revisão recebe até 3 âncoras: a reprovada, a nota mais alta e a nota mais baixa.
- As âncoras calibram a escala das notas. Elas não servem de modelo.

## Custo

O custo é calculado pelo `usage` da resposta multiplicado pela tabela oficial. A fonte é a página de preços da OpenAI, lida em 08/12/2026, e os valores valem igualmente para gpt-image-2, 2.5 e 2.6.

| Item | US$ por 1 milhão de tokens |
|---|---|
| Texto de entrada | 5 |
| Texto em cache | 1,25 |
| Imagem de entrada | 8 |
| Imagem em cache | 2 |
| Imagem de saída | 30 |

Cada chamada segue este ciclo:

1. **Antes:** reserva o pior caso pela qualidade (low 0,05; medium 0,15; high 0,45; xhigh 0,90; max 1,50, mais as referências).
2. **Depois:** acerta pelo custo medido.
3. **Se a API recusou (4xx):** acerto 0, porque nenhuma imagem foi produzida.
4. **Se não houve medida:** fica o pior caso reservado.

O provedor fica registrado como `openai_images`, com a qualidade e o tamanho.

## Segurança

- A chave sai do cofre só quando a rota é a API direta autorizada, pela ação `ai_openai_key` com a finalidade `imagens`, `prova` ou `contingencia`.
- A chave fica só na memória do processo e é apagada no fim da execução.
- Nenhum log, relatório ou mensagem de erro contém a chave: o texto passa por `scrubKey`/`redactKey`.

## Validação de 08/12/2026

Foi feita uma única geração autorizada:

| Campo | Valor |
|---|---|
| Modelo | `gpt-image-2.6-sunburst` |
| Tamanho e qualidade | 1024×1536, low |
| Resultado | HTTP 200 em 11,9 s |
| Consumo | 23 tokens de texto e 664 de imagem |
| Custo | US$ 0,020035 |

Os testes de `tests/openai-images.test.mjs` usam `fetch` simulado e não fazem chamadas pagas.
