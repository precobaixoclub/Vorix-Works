// Bolsão da CMKV — leva "Vitrine" (29/11/2026). O objetivo das peças é divulgar as camisetas e levar o público
// ao site (vorixworks.com/s/cmkv-wears): estampa real como protagonista e toda chamada aponta para o site.
// Substitui a leva anterior de perguntas de engajamento ("qual você repetiria amanhã?", medir com fita…).
// Fatos usados (site da marca): pronta entrega e personalização; estampa na frente, nas costas ou nos dois lados;
// modelos masculino, feminino e infantil; várias cores; tabela de medidas; atendimento no WhatsApp.
// Nada de preço, desconto, prazo ou estoque nas peças.
// Uso (container da API): node cmkv-vitrine-pack.mjs [--apply]  — sem --apply só lista o que faria.
import pg from "pg";
import { buildApiContainer } from "/app/dist/interfaces/api/di/container.js";
import { loadApiConfig } from "/app/dist/interfaces/api/config/api-config.js";
import { parseManualEditorialIdea } from "/app/dist/domain/editorial/editorial-idea.model.js";

const TENANT = "tenant-vorix";
const WORKSPACE = "workspace-cee-prelaunch-mv47cmfh";
const SITE = "vorixworks.com/s/cmkv-wears";
const SITE_LINE = `Veja no site: ${SITE} (link na bio).`;

// A arte é de vitrine: a peça real do catálogo vende sozinha. Sem preço, selo ou desconto; a chamada fica na legenda.
const PROMPT = [
  "Pôster vertical de moda da CMKV Wears com a camiseta REAL do catálogo como protagonista: estampa nítida, fiel à foto oficial, caimento natural.",
  "A peça está à venda: apresente como vitrine de marca (campanha de moda), sem preço, selo de desconto, etiqueta de loja ou grade de produtos.",
  "Quando houver mais de uma cor, a cor de destaque é a que veio primeiro nas referências; as outras aparecem como opção, menores.",
  "Título curto na arte. A chamada para o site fica na legenda. Identidade preta e dourada da marca, sem limitar as cores das roupas.",
].join(" ");

const single = (id, title, theme, body, cta, extra = {}) => ({
  id, format: "single_image", title, keyMessage: `${title}\n\n${body}`, category: extra.category ?? "Vitrine CMKV",
  commercialObjective: extra.objective ?? "Mostrar a estampa e levar o público ao site para escolher a sua.",
  targetAudience: extra.audience ?? "Quem procura camiseta com estampa marcante para o dia a dia.",
  concept: `${theme} ${body}`, approach: extra.approach ?? "Vitrine de estampa",
  visualDirection: extra.visual ?? "Campanha de moda com a camiseta real do catálogo em destaque, estampa legível no celular, luz de estúdio ou cenário que combine com o tema. Outras cores do modelo podem aparecer menores, como opção.",
  narrativeStructure: `${title} · ${body}`,
  caption: `${extra.caption ?? body}\n\n${cta} ${SITE_LINE}`, cta, priority: extra.priority ?? "normal", creativePrompt: PROMPT,
});

const carousel = (id, title, theme, slides, cta, extra = {}) => ({
  id, format: "carousel", title, keyMessage: title, category: extra.category ?? "Vitrine CMKV",
  commercialObjective: extra.objective ?? "Apresentar as estampas e cores e levar o público ao site.",
  targetAudience: extra.audience ?? "Quem procura camiseta com estampa marcante para o dia a dia.",
  concept: `${theme} ${slides.map((slide) => slide.body).join(" ")}`, approach: extra.approach ?? "Vitrine em sequência",
  visualDirection: extra.visual ?? "Sequência de campanha de moda com a camiseta real do catálogo: capa com a peça em destaque, detalhe da estampa de perto, a peça vestida e as cores disponíveis. Estampa sempre fiel e legível.",
  narrativeStructure: slides.map((slide) => slide.headline).join(" · "),
  carouselScript: slides, caption: `${extra.caption ?? slides.map((slide) => slide.body).join(" ")}\n\n${cta} ${SITE_LINE}`, cta,
  priority: extra.priority ?? "normal", creativePrompt: PROMPT,
});

const IDEAS = [
  // Estampas temáticas (as palavras do tema escolhem a peça certa do catálogo).
  carousel("CMKV-VITRINE-001", "Borboletas pra vestir", "Estampa de borboletas, leveza e transformação.", [
    { headline: "Borboletas pra vestir", body: "Traço fino, leveza no peito." },
    { headline: "De perto", body: "Cada borboleta com detalhe de verdade." },
    { headline: "No dia a dia", body: "Com jeans, saia ou bermuda." },
    { headline: "Escolha a sua cor", body: "A mesma estampa em várias cores no site." },
  ], "Escolha a sua no site.", { priority: "high" }),
  single("CMKV-VITRINE-002", "Fé que se veste", "Estampa de fé, Deus e gratidão.", "Uma frase de fé pra levar no peito todos os dias.", "Veja as estampas de fé no site.", { priority: "high" }),
  carousel("CMKV-VITRINE-003", "Gratidão no peito", "Estampas de fé, Deus e gratidão.", [
    { headline: "Gratidão no peito", body: "Estampas de fé com traço delicado." },
    { headline: "Pra todo dia", body: "No culto, no trabalho ou no passeio." },
    { headline: "Em várias cores", body: "Escolha o tom que é a sua cara." },
  ], "Veja a coleção de fé no site."),
  single("CMKV-VITRINE-004", "Pandas pra turma", "Estampa de pandas fofos, amizade e diversão.", "Pandas fofos pra quem leva a vida com bom humor.", "Escolha a sua no site."),
  single("CMKV-VITRINE-005", "Paris no peito", "Estampa de Paris, viagem e sonho.", "Pra quem sonha com a próxima viagem.", "Veja as cores no site."),
  single("CMKV-VITRINE-006", "Clima de verão", "Estampa de praia, verão e férias.", "Pé na areia, sol e uma camiseta leve.", "Escolha a sua pro verão no site.", { priority: "high" }),
  single("CMKV-VITRINE-007", "Limonada fresca", "Estampa de limões, verão e alegria.", "Uma estampa refrescante pros dias quentes.", "Veja as cores no site."),
  single("CMKV-VITRINE-008", "Amor estampado", "Estampa de coração, amor e carinho.", "Coração no peito pra quem gosta de demonstrar carinho.", "Escolha a sua no site."),
  carousel("CMKV-VITRINE-009", "Pra combinar a dois", "Estampas de amor para casal e namorados.", [
    { headline: "Pra combinar a dois", body: "Estampas de amor pra usar junto." },
    { headline: "Detalhe de perto", body: "Traço limpo, fácil de combinar." },
    { headline: "Cada um com sua cor", body: "Escolham as cores no site." },
  ], "Monte o par no site."),
  single("CMKV-VITRINE-010", "Atitude de onça", "Estampa de onça com coração, atitude e ousadia.", "Pra quem não passa despercebida.", "Veja no site."),
  single("CMKV-VITRINE-011", "Amor de pet", "Estampa de pets, cachorro, gato e patinhas.", "Pra quem tem o coração cheio de patinhas.", "Escolha a sua no site."),
  single("CMKV-VITRINE-012", "Do treino pra rua", "Estampa de academia, treino e motivação com humor.", "Uma estampa divertida pra quem não falta no treino.", "Veja no site."),
  single("CMKV-VITRINE-013", "Estilo western", "Estampa western, country e rodeio.", "Pra quem tem o country no estilo.", "Escolha a sua no site."),
  single("CMKV-VITRINE-014", "Girassol pra recomeçar", "Estampa de girassol, inspiração e propósito.", "Uma estampa que lembra de seguir em frente.", "Veja as cores no site."),
  single("CMKV-VITRINE-015", "Flores delicadas", "Estampa floral, natureza e delicadeza.", "Flores em traço fino pra deixar o look mais leve.", "Escolha a sua no site."),
  single("CMKV-VITRINE-016", "Seja você", "Estampa de borboleta, autoestima e autenticidade.", "Uma estampa pra lembrar quem você é.", "Veja no site."),
  // Natal (dezembro): presente e estampa natalina.
  single("CMKV-VITRINE-017", "Natal com humor", "Estampa de Natal divertida com trocadilho.", "Uma camiseta natalina pra animar a ceia.", "Garanta a sua no site.", { category: "Natal", priority: "high" }),
  carousel("CMKV-VITRINE-018", "Presente com a cara da pessoa", "Camiseta de presente em dezembro, com a estampa que combina com cada pessoa.", [
    { headline: "Presente com a cara da pessoa", body: "Escolha a estampa que combina com quem você ama." },
    { headline: "Fé, amor, pets, viagem", body: "Tem estampa pra cada jeito de ser." },
    { headline: "Masculino, feminino e infantil", body: "Modelos pra presentear a família toda." },
    { headline: "Escolha no site", body: "Estampas e cores no site da CMKV." },
  ], "Escolha o presente no site.", { category: "Presente", objective: "Posicionar a camiseta como presente de dezembro e levar ao site.", priority: "high" }),
  // Cores, modelos e personalização (o que o site oferece).
  carousel("CMKV-VITRINE-019", "Uma estampa, várias cores", "A mesma estampa disponível em várias cores.", [
    { headline: "Uma estampa, várias cores", body: "Você escolhe o tom." },
    { headline: "Claras ou escuras", body: "Cada cor muda o clima da estampa." },
    { headline: "Qual é a sua?", body: "Todas as cores estão no site." },
  ], "Veja todas as cores no site.", { approach: "Cores disponíveis" }),
  carousel("CMKV-VITRINE-020", "Pronta pra usar ou do seu jeito", "Camisetas à pronta entrega ou personalizadas com a sua arte.", [
    { headline: "Pronta pra usar ou do seu jeito", body: "Tem estampa pronta e tem personalização." },
    { headline: "Na frente, nas costas ou nos dois", body: "Você escolhe onde vai a arte." },
    { headline: "Com a sua ideia", body: "A CMKV faz a camiseta com a sua arte." },
  ], "Personalize a sua no site.", { category: "Personalização", objective: "Apresentar a personalização e levar ao site.", approach: "Como funciona" }),
  single("CMKV-VITRINE-021", "Sua ideia vira camiseta", "Personalização com a arte do cliente.", "Mande a sua arte e escolha modelo e cor.", "Personalize no site.", { category: "Personalização", objective: "Apresentar a personalização e levar ao site." }),
  carousel("CMKV-VITRINE-022", "Camiseta pra turma toda", "Camisetas personalizadas para turma, família e equipe.", [
    { headline: "Camiseta pra turma toda", body: "Família, amigos, equipe ou evento." },
    { headline: "A mesma arte, cada um com seu tamanho", body: "Modelos masculino, feminino e infantil." },
    { headline: "Monte o pedido", body: "Escolha a arte e as cores no site." },
  ], "Monte o pedido da turma no site.", { category: "Personalização", objective: "Atrair pedidos de grupo para personalização." }),
  single("CMKV-VITRINE-023", "Tem pra toda a família", "Modelos masculino, feminino e infantil.", "Estampas pra combinar do pequeno ao grande.", "Veja os modelos no site.", { category: "Modelos" }),
  carousel("CMKV-VITRINE-024", "Nossos favoritos", "Seleção das estampas favoritas da CMKV.", [
    { headline: "Nossos favoritos", body: "As estampas que mais saem." },
    { headline: "Detalhe que aparece", body: "Traço nítido, de perto e de longe." },
    { headline: "Leve a sua", body: "A seleção completa está no site." },
  ], "Veja a seleção no site.", { priority: "high" }),
  single("CMKV-VITRINE-025", "Seu tamanho certo", "Tabela de medidas de cada modelo no site.", "Confira a tabela de medidas antes de escolher.", "Veja a tabela no site.", { category: "Compra", objective: "Tirar a dúvida de tamanho e levar ao site." }),
  single("CMKV-VITRINE-026", "Dúvida? Chama no WhatsApp", "Atendimento pelo WhatsApp para modelos e personalização.", "A gente ajuda a escolher modelo, cor e estampa.", "Fale com a gente pelo site.", { category: "Atendimento", objective: "Levar ao atendimento e ao site." }),
  carousel("CMKV-VITRINE-027", "Estampa que conta quem você é", "Estampas de fé, amor, pets, viagem e humor.", [
    { headline: "Estampa que conta quem você é", body: "Fé, amor, viagem, pets, humor." },
    { headline: "Escolha o seu tema", body: "Cada estampa com detalhe de verdade." },
    { headline: "E a sua cor", body: "Várias cores pra cada estampa." },
  ], "Encontre a sua no site."),
  single("CMKV-VITRINE-028", "Básica, mas com estampa", "Camiseta confortável com estampa marcante.", "Conforto de básica com personalidade na estampa.", "Escolha a sua no site."),
  single("CMKV-VITRINE-029", "Look pronto em um minuto", "Camiseta estampada como peça principal do look.", "Camiseta, jeans e pronto: a estampa faz o resto.", "Veja as estampas no site."),
  single("CMKV-VITRINE-030", "Nova na coleção", "Estampa da coleção CMKV em destaque.", "Conheça uma das estampas da coleção.", "Veja a coleção no site."),
];

const apply = process.argv.includes("--apply");
const c = buildApiContainer(loadApiConfig());
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
try {
  const parsed = IDEAS.map(({ id, ...idea }) => parseManualEditorialIdea(idea, id));
  const { rows: old } = await db.query(`select id, external_id from editorial_ideas where tenant_id=$1 and workspace_id=$2 and status='available'
    and format in ('single_image','carousel') and external_id not like 'CMKV-VITRINE-%'`, [TENANT, WORKSPACE]);
  console.log(JSON.stringify({ apply, novas: parsed.length, arquivar: old.length }));
  if (apply) {
    await db.query(`update editorial_ideas set status='archived', status_changed_at=now(), updated_at=now() where id = any($1) and status='available'`, [old.map((row) => row.id)]);
    const result = await c.editorialIdeaRepository.importMany({ tenantId: TENANT, workspaceId: WORKSPACE, ideas: parsed });
    console.log(JSON.stringify({ importadas: result?.created ?? result?.imported ?? result }));
  }
} finally {
  await db.end();
}
process.exit(0);
