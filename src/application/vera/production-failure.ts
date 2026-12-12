/**
 * INTERPRETAÇÃO DAS FALHAS DE PRODUÇÃO (12/12/2026). O motor criativo devolve o motivo técnico (PREFLIGHT, QUALITY_GATE,
 * códigos e notas) — ele fica guardado no pedido (production_requests.error) e no resultado da tarefa, para auditoria.
 * O cliente recebe só a explicação em linguagem natural e o caminho para resolver. Determinístico (sem chamada à IA):
 * a Vera usa a explicação no contexto para propor a solução concreta quando o cliente responder.
 * Nada aqui muda critério dos motores: é leitura do motivo que eles já devolvem.
 */
export type ProductionFailureCategory =
  | "dado_nao_comprovado" | "promessa_nao_comprovada" | "qualidade_comercial" | "qualidade_visual" | "qualidade"
  | "material_pendente" | "pauta_vencida" | "aprovacao_desligada" | "video_pausado" | "ideia_indisponivel"
  | "sem_horario" | "interrompida" | "limite_de_uso" | "refacao_nao_comprovada" | "conferencia_da_pauta" | "tecnica";

export type ProductionFailureExplanation = {
  category: ProductionFailureCategory;
  /** O que aconteceu, em linguagem natural (sem código interno). */
  explanation: string;
  /** Como resolver (nunca dispara produção: só propõe). */
  suggestion: string;
};

/** Trecho citado entre aspas no motivo técnico (ex.: o preço que não estava comprovado). */
function quoted(text: string): string | undefined {
  const match = text.match(/["“«]([^"”»]{2,80})["”»]/);
  return match?.[1]?.trim();
}

/** Frase de crítica do revisor (já em linguagem natural), sem notas e códigos. */
function reviewerCritique(text: string): string | undefined {
  const match = text.match(/problema (?:comercial|visual|de arte|de comunica[cç][aã]o|da arte)\s*:\s*([^]*?)(?:\)\s*—|\s+—\s+[A-Z_]{4,}|$)/i);
  const critique = match?.[1]?.replace(/\s+/g, " ").replace(/[\s—)]+$/, "").replace(/\s+—\s+/g, ". ").trim();
  return critique && critique.length >= 10 ? critique.slice(0, 260) : undefined;
}

/** Remove códigos internos que possam ter sobrado (MAIÚSCULAS_COM_SUBLINHADO, notas "(mín. 7)"). */
export function withoutInternalCodes(text: string): string {
  return text
    .replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b:?/g, "")
    .replace(/\((?:[^()]*\bm[ií]n\.\s*\d[^()]*)\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .trim();
}

export function explainProductionFailure(error: string | undefined): ProductionFailureExplanation {
  const raw = String(error ?? "").trim();
  const text = raw.replace(/\s+/g, " ");
  const item = quoted(text);

  if (/promessa/i.test(text) && /(n[aã]o est[aá] na pauta|sem respaldo|n[aã]o comprovad)/i.test(text)) {
    return {
      category: "promessa_nao_comprovada",
      explanation: `O texto da peça ia prometer algo${item ? ` ("${item}")` : ""} que não estava confirmado na pauta. Para não publicar promessa sem garantia, o motor parou antes de produzir.`,
      suggestion: "Se a condição for real, me diga os detalhes (o que vale, até quando) que eu registro na pauta; se não, fazemos a peça sem essa promessa.",
    };
  }
  if (/INTEGRIDADE_CONCEITO|n[aã]o est[aá] na pauta nem nos fatos|informa[cç][aã]o n[aã]o comprovada|sem respaldo|nao_comprovada/i.test(text)) {
    const isPrice = /pre[cç]o|R\$|\d+,\d{2}/i.test(item ?? text);
    return {
      category: "dado_nao_comprovado",
      explanation: `O texto da peça ia citar ${isPrice ? "um preço" : "uma informação"}${item ? ` ("${item}")` : ""} que não estava confirmado na pauta. Para não publicar dado sem comprovação, o motor parou${/PREFLIGHT|antes da produ[cç][aã]o/i.test(text) ? " antes de produzir a arte" : " e a peça não seguiu"}.`,
      suggestion: isPrice
        ? "Posso consultar as ofertas reais disponíveis agora, colocar na pauta com a data da consulta e pedir de novo, ou fazemos a peça sem citar preços."
        : "Posso conferir esse dado nas fontes da empresa e registrar na pauta, ou fazemos a peça sem essa informação.",
    };
  }
  if (/QUALITY_GATE|Quality Gate|QUALIDADE_MINIMA|reprovad[ao] (?:na|pela) revis/i.test(text)) {
    const critique = reviewerCritique(text);
    const weakCta = /chamada|\bcta\b/i.test(critique ?? "");
    const commercial = /problema comercial/i.test(text) || weakCta || (!critique && /comercial|persuas/i.test(text));
    const visual = /arte|visual|legib|leg[ií]v|paleta|contraste|composi/i.test(critique ?? text);
    if (commercial) {
      return {
        category: "qualidade_comercial",
        explanation: `A arte foi feita, mas a revisão de qualidade barrou antes de chegar a você. ${critique ? `O revisor apontou: ${withoutInternalCodes(critique)}` : "A peça ficou fraca do ponto de vista comercial."}`,
        suggestion: weakCta
          ? `A saída é uma chamada mais concreta${item ? ` que "${item}"` : ""}: dizer o que a pessoa encontra e por que vale clicar. Posso reescrever a chamada na pauta e te mostrar antes de pedir uma nova produção.`
          : "Posso reforçar a mensagem principal na pauta (benefício claro para quem vê) e te mostrar antes de pedir uma nova produção.",
      };
    }
    if (visual) {
      return {
        category: "qualidade_visual",
        explanation: `A arte foi feita, mas a revisão de qualidade barrou antes de chegar a você. ${critique ? `O revisor apontou: ${withoutInternalCodes(critique)}` : "O resultado visual ficou abaixo do padrão."}`,
        suggestion: "Posso ajustar a direção visual da pauta (o que precisa aparecer e como) e te mostrar antes de pedir uma nova produção.",
      };
    }
    return {
      category: "qualidade",
      explanation: `A arte foi feita, mas a revisão de qualidade barrou antes de chegar a você.${critique ? ` O revisor apontou: ${withoutInternalCodes(critique)}` : ""}`,
      suggestion: "Posso ajustar a pauta no ponto apontado e te mostrar antes de pedir uma nova produção.",
    };
  }
  if (/MATERIAL_PENDENTE|falta (?:de )?material|pede material|sem (?:a )?foto|captura/i.test(text)) {
    return {
      category: "material_pendente",
      explanation: "Para fazer a peça como a pauta pede, faltou material (foto, print ou vídeo) que a Vorix ainda não tem.",
      suggestion: "Se você me mandar o material por aqui, eu guardo na Biblioteca e peço de novo; ou ajusto a pauta para não depender dele.",
    };
  }
  if (/PAUTA_VENCIDA|vencid|passou da validade|fora da validade/i.test(text)) {
    return { category: "pauta_vencida", explanation: "A data da pauta já passou, então o motor não produziu.", suggestion: "Posso atualizar a data ou o tema da pauta e pedir de novo." };
  }
  if (/aprova[cç][aã]o pelo WhatsApp n[aã]o est[aá] ligada/i.test(text)) {
    return { category: "aprovacao_desligada", explanation: "A aprovação pelo WhatsApp está desligada nesta empresa, e nada é produzido sem ela.", suggestion: "Ligando a aprovação pelo WhatsApp na Vorix, eu peço de novo." };
  }
  if (/v[ií]deo sob demanda pausado/i.test(text)) {
    return { category: "video_pausado", explanation: "A produção de vídeo sob demanda está pausada no momento.", suggestion: "Posso transformar a ideia em imagem ou carrossel, ou guardar o pedido de vídeo para quando voltar." };
  }
  if (/ideia n[aã]o existe|n[aã]o est[aá] mais dispon[ií]vel|mudou de formato/i.test(text)) {
    return { category: "ideia_indisponivel", explanation: "A ideia mudou depois do pedido (foi usada, arquivada ou trocou de formato).", suggestion: "Posso conferir a ideia no Bolsão e pedir de novo com ela atualizada." };
  }
  if (/hor[aá]rio editorial livre/i.test(text)) {
    return { category: "sem_horario", explanation: "Não havia horário editorial livre nos próximos 7 dias para essa peça.", suggestion: "Posso pedir com uma data específica para publicar ou liberar um horário reagendando outra publicação." };
  }
  if (/interrompida antes de terminar|tempo limite|timeout/i.test(text)) {
    return { category: "interrompida", explanation: "A produção foi interrompida antes de terminar (o motor passou do tempo).", suggestion: "Se quiser, peço de novo; costuma ser pontual." };
  }
  if (/cota|quota|limite (?:di[aá]rio|mensal|de uso|financeiro)|teto (?:di[aá]rio|mensal|global|acumulado)|or[cç]amento|budget|sem folga/i.test(text)) {
    return { category: "limite_de_uso", explanation: "O motor criativo atingiu o limite de uso configurado para agora.", suggestion: "A produção volta quando o limite renovar; posso deixar combinado para pedir de novo nesse momento." };
  }
  if (/REFACAO_NAO_COMPROVADA/i.test(text)) {
    return { category: "refacao_nao_comprovada", explanation: "A refação não conseguiu comprovar que corrigiu o ponto pedido, então não foi enviada.", suggestion: "Posso detalhar melhor o ajuste na pauta e pedir de novo." };
  }
  if (/PREFLIGHT|IMPEDIMENTO/i.test(text)) {
    return {
      category: "conferencia_da_pauta",
      explanation: `A conferência antes da produção encontrou um problema na pauta${item ? ` ("${item}")` : ""}, então o motor parou antes de gastar com a arte.`,
      suggestion: "Posso revisar a pauta nesse ponto e te mostrar antes de pedir de novo.",
    };
  }
  return {
    category: "tecnica",
    explanation: "A produção parou por um problema técnico do motor criativo (o detalhe ficou registrado para a equipe).",
    suggestion: "Posso pedir de novo quando você quiser.",
  };
}
