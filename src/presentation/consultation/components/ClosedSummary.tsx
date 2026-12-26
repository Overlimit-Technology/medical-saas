"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowRight, CalendarCheck, CheckCircle2, Layers, Printer, UserX } from "lucide-react";
import type { ConsultationBootstrap, ConsultationClosureResult } from "@/domain/consultations/entities/Consultation";
import { folioOf } from "@/lib/clinical/attentionCopy";
import { btnClass } from "@/presentation/ui/zs";
import { formatDateTime, formatLongDay, formatTime } from "../consultation.utils";
import AttentionDocument from "./AttentionDocument";

type Props = {
  bootstrap: ConsultationBootstrap;
  result: ConsultationClosureResult;
  /** Hora del próximo control que se agendó al firmar. */
  returnsAt?: string | null;
};

/** Después de firmar: el documento tal como quedó guardado, listo para imprimir, y lo que quedó agendado. */
export default function ClosedSummary({ bootstrap, result, returnsAt }: Props) {
  const isNoShow = result.appointmentStatus === "NO_SHOW";
  // Se firma con la ficha bajada hasta el final: sin esto el documento aparece a la mitad.
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => top.current?.scrollIntoView({ block: "start" }), []);

  const outcomes = [
    { icon: CalendarCheck, label: returnsAt ? `Vuelve el ${formatLongDay(returnsAt).toLowerCase()} a las ${formatTime(returnsAt)}` : "Próximo control agendado", shown: Boolean(result.followUpAppointmentId) && !result.createdPlanId },
    { icon: Layers, label: "Quedaron agendadas todas sus sesiones", shown: Boolean(result.createdPlanId) },
  ].filter((item) => item.shown);

  if (isNoShow || !result.document) {
    return (
      <div className="animate-rise-in mx-auto w-full max-w-lg py-10 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 text-rose-500">
          <UserX size={26} />
        </span>
        <h1 className="mt-4 text-xl font-semibold text-slate-900">Cita cerrada como ausencia</h1>
        <p className="mt-1 text-sm text-slate-500">{bootstrap.patient.fullName} · {formatDateTime(result.closedAt)}</p>
        <Link href="/agenda" className="mt-6 inline-flex rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent">
          Volver a mi agenda
        </Link>
      </div>
    );
  }

  return (
    <div ref={top} className="animate-rise-in mx-auto grid w-full max-w-6xl scroll-mt-24 gap-6 py-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <AttentionDocument copy={result.document} signed={{ at: result.closedAt, folio: folioOf(bootstrap.appointment.id) }} className="print-target" />

      <aside className="no-print space-y-3 lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
            <CheckCircle2 size={16} /> Atención firmada
          </p>
          <p className="mt-1 text-[13px] text-emerald-800">Quedó guardada en la ficha de {bootstrap.patient.firstName}. La puedes abrir cuando quieras desde ahí, la agenda o Atenciones.</p>
          {outcomes.map((item) => (
            <p key={item.label} className="mt-2 flex items-center gap-2 text-[13px] text-emerald-800">
              <item.icon size={14} className="shrink-0" aria-hidden /> {item.label}
            </p>
          ))}
        </div>

        {result.warnings.map((warning) => (
          <p key={warning} className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-[13px] text-amber-900">
            {warning}
          </p>
        ))}

        <Link href="/atenciones" className={btnClass("primary", "md", "w-full")}>
          Siguiente paciente <ArrowRight size={16} aria-hidden />
        </Link>
        <button type="button" onClick={() => window.print()} className={btnClass("ghost", "md", "w-full")}>
          <Printer size={16} aria-hidden /> Imprimir o guardar PDF
        </button>
        <Link href={`/pacientes/${bootstrap.patient.id}`} className="block py-1 text-center text-[13px] font-medium text-[#4a5c6d] hover:text-accent-strong">
          Ver ficha del paciente
        </Link>
      </aside>
    </div>
  );
}
