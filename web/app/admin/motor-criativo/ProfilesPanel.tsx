"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Input, MoneyInput, Select, SelectItem, Textarea } from "@/components/Field";
import { Modal } from "@/components/Modal";
import { Spinner } from "@/components/Spinner";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  PROFILE_ACCESS,
  PROFILE_CONTINGENCY_MODES,
  PROFILE_EFFORTS,
  PROFILE_FORMATS,
  PROFILE_IMAGE_MODELS,
  PROFILE_IMAGE_PROVIDERS,
  PROFILE_IMAGE_QUALITIES,
  PROFILE_STRATEGIES,
  PROFILE_TEXT_PROVIDERS,
  changeProductionProfileStatus,
  createProductionProfileVersion,
  fetchProductionProfiles,
  profileChargesUsage,
  profileLabel,
  type ProductionProfile,
  type ProductionProfileConfig,
  type ProductionProfileStatus,
  type ProfileApprovalRule,
  type ProfileTextStep,
  type WorkspaceProfiles,
} from "@/features/platform-admin/editorial-profiles-api";

// Rótulos das opções. As listas vêm do espelho em editorial-profiles-api.ts (fonte: src/domain/editorial/production-profile.ts).
const STATUS: Record<ProductionProfileStatus, { label: string; chip: string }> = {
  active: { label: "Ativo", chip: "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 font-semibold" },
  shadow: { label: "Sombra", chip: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300" },
  draft: { label: "Rascunho", chip: "border-border bg-muted text-muted-foreground" },
  retired: { label: "Aposentado", chip: "border-border text-muted-foreground line-through" },
};
const PROVIDER: Record<string, string> = { claude: "Claude", codex: "Codex (GPT)" };
const ACCESS: Record<string, string> = {
  subscription: "Assinatura",
  api: "Chave de API (cobrança por uso)",
  hybrid: "Híbrido — assinatura primeiro, API quando a cota acabar",
};
// TERMOS DOS PROVEDORES (10/12/2026): aviso sempre que o Diretor ou a Revisão usar assinatura (pura ou no híbrido).
const TERMS_NOTICE = "Termos dos provedores (verificado em 10/12/2026): Anthropic e OpenAI não permitem usar a assinatura para um serviço automatizado que produz para outras empresas — use assinatura/híbrido só para validação interna; produção comercial = API.";
const usesSubscription = (config: Pick<ProductionProfileConfig, "director" | "review">) =>
  [config.director.access, config.review.access].some((access) => access === "subscription" || access === "hybrid");
const IMAGE_PROVIDER: Record<string, string> = { openai_images: "API de imagens da OpenAI", codex_native: "Ferramenta nativa do Codex", none: "Sem geração de imagem" };
const QUALITY: Record<string, string> = { low: "Baixa (teste)", medium: "Média", high: "Alta", xhigh: "Muito alta", max: "Máxima" };
const EFFORT: Record<string, string> = { default: "Padrão do provedor", low: "Baixo", medium: "Médio", high: "Alto" };
const STRATEGY: Record<string, string> = {
  peca_completa_ia: "Peça completa por IA",
  composicao_ativos: "Composição com ativos",
  composicao_deterministica: "Composição determinística",
  designer_programatico: "Designer programático",
  producao_hibrida: "Produção híbrida",
};
const FORMAT: Record<string, string> = { single_image: "Imagem única" };
const ACTION: Record<string, string> = { criado: "Criado", em_sombra: "Em sombra", ativado: "Ativado", aposentado: "Aposentado", rascunho: "Voltou a rascunho" };

const usd = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const when = (value?: string | null) => (value && !Number.isNaN(Date.parse(value)) ? dateTime.format(new Date(value)) : "—");
const statusLabel = (status: ProductionProfileStatus | null) => (status ? STATUS[status].label : "—");
const moneyText = (value: number) => (Number.isFinite(value) ? value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "");
const moneyValue = (text: string) => Number(text.replace(/\./g, "").replace(",", ".") || "0");

function approvalText(rule: ProfileApprovalRule | null): string {
  if (!rule) return "Sem regra de aprovação cadastrada para esta empresa.";
  if (!rule.enabled) return "Aprovação pelo WhatsApp desligada";
  return `Aprovação pelo WhatsApp ligada · sem resposta: ${rule.onTimeout === "publish" ? "publicar" : "não publicar"} · reprovada: ${rule.onReject === "return" ? "devolver a pauta" : "refazer a mesma ideia"}`;
}

function contingencyText(config: ProductionProfileConfig): string {
  return config.contingency.mode === "profile" ? `Usar o perfil ${config.contingency.profileKey ?? "—"}` : "Aguardar o provedor (nunca troca de modelo em silêncio)";
}

function limitsText(config: ProductionProfileConfig): string {
  const { limits } = config;
  return `${usd.format(limits.runUsd)} por execução · ${usd.format(limits.dayUsd)} por dia · ${usd.format(limits.monthUsd)} por mês · ${limits.maxPaidImagesPerRun} imagem(ns) paga(s) e ${limits.maxAiCallsPerRun} chamadas de IA por execução`;
}

type Confirm = { kind: "active" | "retired"; profile: ProductionProfile; workspace: WorkspaceProfiles };

/**
 * PERFIS DE PRODUÇÃO (10/12/2026, migração 0221): a configuração do motor por empresa, versionada. Uma versão gravada
 * nunca muda (editar = nova versão); sombra = o piloto registra o que faria, sem usar; ativo = usado nas produções.
 * A validação é do servidor (domínio); a regra de aprovação é da empresa e aparece aqui só para leitura.
 */
export function ProfilesPanel() {
  const [data, setData] = useState<WorkspaceProfiles[] | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | undefined>();
  const [busy, setBusy] = useState<string | undefined>();
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<Confirm | undefined>();
  const [editing, setEditing] = useState<{ workspace: WorkspaceProfiles; base?: ProductionProfile } | undefined>();

  const load = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      setData(await fetchProductionProfiles());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao carregar os perfis de produção.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function changeStatus(profile: ProductionProfile, status: ProductionProfileStatus, ok: string, confirmCharges?: boolean) {
    setBusy(`${profile.id}:${status}`);
    setMessage(undefined);
    try {
      await changeProductionProfileStatus(profile.id, { status, ...(confirmCharges ? { confirmCharges: true } : {}) });
      setConfirm(undefined);
      await load();
      setMessage({ kind: "ok", text: ok });
    } catch (e) {
      setConfirm(undefined);
      setMessage({ kind: "err", text: e instanceof Error ? e.message : "Falhou." });
    } finally {
      setBusy(undefined);
    }
  }

  const confirmCharges = confirm?.kind === "active" && profileChargesUsage(confirm.profile.config);
  const currentActive = confirm?.workspace.profiles.find((item) => item.status === "active" && item.id !== confirm.profile.id);

  return (
    <Card className="mt-6">
      <CardHeader>
        <h2 className="text-sm font-semibold">Perfis de produção</h2>
        <p className="text-xs text-muted-foreground">Configuração do motor por empresa, em versões. Uma versão salva nunca muda: para editar, crie uma nova. Em sombra o piloto só registra o que faria; ativo é o que ele usa.</p>
      </CardHeader>
      <CardBody className="flex flex-col gap-4 text-sm">
        {message ? (
          <div className={`rounded-lg border px-4 py-2 text-sm ${message.kind === "ok" ? "border-primary/40 bg-primary/10 text-primary" : "border-destructive/40 bg-destructive/10 text-destructive"}`}>{message.text}</div>
        ) : null}
        {loading && !data ? (
          <div className="flex items-center gap-2 py-6 text-muted-foreground"><Spinner className="h-4 w-4" /> Carregando…</div>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 py-2">
            <p className="text-destructive">{error}</p>
            <Button variant="secondary" onClick={() => void load()}>Tentar de novo</Button>
          </div>
        ) : !data || data.length === 0 ? (
          <p className="text-muted-foreground">Nenhuma empresa com perfil de produção. A migração 0221 cria a “Peça completa por IA” em sombra para as empresas das peças aprovadas.</p>
        ) : (
          data.map((workspace) => {
            const active = workspace.profiles.find((item) => item.status === "active");
            const current = workspace.profiles.find((item) => item.id === selected[workspace.workspaceId]) ?? active ?? workspace.profiles[0];
            return (
              <div key={workspace.workspaceId} className="flex flex-col gap-3 rounded-lg border border-border p-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <p className="font-semibold">{workspace.workspaceName}</p>
                  {active ? (
                    <p className="text-xs text-emerald-600 dark:text-emerald-300">Em uso: {active.name} ({profileLabel(active)}) · ativado em {when(active.activatedAt)}</p>
                  ) : (
                    <p className="text-xs text-amber-600 dark:text-amber-400">Sem perfil ativo — o piloto usa o caminho atual</p>
                  )}
                </div>

                {workspace.profiles.length ? (
                  <div className="flex flex-wrap gap-2">
                    {workspace.profiles.map((profile) => (
                      <button
                        key={profile.id}
                        type="button"
                        onClick={() => setSelected({ ...selected, [workspace.workspaceId]: profile.id })}
                        className={`rounded-full border px-2.5 py-0.5 text-xs transition ${STATUS[profile.status].chip} ${current?.id === profile.id ? "ring-2 ring-primary/50" : ""}`}
                        title={profile.name}
                      >
                        {profileLabel(profile)} · {STATUS[profile.status].label}
                      </button>
                    ))}
                  </div>
                ) : <p className="text-xs text-muted-foreground">Nenhuma versão ainda.</p>}

                {current ? <ProfileSummary profile={current} /> : null}

                <div className="rounded-md border border-border bg-muted/40 px-3 py-2">
                  <p className="text-xs font-medium text-muted-foreground">Aprovação e publicação</p>
                  <p className="text-sm">{approvalText(workspace.approval)}</p>
                  <p className="text-xs text-muted-foreground">Regra da empresa — configurada nas configurações de aprovação da empresa.</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" disabled={busy !== undefined} onClick={() => setEditing({ workspace, base: current })}>Nova versão</Button>
                  {current ? (
                    <>
                      <DisabledHint disabled={current.status !== "draft"} reason={current.status === "shadow" ? "Esta versão já está em sombra." : "Só um rascunho vai para a sombra."}>
                        <Button variant="secondary" disabled={busy !== undefined || current.status !== "draft"}
                          onClick={() => void changeStatus(current, "shadow", `${profileLabel(current)} em sombra: o piloto registra o que faria, sem usar.`)}>
                          {busy === `${current.id}:shadow` ? "Salvando…" : "Colocar em sombra"}
                        </Button>
                      </DisabledHint>
                      <DisabledHint disabled={current.status === "active" || current.status === "retired"} reason={current.status === "active" ? "Esta versão já está ativa." : "Versão aposentada não volta — crie uma nova versão."}>
                        <Button disabled={busy !== undefined || current.status === "active" || current.status === "retired"} onClick={() => setConfirm({ kind: "active", profile: current, workspace })}>Ativar</Button>
                      </DisabledHint>
                      <DisabledHint disabled={current.status === "retired"} reason="Esta versão já está aposentada.">
                        <Button variant="danger" disabled={busy !== undefined || current.status === "retired"} onClick={() => setConfirm({ kind: "retired", profile: current, workspace })}>Aposentar</Button>
                      </DisabledHint>
                    </>
                  ) : null}
                </div>

                <div>
                  <p className="mb-1 text-xs font-medium text-muted-foreground">Histórico</p>
                  {workspace.events.length === 0 ? <p className="text-xs text-muted-foreground">Sem eventos.</p> : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal">Data/hora</th><th className="py-1 font-normal">Ação</th><th className="py-1 font-normal">Versão</th><th className="py-1 font-normal">De → para</th><th className="py-1 font-normal">Quem</th></tr></thead>
                        <tbody>
                          {workspace.events.map((event) => {
                            const profile = workspace.profiles.find((item) => item.id === event.profileId);
                            return (
                              <tr key={event.id} className="border-t border-border">
                                <td className="py-1 tabular-nums">{when(event.createdAt)}</td>
                                <td className="py-1">{ACTION[event.action] ?? event.action}</td>
                                <td className="py-1">{profile ? profileLabel(profile) : "—"}</td>
                                <td className="py-1">{statusLabel(event.fromStatus)} → {statusLabel(event.toStatus)}</td>
                                <td className="py-1">{event.actorName ?? event.actor ?? "—"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </CardBody>

      {editing ? (
        <NewVersionModal
          workspace={editing.workspace}
          base={editing.base}
          onClose={() => setEditing(undefined)}
          onSaved={async (profile) => {
            setEditing(undefined);
            setSelected((prev) => ({ ...prev, [profile.workspaceId]: profile.id }));
            await load();
            setMessage({ kind: "ok", text: `${profileLabel(profile)} salvo como rascunho.` });
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirm !== undefined}
        title={confirm ? `${confirm.kind === "active" ? "Ativar" : "Aposentar"} ${profileLabel(confirm.profile)} em ${confirm.workspace.workspaceName}?` : ""}
        description={!confirm ? "" : confirm.kind === "active"
          ? `O piloto passa a usar este perfil nas próximas produções desta empresa.${currentActive ? ` O ativo atual (${profileLabel(currentActive)}) será aposentado.` : ""}`
          : confirm.profile.status === "active"
            ? "A empresa fica sem perfil ativo: o piloto volta ao caminho atual. Versão aposentada não volta — para usar de novo, crie uma nova versão."
            : "A versão sai das opções de uso. Versão aposentada não volta — para usar de novo, crie uma nova versão."}
        confirmLabel={confirm?.kind === "active" ? (confirmCharges ? "Ativar e autorizar cobrança" : "Ativar") : "Aposentar"}
        variant={confirm?.kind === "active" ? "primary" : "danger"}
        busy={confirm !== undefined && busy === `${confirm.profile.id}:${confirm.kind}`}
        onCancel={() => setConfirm(undefined)}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.kind === "active") void changeStatus(confirm.profile, "active", `${profileLabel(confirm.profile)} ativo.`, confirmCharges);
          else void changeStatus(confirm.profile, "retired", `${profileLabel(confirm.profile)} aposentado.`);
        }}
      >
        {confirm?.kind === "active" ? (
          <div className="flex flex-col gap-2 text-sm">
            <p><span className="text-muted-foreground">Limites:</span> <span className="tabular-nums">{limitsText(confirm.profile.config)}</span></p>
            {confirmCharges ? (
              <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-700 dark:text-amber-300">
                Este perfil usa cobrança por uso ({confirm.profile.config.image.provider === "openai_images" ? "API de imagens" : "chave de API"}): até {usd.format(confirm.profile.config.limits.runUsd)} por execução, {usd.format(confirm.profile.config.limits.dayUsd)} por dia e {usd.format(confirm.profile.config.limits.monthUsd)} por mês. Ao confirmar, você autoriza essas cobranças.
              </p>
            ) : <p className="text-muted-foreground">Sem cobrança por uso: só assinatura.</p>}
          </div>
        ) : null}
      </ConfirmDialog>
    </Card>
  );
}

function TermsNotice() {
  return <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">{TERMS_NOTICE}</p>;
}

function ProfileSummary({ profile }: { profile: ProductionProfile }) {
  const { config } = profile;
  const text = (step: ProfileTextStep) => `${PROVIDER[step.provider] ?? step.provider} · ${step.model} · ${ACCESS[step.access] ?? step.access}${step.effort ? ` · esforço ${EFFORT[step.effort]?.toLowerCase() ?? step.effort}` : ""}`;
  const rows: Array<[string, string]> = [
    ["Diretor Criativo", text(config.director)],
    ["Revisão", text(config.review)],
    ["Imagem", config.image.provider === "openai_images" ? `${IMAGE_PROVIDER.openai_images} · ${config.image.model ?? "—"} · qualidade ${QUALITY[config.image.quality ?? ""]?.toLowerCase() ?? config.image.quality ?? "—"}` : IMAGE_PROVIDER[config.image.provider] ?? config.image.provider],
    ["Estratégia", `${config.strategy.allowed.map((item) => STRATEGY[item] ?? item).join(", ")} · ${config.strategy.rounds} rodada(s) · volta a outro caminho: ${config.strategy.fallback ? "sim" : "não"}`],
    ["Pauta em camadas", config.brief.layers ? "Sim" : "Não"],
    ["Formatos", config.formats.map((item) => FORMAT[item] ?? item).join(", ")],
    ["Limites", limitsText(config)],
    ["Contingência", contingencyText(config)],
  ];
  return (
    <div className="rounded-md border border-border px-3 py-2">
      <p className="mb-1 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{profile.name}</span> · {profileLabel(profile)} · {STATUS[profile.status].label} · criado em {when(profile.createdAt)}
        {profileChargesUsage(config) ? <span className="text-amber-600 dark:text-amber-400"> · usa cobrança por uso</span> : null}
      </p>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-[10rem_1fr]">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {profile.notes ? <p className="mt-1 text-xs text-muted-foreground">{profile.notes}</p> : null}
      {usesSubscription(config) ? <div className="mt-2"><TermsNotice /></div> : null}
    </div>
  );
}

const DEFAULT_CONFIG: ProductionProfileConfig = {
  schema: 1,
  director: { provider: "claude", model: "claude-opus-5-5", access: "subscription", effort: null },
  review: { provider: "claude", model: "claude-sonnet-5-5", access: "subscription", effort: null },
  image: { provider: "none", model: null, quality: null, access: "subscription" },
  strategy: { allowed: ["composicao_deterministica"], rounds: 1, fallback: false },
  brief: { layers: false },
  formats: ["single_image"],
  limits: { runUsd: 0, dayUsd: 0, monthUsd: 0, maxPaidImagesPerRun: 0, maxAiCallsPerRun: 10 },
  contingency: { mode: "wait", profileKey: null },
};

function NewVersionModal({ workspace, base, onClose, onSaved }: { workspace: WorkspaceProfiles; base?: ProductionProfile; onClose: () => void; onSaved: (profile: ProductionProfile) => Promise<void> }) {
  const initial = base?.config ?? DEFAULT_CONFIG;
  const [profileKey, setProfileKey] = useState(base?.profileKey ?? "");
  const [name, setName] = useState(base?.name ?? "");
  const [notes, setNotes] = useState("");
  const [config, setConfig] = useState<ProductionProfileConfig>(() => JSON.parse(JSON.stringify(initial)) as ProductionProfileConfig);
  const [money, setMoney] = useState({ runUsd: moneyText(initial.limits.runUsd), dayUsd: moneyText(initial.limits.dayUsd), monthUsd: moneyText(initial.limits.monthUsd) });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const otherKeys = [...new Set(workspace.profiles.filter((item) => item.status !== "retired" && item.profileKey !== profileKey).map((item) => item.profileKey))];

  const set = <K extends keyof ProductionProfileConfig>(key: K, value: ProductionProfileConfig[K]) => setConfig((prev) => ({ ...prev, [key]: value }));

  async function save() {
    setSaving(true);
    setErrors([]);
    // A forma de acesso da imagem não é escolha livre: API de imagens = sempre por chave; sem API, segue o Diretor.
    const image = config.image.provider === "openai_images"
      ? { provider: "openai_images" as const, model: config.image.model ?? PROFILE_IMAGE_MODELS[0], quality: config.image.quality ?? "high", access: "api" as const }
      : { provider: config.image.provider, model: null, quality: null, access: config.director.access };
    const payload: ProductionProfileConfig = {
      ...config,
      image,
      limits: { ...config.limits, runUsd: moneyValue(money.runUsd), dayUsd: moneyValue(money.dayUsd), monthUsd: moneyValue(money.monthUsd) },
      contingency: config.contingency.mode === "wait" ? { mode: "wait", profileKey: null } : { mode: "profile", profileKey: config.contingency.profileKey?.trim() || null },
    };
    try {
      const profile = await createProductionProfileVersion({ workspaceId: workspace.workspaceId, profileKey: profileKey.trim(), name: name.trim(), config: payload, notes: notes.trim() || null });
      await onSaved(profile);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Falhou.";
      setErrors(message.replace(/\.$/, "").split("; ").filter(Boolean));
    } finally {
      setSaving(false);
    }
  }

  const toggle = <T extends string>(list: T[], item: T, on: boolean) => (on ? [...new Set([...list, item])] : list.filter((value) => value !== item));

  return (
    <Modal title={`Nova versão — ${workspace.workspaceName}`} onClose={onClose} maxWidthClass="sm:max-w-3xl">
      <div className="flex flex-col gap-4 text-sm">
        <p className="text-xs text-muted-foreground">{base ? `Preenchido a partir de ${profileLabel(base)}. ` : ""}A nova versão é salva como rascunho; a versão de origem não muda. Mesma chave = próxima versão do mesmo perfil.</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Chave do perfil"><Input value={profileKey} onChange={(event) => setProfileKey(event.target.value)} placeholder="peca-completa" /></Field>
          <Field label="Nome"><Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Peça completa por IA" /></Field>
        </div>

        <StepFields title="Diretor Criativo" step={config.director} onChange={(step) => set("director", step)} />
        <StepFields title="Revisão" step={config.review} onChange={(step) => set("review", step)} />
        {usesSubscription(config) ? <TermsNotice /> : null}

        <Section title="Imagem">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Provedor">
              <Select value={config.image.provider} onValueChange={(value) => set("image", { ...config.image, provider: value as ProductionProfileConfig["image"]["provider"] })}>
                {PROFILE_IMAGE_PROVIDERS.map((item) => <SelectItem key={item} value={item}>{IMAGE_PROVIDER[item]}</SelectItem>)}
              </Select>
            </Field>
            {config.image.provider === "openai_images" ? (
              <>
                <Field label="Modelo">
                  <Select value={config.image.model ?? PROFILE_IMAGE_MODELS[0]} onValueChange={(value) => set("image", { ...config.image, model: value })}>
                    {PROFILE_IMAGE_MODELS.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                  </Select>
                </Field>
                <Field label="Qualidade">
                  <Select value={config.image.quality ?? "high"} onValueChange={(value) => set("image", { ...config.image, quality: value })}>
                    {PROFILE_IMAGE_QUALITIES.map((item) => <SelectItem key={item} value={item}>{QUALITY[item]}</SelectItem>)}
                  </Select>
                </Field>
              </>
            ) : null}
          </div>
          {config.image.provider === "openai_images" ? <p className="text-xs text-muted-foreground">A API de imagens é sempre por chave (cobrança por imagem).</p> : null}
        </Section>

        <Section title="Estratégia">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PROFILE_STRATEGIES.map((item) => (
              <label key={item} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-1.5">
                <span>{STRATEGY[item]}</span>
                <Switch checked={config.strategy.allowed.includes(item)} onCheckedChange={(on) => set("strategy", { ...config.strategy, allowed: toggle(config.strategy.allowed, item, on) })} />
              </label>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Rodadas">
              <Select value={String(config.strategy.rounds)} onValueChange={(value) => set("strategy", { ...config.strategy, rounds: Number(value) })}>
                {[1, 2, 3].map((item) => <SelectItem key={item} value={String(item)}>{item}</SelectItem>)}
              </Select>
            </Field>
            <label className="flex items-center justify-between gap-2 self-end rounded-md border border-border px-3 py-2">
              <span>Pode voltar a outro caminho</span>
              <Switch checked={config.strategy.fallback} onCheckedChange={(on) => set("strategy", { ...config.strategy, fallback: on })} />
            </label>
          </div>
        </Section>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
            <span>Pauta em camadas</span>
            <Switch checked={config.brief.layers} onCheckedChange={(on) => set("brief", { layers: on })} />
          </label>
          {PROFILE_FORMATS.map((item) => (
            <label key={item} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
              <span>Formato: {FORMAT[item]}</span>
              <Switch checked={config.formats.includes(item)} onCheckedChange={(on) => set("formats", toggle(config.formats, item, on))} />
            </label>
          ))}
        </div>

        <Section title="Limites">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {([["runUsd", "Por execução"], ["dayUsd", "Por dia"], ["monthUsd", "Por mês"]] as const).map(([field, label]) => (
              <Field key={field} label={label}>
                <MoneyInput currencySymbol="US$" inputMode="decimal" value={money[field]} onChange={(event) => setMoney({ ...money, [field]: event.target.value })} />
              </Field>
            ))}
            <Field label="Imagens pagas por execução">
              <Select value={String(config.limits.maxPaidImagesPerRun)} onValueChange={(value) => set("limits", { ...config.limits, maxPaidImagesPerRun: Number(value) })}>
                {[0, 1, 2, 3].map((item) => <SelectItem key={item} value={String(item)}>{item}</SelectItem>)}
              </Select>
            </Field>
            <Field label="Chamadas de IA por execução">
              <Input type="number" min={3} max={30} className="tabular-nums" value={String(config.limits.maxAiCallsPerRun)} onChange={(event) => set("limits", { ...config.limits, maxAiCallsPerRun: Number(event.target.value) })} />
            </Field>
          </div>
        </Section>

        <Section title="Contingência">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Se o provedor não estiver disponível">
              <Select value={config.contingency.mode} onValueChange={(value) => set("contingency", { mode: value as ProductionProfileConfig["contingency"]["mode"], profileKey: value === "wait" ? null : config.contingency.profileKey })}>
                {PROFILE_CONTINGENCY_MODES.map((item) => <SelectItem key={item} value={item}>{item === "wait" ? "Aguardar o provedor" : "Usar outro perfil"}</SelectItem>)}
              </Select>
            </Field>
            {config.contingency.mode === "profile" ? (
              <Field label="Chave do perfil alternativo">
                <Input value={config.contingency.profileKey ?? ""} onChange={(event) => set("contingency", { mode: "profile", profileKey: event.target.value })} placeholder={otherKeys[0] ?? "outro-perfil"} />
              </Field>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            {config.contingency.mode === "wait" ? "Nunca troca de modelo em silêncio: sem o provedor, a execução espera." : `O perfil alternativo precisa existir nesta empresa para ativar.${otherKeys.length ? ` Perfis desta empresa: ${otherKeys.join(", ")}.` : ""}`}
          </p>
        </Section>

        <Field label="Observações (opcional)"><Textarea rows={2} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>

        {errors.length ? (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive">
            <p className="text-xs font-medium">O servidor recusou a versão:</p>
            <ul className="list-disc pl-5 text-xs">{errors.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        ) : null}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancelar</Button>
          <Button disabled={saving || !profileKey.trim() || !name.trim()} onClick={() => void save()}>{saving ? "Salvando…" : "Salvar nova versão"}</Button>
        </div>
      </div>
    </Modal>
  );
}

function StepFields({ title, step, onChange }: { title: string; step: ProfileTextStep; onChange: (step: ProfileTextStep) => void }) {
  return (
    <Section title={title}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Field label="Provedor">
          <Select value={step.provider} onValueChange={(value) => onChange({ ...step, provider: value as ProfileTextStep["provider"] })}>
            {PROFILE_TEXT_PROVIDERS.map((item) => <SelectItem key={item} value={item}>{PROVIDER[item]}</SelectItem>)}
          </Select>
        </Field>
        <Field label="Modelo"><Input value={step.model} onChange={(event) => onChange({ ...step, model: event.target.value })} placeholder={step.provider === "claude" ? "claude-…" : "gpt-…"} /></Field>
        <Field label="Acesso">
          <Select value={step.access} onValueChange={(value) => onChange({ ...step, access: value as ProfileTextStep["access"] })}>
            {PROFILE_ACCESS.map((item) => <SelectItem key={item} value={item}>{ACCESS[item]}</SelectItem>)}
          </Select>
        </Field>
        <Field label="Esforço">
          <Select value={step.effort ?? "default"} onValueChange={(value) => onChange({ ...step, effort: value === "default" ? null : (value as ProfileTextStep["effort"]) })}>
            <SelectItem value="default">{EFFORT.default}</SelectItem>
            {PROFILE_EFFORTS.map((item) => <SelectItem key={item} value={item}>{EFFORT[item]}</SelectItem>)}
          </Select>
        </Field>
      </div>
    </Section>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="flex flex-col gap-1 text-xs text-muted-foreground">{label}{children}</label>;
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
