"use client";

import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Button, Select } from "@/presentation/ui";
import PinEntry from "./PinEntry";
import { sala, type Ficha, type Replacement, type SalaData, type SalaPerson } from "./salaApi";

/** Atender al paciente de otra persona: se identifica, espera que otro autorice y entra con su propio PIN. */
export default function ReplacementFlow({ person, data, onBack, onOpened }: { person: SalaPerson; data: SalaData; onBack: () => void; onOpened: (f: Ficha, professionalId: string) => void }) {
  const [who, setWho] = useState("");
  const [request, setRequest] = useState<{ id: string | null; status: string } | null>(null);
  const [approver, setApprover] = useState("");
  const [path, setPath] = useState<"here" | "limited" | null>(null);
  const name = data.kines.find((k) => k.id === who)?.name ?? "";
  // Quien pide no aparece entre quienes autorizan, salvo que administre (el servidor lo vuelve a revisar).
  const approvers = [...data.authorizers, { id: person.doctorId, name: person.doctor }].filter((a, i, all) => a.id !== who && all.findIndex((b) => b.id === a.id) === i);

  const waiting = request?.status === "PENDING" ? request.id : null;
  useEffect(() => {
    if (!waiting) return;
    const t = window.setInterval(async () => {
      const r = await sala<Replacement>(`/reemplazos/${waiting}`);
      if (r.ok && r.item.status !== "PENDING") setRequest({ id: waiting, status: r.item.status });
    }, 5000);
    return () => window.clearInterval(t);
  }, [waiting]);

  const enter = async (pin: string, limited = false) => {
    const r = await sala<Ficha>("/abrir", "POST", { appointmentId: person.appointmentId, professionalId: who, pin, ...(limited ? { limitedRequestId: request?.id } : {}) });
    if (!r.ok) return r.error;
    onOpened(r.item, who);
    return null;
  };

  return (
    <section className="flex flex-col gap-4 rounded-[20px] border border-line bg-surface p-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 self-start text-sm font-medium text-ink-2 hover:text-ink"><ArrowLeft className="h-4 w-4" aria-hidden /> Volver</button>
      <div>
        <p className="font-display text-base font-bold text-ink">Atender a {person.name}</p>
        <p className="mt-0.5 text-sm text-ink-2">Está con {person.doctor}. Otra persona tiene que autorizarte.</p>
      </div>

      {!request ? (
        <>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
            ¿Quién va a atender?
            <Select value={who} onChange={(v: string) => setWho(v)} placeholder="Elige tu nombre" options={data.kines.filter((k) => k.id !== person.doctorId || data.kines.length === 1).map((k) => ({ value: k.id, label: k.name }))} />
          </label>
          {who ? (
            <PinEntry
              key={who}
              label={`PIN de ${name}`}
              action="Pedir"
              onSubmit={async (pin) => {
                const r = await sala<{ id: string | null; status: string }>("/reemplazos", "POST", { appointmentId: person.appointmentId, professionalId: who, pin });
                if (!r.ok) return r.error;
                setRequest(r.item);
                return null;
              }}
            />
          ) : null}
        </>
      ) : null}

      {request?.status === "PENDING" ? (
        <>
          <p role="status" className="rounded-2xl bg-accent-soft px-3 py-2.5 text-sm text-ink">Avisamos a {person.doctor} y a quienes pueden autorizar. Cuando alguien apruebe desde su celular, esto avanza solo.</p>
          {path === "here" ? (
            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5 text-sm font-medium text-ink">
                ¿Quién autoriza?
                <Select value={approver} onChange={(v: string) => setApprover(v)} placeholder="Elige a la persona" options={approvers.map((a) => ({ value: a.id, label: a.name }))} />
              </label>
              {approver ? (
                <PinEntry
                  key={approver}
                  label={`PIN de ${approvers.find((a) => a.id === approver)?.name}`}
                  action="Autorizar"
                  onSubmit={async (pin) => {
                    const r = await sala<{ status: string }>(`/reemplazos/${request.id}`, "POST", { approve: true, approverId: approver, pin });
                    if (!r.ok) return r.error;
                    setRequest({ id: request.id, status: r.item.status });
                    return null;
                  }}
                />
              ) : null}
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setPath("here")}>Autorizar aquí con PIN</Button>
          )}
          {path === "limited" ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-line p-3">
              <p className="text-sm text-ink-2">Podrás anotar la sesión de hoy y ver alergias y contraindicaciones, <strong>sin el historial</strong>. La administración recibirá un aviso para revisarlo.</p>
              <PinEntry label={`PIN de ${name}`} action="Entrar" tone="secondary" onSubmit={(pin) => enter(pin, true)} />
            </div>
          ) : (
            <Button variant="ghost" onClick={() => setPath("limited")}>Nadie puede autorizar ahora</Button>
          )}
        </>
      ) : null}

      {request?.status === "APPROVED" || request?.status === "LIMITED" ? (
        <>
          <p role="status" className="rounded-2xl bg-accent-soft px-3 py-2.5 text-sm font-medium text-ink">{request.status === "APPROVED" ? "Autorizado. Vale solo para este paciente y esta cita." : "Puedes seguir con la sesión de hoy, sin el historial."}</p>
          <PinEntry label={`PIN de ${name}`} onSubmit={(pin) => enter(pin)} />
        </>
      ) : null}
      {request && !["PENDING", "APPROVED", "LIMITED"].includes(request.status) ? (
        <p role="status" className="rounded-2xl bg-surface-2 px-3 py-2.5 text-sm text-ink-2">{request.status === "REJECTED" ? "No lo autorizaron." : "El pedido ya no corre porque la cita cambió."}</p>
      ) : null}
    </section>
  );
}
