"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ErrorState } from "@/components/ErrorState";
import { Textarea } from "@/components/Field";
import { Spinner } from "@/components/Spinner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDateTime } from "@/lib/format";
import { ART_EXCEPTION_STATUS_LABEL, decideArtException, fetchArtExceptions, type ArtException } from "./art-exceptions-api";

const DIMENSION_LABEL: Record<string, string> = { technical: "Técnica (Gate + revisão)", creative: "Criativa", commercial: "Comercial", consumer: "Consumidor", artistic: "Artística" };
const REASON_MIN = 10;
const score = (value: number) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(value);

/**
 * Peças retidas SÓ pela nota artística do motor (10/12/2026). A decisão é de quem aprova publicações nesta empresa e vale
 * só para a imagem exata mostrada; autorizar não publica — a peça vai para a aprovação explícita no WhatsApp.
 * Sem pedidos, o painel não aparece.
 */
export function ArtExceptionsPanel({ workspaceId }: { workspaceId: string }) {
  const [items, setItems] = useState<ArtException[] | undefined>();
  const [error, setError] = useState<unknown>();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<{ item: ArtException; decision: "authorize" | "decline" } | undefined>();
  const [busy, setBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | undefined>();

  const load = useCallback(() => {
    setError(undefined);
    fetchArtExceptions(workspaceId).then(setItems).catch(setError);
  }, [workspaceId]);
  useEffect(load, [load]);

  if (error) return <div className="mb-6"><ErrorState error={error} onRetry={load} /></div>;
  if (!items) return <div className="mb-6 flex items-center gap-2 text-sm text-muted-foreground"><Spinner /> Carregando peças retidas…</div>;
  const visible = items.filter((item) => item.status === "pending" || Date.now() - Date.parse(item.decidedAt ?? item.requestedAt) < 14 * 86400000);
  if (!visible.length) return null;

  const decide = async () => {
    if (!confirm) return;
    setBusy(true);
    setDecisionError(undefined);
    try {
      await decideArtException(workspaceId, confirm.item.id, confirm.decision, reasons[confirm.item.id] ?? "");
      setConfirm(undefined);
      load();
    } catch (failure) {
      setDecisionError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mb-6">
      <CardHeader>
        <h2 className="text-base font-semibold">Peças retidas pela nota artística</h2>
        <p className="text-sm text-muted-foreground">
          Passaram em todas as outras validações e ficaram abaixo do piso artístico do motor. Você pode autorizar uma exceção só para a imagem exata mostrada.
          Autorizar não publica: a peça segue para a sua aprovação no WhatsApp. O piso e a nota do motor não mudam.
        </p>
      </CardHeader>
      <CardBody className="space-y-6">
        {visible.map((item) => {
          const reason = reasons[item.id] ?? "";
          const pending = item.status === "pending";
          const blocked = reason.trim().length < REASON_MIN;
          return (
            <div key={item.id} className="flex flex-col gap-4 border-b border-border pb-6 last:border-0 last:pb-0 md:flex-row">
              {item.previewDataUrl ? <img src={item.previewDataUrl} alt={`Peça retida ${item.ideaExternalId}`} className="w-full max-w-[240px] rounded-md border border-border" /> : null}
              <div className="min-w-0 flex-1 space-y-2 text-sm">
                <div className="font-medium">{item.ideaExternalId}{item.ideaTitle ? ` — ${item.ideaTitle}` : ""}</div>
                <div className="text-muted-foreground">{ART_EXCEPTION_STATUS_LABEL[item.status]} · pedido em {formatDateTime(item.requestedAt)}</div>
                <div>
                  Nota artística do motor: <span className="tabular-nums font-medium">{score(item.engineArtMean)}</span> (mínimo <span className="tabular-nums">{score(item.artMinimum)}</span>)
                </div>
                {item.engineArtDetail ? <div className="text-muted-foreground">{item.engineArtDetail}</div> : null}
                <ul className="space-y-0.5 text-muted-foreground">
                  {Object.entries(item.dimensions ?? {}).map(([key, value]) => (
                    <li key={key}>{DIMENSION_LABEL[key] ?? key}: {value?.ok ? "aprovada" : "não aprovada"}</li>
                  ))}
                </ul>
                <div className="break-all text-xs text-muted-foreground">Imagem exata: sha256 {item.imageSha256}{item.imageWidth && item.imageHeight ? ` · ${item.imageWidth}×${item.imageHeight}` : ""}</div>
                {item.decidedAt ? <div className="text-muted-foreground">Decidido por {item.decidedByName ?? "—"} em {formatDateTime(item.decidedAt)}: “{item.decisionReason}”</div> : null}
                {item.invalidatedReason ? <div className="text-muted-foreground">{item.invalidatedReason}</div> : null}
                {pending ? (
                  <div className="space-y-2 pt-2">
                    <Textarea rows={2} placeholder="Motivo da sua decisão (obrigatório)" value={reason} maxLength={600} onChange={(event) => setReasons((current) => ({ ...current, [item.id]: event.target.value }))} />
                    <div className="flex flex-wrap gap-2">
                      <Blocked reason={blocked ? `Escreva o motivo (mínimo ${REASON_MIN} caracteres)` : undefined}><Button variant="primary" disabled={blocked} onClick={() => setConfirm({ item, decision: "authorize" })}>Autorizar exceção artística</Button></Blocked>
                      <Blocked reason={blocked ? `Escreva o motivo (mínimo ${REASON_MIN} caracteres)` : undefined}><Button variant="secondary" disabled={blocked} onClick={() => setConfirm({ item, decision: "decline" })}>Manter retida</Button></Blocked>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}
      </CardBody>
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.decision === "authorize" ? `Autorizar a exceção artística de ${confirm.item.ideaExternalId}?` : `Manter ${confirm?.item.ideaExternalId ?? ""} retida?`}
        description={confirm?.decision === "authorize"
          ? `Vale só para esta imagem (sha256 ${confirm.item.imageSha256.slice(0, 16)}…) e só para a nota artística. A nota do motor (${score(confirm.item.engineArtMean)}) fica registrada. Nada é publicado agora: a peça segue para a sua aprovação no WhatsApp. A decisão é definitiva.${decisionError ? ` Erro: ${decisionError}` : ""}`
          : `A nota do motor fica mantida e a peça continua retida. A decisão é definitiva.${decisionError ? ` Erro: ${decisionError}` : ""}`}
        confirmLabel={confirm?.decision === "authorize" ? "Autorizar" : "Manter retida"}
        variant={confirm?.decision === "authorize" ? "primary" : "danger"}
        busy={busy}
        onConfirm={decide}
        onCancel={() => { setConfirm(undefined); setDecisionError(undefined); }}
      />
    </Card>
  );
}

/** Ação bloqueada: o botão desabilitado fica visível e o Tooltip explica o motivo (regra 8 do design system). */
function Blocked({ reason, children }: { reason?: string; children: React.ReactNode }) {
  if (!reason) return <>{children}</>;
  return <Tooltip><TooltipTrigger asChild><span tabIndex={0} className="inline-flex">{children}</span></TooltipTrigger><TooltipContent>{reason}</TooltipContent></Tooltip>;
}
