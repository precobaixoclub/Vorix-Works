// REPLANEJAMENTO DA TELA REAL (09/12/2026, RA-NOVA-2026-043 — autorização explícita do usuário, UMA chamada ao Diretor).
// Quando a pré-checagem determinística prova que a apresentação da tela planejada é inviável, o Diretor recebe a própria
// resposta (aprovada), os materiais oficiais e o diagnóstico MEDIDO, e replaneja SÓ a apresentação da interface: captura,
// proporção do aparelho, trecho, finalidade e o que é essencial ler. Conceito, direção, texto, paleta, logo e restrições
// não mudam — a direção da cena só pode mudar onde descreve o aparelho/tela (travas em applyScreenReplan). Puro — testado.
import { fullAdDirectorSchema } from "./design-studio.mjs";

export const screenReplanSchema = {
  type: "object", additionalProperties: false, required: ["answer", "essential_reasoning", "screen_insert", "image_prompt"],
  properties: {
    answer: { type: "string" },
    essential_reasoning: { type: "string" },
    screen_insert: fullAdDirectorSchema.properties.screen_insert,
    image_prompt: { type: "string" },
  },
};

const px = (value) => Math.round(Number(value) || 0);
const boxText = (box) => `x ${px(box.x)}–${px(box.x + box.w)}, y ${px(box.y)}–${px(box.y + box.h)} px`;

/** Fatos medidos pelo motor sobre a tela inviável (nada de opinião: posições, tamanhos e o veredito da conta). */
export function screenDiagnosisLines({ capture, insert, preflight, layout, frame = { w: 1080, h: 1350 } }) {
  const cw = Number(capture?.width) || 0, ch = Number(capture?.height) || 0;
  const box = insert?.box ?? {};
  const planned = { w: Number(box.w) * frame.w, h: Number(box.h) * frame.h };
  const aspect = planned.w > 0 ? planned.h / planned.w : 0;
  const roomW = aspect > 0 ? Math.min(cw, ch / aspect) : 0;
  const lines = [
    `Tela escolhida: ${capture?.key ?? insert?.material ?? "?"} (${cw}×${ch} px${capture?.devicePixelRatio ? `, densidade ${capture.devicePixelRatio}×` : ""}${capture?.form ? `, ${capture.form === "mobile" ? "celular" : "computador"}` : ""}). Caixa planejada: ${px(planned.w)}×${px(planned.h)} px do quadro 1080×1350 (proporção 1:${aspect.toFixed(2)}).`,
    `Veredito do motor: ${preflight?.reason ?? "inviável"}.`,
  ];
  if (roomW > 0) lines.push(`Nessa proporção, o MAIOR trecho possível desta captura tem ${px(roomW)}×${px(roomW * aspect)} px.`);
  const essential = (preflight?.essential ?? []).filter((item) => item.box);
  const elements = layout?.elements ?? [];
  if (essential.length) {
    lines.push(`Essenciais localizados na captura: ${essential.map((item) => {
      const holder = elements.find((element) => element.x <= item.box.x + 1 && element.y <= item.box.y + 1 && element.x + element.w >= item.box.x + item.box.w - 1 && element.y + element.h >= item.box.y + item.box.h - 1);
      return `"${item.text}" em ${boxText(item.box)}${holder ? ` (rótulo de um controle: o controle inteiro ocupa ${boxText(holder)} e não pode ser cortado)` : ""}`;
    }).join("; ")}.`);
    const top = Math.min(...essential.map((item) => item.box.y)), bottom = Math.max(...essential.map((item) => {
      const holder = elements.find((element) => element.x <= item.box.x + 1 && element.y <= item.box.y + 1 && element.x + element.w >= item.box.x + item.box.w - 1 && element.y + element.h >= item.box.y + item.box.h - 1);
      return holder ? holder.y + holder.h : item.box.y + item.box.h;
    }));
    if (essential.length > 1) lines.push(`Do topo do primeiro essencial ao fim do último (com o controle inteiro): ${px(bottom - top)} px de altura da captura.`);
  }
  const missing = (preflight?.essential ?? []).filter((item) => !item.box).map((item) => `"${item.text}"`);
  if (missing.length) lines.push(`Essenciais que a captura NÃO mostra (leitura principal e complementar): ${missing.join(", ")}.`);
  const images = layout?.images ?? [];
  if (images.length) lines.push(`Fotos dentro da captura (nunca partidas pela borda do trecho): ${images.map(boxText).join("; ")}.`);
  if (preflight?.plan?.minViewportWidth > 0) lines.push(`Menor tela em que o essencial fica legível sem cortes: ${px(preflight.plan.minViewportWidth)} px de largura no quadro.`);
  else lines.push("Nenhuma largura de tela resolve com este trecho, estes essenciais e esta proporção.");
  return lines;
}

/**
 * Pedido ao Diretor: a direção original (materiais, regras e telas como na chamada do conceito), a resposta aprovada, o
 * diagnóstico medido e o objetivo comercial. A decisão do que é essencial é dele — o motor só mede.
 */
export function screenReplanPrompt({ directionPrompt, original, diagnosis = [], imagesNote }) {
  const fullAd = original?.full_ad ?? {};
  const objective = [original?.objective, original?.benefit ? `benefício: ${typeof original.benefit === "string" ? original.benefit : original.benefit.main ?? JSON.stringify(original.benefit)}${original.benefit?.why ? ` (${original.benefit.why})` : ""}` : ""].filter(Boolean).join(" · ") || "a mensagem aprovada da peça";
  return [
    directionPrompt,
    "",
    "REPLANEJAMENTO DA TELA REAL — UMA única resposta, antes de qualquer gasto. A sua direção abaixo está APROVADA: conceito, objetivo comercial, benefício, direção artística, identidade visual, textos publicitários, plano do logo e restrições comerciais NÃO mudam. A pré-checagem determinística do motor (medidas reais da captura, a mesma conta que valida a peça pronta) provou que a APRESENTAÇÃO DA INTERFACE planejada não é viável. Replaneje SÓ essa apresentação.",
    "",
    "SUA RESPOSTA APROVADA (vale tudo, menos a tela que se mostrou inviável):",
    JSON.stringify({ chosen: original?.chosen, copy: original?.copy, mustShow: original?.mustShow, full_ad: fullAd }, null, 1),
    "",
    "DIAGNÓSTICO MEDIDO PELO MOTOR:",
    ...diagnosis.map((line) => `- ${line}`),
    "",
    `OBJETIVO COMERCIAL DESTA PEÇA: ${objective}`,
    "A interface deve CONTRIBUIR para essa mensagem — não obrigar a peça a uma composição desproporcional só para mostrar elementos secundários. Reavalie com liberdade: qual captura oficial (S1, S2…) mostra melhor o benefício, a proporção e o tamanho do aparelho na cena, o trecho mostrado e QUAIS frases da interface precisam mesmo ser lidas. Questione em especial se um botão de ação declarado como essencial precisa ser LEGÍVEL para esta mensagem ou se ele pode aparecer como parte da experiência sem ser essencial. A decisão é sua; justifique em essential_reasoning.",
    "REGRAS QUE O MOTOR CONFERE DE NOVO ANTES DO GASTO: nada de interface inventada; a captura é colada exata; trecho que parte frase, botão/controle ou foto é ajustado ou recusado; cada frase declarada em essential precisa existir na captura e ficar com ≥ 12,5 px na arte; caixa (box) em frações do quadro 4:5 e trecho (crop) em frações da captura, na MESMA proporção; texto da interface pequeno só como demonstração.",
    "image_prompt: devolva a MESMA direção da cena, palavra por palavra, mudando SOMENTE o que descreve o aparelho/a tela (posição, tamanho, orientação, como é segurado) quando a nova apresentação exigir. Textos entre aspas, paleta, luz, fita, mãos, flores, hierarquia e acabamento ficam idênticos. Se nada precisar mudar, devolva-a idêntica.",
    imagesNote ?? "",
    "Responda: answer (1–3 frases: como a nova apresentação serve à mensagem), essential_reasoning (o que precisa ser lido e por quê — inclusive o que deixou de ser essencial), screen_insert (completo) e image_prompt.",
  ].filter((line) => line !== undefined).join("\n");
}

const words = (text) => String(text ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").match(/[a-z0-9]+/g) ?? [];
const quotes = (text) => [...String(text ?? "").matchAll(/["“”]([^"“”]{2,})["“”]/g)].map((match) => match[1].trim()).sort();
/** Fração das palavras da direção original que continuam, na ordem, na nova (LCS / tamanho da original). */
export function directionKept(before, after) {
  const a = words(before), b = words(after);
  if (!a.length) return 1;
  let prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i += 1) {
    const row = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j += 1) row[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], row[j - 1]);
    prev = row;
  }
  return prev[b.length] / a.length;
}

/** Mínimo da direção original que precisa continuar igual (a cena muda só onde descreve o aparelho). */
export const DIRECTION_KEPT_MIN = 0.8;

/**
 * Aplica a resposta à direção em vigor. Recusa (sem aplicar nada): tela sem uso, sem caixa/trecho, texto entre aspas
 * diferente do aprovado, ou direção da cena reescrita além do aparelho (menos de 80% das palavras mantidas, em ordem).
 */
export function applyScreenReplan(directed, reply) {
  const insert = reply?.screen_insert;
  const refused = [];
  if (!insert?.use) refused.push("a resposta não mostra a tela real (o conceito aprovado a usa)");
  if (!insert?.box || !insert?.crop || !(insert.box.w > 0 && insert.box.h > 0 && insert.crop.w > 0 && insert.crop.h > 0)) refused.push("caixa ou trecho sem medida");
  const before = String(directed?.image_prompt ?? ""), after = String(reply?.image_prompt ?? "").trim() || before;
  const kept = directionKept(before, after);
  if (JSON.stringify(quotes(before)) !== JSON.stringify(quotes(after))) refused.push("a direção da cena mudou os textos entre aspas aprovados");
  if (kept < DIRECTION_KEPT_MIN) refused.push(`a direção da cena foi reescrita além do aparelho (${Math.round(kept * 100)}% mantida; mínimo ${Math.round(DIRECTION_KEPT_MIN * 100)}%)`);
  if (refused.length) return { ok: false, refused, kept };
  return { ok: true, kept, directed: { ...directed, screen_insert: insert, image_prompt: after }, changed: { screen: JSON.stringify(insert) !== JSON.stringify(directed?.screen_insert), direction: after !== before } };
}
