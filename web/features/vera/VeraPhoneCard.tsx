"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Button } from "@/components/Button";
import { Card, CardBody, CardHeader } from "@/components/Card";
import { Input, Label } from "@/components/Field";
import { formatDateTime } from "@/lib/format";
import { createVeraPhoneLink, getVeraAvailability, listVeraPhoneLinks, revokeVeraPhoneLink, type VeraLinkCode } from "./api";

const errorText = (error: unknown) => (error instanceof Error ? error.message : "Tente novamente.");

/**
 * Meu perfil › WhatsApp com a Vera. O vínculo nasce AQUI (sessão autenticada): a pessoa informa o próprio WhatsApp, recebe
 * um código e o envia desse telefone para o número central da Vorix. O telefone de uma mensagem nunca dá acesso sozinho.
 * Com a Vera desligada (ou a pessoa fora da homologação), o cartão não aparece.
 */
export function VeraPhoneCard() {
  const availability = useSWR("vera-availability", getVeraAvailability, { shouldRetryOnError: false, revalidateOnFocus: false });
  const active = availability.data?.active === true;
  const links = useSWR(active ? "vera-phone-links" : null, listVeraPhoneLinks, { refreshInterval: (data) => (data?.links.some((link) => link.status === "pending") ? 5_000 : 0) });
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState<VeraLinkCode | undefined>();
  const [busy, setBusy] = useState(false);

  if (!active) return null;
  const verified = links.data?.links.filter((link) => link.status === "verified") ?? [];
  const central = availability.data?.centralNumbers[0];

  async function generate() {
    setBusy(true);
    try {
      const created = await createVeraPhoneLink(phone);
      setCode(created);
      await links.mutate();
    } catch (error) {
      toast.error("Não foi possível gerar o código", { description: errorText(error) });
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    setBusy(true);
    try {
      await revokeVeraPhoneLink(id);
      toast.success("WhatsApp desvinculado. A Vera não responde mais a esse número.");
      setCode(undefined);
      await links.mutate();
    } catch (error) {
      toast.error("Não foi possível desvincular", { description: errorText(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card data-testid="profile-vera" className="xl:col-span-2">
      <CardHeader>
        <div>
          <p className="text-sm font-semibold text-foreground">WhatsApp com a Vera</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Converse com a Vera, a assistente da Vorix, pelo seu WhatsApp: ideias, materiais, Biblioteca e informações das suas empresas.
            {availability.data?.mode && availability.data.mode !== "operation" ? " Em validação: produção, aprovações e publicações ainda não estão liberadas por aqui." : ""}
          </p>
        </div>
      </CardHeader>
      <CardBody className="space-y-4 text-sm">
        {verified.map((link) => (
          <div key={link.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/35 px-3 py-2">
            <span>
              <span className="font-medium text-foreground">{link.phone}</span>
              <span className="text-muted-foreground"> · vinculado{link.verifiedAt ? ` em ${formatDateTime(link.verifiedAt)}` : ""}</span>
            </span>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => revoke(link.id)} data-testid="vera-unlink">Desvincular</Button>
          </div>
        ))}

        {verified.length === 0 ? (
          <div className="space-y-2">
            <Label htmlFor="vera-phone">Seu WhatsApp (com DDD)</Label>
            <div className="flex flex-wrap gap-2">
              <Input id="vera-phone" className="max-w-xs" inputMode="tel" placeholder="(11) 99999-9999" value={phone} onChange={(event) => setPhone(event.target.value)} />
              <Button disabled={busy || phone.replace(/\D/g, "").length < 10} onClick={generate} data-testid="vera-generate">Gerar código</Button>
            </div>
          </div>
        ) : null}

        {code && verified.length === 0 ? (
          <div className="space-y-1 rounded-lg border border-border px-3 py-3" data-testid="vera-code">
            <p className="text-muted-foreground">Do WhatsApp <span className="font-medium text-foreground">{code.phone}</span>, envie esta mensagem{central ? <> para <span className="font-medium text-foreground">{central}</span></> : " para o número da Vorix"}:</p>
            <p className="select-all font-mono text-lg font-semibold tracking-wider text-foreground">{code.code}</p>
            <p className="text-xs text-muted-foreground">Vale até {formatDateTime(code.expiresAt)}. Assim que chegar, a Vera responde confirmando o vínculo.</p>
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}
