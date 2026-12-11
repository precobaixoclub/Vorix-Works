"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/Button";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { Input, MoneyInput, Select, SelectItem } from "@/components/Field";
import { PageHeader } from "@/components/PageHeader";
import { ScreenGuide } from "@/components/ScreenGuide";
import { Spinner } from "@/components/Spinner";
import { StatsGrid } from "@/components/StatsGrid";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  EDITORIAL_IMAGE_MODELS,
  EDITORIAL_IMAGE_QUALITIES,
  fetchEditorialAi,
  fetchEditorialAiSpend,
  recheckEditorialOpenAiKey,
  setEditorialOpenAiKey,
  updateEditorialAiSettings,
  type EditorialAiSettings,
  type EditorialImageModel,
  type EditorialImageQuality,
  type EditorialProviderId,
  type EditorialSpendGroup,
  type EditorialSpendSummary,
} from "@/features/platform-admin/editorial-ai-api";
import { AuthEventsPanel } from "./AuthEventsPanel";
import { ProfilesPanel } from "./ProfilesPanel";
import { UsagePanel } from "./UsagePanel";

const QUALITY_LABELS: Record<EditorialImageQuality, string> = { low: "Baixa (teste)", medium: "Média", high: "Alta", xhigh: "Muito alta", max: "Máxima" };

const PROVIDER_LABELS: Record<EditorialProviderId, string> = {
  codex_subscription: "Assinatura do Codex (GPT)",
  openai_api: "API da OpenAI por chave (paga por uso)",
  claude_server: "Claude do servidor (assinatura)",
};
const KEY_STATUS: Record<string, { label: string; tone: string }> = {
  missing: { label: "Sem chave", tone: "text-muted-foreground" },
  unverified: { label: "Guardada, não conferida", tone: "text-amber-500" },
  active: { label: "Ativa", tone: "text-emerald-500" },
  invalid: { label: "Recusada pela OpenAI", tone: "text-rose-500" },
  no_credit: { label: "Sem crédito", tone: "text-rose-500" },
  disabled: { label: "Desativada", tone: "text-muted-foreground" },
};
const usd = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const when = (value?: unknown) => (typeof value === "string" && !Number.isNaN(Date.parse(value)) ? dateTime.format(new Date(value)) : "—");
const text = (value: unknown) => (typeof value === "string" && value ? value : "—");
// Campo de dinheiro (MoneyInput mascara em pt-BR, "1.234,56"): número → texto do campo e texto do campo → número.
const moneyText = (value: number) => (Number.isFinite(value) ? value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const moneyValue = (value: string) => Number(value.replace(/\./g, "").replace(",", ".") || "0");
type LimitField = keyof EditorialAiSettings["limits"];

/**
 * Provedores do MOTOR CRIATIVO (`/admin/motor-criativo`, 08/12/2026): chave dedicada da API da OpenAI (só máscara),
 * contingência automática (nasce desligada), prioridade dos provedores, limites financeiros, provedor em uso, cotas
 * e consumo das produções. A chave da plataforma (`/admin/ai-providers`) é outra e não é usada pelo motor.
 */
export default function AdminCreativeEnginePage() {
  const [settings, setSettings] = useState<EditorialAiSettings | undefined>();
  const [spend, setSpend] = useState<EditorialSpendSummary | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | undefined>();
  const [busy, setBusy] = useState<string | undefined>();
  const [keyInput, setKeyInput] = useState("");
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [priority, setPriority] = useState<EditorialProviderId[]>([]);
  const [limits, setLimits] = useState<Record<LimitField, string>>({ runUsd: "", dayUsd: "", monthUsd: "", openaiMonthUsd: "", anthropicMonthUsd: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      const [loaded, spent] = await Promise.all([fetchEditorialAi(), fetchEditorialAiSpend()]);
      setSettings(loaded);
      setSpend(spent);
      setPriority(loaded.providerPriority);
      setLimits({
        runUsd: moneyText(loaded.limits.runUsd), dayUsd: moneyText(loaded.limits.dayUsd), monthUsd: moneyText(loaded.limits.monthUsd),
        openaiMonthUsd: moneyText(loaded.limits.openaiMonthUsd), anthropicMonthUsd: moneyText(loaded.limits.anthropicMonthUsd),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao carregar os provedores do motor criativo.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(key: string, action: () => Promise<unknown>, ok = "Alteração aplicada.") {
    setBusy(key);
    setMessage(undefined);
    try {
      await action();
      await load();
      setMessage({ kind: "ok", text: ok });
    } catch (e) {
      setMessage({ kind: "err", text: e instanceof Error ? e.message : "Falhou." });
    } finally {
      setBusy(undefined);
    }
  }

  if (loading && !settings) {
    return (
      <div className="mx-auto max-w-6xl px-3 py-5 sm:px-6 sm:py-8">
        <div className="flex items-center gap-2 py-14 text-sm text-muted-foreground"><Spinner className="h-4 w-4" /> Carregando…</div>
      </div>
    );
  }
  if (error || !settings || !spend) {
    return (
      <div className="mx-auto max-w-6xl px-3 py-5 sm:px-6 sm:py-8">
        <EmptyState title="Não foi possível carregar os provedores do motor criativo" description={error ?? "Tente novamente."} />
        <div className="mt-4 flex justify-center"><Button variant="secondary" onClick={() => void load()}>Tentar de novo</Button></div>
      </div>
    );
  }

  const runtime = settings.runtime as Record<string, unknown>;
  const keyState = KEY_STATUS[settings.key.status] ?? KEY_STATUS.missing;
  const keyActive = settings.key.status === "active";
  const move = (index: number, delta: number) => {
    const next = [...priority];
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    setPriority(next);
  };
  const limitsValue: EditorialAiSettings["limits"] = {
    runUsd: moneyValue(limits.runUsd), dayUsd: moneyValue(limits.dayUsd), monthUsd: moneyValue(limits.monthUsd),
    openaiMonthUsd: moneyValue(limits.openaiMonthUsd), anthropicMonthUsd: moneyValue(limits.anthropicMonthUsd),
  };

  return (
    <div className="mx-auto max-w-6xl px-3 py-5 sm:px-6 sm:py-8">
      <PageHeader
        title="Provedores do motor criativo"
        description="Quem produz as artes: a assinatura do Codex (padrão), a API da OpenAI por chave (contingência paga) e o Claude do servidor. Limites financeiros e consumo por empresa, formato, modelo e etapa."
      />
      <ScreenGuide
        title="Como funciona"
        description="O motor usa a assinatura do Codex enquanto houver cota. Com a contingência ligada, quando a cota acaba, as produções passam para a API da OpenAI com a mesma chave de modelos e voltam sozinhas quando a assinatura renova."
        items={[
          "A chave fica cifrada no servidor; aqui aparece só a identificação mascarada.",
          "A contingência nasce desligada: nada é cobrado da API sem você ligar.",
          "Cada chamada paga reserva o custo antes e acerta depois: os limites valem mesmo com várias marcas ao mesmo tempo.",
          "O valor cobrado de fato só aparece no painel da OpenAI; aqui é o custo calculado pela tabela oficial.",
        ]}
        aside={<p>A recarga automática de créditos é configurada direto na OpenAI. Esta chave é só do motor criativo — a chave da plataforma continua em Provedores de IA.</p>}
      />

      {message ? (
        <div className={`mb-4 rounded-lg border px-4 py-2 text-sm ${message.kind === "ok" ? "border-primary/40 bg-primary/10 text-primary" : "border-destructive/40 bg-destructive/10 text-destructive"}`}>{message.text}</div>
      ) : null}

      <StatsGrid className="mb-6">
        <Card><CardBody>
          <p className="text-xs text-muted-foreground">Em uso agora</p>
          <p className="mt-1 text-sm font-semibold">{text(runtime.providerLabel)}</p>
          <p className="text-xs text-muted-foreground">{text(runtime.authModeLabel)} · {when(runtime.at)}</p>
        </CardBody></Card>
        <Card><CardBody>
          <p className="text-xs text-muted-foreground">Chave da API</p>
          <p className={`mt-1 text-sm font-semibold ${keyState.tone}`}>{keyState.label}</p>
          <p className="font-mono text-xs text-muted-foreground">{settings.key.masked ?? "—"}</p>
        </CardBody></Card>
        <Card><CardBody>
          <p className="text-xs text-muted-foreground">Gasto calculado hoje</p>
          <p className="mt-1 text-sm font-semibold tabular-nums">{usd.format(spend.today.settledUsd)}</p>
          <p className="text-xs text-muted-foreground tabular-nums">limite {usd.format(settings.limits.dayUsd)} · reservado {usd.format(spend.today.openReservedUsd)}</p>
        </CardBody></Card>
        <Card><CardBody>
          <p className="text-xs text-muted-foreground">Gasto calculado no mês</p>
          <p className="mt-1 text-sm font-semibold tabular-nums">{usd.format(spend.month.settledUsd)}</p>
          <p className="text-xs text-muted-foreground tabular-nums">limite {usd.format(settings.limits.monthUsd)}</p>
        </CardBody></Card>
        <Card><CardBody>
          <p className="text-xs text-muted-foreground">Contingência pela API</p>
          <p className={`mt-1 text-sm font-semibold ${settings.apiContingencyEnabled ? "text-amber-500" : "text-muted-foreground"}`}>{settings.apiContingencyEnabled ? "Ligada" : "Desligada"}</p>
          <p className="text-xs text-muted-foreground">{settings.apiContingencyEnabled ? "cobra da API quando a assinatura acabar" : "nada é cobrado automaticamente"}</p>
        </CardBody></Card>
      </StatsGrid>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><h2 className="text-sm font-semibold">Chave da API da OpenAI (motor criativo)</h2></CardHeader>
          <CardBody className="flex flex-col gap-3 text-sm">
            <p className="text-muted-foreground">{settings.key.checkMessage ?? "Nenhuma chave cadastrada."}</p>
            <p className="text-xs text-muted-foreground">Atualizada em {when(settings.key.updatedAt)} · conferida em {when(settings.key.checkedAt)}</p>
            <Input type="password" autoComplete="off" placeholder={settings.key.masked ? "Cole a nova chave para substituir" : "sk-…"} value={keyInput} onChange={(event) => setKeyInput(event.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button disabled={!keyInput.trim() || busy !== undefined} onClick={() => void run("key", async () => { await setEditorialOpenAiKey(keyInput.trim()); setKeyInput(""); }, "Chave guardada e conferida.")}>
                {busy === "key" ? "Salvando…" : settings.key.masked ? "Substituir chave" : "Salvar chave"}
              </Button>
              <DisabledHint disabled={!settings.key.masked} reason="Nenhuma chave cadastrada para conferir.">
                <Button variant="secondary" disabled={!settings.key.masked || busy !== undefined} onClick={() => void run("check", recheckEditorialOpenAiKey, "Chave conferida.")}>Conferir agora (sem custo)</Button>
              </DisabledHint>
              <DisabledHint disabled={!settings.key.masked} reason="Nenhuma chave cadastrada para desativar.">
                <Button variant="danger" disabled={!settings.key.masked || busy !== undefined} onClick={() => setConfirmDisable(true)}>Desativar chave</Button>
              </DisabledHint>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader><h2 className="text-sm font-semibold">Contingência e prioridade</h2></CardHeader>
          <CardBody className="flex flex-col gap-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="font-medium">Usar a API quando a assinatura do Codex acabar</p>
                <p className="text-xs text-muted-foreground">Volta para a assinatura sozinha quando a cota renovar.</p>
              </div>
              <DisabledHint disabled={!keyActive && !settings.apiContingencyEnabled} reason="Cadastre e confira uma chave ativa antes de ligar.">
                <Switch checked={settings.apiContingencyEnabled} disabled={busy !== undefined || (!keyActive && !settings.apiContingencyEnabled)}
                  onCheckedChange={(checked) => void run("contingency", () => updateEditorialAiSettings({ apiContingencyEnabled: checked }))} />
              </DisabledHint>
            </div>
            <div className="flex flex-col gap-3 rounded-md border border-border p-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="font-medium">Imagens pela API direta (GPT Image)</p>
                  <p className="text-xs text-muted-foreground">Quando o raciocínio roda pela chave ou pelo Claude, a foto e a peça completa são geradas direto na API (paga por imagem). Pela assinatura, o Codex continua gerando sozinho.</p>
                </div>
                <DisabledHint disabled={!keyActive && !settings.apiImagesEnabled} reason="Cadastre e confira uma chave ativa antes de ligar.">
                  <Switch checked={settings.apiImagesEnabled} disabled={busy !== undefined || (!keyActive && !settings.apiImagesEnabled)}
                    onCheckedChange={(checked) => void run("images", () => updateEditorialAiSettings({ apiImagesEnabled: checked }))} />
                </DisabledHint>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">Modelo de imagem
                  <Select value={settings.imageModel} onValueChange={(value) => void run("imageModel", () => updateEditorialAiSettings({ imageModel: value as EditorialImageModel }))}>
                    {EDITORIAL_IMAGE_MODELS.map((model) => <SelectItem key={model} value={model}>{model}</SelectItem>)}
                  </Select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">Qualidade
                  <Select value={settings.imageQuality} onValueChange={(value) => void run("imageQuality", () => updateEditorialAiSettings({ imageQuality: value as EditorialImageQuality }))}>
                    {EDITORIAL_IMAGE_QUALITIES.map((quality) => <SelectItem key={quality} value={quality}>{QUALITY_LABELS[quality]}</SelectItem>)}
                  </Select>
                </label>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">Ordem de preferência das produções automáticas</p>
              {priority.map((id, index) => (
                <div key={id} className="flex items-center justify-between rounded-md border border-border px-3 py-2">
                  <span><span className="mr-2 tabular-nums text-muted-foreground">{index + 1}.</span>{PROVIDER_LABELS[id]}</span>
                  <span className="flex gap-1">
                    <Button variant="ghost" size="sm" aria-label="Subir" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="sm" aria-label="Descer" disabled={index === priority.length - 1} onClick={() => move(index, 1)}><ArrowDown className="h-4 w-4" /></Button>
                  </span>
                </div>
              ))}
              <div><Button variant="secondary" disabled={busy !== undefined || priority.join() === settings.providerPriority.join()} onClick={() => void run("priority", () => updateEditorialAiSettings({ providerPriority: priority }))}>Salvar prioridade</Button></div>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader><h2 className="text-sm font-semibold">Limites financeiros da API (US$)</h2></CardHeader>
          <CardBody className="flex flex-col gap-3 text-sm">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {([["runUsd", "Por execução"], ["dayUsd", "Por dia"], ["monthUsd", "Por mês"]] as const).map(([field, label]) => (
                <label key={field} className="flex flex-col gap-1 text-xs text-muted-foreground">{label}
                  <MoneyInput currencySymbol="US$" inputMode="decimal" value={limits[field]} onChange={(event) => setLimits({ ...limits, [field]: event.target.value })} />
                </label>
              ))}
            </div>
            {/* ACESSO HÍBRIDO (10/12/2026, migração 0222): limite mensal por provedor, com o gasto do mês ao lado. */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {([["openaiMonthUsd", "Mês — OpenAI", spend.monthByProvider.openaiUsd], ["anthropicMonthUsd", "Mês — Anthropic", spend.monthByProvider.anthropicUsd]] as const).map(([field, label, used]) => (
                <label key={field} className="flex flex-col gap-1 text-xs text-muted-foreground">{label}
                  <MoneyInput currencySymbol="US$" inputMode="decimal" value={limits[field]} onChange={(event) => setLimits({ ...limits, [field]: event.target.value })} />
                  <span className="tabular-nums">usado no mês {usd.format(used)}</span>
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Antes de cada chamada paga o motor reserva o pior caso da etapa; se não couber, a execução para antes de gastar.</p>
            <p className="text-xs text-muted-foreground">Os limites valem ao mesmo tempo: execução, empresa (perfil), provedor e plataforma. Atingiu qualquer um, novas chamadas pagas param e o motivo aparece em Alternâncias e bloqueios.</p>
            <div><Button disabled={busy !== undefined || Object.values(limitsValue).some((value) => !Number.isFinite(value))} onClick={() => void run("limits", () => updateEditorialAiSettings({ limits: limitsValue }))}>Salvar limites</Button></div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader><h2 className="text-sm font-semibold">Cotas e renovação</h2></CardHeader>
          <CardBody className="flex flex-col gap-2 text-sm">
            <QuotaLine label="Assinatura do Codex" value={runtime.codex} />
            <QuotaLine label="Claude do servidor" value={runtime.claude} />
            <QuotaLine label="API da OpenAI" value={runtime.api} />
            <p className="text-xs text-muted-foreground">Saldo de créditos da API: a OpenAI não informa a uma chave comum — consulte o painel de cobrança da OpenAI.</p>
          </CardBody>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader><h2 className="text-sm font-semibold">Consumo da API no mês (custo calculado pela tabela oficial)</h2></CardHeader>
        <CardBody className="flex flex-col gap-4 text-sm">
          <p className="text-xs text-muted-foreground tabular-nums">
            {spend.totals.calls} chamada(s) · acertado {usd.format(spend.totals.settledUsd)} · reservado em aberto {usd.format(spend.totals.openReservedUsd)} · provas experimentais {usd.format(spend.totals.experimentalUsd)}
            {spend.totals.estimatedCalls ? ` · ${spend.totals.estimatedCalls} com parte estimada (imagem)` : ""}
          </p>
          {spend.totals.calls === 0 ? <p className="text-muted-foreground">Nenhuma chamada paga neste período.</p> : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <SpendTable title="Por empresa" rows={spend.byWorkspace} />
              <SpendTable title="Por resultado da peça" rows={spend.byOutcome} />
              <SpendTable title="Por modelo" rows={spend.byModel} />
              <SpendTable title="Por etapa" rows={spend.byStep} />
              <SpendTable title="Por formato" rows={spend.byFormat} />
              <SpendTable title="Por provedor e modalidade" rows={spend.byAuthMode} />
            </div>
          )}
        </CardBody>
      </Card>

      <AuthEventsPanel />

      <ProfilesPanel />

      <UsagePanel />

      <ConfirmDialog
        open={confirmDisable}
        title={`Desativar a chave ${settings.key.masked ?? ""}?`}
        description="A chave é apagada do cofre e a contingência pela API é desligada. Produções em andamento pela API param na próxima chamada; a assinatura do Codex e o Claude seguem normais."
        confirmLabel="Desativar"
        variant="danger"
        busy={busy === "disable"}
        onCancel={() => setConfirmDisable(false)}
        onConfirm={() => void run("disable", async () => { await setEditorialOpenAiKey(""); setConfirmDisable(false); }, "Chave desativada.")}
      />
    </div>
  );
}

function DisabledHint({ disabled, reason, children }: { disabled: boolean; reason: string; children: React.ReactNode }) {
  if (!disabled) return <>{children}</>;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild><span tabIndex={0}>{children}</span></TooltipTrigger>
        <TooltipContent>{reason}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function QuotaLine({ label, value }: { label: string; value: unknown }) {
  const item = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const status = typeof item.status === "string" ? item.status : undefined;
  return (
    <div className="flex items-start justify-between gap-3 rounded-md border border-border px-3 py-2">
      <span className="font-medium">{label}</span>
      <span className="text-right text-xs text-muted-foreground">{status ?? "—"}{item.until ? ` · renova ${when(item.until)}` : ""}{item.detail ? <><br />{String(item.detail)}</> : null}</span>
    </div>
  );
}

function SpendTable({ title, rows }: { title: string; rows: EditorialSpendGroup[] }) {
  return (
    <div>
      <p className="mb-1 text-xs font-medium text-muted-foreground">{title}</p>
      <table className="w-full text-xs">
        <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal">Item</th><th className="py-1 text-right font-normal">Chamadas</th><th className="py-1 text-right font-normal">Custo</th></tr></thead>
        <tbody>
          {rows.length === 0 ? <tr><td className="py-1" colSpan={3}>—</td></tr> : rows.map((row) => (
            <tr key={row.key} className="border-t border-border">
              <td className="py-1">{row.key}</td>
              <td className="py-1 text-right tabular-nums">{row.calls}</td>
              <td className="py-1 text-right tabular-nums">{usd.format(row.costUsd)}{row.reservedUsd ? ` (+${usd.format(row.reservedUsd)} reservado)` : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
