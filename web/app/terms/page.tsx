import Link from "next/link";
import type React from "react";
import { PublicFooter } from "@/components/public/PublicFooter";
import { PublicHeader } from "@/components/public/PublicHeader";

export const metadata = {
  title: "Termos de Serviço | Vorix Works",
  description: "Termos de serviço do aplicativo Vorix Works.",
};

export default function TermsPage() {
  return (
    <main className="min-h-dvh bg-background text-foreground">
      <PublicHeader />
      <LegalArticle title="Termos de Serviço" updated="09 de dezembro de 2026">
        <p>Estes Termos de Serviço regulam o acesso e o uso do aplicativo <strong>Vorix Works</strong>, uma plataforma on-line, disponível em vorixworks.com, que reúne marketing, criação e publicação de conteúdo, atendimento via WhatsApp, CRM comercial e resultados com apoio de inteligência artificial. Ao criar uma conta ou usar o Vorix Works, você concorda com estes termos e com a <Link href="/privacy" className="font-medium text-primary hover:underline">Política de Privacidade</Link>.</p>
        <Section title="Definições">
          Nestes termos: <strong>&quot;Vorix Works&quot;</strong>, <strong>&quot;nós&quot;</strong>, <strong>&quot;nos&quot;</strong>, <strong>&quot;nosso(s)&quot;</strong> e <strong>&quot;nossa(s)&quot;</strong> referem-se ao Vorix Works, o aplicativo e a plataforma Vorix Works, e à equipe responsável por operá-los em vorixworks.com. <strong>&quot;Você&quot;</strong> e <strong>&quot;usuário&quot;</strong> referem-se à pessoa ou empresa que cria uma conta, acessa ou usa o Vorix Works. <strong>&quot;Workspace&quot;</strong> é o espaço de trabalho de um cliente. <strong>&quot;Conteúdo&quot;</strong> é todo texto, imagem, vídeo, legenda, dado ou material enviado, criado, aprovado ou publicado por meio do Vorix Works. <strong>&quot;Plataformas conectadas&quot;</strong> são serviços de terceiros que você autoriza o Vorix Works a acessar, como TikTok, YouTube, Google, Meta (Instagram e Facebook) e WhatsApp.
        </Section>
        <Section title="Conta e elegibilidade">Para usar o Vorix Works, você precisa ter pelo menos 18 anos e capacidade legal, ou agir em nome de uma empresa que tenha autorizado o uso. Você é responsável por manter suas credenciais em segurança, por todas as atividades feitas na sua conta e por manter as informações de cadastro corretas.</Section>
        <Section title="Uso da plataforma">Você é responsável pelas informações que envia, pelas contas externas que conecta e pelos conteúdos e mensagens que aprova. O uso deve respeitar a lei aplicável e as políticas e termos das plataformas conectadas, incluindo os Termos de Serviço e as Diretrizes da Comunidade do TikTok, as políticas do YouTube e do Google, da Meta e do WhatsApp.</Section>
        <Section title="Usos proibidos">É proibido usar o Vorix Works para: publicar conteúdo ilegal, enganoso, difamatório, discriminatório, violento ou que infrinja direitos de terceiros; enviar spam ou mensagens não solicitadas; se passar por outra pessoa ou marca; tentar acessar contas, dados ou sistemas sem autorização; contornar limites técnicos ou de segurança; ou violar as regras das plataformas conectadas. Podemos suspender conteúdos ou contas que violem estes termos.</Section>
        <Section title="Contas conectadas">Ao conectar uma rede social ou canal de atendimento, você autoriza o Vorix Works a executar somente as ações permitidas no fluxo de autorização da plataforma — por exemplo, no TikTok, exibir a conta conectada e publicar os vídeos que você aprovou ou agendou. O Vorix Works só publica o que você aprovou ou configurou para publicação. Você pode desconectar uma conta a qualquer momento; ao desconectar, a autorização é revogada e as credenciais são apagadas.</Section>
        <Section title="Seu conteúdo">Você mantém todos os direitos sobre o seu conteúdo. Para prestar o serviço, você nos concede uma licença limitada, não exclusiva e revogável para armazenar, processar, adaptar ao formato de cada plataforma e publicar o conteúdo nas contas que você conectou, somente conforme as suas instruções. Você declara ter os direitos necessários sobre o conteúdo que envia ou aprova, incluindo imagens, músicas, marcas e pessoas retratadas.</Section>
        <Section title="Conteúdo gerado por inteligência artificial">O Vorix Works pode sugerir ou gerar textos, imagens e vídeos com inteligência artificial. Esses resultados podem conter imprecisões: revise-os antes de aprovar. A decisão de publicar e a responsabilidade pelo conteúdo aprovado são do usuário.</Section>
        <Section title="Propriedade intelectual">O software, a marca, o design e os demais elementos do Vorix Works pertencem a nós ou aos nossos licenciadores. Estes termos não transferem a você nenhum direito sobre eles além do uso da plataforma conforme aqui descrito.</Section>
        <Section title="Planos e pagamentos">Recursos pagos são cobrados conforme o plano contratado e as condições apresentadas no momento da contratação. Valores, limites e formas de cancelamento ficam disponíveis na plataforma antes da compra.</Section>
        <Section title="Disponibilidade">O Vorix Works depende de serviços de terceiros (plataformas conectadas, provedores de IA, hospedagem e mensageria). Mudanças, limites, falhas ou revisões desses serviços podem afetar a conexão, o agendamento, a publicação ou o atendimento. Trabalhamos para manter o serviço estável, mas não garantimos funcionamento ininterrupto.</Section>
        <Section title="Limitação de responsabilidade">Na extensão permitida pela lei, não nos responsabilizamos por danos indiretos, lucros cessantes ou perdas decorrentes de falhas de serviços de terceiros, de conteúdo aprovado pelo usuário ou de uso em desacordo com estes termos. Nada nestes termos limita direitos que o Código de Defesa do Consumidor ou outra lei garanta a você.</Section>
        <Section title="Suspensão e encerramento">Você pode encerrar sua conta a qualquer momento. Podemos suspender ou encerrar contas que violem estes termos, a lei ou as políticas das plataformas conectadas. Após o encerramento, os dados são tratados conforme a <Link href="/privacy" className="font-medium text-primary hover:underline">Política de Privacidade</Link>.</Section>
        <Section title="Alterações destes termos">Podemos atualizar estes termos. A data da versão em vigor aparece no topo desta página e, quando a mudança for relevante, avisaremos os usuários pela plataforma ou por e-mail.</Section>
        <Section title="Lei aplicável">Estes termos são regidos pelas leis da República Federativa do Brasil.</Section>
        <Section title="Contato">Dúvidas sobre estes termos podem ser enviadas para <a href="mailto:legal@vorixworks.com" className="font-medium text-primary hover:underline">legal@vorixworks.com</a>.</Section>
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
  return (
    <section>
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <p className="mt-2">{children}</p>
    </section>
  );
}

