# Motor criativo: assinatura do Codex × API da OpenAI por chave

Situação em 08/12/2026: o modo API está implementado; a contingência automática está **desligada**.

## Como funciona

- **Prioridade:** o motor sempre tenta primeiro a **assinatura do Codex**.
- **Quando a assinatura fica sem cota** (estado em `codex-quota.json`), o piloto consulta a política do painel em *Admin › Motor criativo: provedores* e segue a ordem configurada:
  - **API da OpenAI** — só se a contingência estiver ligada, a chave estiver ativa e houver folga nos limites;
  - **Claude do servidor**;
  - **pausa**, se nenhum dos dois estiver disponível.
- **A volta é automática:** quando a cota da assinatura renova, a próxima execução volta a ela, porque a escolha é refeita a cada execução.
- **O motor é o mesmo** nos dois modos: Codex CLI, mesmos modelos, mesmo esforço de raciocínio, mesma ferramenta de imagem e mesmo designer. Só muda a autenticação:
  - assinatura: `~/.codex`, com login do ChatGPT;
  - API: `~/.codex-api`, com `forced_login_method = "api"` e credencial em arquivo.

  As duas nunca se misturam, e a cota da assinatura não é lida nem gravada no modo API.
- **Prova autorizada:** `VORIX_CODEX_AUTH=api` + `VORIX_API_PURPOSE=prova`. O backend só libera a chave para uma pauta, em modo somente aprovação.

## Diferenças entre assinatura e API

Fonte: documentação oficial da OpenAI (learn.chatgpt.com/docs/codex e developers.openai.com/api), lida em 08/12/2026.

| Item | Assinatura (ChatGPT) | API por chave |
|---|---|---|
| Cobrança | Fixa (plano) | Por token e por imagem, debitada dos créditos pré-pagos |
| Limite | Janelas de 5 h e semanal da conta | Saldo de créditos, limite de gasto do projeto e limite de taxa por nível |
| Modelos do motor | gpt-6.2-astra e gpt-6.2-sol | Os mesmos, confirmados na conferência da chave (`/v1/models`) |
| Raciocínio | low … xhigh/ultra | low … max (o motor usa low, medium e high: sem diferença) |
| Geração de imagem | Ferramenta nativa (gpt-image-2), dentro da cota | A mesma ferramenta, cobrada por imagem |
| Consumo informado | Tokens (`turn.completed`) | Tokens. O Codex não informa custo nem o consumo da imagem |
| Custo efetivo | Não se aplica | Só no painel da OpenAI (a API de custos exige chave Admin) |

**Nenhum modelo é trocado em silêncio.** Se a chave não tiver acesso a um modelo do motor, a conferência avisa e a etapa fica indisponível. Um modelo sem preço na tabela não roda pago.

## Controle financeiro

- **Reserva antes de cada chamada paga:** pior caso da etapa, sob trava única (`pg_advisory_xact_lock`).
- **Limites:** soma do gasto acertado + reservas abertas + a nova reserva, por execução, por dia e por mês. Chamadas concorrentes e o atraso da contabilização da OpenAI não furam o teto.
- **Acerto depois da chamada:**
  - tokens calculados pela tabela oficial;
  - imagem pelo **pior caso** (US$ 0,211), marcada como *estimada*;
  - raciocínio somado à saída quando não há confirmação de que já está incluído (conservador);
  - falha sem consumo informado: fica o pior caso reservado, nunca zero.
- **Sessão do designer:** o consumo é lido ao vivo no registro da sessão do Codex (`token_count`). Ao passar do teto reservado, o contêiner é encerrado e a última versão válida é preservada.
- **Erros classificados:**

| Categoria | Exemplos | Efeito |
|---|---|---|
| Saldo | `insufficient_quota`, limite de gasto | Para tudo; não se repete |
| Autenticação | 401 | Para tudo; não se repete |
| Limite temporário | 429 de taxa | Não interrompe a execução |
| Indisponível | 5xx | Não interrompe a execução |
| Limite da assinatura | "usage limit" | Aciona a contingência (se ligada) |

- **Recarga automática:** configurada direto na OpenAI. O painel só informa; **nenhuma recarga foi habilitada**.

## Tabela de preços usada (USD)

**Texto, por 1 milhão de tokens** (contexto até 272K):

| Modelo | Entrada | Entrada em cache | Saída |
|---|---|---|---|
| gpt-6.2-astra | 8,00 | 0,40 | 40,00 |
| gpt-6.2-sol | 2,00 | 0,10 | 10,00 |
| gpt-6.1-terra | 1,00 | 0,05 | 5,00 |
| gpt-6-luna | 0,10 | 0,01 | 0,50 |

**gpt-image-2, por imagem:**

| Tamanho | Baixa | Média | Alta |
|---|---|---|---|
| 1024² | 0,006 | 0,053 | 0,211 |
| 1024×1536 | 0,005 | 0,041 | 0,165 |

## Segurança

- A chave fica só no cofre cifrado (`operational_secrets`, referência `editorial:openai-api`, AES-256-GCM).
- O painel mostra só a máscara (`sk-proj…1234`).
- O piloto recebe a chave do backend somente para o login, pelo **stdin** do `codex login --with-api-key` (nunca em argumento, variável de ambiente ou log).
- O `auth.json` da API é apagado no fim de cada execução.
- Mensagens de erro passam por `redactKey`.
