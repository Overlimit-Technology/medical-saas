"use client";

import { useCallback, useEffect, useState } from "react";
import { FileSignature, Undo2 } from "lucide-react";
import { Button, usePrompt, useToast } from "@/presentation/ui";

type Consent = { id: string; scope: string; signerName: string; grantedAt: string; title: string | null; signerRelation: string | null };

const SCOPE: Record<string, string> = { ATTENTION: "Atención", PHOTOS: "Fotos clínicas", RECORDING: "Grabación", AI: "Uso de IA" };
const RELATION: Record<string, string> = { SELF: "paciente", PARENT: "madre o padre", GUARDIAN: "tutor o representante", OTHER: "representante" };
const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium" }).format(new Date(iso));

/** PA04 · Consentimientos vigentes del paciente; revocar pide el motivo (queda en el Historial). */
export default function PatientConsentsList({ patientId, canRevoke }: { patientId: string; canRevoke: boolean }) {
  const [items, setItems] = useState<Consent[] | null>(null);
  const prompt = usePrompt();
  const toast = useToast();

  const load = useCallback(async () => {
    const res = await fetch(`/api/patients/${patientId}/consents`, { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    setItems(json?.ok ? json.items : []);
  }, [patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (c: Consent) => {
    const reason = await prompt({
      title: "Revocar consentimiento",
      message: "Queda la fecha, quién lo revocó y el motivo. Si el consentimiento se pide para una atención, habrá que firmarlo de nuevo.",
      label: "Motivo",
      multiline: true,
      confirmLabel: "Revocar",
      validate: (v) => (v.trim().length < 5 ? "Escribe el motivo." : null),
    });
    if (!reason) return;
    const res = await fetch(`/api/patients/${patientId}/consents/${c.id}/revoke`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) toast({ tone: "error", message: json?.error ?? "No se pudo revocar." });
    else toast({ tone: "success", message: "Consentimiento revocado." });
    await load();
  };

  if (!items || items.length === 0) return null;
  return (
    <section aria-labelledby="consentimientos" className="border-t border-line px-5 py-4">
      <h3 id="consentimientos" className="flex items-center gap-2 text-sm font-semibold text-ink">
        <FileSignature className="h-4 w-4 text-ink-3" aria-hidden /> Consentimientos vigentes
      </h3>
      <ul className="mt-2 flex flex-col divide-y divide-line">
        {items.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-ink">{c.title ?? SCOPE[c.scope] ?? c.scope}</p>
              <p className="text-xs text-ink-3">
                {c.signerName}
                {c.signerRelation ? ` (${RELATION[c.signerRelation] ?? c.signerRelation})` : ""} · {when(c.grantedAt)}
              </p>
            </div>
            {canRevoke ? (
              <Button size="sm" variant="ghost" icon={Undo2} onClick={() => void revoke(c)}>
                Revocar
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
