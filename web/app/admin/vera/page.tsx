"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/Button";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { Select, SelectItem } from "@/components/Field";
import { PageHeader } from "@/components/PageHeader";
import { ScreenGuide } from "@/components/ScreenGuide";
import { SearchableCombo } from "@/components/SearchableCombo";
import { Spinner } from "@/components/Spinner";
import { StatsGrid } from "@/components/StatsGrid";
import { fetchVeraUsage, type VeraUsageReport } from "@/features/platform-admin/vera-usage-api";

const usd = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const integer = new Intl.NumberFormat("pt-BR");
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 0 });
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const seconds = (ms: number | null) => (ms === null || ms <= 0 ? "—" : `${decimal.format(ms / 1000)} s`);
const pct = (value: number | null) => (value === null ? "—" : percent.format(value));

type Period = "today" | "week" | "month" | "30d";
const PERIOD_LABEL: Record<Period, string> = { today: "Hoje", week: "Últimos 7 dias", month: "Mês atual", "30d": "Últimos 30 dias" };

function periodRange(period: Period): { from: string; to: string } {
  const now = new Date();
  const to = new Date(now.getTime() + 60_000);
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  if (period === "week") start.setDate(start.getDate() - 6);
  if (period === "month") start.setDate(1);
  if (period === "30d") return { from: new Date(now.getTime() - 30 * 86_400_000).toISOString(), to: to.toISOString() };
  return { from: start.toISOString(), to: to.toISOString() };
}

/** Empresa no filtro: conta + empresa, ou conta + "geral" (consumo sem empresa em contexto). */
const companyKey = (tenantId: string | null, workspaceId: string | null) => `${tenantId ?? ""}::${workspaceId ?? "geral"}`;

/**
 * PAINEL DE CONSUMO DA VERA (12/12/2026). Só a inteligência da Vera — conversa, áudio, imagem e memória — por período,
 * empresa, usuário, modelo e interação; a produção de publicidade tem painel próprio (Motor criativo). Mostra números e
 * nomes de ferramentas, nunca o conteúdo das conversas. Acesso só para admin da plataforma (backend: requirePlatformAdmin).
 */
export default function AdminVeraUsagePage() {
  const [period, setPeriod] = useState<Period>("30d");
  const [company, setCompany] = useState("");
  const [userId, setUserId] = useState("");
  const [report, setReport] = useState<VeraUsageReport | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  // Opções dos filtros acumuladas (o relatório filtrado só traz a própria empresa/usuário).
  const [companyOptions, setCompanyOptions] = useState<Map<string, string>>(new Map());
  const [userOptions, setUserOptions] = useState<Map<string, string>>(new Map());

  const load = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const [tenantId, workspaceId] = company ? company.split("::") : ["", ""];
      const next = await fetchVeraUsage({ ...periodRange(period), ...(tenantId ? { tenantId } : {}), ...(workspaceId ? { workspaceId } : {}), ...(userId ? { userId } : {}) });
      setReport(next);
      setCompanyOptions((current) => {
        const merged = new Map(current);
        for (const row of next.companies) if (row.tenantId) merged.set(companyKey(row.tenantId, row.workspaceId), row.workspaceId ? `${row.workspaceName} · ${row.tenantName}` : `${row.tenantName} · geral`);
        return merged;
      });
      setUserOptions((current) => {
        const merged = new Map(current);
        for (const row of next.users) if (row.userId) merged.set(row.userId, row.name);
        return merged;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao carregar o consumo da Vera.");
    } finally {
      setLoading(false);
    }
  }, [period, company, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const companyItems = useMemo(() => [...companyOptions].map(([id, label]) => ({ id, label })), [companyOptions]);
  const userItems = useMemo(() => [...userOptions].map(([id, label]) => ({ id, label })), [userOptions]);
  const totals = report?.totals;
  const freshInput = totals ? Math.max(0, totals.inputTokens - totals.cachedTokens) : 0;

  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-6 sm:py-8">
      <PageHeader
        title="Consumo da Vera"
        description="Quanto custa a inteligência da Vera no WhatsApp: conversa, áudio, imagem e memória, por período, empresa, usuário e interação. A produção de publicidade fica no painel do motor criativo."
        actions={<Button variant="secondary" onClick={() => void load()} disabled={loading}>Atualizar</Button>}
      />
      <ScreenGuide
        title="Como ler"
        description="Cada mensagem que a Vera responde é uma interação. Uma interação pode ter várias chamadas de IA (entender, usar ferramentas, responder) e, quando há áudio ou imagem, a interpretação do material."
        items={[
          "Equivalente = tabela oficial de preço por token (entrada, cache lido, cache gravado 1,25× e saída).",
          "Cobrado só aparece quando o provedor informa por chamada; a OpenAI fecha o valor no faturamento dela.",
          "Cache = parte da entrada reaproveitada da chamada anterior, cobrada a 5% do preço.",
          "Nada do conteúdo das conversas aparece aqui: só números e nomes das ferramentas usadas.",
        ]}
      />

      <Card className="mt-6">
        <CardHeader className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-sm font-semibold">Filtros</h2>
            <p className="text-xs text-muted-foreground">{report ? `${dateTime.format(new Date(report.from))} até ${dateTime.format(new Date(report.to))} (horário de Brasília)` : "—"}</p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row lg:w-auto">
            <Select value={period} onValueChange={(value) => setPeriod(value as Period)} className="sm:w-44">
              {(Object.keys(PERIOD_LABEL) as Period[]).map((key) => <SelectItem key={key} value={key}>{PERIOD_LABEL[key]}</SelectItem>)}
            </Select>
            <div className="sm:w-64">
              <SearchableCombo items={companyItems} loading={loading && !report} value={company} onValueChange={setCompany}
                extraOption={{ value: "", label: "Todas as empresas" }} placeholder="Todas as empresas" searchPlaceholder="Buscar empresa..." emptyText="Nenhuma empresa com consumo" />
            </div>
            <div className="sm:w-52">
              <SearchableCombo items={userItems} loading={loading && !report} value={userId} onValueChange={setUserId}
                extraOption={{ value: "", label: "Todos os usuários" }} placeholder="Todos os usuários" searchPlaceholder="Buscar usuário..." emptyText="Nenhum usuário com consumo" />
            </div>
          </div>
        </CardHeader>
      </Card>

      {loading && !report ? (
        <div className="flex items-center gap-2 py-10 text-muted-foreground"><Spinner className="h-4 w-4" /> Carregando…</div>
      ) : error ? (
        <Card className="mt-6"><CardBody className="flex flex-col items-start gap-2">
          <p className="text-sm text-destructive">{error}</p>
          <Button variant="secondary" onClick={() => void load()}>Tentar de novo</Button>
        </CardBody></Card>
      ) : !report || !totals ? null : (
        <div className="mt-6 flex flex-col gap-6 text-sm">
          <Section title="Visão geral" subtitle="Dia, semana e mês sempre no horário de Brasília, com os mesmos filtros de empresa e usuário.">
            <StatsGrid>
              <Stat label="Hoje" value={usd.format(report.periods.today.usd)} hint={`${integer.format(report.periods.today.interactions)} interação(ões)`} />
              <Stat label="Últimos 7 dias" value={usd.format(report.periods.week.usd)} hint={`${integer.format(report.periods.week.interactions)} interação(ões)`} />
              <Stat label="Mês atual" value={usd.format(report.periods.month.usd)} hint={`${integer.format(report.periods.month.interactions)} interação(ões)`} />
              <Stat label="No período filtrado" value={usd.format(totals.usd)} hint={`${integer.format(totals.interactions)} interação(ões) · ${integer.format(totals.calls)} chamada(s)`} />
            </StatsGrid>
            <StatsGrid>
              <Stat label="Custo médio por interação" value={totals.avgUsdPerInteraction === null ? "—" : usd.format(totals.avgUsdPerInteraction)} hint="equivalente pela tabela oficial" />
              <Stat label="Chamadas de IA por interação" value={totals.avgAiCallsPerInteraction === null ? "—" : decimal.format(totals.avgAiCallsPerInteraction)} hint="conversa; áudio e imagem à parte" />
              <Stat label="Cache reaproveitado" value={pct(totals.cacheRate)} hint={`${integer.format(totals.cachedTokens)} de ${integer.format(totals.inputTokens)} tokens de entrada`} />
              <Stat label="Tempo de resposta médio" value={seconds(totals.avgResponseMs)} hint={`modelo: ${seconds(totals.avgModelMs)} por chamada`} />
            </StatsGrid>
            <StatsGrid>
              <Stat label="Cobrado pelo provedor" value={totals.chargedUsd === null ? "não informado" : usd.format(totals.chargedUsd)} hint="a OpenAI não informa o valor por chamada" />
              <Stat label="Chamadas sem preço / com falha" value={`${integer.format(totals.unpricedCalls)} / ${integer.format(totals.failedCalls)}`} hint="sem preço nunca entra como zero escondido" />
              <Stat label="Formato sem cache (contingência)" value={integer.format(totals.legacyLayoutCalls)} hint="chamadas no formato antigo, se a OpenAI recusar o novo" />
            </StatsGrid>
          </Section>

          <Section title="Tokens" subtitle="Entrada nova é a parte cara; cache lido custa 5% da entrada; cache gravado custa 1,25× na primeira vez.">
            <StatsGrid>
              <Stat label="Entrada nova (sem cache)" value={integer.format(freshInput)} hint="tokens cobrados a preço cheio (inclui gravação de cache)" />
              <Stat label="Cache lido" value={integer.format(totals.cachedTokens)} hint={pct(totals.cacheRate)} />
              <Stat label="Cache gravado" value={integer.format(totals.cacheWriteTokens)} hint={`informado em ${integer.format(totals.cacheWriteMeasuredCalls)} chamada(s)`} />
              <Stat label="Saída" value={integer.format(totals.outputTokens)} hint="texto da resposta e das ferramentas" />
              <Stat label="Raciocínio" value={integer.format(totals.reasoningTokens)} hint="já incluído na saída" />
            </StatsGrid>
          </Section>

          <Section title="Mídia" subtitle="Interpretação de materiais enviados pelo WhatsApp.">
            <StatsGrid>
              <Stat label="Áudio" value={usd.format(report.media.audio.usd)} hint={`${integer.format(report.media.audio.received)} recebido(s) · ${decimal.format(report.media.audio.seconds / 60)} min transcritos`} />
              <Stat label="Imagem" value={usd.format(report.media.images.usd)} hint={`${integer.format(report.media.images.received)} recebida(s) · ${integer.format(report.media.images.images)} lida(s) pela IA`} />
              <Stat label="Vídeo" value={integer.format(report.media.videos.received)} hint="recebido(s); interpretação pelos quadros entra em Imagem" />
              <Stat label="Documento" value={integer.format(report.media.documents.received)} hint={report.media.documents.note} />
            </StatsGrid>
          </Section>

          <Section title="Limites e saldo" subtitle={`Modelo em uso: ${report.limits.model}. Os limites são verificados antes de cada chamada.`}>
            <StatsGrid>
              <Stat label="Saldo da verba da Vera" value={report.limits.remainingUsd === null ? "sem teto total" : usd.format(report.limits.remainingUsd)} hint={report.limits.totalUsd === null ? `gasto acumulado ${usd.format(report.limits.totalSpentUsd)}` : `${usd.format(report.limits.totalSpentUsd)} de ${usd.format(report.limits.totalUsd)} usados`} />
              <Stat label="Plataforma (24 h)" value={usd.format(report.limits.platformLast24hUsd)} hint={`limite diário ${usd.format(report.limits.dailyUsdPlatform)}`} />
              <Stat label="Por usuário / por empresa" value={`${usd.format(report.limits.dailyUsdPerUser)} / ${usd.format(report.limits.dailyUsdPerWorkspace)}`} hint="limite diário" />
              <Stat label="Interações por hora" value={integer.format(report.limits.maxTurnsPerHour)} hint="limite por usuário" />
            </StatsGrid>
          </Section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Table title="Por operação" head={["Operação", "Chamadas", "Custo"]} rows={report.operations.map((row) => [row.label, integer.format(row.calls), usd.format(row.usd)])} />
            <Table title="Por modelo" head={["Modelo", "Chamadas", "Cache", "Custo"]} rows={report.models.map((row) => [row.model, integer.format(row.calls), pct(row.inputTokens > 0 ? row.cachedTokens / row.inputTokens : null), usd.format(row.usd)])} />
            <Table title="Por empresa" head={["Empresa", "Interações", "Chamadas", "Custo"]} rows={report.companies.map((row) => [row.workspaceId ? `${row.workspaceName} · ${row.tenantName}` : `${row.workspaceName}${row.tenantId ? ` · ${row.tenantName}` : ""}`, integer.format(row.interactions), integer.format(row.calls), usd.format(row.usd)])} />
            <Table title="Por usuário" head={["Usuário", "Interações", "Chamadas", "Custo", "Média"]} rows={report.users.map((row) => [row.name, integer.format(row.interactions), integer.format(row.calls), usd.format(row.usd), row.interactions ? usd.format(row.usd / row.interactions) : "—"])} />
            <Table title="Por dia" head={["Dia", "Interações", "Chamadas", "Custo"]} rows={report.daily.map((row) => [row.day.split("-").reverse().join("/"), integer.format(row.interactions), integer.format(row.calls), usd.format(row.usd)])} />
          </div>

          <Section title="Interações" subtitle="Mais recentes primeiro (até 150). Só números e ferramentas — o texto das conversas não sai do banco.">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="py-1 font-normal">Quando</th><th className="py-1 font-normal">Usuário</th><th className="py-1 font-normal">Empresa</th><th className="py-1 font-normal">Esforço</th>
                    <th className="py-1 text-right font-normal">Chamadas IA</th><th className="py-1 text-right font-normal">Entrada</th><th className="py-1 text-right font-normal">Cache</th>
                    <th className="py-1 text-right font-normal">Saída</th><th className="py-1 text-right font-normal">Mídia</th><th className="py-1 font-normal">Ferramentas</th>
                    <th className="py-1 text-right font-normal">Resposta</th><th className="py-1 text-right font-normal">Custo</th>
                  </tr>
                </thead>
                <tbody>
                  {report.interactions.length === 0 ? <tr><td className="py-2 text-muted-foreground" colSpan={12}>Nenhuma interação neste período.</td></tr> : report.interactions.map((row) => (
                    <tr key={row.turnId} className="border-t border-border align-top" title={row.turnId}>
                      <td className="py-1 tabular-nums">{dateTime.format(new Date(row.at))}</td>
                      <td className="py-1">{row.userName}</td>
                      <td className="py-1">{row.company}</td>
                      <td className="py-1">{row.effort ?? "—"}{row.legacyLayout ? <span className="text-amber-500"> · sem cache</span> : null}</td>
                      <td className="py-1 text-right tabular-nums">{integer.format(row.aiCalls)}</td>
                      <td className="py-1 text-right tabular-nums">{integer.format(row.inputTokens)}</td>
                      <td className="py-1 text-right tabular-nums">{pct(row.cacheRate)}{row.cacheWriteTokens ? <span className="text-muted-foreground"> · {integer.format(row.cacheWriteTokens)} grav.</span> : null}</td>
                      <td className="py-1 text-right tabular-nums">{integer.format(row.outputTokens)}{row.reasoningTokens ? <span className="text-muted-foreground"> · {integer.format(row.reasoningTokens)} rac.</span> : null}</td>
                      <td className="py-1 text-right tabular-nums">{[row.audioSeconds ? `${integer.format(Math.round(row.audioSeconds))} s áudio` : "", row.images ? `${integer.format(row.images)} img` : ""].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="py-1">{row.tools.length ? row.tools.join(", ") : "—"}</td>
                      <td className="py-1 text-right tabular-nums">{seconds(row.responseMs)}</td>
                      <td className="py-1 text-right tabular-nums">{usd.format(row.usd)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
            {report.notes.map((note) => <li key={note}>{note}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <h2 className="text-sm font-semibold">{title}</h2>
        {subtitle ? <p className="text-xs text-muted-foreground">{subtitle}</p> : null}
      </CardHeader>
      <CardBody className="flex flex-col gap-3">{children}</CardBody>
    </Card>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card><CardBody>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-sm font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground tabular-nums">{hint}</p>
    </CardBody></Card>
  );
}

function Table({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <Card><CardBody>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p>
      <table className="w-full text-xs">
        <thead><tr className="text-left text-muted-foreground">{head.map((label, index) => <th key={label} className={`py-1 font-normal ${index ? "text-right" : ""}`}>{label}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 ? <tr><td className="py-1" colSpan={head.length}>—</td></tr> : rows.map((row, rowIndex) => (
            <tr key={`${row[0]}-${rowIndex}`} className="border-t border-border">
              {row.map((cell, index) => <td key={index} className={`py-1 ${index ? "text-right tabular-nums" : ""}`}>{cell}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </CardBody></Card>
  );
}
