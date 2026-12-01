---
name: shot-recipes
description: Receitas de planos profissionais (tipografia, entrada de interface, câmera, transição, abertura, encerramento, efeitos) e regras estéticas, com a TRADUÇÃO de cada técnica para a linguagem de direção por camadas do motor Vorix. Use ao dirigir qualquer plano de anúncio vertical.
---

# Receitas de planos → linguagem do motor Vorix

Os cartões em `cards/` descrevem a técnica com tempos e curvas exatos. Estão em chinês e vêm do video-shotcraft, licença Apache-2.0, com implementações reescritas do zero.

`aesthetic-rules.md` traz as regras estéticas gerais.

**Você não escreve código.** Você dirige em camadas (JSON). Use a tabela abaixo para executar cada técnica com os campos do motor. Quando uma técnica não tiver campo equivalente, NÃO finja: escolha a mais próxima e diga em `why`.

| Cartão | Quando usar | Como executar no motor Vorix |
|---|---|---|
| `typography--lead-word-zoom-assemble` | Nome ou promessa em que UMA palavra precisa dominar | texto com `reveal: "lead_zoom"` (a 1ª palavra entra 2,2× e a frase se monta) |
| `typography--marker-underline-title` | Destacar uma palavra do título | `highlight: { words: [...], style: "underline" ou "marker" }`, com o título entrando antes |
| `typography--blur-slide` / `type-entrance-moves` | Entrada de títulos | `enter: "blur_in" \| "mask_up" \| "rise"` + `reveal: "word" \| "line"` + `delay` para escalonar |
| `opening--text-as-mask` | Abertura em que a marca ou a promessa É a janela para o produto | camada de TEXTO com `material` = gravação/foto: o material real aparece dentro das letras (use peso 800–900 e tamanho 180–260) |
| `effects--scanline-annotate-focus` / `scan-bracket-sweep` | "O sistema lê a página": análise, nota, veredito | mídia com `annotate: true` + `focus` com 2–4 elementos medidos, em ordem de leitura |
| `opening--spotlight-hero-card` / `ui-entrance--element-body-moves` | Um componente real em destaque | mídia com `focus: [elemento]` + `spotlight: true` (o componente sai da página como cartão flutuante com sombra) + `camera: "push"` |
| `camera--depth-layer-moves` | Profundidade em telas planas | camadas com `depth` diferentes + `camera` do quadro `drift_left`/`drift_right` (paralaxe); mídia ao fundo com `background.kind = "material_blur"` |
| `camera--crash-zoom-punch` | Impacto num número ou veredito | mídia com `camera: "push"` curto (plano de 0,8–1,2 s) + transição seguinte `zoom_through` |
| `camera--cursor-flyover` | Percorrer a interface | mídia com `camera: "track"` + `focus` em sequência |
| `transition--*` | Passagem entre planos | `transitionIn`: `match` (continuidade: a câmera continua do elemento anterior), `zoom_through`, `push_up`, `slide_over`, `mask_wipe`, `color_wipe`, `whip`, `dissolve`. Não há íris circular nem mosaico: use `match` ou `mask_wipe` |
| `outro--logo-shrink-wordmark-lockup` | Assinatura | mídia `LOGO` com `enter: "lockup"` (encaixe com freio), grande (40–55% da largura), centro; chamada abaixo com `delay` |
| `outro--ui-to-brand-morph` / `ui-strip-away-outro` | Sair da interface para a marca | último plano de interface com `exit: "fade"` e `exitDelay`; assinatura com `transitionIn: "zoom_through"` ou `color_wipe` |
| `ui-entrance--card-stack` / `list-reveal` / `page-waterfall-wall` | Vários itens reais | várias camadas de mídia do MESMO material com `focus` em elementos diferentes (cartões medidos), `delay` escalonado e `enter: "rise"`/`"pop"`. Execução aproximada |
| `ui-entrance--product-card-progressive-assemble` | Ficha de produto "se montando" | aproximação: mídia com `annotate: true` sobre o cartão + textos que entram por `delay` |

## Regras que valem sempre (das referências)

1. Um elemento dominante por plano.
2. A interface é ampliada até ficar nítida (75–90% da largura).
3. O texto fica numa área limpa, sem disputar espaço com a interface.
4. O movimento tem motivo e termina "pousado"; nada se mexe sem propósito.
5. O tempo é escalonado (`delay`): o título primeiro, a ênfase depois, a prova em seguida.
6. O fechamento tem a marca grande, a chamada curta e nenhuma interface atrás.
