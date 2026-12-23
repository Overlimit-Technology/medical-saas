"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button, Card, ErrorState, Skeleton } from "@/presentation/ui";
import PinEntry from "./PinEntry";
import { hourOf, sala, type Replacement } from "./salaApi";

const RESULT: Record<string, string> = {
  APPROVED: "Autorizado.",
  REJECTED: "No autorizado.",
  LIMITED: "Atendió sin autorización, porque nadie estaba disponible. No vio el historial.",
  CLOSED: "Este reemplazo ya terminó.",
  EXPIRED: "Este pedido ya no corre: la cita cambió o es de otro día.",
};

/** Lo que ve en su celular quien puede autorizar un reemplazo. */
export default function ReplacementDecision({ id }: { id: string }) {
  const [item, setItem] = useState<Replacement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [approve, setApprove] = useState<boolean | null>(null);
  const load = useCallback(async () => {
    const r = await sala<Replacement>(`/reemplazos/${id}`);
    if (r.ok) setItem(r.item);
    setError(r.ok ? null : r.error);
  }, [id]);
  useEffect(() => void load(), [load]);

  if (error) return <ErrorState title={error} onRetry={() => void load()} />;
  if (!item) return <Skeleton className="mx-auto h-60 max-w-md rounded-3xl" />;
  return (
    <Card className="mx-auto flex max-w-md flex-col gap-4 p-6">
      <h1 className="font-display text-xl font-bold text-ink">¿{item.requestedBy} puede atender a {item.patient}?</h1>
      <p className="text-sm text-ink-2">{item.startAt ? `Cita de las ${hourOf(item.startAt)}, con ${item.assigned}. ` : ""}Si autorizas, verá la ficha solo de este paciente y solo hasta terminar esta sesión.</p>
      {item.status !== "PENDING" ? (
        <p role="status" className="rounded-2xl bg-surface-2 px-3 py-2.5 text-sm font-medium text-ink">{RESULT[item.status] ?? "Resuelto."}{item.decidedBy ? ` Lo decidió ${item.decidedBy}.` : ""}</p>
      ) : !item.canDecide ? (
        <p className="text-sm text-ink-2">Solo puede decidir {item.assigned} o alguien con permiso para autorizar reemplazos.</p>
      ) : approve === null ? (
        <div className="flex gap-2">
          <Button onClick={() => setApprove(true)}>Autorizar</Button>
          <Button variant="secondary" onClick={() => setApprove(false)}>No autorizar</Button>
        </div>
      ) : (
        <>
          <PinEntry
            key={String(approve)}
            label={`Tu PIN, para ${approve ? "autorizar" : "no autorizar"}`}
            action="Confirmar"
            onSubmit={async (pin) => {
              const r = await sala(`/reemplazos/${id}`, "POST", { approve, pin });
              if (!r.ok) return r.error;
              await load();
              return null;
            }}
          />
          <p className="text-xs text-ink-3">¿No tienes PIN? <Link href="/profile?tab=seguridad" className="font-semibold text-accent-strong underline">Créalo en Mi perfil</Link>.</p>
        </>
      )}
    </Card>
  );
}
