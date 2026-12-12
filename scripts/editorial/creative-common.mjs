// REGRAS CRIATIVAS COMPARTILHADAS (12/12/2026): Diretor Criativo e estúdio recebem EXATAMENTE o mesmo texto de
// capacidades e restrições. A perícia PBC × CMKV mostrou instruções opostas — o Diretor ouvia "foto inteira, cartão de
// foto" e o estúdio "nada de ficha/cartão, recorte a estampa, use TODOS os materiais" — e o estúdio desmontou o conceito.
// Valem para qualquer empresa e segmento; nada aqui é regra de uma marca.

/** Fidelidade de produto físico: o que o sistema faz e o que nunca faz (Diretor e estúdio). */
export const PRODUCT_PHOTO_RULE = "FOTOS DE PRODUTO = fotos oficiais do catálogo como estão (em geral um modelo vestindo a peça, com o fundo da foto): a PEÇA não é recortada do modelo, não é pendurada, não flutua, não é dobrada e o fundo não é trocado; estampa, cores e marca nunca são redesenhadas. Quando listados nos materiais, o RECORTE DA ESTAMPA (print_cutout) e o CLOSE (detail) já vêm preparados e podem ser animados. Dentro disso o repertório é livre: câmera sobre a foto, detalhe da estampa, cores, estampas e modelos diferentes do catálogo elegível, a loja real navegada, comparação, ritmo e storytelling.";

/** Linguagem de anúncio (Diretor e estúdio): o que evitar, sem obrigar quantidade de efeitos. */
export const COMMERCIAL_LANGUAGE_RULE = "LINGUAGEM DE ANÚNCIO: evite cara de documento (ficha, formulário, tabela de campos) e de apresentação de slides (a mesma foto com texto entrando e saindo por corte seco). Varie enquadramento, escala ou movimento quando o conceito pedir; simplicidade INTENCIONAL é válida (um plano bem feito vale mais que muitos efeitos). Use os materiais que servem ao conceito — não é preciso usar todos.";

/** O estúdio executa o conceito; mudar a proposta exige registro (o registro vai para a revalidação). */
export const CONCEPT_CHANGE_RULE = "CONCEITO: execute o conceito escolhido com liberdade técnica total (componentes, câmera, ritmo, código próprio). Se precisar DESCARACTERIZAR a proposta publicitária (trocar o gancho, a história ou o recurso visual central), não faça em silêncio: descreva em conceptChange o que mudou e por quê — a mudança é revalidada (julgamento e aprovação humana). Sem mudança de proposta, conceptChange = \"\".";

/** Referências do cliente: enriquecem, não são requisito. */
export const REFERENCES_RULE = "REFERÊNCIAS: comerciais enviados pelo cliente, quando existirem, inspiram a linguagem (nunca copie textos, marcas nem estrutura); sem referências, crie a linguagem a partir da marca, do produto, do objetivo e dos materiais reais — nunca invente material real.";

/** Componentes do kit além das receitas básicas (para o estúdio saber onde procurar; sem obrigação de uso). */
export const KIT_FAMILIES_LINE = "REPERTÓRIO DO KIT (/kit/src/lib/vorix — leia só o que for usar): recipes.tsx (Shot com transições por movimento, CameraMove, DetailZoom, PrintReveal, Compare, Title, TextWindow, NumberRoll, Spot, FocusRing, CursorTap, LogoLockup, Backdrop, FlashCut, useBeats/beatPulse); device.tsx (DeviceScreen: tela ou gravação real dentro de aparelho com perspectiva); families/moda.tsx (Stage, PhotoBokeh, LightSweep, EditorialType, ModaHero, ModaDetalhe, ModaComparar, ModaEstampa, ModaColecao, ModaFechamento); families/camadas.tsx (PecaCamadas, ArteVirandoPeca, ArtesEmRitmo, DrawOn); families/campanha.tsx (CampImpacto, CampRevelacao, CampRitmo, CampManifesto, CampAssinatura). Ferramentas, não modelos: componha, adapte ou escreva o seu.";
