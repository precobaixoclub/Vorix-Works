"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { Spinner } from "@/components/Spinner";
import { fetchEditorialAuthEvents, type EditorialAuthEvent } from "@/features/platform-admin/editorial-ai-api";

const PROVIDER: Record<EditorialAuthEvent["provider"], string> = { anthropic: "Anthropic", openai: "OpenAI" };
const KIND: Record<EditorialAuthEvent["kind"], string> = { alternancia: "Alternância", retorno: "Retorno", limite: "Limite", saldo: "Saldo", modelo: "Modelo", erro: "Erro" };
const ROUTE: Record<string, string> = { assinatura: "Assinatura", subscription: "Assinatura", api: "API" };
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
const when = (value: string) => (Number.isNaN(Date.parse(value)) ? "—" : dateTime.format(new Date(value)));
const route = (value?: string) => (value ? ROUTE[value] ?? value : "—");

/**
 * ALTERNÂNCIAS E BLOQUEIOS (10/12/2026, migração 0222): o piloto grava cada troca assinatura ↔ API do modo híbrido e cada
 * chamada paga bloqueada (limite, saldo insuficiente, modelo indisponível, erro). Aqui ficam os 50 mais recentes.
 */
export function AuthEventsPanel() {
  const [events, setEvents] = useState<EditorialAuthEvent[] | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      setEvents(await fetchEditorialAuthEvents());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao carregar as alternâncias e bloqueios.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <Card className="mt-6">
      <CardHeader>
        <h2 className="text-sm font-semibold">Alternâncias e bloqueios</h2>
        <p className="text-xs text-muted-foreground">Trocas entre assinatura e API do modo híbrido e chamadas pagas bloqueadas, com o motivo. Os 50 mais recentes.</p>
      </CardHeader>
      <CardBody className="flex flex-col gap-3 text-sm">
        {loading && !events ? (
          <div className="flex items-center gap-2 py-6 text-muted-foreground"><Spinner className="h-4 w-4" /> Carregando…</div>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 py-2">
            <p className="text-destructive">{error}</p>
            <Button variant="secondary" onClick={() => void load()}>Tentar de novo</Button>
          </div>
        ) : !events || events.length === 0 ? (
          <p className="text-muted-foreground">Nenhuma alternância ou bloqueio registrado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1 font-normal">Data/hora</th>
                  <th className="py-1 font-normal">Empresa</th>
                  <th className="py-1 font-normal">Provedor</th>
                  <th className="py-1 font-normal">Tipo</th>
                  <th className="py-1 font-normal">De → para</th>
                  <th className="py-1 font-normal">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr key={event.id} className="border-t border-border align-top">
                    <td className="whitespace-nowrap py-1 tabular-nums">{when(event.createdAt)}</td>
                    <td className="py-1">{event.workspaceName ?? event.workspaceId ?? "—"}</td>
                    <td className="py-1">{PROVIDER[event.provider] ?? event.provider}</td>
                    <td className="py-1">{KIND[event.kind] ?? event.kind}</td>
                    <td className="whitespace-nowrap py-1">{event.fromRoute || event.toRoute ? `${route(event.fromRoute)} → ${route(event.toRoute)}` : "—"}</td>
                    <td className="py-1">{event.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
