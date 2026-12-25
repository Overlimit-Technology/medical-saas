"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle2, FilePen, FileX2, Info, Lock, PenLine, Printer, Stethoscope, UserRound, UserX } from "lucide-react";
import { Button, Card, EmptyState, ErrorState, Field, Skeleton, Textarea, useToast } from "@/presentation/ui";
import { announceLock } from "@/data/consultations/ConsultationsRepository";
import VisitAttachments from "@/presentation/clinical-history/VisitAttachments";
import PatientImages from "@/presentation/pacientes/imaging/PatientImages";
import AttentionDocument, { type Correction } from "@/presentation/consultation/components/AttentionDocument";
import { CLINICAL_UNLOCKED_EVENT } from "@/presentation/clinical/ClinicalLock";
import { NOT_IN_CARE, OpenWithReason } from "@/presentation/clinical/CareGate";
import { formatDateTime } from "@/presentation/consultation/consultation.utils";
import type { AttentionCopy } from "@/lib/clinical/attentionCopy";

type Signed = {
  visitId: string;
  appointmentId: string | null;
  patientId: string;
  patientName: string;
  signed: { at: string; folio: string };
  document: AttentionCopy | null;
  /** Anterior a las copias: se armó con lo que quedó registrado. */
  rebuilt: boolean;
  noShow: boolean;
  corrections: Correction[];
  canCorrect: boolean;
};

type View =
  | { kind: "loading" }
  | { kind: "ready"; item: Signed }
  | { kind: "reason"; patientId: string }
  | { kind: "reserved"; message: string }
  | { kind: "unsigned"; appointment: { id: string; patientId: string; mine: boolean } | null }
  | { kind: "error"; message: string };

/**
 * Una atención firmada: se lee, se imprime y se corrige, pero no se edita. Se llega desde la ficha, la agenda y
 * Atenciones. `onAgain`: desde la consulta, para escribir otra atención sobre la misma cita.
 */
export default function SignedVisit({ id, onAgain }: { id: string; onAgain?: () => void }) {
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "loading" });

  const load = useCallback(async () => {
    const res = await fetch(`/api/clinical-visits/${id}/document`, { cache: "no-store" }).catch(() => null);
    const json = await res?.json().catch(() => null);
    // Falta el PIN: el candado aparece encima y, al ponerlo, se vuelve a pedir.
    if (res?.status === 423) return announceLock(423, json?.code);
    if (res?.ok && json?.ok) return setView({ kind: "ready", item: json.item });
    if (json?.code === NOT_IN_CARE && json.patientId) return setView({ kind: "reason", patientId: json.patientId });
    if (json?.code === "RESERVED_NOTE") return setView({ kind: "reserved", message: json.error });
    if (json?.code === "NOT_SIGNED") return setView({ kind: "unsigned", appointment: json.appointment ?? null });
    setView({ kind: "error", message: json?.error ?? "Revisa tu conexión y prueba de nuevo." });
  }, [id]);

  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(CLINICAL_UNLOCKED_EVENT, again);
    return () => window.removeEventListener(CLINICAL_UNLOCKED_EVENT, again);
  }, [load]);

  const back = () => (window.history.length > 1 ? router.back() : router.push("/inicio"));
  const patientUrl = (patientId: string) => `/pacientes/${patientId}?tab=clinica`;

  if (view.kind === "loading") {
    return (
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-4" aria-busy="true" aria-label="Abriendo la atención">
        <Skeleton className="h-12 w-2/3 rounded-xl" />
        <Skeleton className="h-[480px] rounded-2xl" />
      </div>
    );
  }

  if (view.kind === "reason") return <OpenWithReason patientId={view.patientId} onOpened={() => void load()} />;

  if (view.kind !== "ready") {
    return (
      <Card className="mx-auto max-w-2xl">
        {view.kind === "reserved" ? (
          <EmptyState icon={Lock} title="Esta nota es reservada" description={view.message} action={<Button variant="secondary" icon={ArrowLeft} onClick={back}>Volver</Button>} />
        ) : view.kind === "unsigned" ? (
          <EmptyState
            icon={FileX2}
            title="Aquí no hay una atención firmada"
            description={view.appointment?.mine ? "Nadie ha escrito lo que pasó en esta cita, o quedó sin firmar. Puedes hacerlo ahora." : "Quien atendió todavía no escribe o no firma lo que pasó en esta cita."}
            action={
              view.appointment?.mine ? (
                <Button icon={Stethoscope} onClick={() => router.push(`/atenciones/${view.appointment!.id}?atender=1`)}>Escribir la atención</Button>
              ) : view.appointment ? (
                <Button variant="secondary" icon={UserRound} onClick={() => router.push(patientUrl(view.appointment!.patientId))}>Ver su ficha</Button>
              ) : (
                <Button variant="secondary" icon={ArrowLeft} onClick={back}>Volver</Button>
              )
            }
          />
        ) : (
          <ErrorState title="No pudimos abrir la atención" description={view.message} onRetry={() => { setView({ kind: "loading" }); void load(); }} />
        )}
      </Card>
    );
  }

  const { item } = view;
  return (
    <div className="mx-auto w-full max-w-6xl">
      <header className="no-print mb-5 flex items-center gap-3">
        <button type="button" onClick={back} aria-label="Volver" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink">
          <ArrowLeft className="h-5 w-5" aria-hidden />
        </button>
        <div className="min-w-0">
          <h1 className="truncate font-display text-2xl font-bold text-ink sm:text-3xl">{item.patientName}</h1>
          <p className="text-sm text-ink-2">{item.noShow ? "No vino a esta cita" : `Atención del ${formatDateTime(item.document?.startAt ?? item.signed.at)}`}</p>
        </div>
      </header>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          {item.document ? (
            <AttentionDocument copy={item.document} signed={item.signed} corrections={item.corrections} className="print-target" />
          ) : (
            <Card>
              <EmptyState icon={UserX} title="No vino" description="La cita se cerró como ausencia, así que no tiene documento." />
            </Card>
          )}
          <PatientImages compact readOnly visitId={item.visitId} patient={{ id: item.patientId, firstName: item.patientName, lastName: "", run: null, birthDate: null, gender: null }} title="Imágenes de esta atención" />
          <VisitAttachments visitId={item.visitId} />
        </div>

        <aside className="no-print flex flex-col gap-3 max-lg:order-first lg:sticky lg:top-6 lg:self-start">
          {item.document ? (
            <>
              <div className="rounded-2xl border border-success/30 bg-success-soft px-4 py-3">
                <p className="flex items-center gap-2 text-sm font-semibold text-success">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> Firmada el {formatDateTime(item.signed.at)}
                </p>
                <p className="mt-1 text-sm text-ink-2">Ya no se edita. Si falta algo, agrega una corrección.</p>
              </div>
              {item.rebuilt ? (
                <p className="flex items-start gap-2 rounded-2xl bg-surface-2 px-4 py-3 text-sm text-ink-2">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-3" aria-hidden /> Es de antes de que Zensya guardara una copia al firmar. La armamos con lo que quedó registrado ese día.
                </p>
              ) : null}
              <Button icon={Printer} fullWidth onClick={() => window.print()}>Imprimir o guardar PDF</Button>
            </>
          ) : null}
          {item.canCorrect ? <CorrectionForm visitId={item.visitId} onSaved={load} /> : null}
          <Button variant="ghost" icon={UserRound} fullWidth onClick={() => router.push(patientUrl(item.patientId))}>Ver su ficha</Button>
          {onAgain ? (
            <button type="button" onClick={onAgain} className="py-1 text-center text-sm font-medium text-ink-2 hover:text-accent-strong hover:underline">
              Escribir otra atención para esta cita
            </button>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

/** Lo firmado no cambia: lo que falte o esté mal queda abajo, con nombre y hora. */
function CorrectionForm({ visitId, onSaved }: { visitId: string; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (text.trim().length < 3) return setError("Escribe qué hay que corregir o agregar.");
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/clinical-visits/${visitId}/addenda`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch(() => null);
    const json = await res?.json().catch(() => null);
    setSaving(false);
    // Falta el PIN: lo escrito sigue aquí para guardarlo después.
    if (res?.status === 423) return announceLock(423, json?.code);
    if (!res?.ok || !json?.ok) return setError(json?.error ?? "No se pudo guardar. Revisa tu conexión y prueba de nuevo.");
    setText("");
    setOpen(false);
    toast({ tone: "success", message: "Corrección agregada." });
    await onSaved();
  };

  if (!open) return <Button variant="secondary" icon={FilePen} fullWidth onClick={() => setOpen(true)}>Agregar una corrección</Button>;
  return (
    <div className="rounded-2xl border border-line bg-surface p-4">
      <Field label="Qué hay que corregir o agregar" hint="Queda abajo del documento, con tu nombre y la hora." error={error ?? undefined}>
        <Textarea autoFocus rows={5} maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" icon={PenLine} loading={saving} onClick={() => void save()}>Guardar corrección</Button>
        <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setError(null); }}>Cancelar</Button>
      </div>
    </div>
  );
}
