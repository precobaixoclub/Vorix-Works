import Link from "next/link";
import type React from "react";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicHeader } from "@/components/public/PublicHeader";

export const metadata = {
  title: "Política de Privacidade | Vorix Works",
  description: "Política de privacidade do aplicativo Vorix Works.",
};

export default function PrivacyPage() {
  return (
    <main className="min-h-dvh bg-background text-foreground">
      <PublicHeader />
      <LegalArticle title="Política de Privacidade" updated="09 de dezembro de 2026">
        <p>Esta Política de Privacidade explica como o aplicativo <strong>Vorix Works</strong> coleta, usa, armazena, compartilha e exclui dados pessoais. O Vorix Works é uma plataforma on-line, disponível em vorixworks.com, que reúne ferramentas de marketing, criação e publicação de conteúdo, atendimento, CRM e resultados com apoio de inteligência artificial.</p>
        <Section title="Definições">
          Nesta política: <strong>&quot;Vorix Works&quot;</strong>, <strong>&quot;nós&quot;</strong>, <strong>&quot;nos&quot;</strong>, <strong>&quot;nosso(s)&quot;</strong> e <strong>&quot;nossa(s)&quot;</strong> referem-se ao Vorix Works, o aplicativo e a plataforma Vorix Works, e à equipe responsável por operá-los em vorixworks.com. <strong>&quot;Você&quot;</strong> e <strong>&quot;usuário&quot;</strong> referem-se à pessoa que cria uma conta, acessa ou usa o Vorix Works. <strong>&quot;Workspace&quot;</strong> é o espaço de trabalho onde ficam as marcas, os conteúdos e as integrações de um cliente. <strong>&quot;Plataformas conectadas&quot;</strong> são serviços de terceiros que você autoriza o Vorix Works a acessar, como TikTok, YouTube, Google, Meta (Instagram e Facebook) e WhatsApp.
        </Section>
        <Section title="Dados que coletamos">Coletamos: (a) dados de cadastro, como nome, e-mail e senha cifrada; (b) informações do workspace e das marcas, como nome, identidade visual e materiais enviados; (c) conteúdos que você cria, envia, aprova ou agenda; (d) registros técnicos e operacionais, como data e hora de acesso, ações realizadas e erros; (e) dados de atendimento e de clientes que você cadastra no CRM; e (f) dados retornados pelas plataformas conectadas, somente quando você autoriza uma integração, conforme as seções específicas abaixo.</Section>
        <Section title="Como usamos os dados">Usamos os dados para: criar e autenticar sua conta; operar o workspace; conectar as contas externas que você autoriza; criar, agendar e publicar os conteúdos que você aprovou; prestar suporte; registrar auditoria e segurança; prevenir fraude e abuso; melhorar a estabilidade do serviço; e cumprir obrigações legais. Não usamos os dados das plataformas conectadas para publicidade nem para treinar modelos de inteligência artificial.</Section>
        <Section title="Base legal">Tratamos dados pessoais de acordo com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018 — LGPD), com base na execução do contrato com você, no seu consentimento (por exemplo, ao conectar uma plataforma), no cumprimento de obrigações legais e no nosso legítimo interesse em manter a segurança e o funcionamento do serviço.</Section>
        <Section title="Compartilhamento">Compartilhamos dados apenas quando necessário para executar uma ação que você solicitou: por exemplo, com a plataforma conectada para publicar um conteúdo, com provedores de infraestrutura e de hospedagem, com provedores de inteligência artificial contratados para gerar o conteúdo pedido, com o processador de pagamentos e com autoridades quando exigido por lei. Esses prestadores tratam os dados somente para essas finalidades. Não vendemos dados pessoais.</Section>
        <Section title="Dados do TikTok">
          Ao conectar uma conta do TikTok em Marketing → Redes sociais → Integrações, o Vorix Works usa o Login Kit e a Content Posting API do TikTok, com as permissões &quot;user.info.basic&quot; e &quot;video.publish&quot;. Com &quot;user.info.basic&quot;, recebemos o identificador da conta (open_id), o nome de exibição e a foto de perfil, usados para mostrar qual conta está conectada. Com &quot;video.publish&quot;, enviamos ao TikTok, somente quando você publica ou agenda, o vídeo ou as imagens, a legenda e as opções de publicação que você escolheu, como o nível de privacidade. Também consultamos as informações do criador fornecidas pelo TikTok para exibir as opções de publicação permitidas para a conta. O TikTok retorna a identificação da publicação, usada para acompanhar o resultado. Os tokens de acesso e de renovação ficam guardados no servidor, cifrados com AES-256-GCM, vinculados ao workspace da integração, e nunca são enviados ao navegador. Não lemos mensagens, seguidores nem outros conteúdos da sua conta do TikTok, e não usamos esses dados para publicidade. Ao desconectar a conta pelo Vorix Works, solicitamos ao TikTok a revogação da autorização e apagamos os tokens. Você também pode remover o acesso nas configurações de segurança do aplicativo TikTok. O tratamento de dados pelo TikTok é descrito na <a href="https://www.tiktok.com/legal/page/global/privacy-policy/pt-BR" className="font-medium text-primary hover:underline" target="_blank" rel="noreferrer">Política de Privacidade do TikTok</a>.
        </Section>
        <Section title="Dados do Google (Google Calendar e Google Meet)">
          Quando você conecta sua conta Google em Meetings → Integrações, o Vorix Works pede somente: o seu e-mail (para mostrar qual conta está conectada), os eventos da sua agenda (permissão &quot;calendar.events&quot;), a lista das suas agendas, só para você escolher qual sincronizar (permissão &quot;calendar.calendarlist.readonly&quot;), e as transcrições do Google Meet das suas reuniões (permissão &quot;meetings.space.readonly&quot;). Usamos esses dados apenas para exibir e sincronizar sua agenda dentro do Vorix Works, agendar a gravação das reuniões conforme a regra que você escolher e gerar o resumo das reuniões a partir da transcrição. Os tokens de acesso são guardados criptografados (AES-256-GCM) e cada pessoa vê só a própria conexão. A transcrição é enviada ao provedor de IA contratado apenas para gerar o resumo pedido, sem uso para treinar modelos. Não vendemos esses dados, não os usamos para publicidade e nenhuma pessoa os lê, exceto com o seu consentimento, por segurança ou por obrigação legal. Você pode desconectar a qualquer momento: o acesso é revogado no Google e as credenciais são apagadas. Para excluir eventos e transcrições já importados, use o contato abaixo.
        </Section>
        <Section title="Dados do Google (YouTube Shorts)">
          Ao conectar um canal em Marketing → Redes sociais → Integrações, o Vorix Works usa os serviços da API do YouTube para obter o identificador, o nome e a imagem do canal e consultar o resultado das publicações autorizadas. Para publicar agora ou no horário que você definiu, enviamos ao YouTube o vídeo e as informações da publicação, como título, descrição e visibilidade. O YouTube retorna a identificação do vídeo, usada para exibir o link e acompanhar a publicação. O tratamento desses dados pelo Google é descrito na <a href="https://policies.google.com/privacy?hl=pt-BR" className="font-medium text-primary hover:underline" target="_blank" rel="noreferrer">Política de Privacidade do Google</a>.
        </Section>
        <Section title="Como protegemos os dados do YouTube">
          A comunicação com o Google e o YouTube usa HTTPS. Os tokens de acesso e de renovação ficam no servidor, em um cofre de credenciais com criptografia AES-256-GCM. Os tokens ficam vinculados ao espaço de trabalho da integração e são usados no servidor, sem serem enviados ao navegador. O acesso à integração é controlado pelas permissões do espaço de trabalho.
        </Section>
        <Section title="Retenção e exclusão dos dados do YouTube">
          O Vorix Works guarda as credenciais enquanto o canal permanece conectado. Ao desconectar o canal pelo Vorix Works, a integração para de publicar, solicita a revogação da autorização ao Google e apaga os tokens do cofre. Os agendamentos, o histórico de publicações e os registros da conexão podem permanecer no espaço de trabalho após a desconexão. Para solicitar a exclusão dos dados do YouTube armazenados pelo Vorix Works, siga as <Link href="/data-deletion" className="font-medium text-primary hover:underline">instruções de exclusão</Link> e identifique o canal e o espaço de trabalho. Você também pode revogar o acesso do Vorix Works em <a href="https://security.google.com/settings/security/permissions" className="font-medium text-primary hover:underline" target="_blank" rel="noreferrer">Conexões da sua Conta do Google</a>. Vídeos já publicados podem ser gerenciados pelo titular do canal no YouTube Studio.
        </Section>
        <Section title="Uso limitado">O uso e a transferência, para qualquer outro aplicativo, de informações recebidas das APIs do Google seguem a <a href="https://developers.google.com/terms/api-services-user-data-policy" className="font-medium text-primary hover:underline" target="_blank" rel="noreferrer">Política de Dados do Usuário dos Serviços de API do Google</a>, incluindo os requisitos de Uso Limitado.</Section>
        <Section title="Segurança">Usamos conexões HTTPS, criptografia das credenciais das integrações (AES-256-GCM), controle de acesso por workspace e por permissão, e registros de auditoria. Nenhum sistema é totalmente imune a falhas; caso ocorra um incidente de segurança relevante, avisaremos os afetados e as autoridades conforme a lei.</Section>
        <Section title="Retenção">Mantemos os dados enquanto sua conta ou o workspace estiver ativo e pelo tempo necessário para prestar o serviço, cumprir obrigações legais, resolver disputas e garantir a segurança. As credenciais de uma plataforma conectada são apagadas quando a conta é desconectada. Depois do encerramento da conta, removemos ou anonimizamos os dados em prazo razoável, salvo quando a lei exigir a guarda.</Section>
        <Section title="Seus direitos">Nos termos da LGPD, você pode pedir confirmação do tratamento, acesso, correção, anonimização, portabilidade e exclusão dos seus dados, informações sobre compartilhamento, e revogar o consentimento a qualquer momento — por exemplo, desconectando uma plataforma. Para exercer esses direitos, use o contato abaixo.</Section>
        <Section title="Exclusão de dados">Você pode solicitar a exclusão de dados pelo contato abaixo ou pela página de instruções em <Link href="/data-deletion" className="font-medium text-primary hover:underline">/data-deletion</Link>.</Section>
        <Section title="Crianças e adolescentes">O Vorix Works é destinado a empresas e profissionais e não é direcionado a menores de 18 anos. Não coletamos intencionalmente dados de crianças.</Section>
        <Section title="Alterações desta política">Podemos atualizar esta política. A data da versão em vigor aparece no topo desta página e, quando a mudança for relevante, avisaremos os usuários pela plataforma ou por e-mail.</Section>
        <Section title="Contato">Solicitações sobre privacidade e sobre seus dados no Vorix Works podem ser enviadas para <a href="mailto:privacidade@vorixworks.com" className="font-medium text-primary hover:underline">privacidade@vorixworks.com</a>.</Section>
      </LegalArticle>
      <PublicFooter />
    </main>
  );
}

function LegalArticle({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <article className="mx-auto max-w-3xl px-4 py-14 text-sm leading-6 text-muted-foreground sm:px-6">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Atualizado em {updated}</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground">{title}</h1>
      <div className="mt-8 space-y-7">{children}</div>
    </article>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h2 className="text-lg font-semibold text-foreground">{title}</h2><p className="mt-2">{children}</p></section>;
}
