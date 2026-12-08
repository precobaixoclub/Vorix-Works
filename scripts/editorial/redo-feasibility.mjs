// VIABILIDADE DA REFAÇÃO (07/12/2026, refação RAA-049): a leitura do motivo confere, na MESMA chamada, se o pedido pode
// ser atendido com os materiais da Biblioteca e as ferramentas desta execução. Puro (testado). JavaScript puro (host).

/**
 * Linhas de VIABILIDADE da leitura da refação (puro, testado): materiais da Biblioteca e ferramentas desta execução. Vale
 * para qualquer marca e formato — o inventário e as capacidades vêm do cadastro e do provedor, nada é fixo por pauta.
 */
export function feasibilityLines(inventory, { imageGeneration }) {
  const items = (Array.isArray(inventory) ? inventory : []).slice(0, 60).map((item) => `- ${item.name}${item.type ? ` (${item.type})` : ""}${item.notes ? ` — ${item.notes}` : ""}`);
  return [
    ``,
    `VIABILIDADE — antes de qualquer produção, confira se a correção pedida PODE ser feita por inteiro com o que existe:`,
    items.length ? [`Materiais da Biblioteca da marca:`, ...items].join("\n") : `Materiais da Biblioteca da marca: nenhum cadastrado.`,
    `Também disponíveis: a própria arte reprovada (e o código dela), o logo oficial e as fotos oficiais dos produtos do catálogo da marca.`,
    `Ferramentas desta execução: gerar fotografia nova: ${imageGeneration ? "sim" : "NÃO"}; desenhar em código (ilustração vetorial, formas, tipografia, recorte e composição com os materiais): sim; editar o conteúdo de uma captura real do produto (trocar a foto, o texto ou os dados dentro da tela): não — a tela real é sempre a captura; banco de imagens licenciadas: não configurado.`,
    `- needs: o que a correção EXIGE para atender o pedido por inteiro (1 a 4 itens, no sentido literal do cliente — se ele pediu "foto", desenho não atende; se pediu "mais destaque", nenhum material novo é exigido). Para cada item: what, available (true se um material listado ou uma ferramenta disponível entrega exatamente isso) e source (o nome do material ou da ferramenta; "" se nenhum).`,
    `- blocked: "" quando tudo em needs está disponível; senão, uma frase com o impedimento. Não bloqueie por gosto nem quando um material ou uma ferramenta disponível atende ao pedido por inteiro; nunca proponha trocar o pedido por outra ideia.`,
    `- materialRequest: se blocked, a mensagem curta ao cliente pedindo exatamente o que falta (o que é e as características essenciais, ex.: "uma fotografia realista de um casal feliz vestido de noivos, na vertical"); senão "".`,
  ];
}

/** Impedimento comprovado pela leitura (puro): só vale com um item exigido indisponível e o pedido ao cliente escrito. */
export function redoImpediment(output) {
  const needs = Array.isArray(output?.needs) ? output.needs : [];
  const blocked = typeof output?.blocked === "string" ? output.blocked.trim() : "";
  const request = typeof output?.materialRequest === "string" ? output.materialRequest.trim() : "";
  if (!blocked || !request || !needs.some((item) => item?.available === false)) return undefined;
  return { blocked: blocked.slice(0, 300), request: request.replace(/\s+/g, " ").slice(0, 400), missing: needs.filter((item) => item?.available === false).map((item) => String(item.what ?? "").slice(0, 160)) };
}

/**
 * RETOMADA COM MATERIAL (puro, testado): a refação esperava material e a Biblioteca recebeu material novo ou atualizado.
 * A leitura recebe o pedido feito ao cliente e as imagens desses materiais (anexadas depois da arte reprovada, na ordem),
 * para conferir se AGORA a correção pode ser feita — o nome do material não diz o que a tela passou a mostrar.
 */
export function materialResumeLines(material, firstImage) {
  const fresh = Array.isArray(material?.fresh) ? material.fresh : [];
  if (!material?.request) return [];
  let index = firstImage;
  const listed = fresh.map((item) => `- ${item.name}${item.image ? ` (imagem ${index++} anexada)` : " (sem imagem)"}`);
  return [
    ``,
    `RETOMADA: esta refação estava parada esperando material. Pedido feito ao cliente: "${material.request}".`,
    listed.length ? [`Materiais novos ou atualizados na Biblioteca desde o pedido:`, ...listed].join("\n") : `Nenhum material novo identificado.`,
    `Olhe as imagens desses materiais: se uma delas atende ao pedido (ex.: a captura real agora mostra o que o cliente pediu), use-a em needs (available true, source = o nome) e não bloqueie; bloqueie de novo só se ainda faltar o essencial.`,
  ];
}
