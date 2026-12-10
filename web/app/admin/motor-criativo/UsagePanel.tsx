"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { SearchableCombo } from "@/components/SearchableCombo";
import { Spinner } from "@/components/Spinner";
import { StatsGrid } from "@/components/StatsGrid";
import { fetchEditorialAiUsage, type EditorialUsageGroup, type EditorialUsageSummary } from "@/features/platform-admin/editorial-ai-api";

const usd = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const integer = new Intl.NumberFormat("pt-BR");
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const RUN_KIND: Record<string, string> = { original: "Original", ensaio: "Ensaio", retomada: "Retomada", refacao: "Refação" };
const kindLabel = (value: string) => RUN_KIND[value] ?? value;
const minutes = (ms: number) => (ms > 0 ? `${integer.format(Math.round(ms / 60000))} min` : "—");

/**
 * CONSUMO DO MOTOR POR CHAMADA (10/12/2026, registro unificado — migração 0220). Cada chamada de IA do motor (Diretor,
 * revisões, conferências, imagem) com a empresa, a pauta, o tipo de execução, o provedor e a modalidade. "Cobrado" é o
 * dinheiro das chamadas pagas por uso; "equivalente de API" é a estimativa informada pelo provedor (assinatura não é gasto).
 * O que não foi medido aparece como "sem medição" — nunca somado como zero.
 */
export function UsagePanel() {
  const [usage, setUsage] = useState<EditorialUsageSummary | undefined>();
  const [workspaceId, setWorkspaceId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(async (workspace: string) => {
    setLoading(true);
    setError(undefined);
    try {
      setUsage(await fetchEditorialAiUsage(workspace ? { workspaceId: workspace } : undefined));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao carregar o consumo do motor.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(workspaceId);
  }, [load, workspaceId]);

  return (
    <Card className="mt-6">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold">Consumo do motor por chamada (mês atual)</h2>
          <p className="text-xs text-muted-foreground">Todas as chamadas de IA do motor, de qualquer provedor. Cobrado e equivalente de API ficam separados.</p>
        </div>
        <div className="w-full sm:w-64">
          <SearchableCombo
            items={(usage?.workspaces ?? []).map((item) => ({ id: item.id, label: item.name }))}
            loading={loading && !usage}
            value={workspaceId}
            onValueChange={setWorkspaceId}
            extraOption={{ value: "", label: "Todas as empresas" }}
            placeholder="Todas as empresas"
            searchPlaceholder="Buscar empresa..."
            emptyText="Nenhuma empresa com consumo"
          />
        </div>
      </CardHeader>
      <CardBody className="flex flex-col gap-4 text-sm">
        {loading && !usage ? (
          <div className="flex items-center gap-2 py-6 text-muted-foreground"><Spinner className="h-4 w-4" /> Carregando…</div>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 py-2">
            <p className="text-destructive">{error}</p>
            <Button variant="secondary" onClick={() => void load(workspaceId)}>Tentar de novo</Button>
          </div>
        ) : !usage || usage.totals.calls === 0 ? (
          <p className="text-muted-foreground">Nenhuma chamada registrada neste período{workspaceId ? " para esta empresa" : ""}. O registro começou com a versão do piloto de 10/12/2026.</p>
        ) : (
          <>
            <StatsGrid>
              <Stat label="Cobrado (chamadas por uso)" value={usd.format(usage.totals.chargedUsd)} hint={`${integer.format(usage.totals.paidCalls)} chamada(s) paga(s)${usage.totals.chargedUnmeasured ? ` · ${integer.format(usage.totals.chargedUnmeasured)} sem medição` : ""}`} />
              <Stat label="Equivalente de API (estimativa)" value={usd.format(usage.totals.equivalentUsd)} hint={usage.totals.equivalentUnmeasured ? `${integer.format(usage.totals.equivalentUnmeasured)} chamada(s) sem medição` : "todas medidas"} />
              <Stat label="Chamadas" value={integer.format(usage.totals.calls)} hint={`${integer.format(usage.totals.runs)} execução(ões) · ${integer.format(usage.totals.subscriptionCalls)} por assinatura · ${integer.format(usage.totals.reusedCalls)} reutilizada(s)`} />
              <Stat label="Tokens (entrada / saída)" value={`${integer.format(usage.totals.inputTokens)} / ${integer.format(usage.totals.outputTokens)}`} hint={usage.totals.tokensUnmeasured ? `${integer.format(usage.totals.tokensUnmeasured)} chamada(s) sem medição` : "todas medidas"} />
              <Stat label="Tempo das chamadas" value={minutes(usage.totals.durationMs)} hint="soma do tempo medido" />
            </StatsGrid>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <UsageTable title="Por empresa" rows={usage.byWorkspace} />
              <UsageTable title="Por tipo de execução" rows={usage.byRunKind.map((row) => ({ ...row, key: kindLabel(row.key) }))} />
              <UsageTable title="Por provedor e modalidade" rows={usage.byProvider} />
              <UsageTable title="Por modelo" rows={usage.byModel} />
              <UsageTable title="Por etapa" rows={usage.byStep} />
              <UsageTable title="Por resultado da peça" rows={usage.byOutcome} />
              <UsageTable title="Por versão do piloto" rows={usage.byVersion} />
            </div>
            <div>
              <p className="mb-1 text-xs font-medium text-muted-foreground">Execuções recentes</p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-muted-foreground">
                      <th className="py-1 font-normal">Início</th><th className="py-1 font-normal">Empresa</th><th className="py-1 font-normal">Pauta</th><th className="py-1 font-normal">Tipo</th>
                      <th className="py-1 font-normal">Resultado</th><th className="py-1 text-right font-normal">Chamadas</th><th className="py-1 text-right font-normal">Cobrado</th><th className="py-1 text-right font-normal">Equivalente</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usage.recentRuns.map((run) => (
                      <tr key={run.runId} className="border-t border-border" title={`${run.runId}${run.parentRunId ? ` · origem ${run.parentRunId}` : ""}${run.engineVersion ? ` · piloto ${run.engineVersion}` : ""}`}>
                        <td className="py-1 tabular-nums">{dateTime.format(new Date(run.startedAt))}</td>
                        <td className="py-1">{run.workspace}</td>
                        <td className="py-1">{run.idea ?? "—"}</td>
                        <td className="py-1">{kindLabel(run.kind)}</td>
                        <td className="py-1">{run.outcome ?? "—"}</td>
                        <td className="py-1 text-right tabular-nums">{integer.format(run.calls)}</td>
                        <td className="py-1 text-right tabular-nums">{usd.format(run.chargedUsd)}</td>
                        <td className="py-1 text-right tabular-nums">{usd.format(run.equivalentUsd)}{run.unmeasured ? <span className="text-amber-500"> · {integer.format(run.unmeasured)} sem medição</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </CardBody>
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

function UsageTable({ title, rows }: { title: string; rows: EditorialUsageGroup[] }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p>
      <table className="w-full text-xs">
        <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal">Item</th><th className="py-1 text-right font-normal">Chamadas</th><th className="py-1 text-right font-normal">Cobrado</th><th className="py-1 text-right font-normal">Equivalente</th></tr></thead>
        <tbody>
          {rows.length === 0 ? <tr><td className="py-1" colSpan={4}>—</td></tr> : rows.map((row) => (
            <tr key={row.key} className="border-t border-border">
              <td className="py-1">{row.key}</td>
              <td className="py-1 text-right tabular-nums">{integer.format(row.calls)}</td>
              <td className="py-1 text-right tabular-nums">{usd.format(row.chargedUsd)}{row.chargedUnmeasured ? <span className="text-amber-500"> · {integer.format(row.chargedUnmeasured)} s/ medição</span> : null}</td>
              <td className="py-1 text-right tabular-nums">{usd.format(row.equivalentUsd)}{row.equivalentUnmeasured ? <span className="text-amber-500"> · {integer.format(row.equivalentUnmeasured)} s/ medição</span> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
