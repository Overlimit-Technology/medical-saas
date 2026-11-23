"use client";

import Link from "next/link";
import { CalendarCheck, CheckCircle2, Layers, Printer, UserX } from "lucide-react";
import type {
  ConsultationBootstrap,
  ConsultationClosureResult,
  ConsultationDraft,
} from "@/domain/consultations/entities/Consultation";
import type { AttentionTypeDef } from "@/lib/clinical/attentionTypes";
import { formatDateTime } from "../consultation.utils";
import AttentionDocument from "./AttentionDocument";

type Props = {
  bootstrap: ConsultationBootstrap;
  result: ConsultationClosureResult;
  attention: AttentionTypeDef | null;
  draft: ConsultationDraft | null;
};

/** Despues de firmar: el documento listo para imprimir y lo que quedo agendado. */
export default function ClosedSummary({ bootstrap, result, attention, draft }: Props) {
  const isNoShow = result.appointmentStatus === "NO_SHOW";
  const folio = bootstrap.appointment.id.slice(-8).toUpperCase();

  const outcomes = [
    { icon: CalendarCheck, label: "Próximo control agendado", shown: Boolean(result.followUpAppointmentId) && !result.createdPlanId },
    { icon: Layers, label: "Plan de sesiones creado con todas sus citas", shown: Boolean(result.createdPlanId) },
  ].filter((item) => item.shown);

  if (isNoShow || !draft) {
    return (
      <div className="animate-rise-in mx-auto w-full max-w-lg py-10 text-center">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-50 text-rose-500">
          <UserX size={26} />
        </span>
        <h1 className="mt-4 text-xl font-semibold text-slate-900">Cita cerrada como ausencia</h1>
        <p className="mt-1 text-sm text-slate-500">{bootstrap.patient.fullName} · {formatDateTime(result.closedAt)}</p>
        <Link href="/dashboard" className="mt-6 inline-flex rounded-full bg-[#50c9d5] px-5 py-2.5 text-sm font-semibold text-[#080b04]">
          Volver a mi agenda
        </Link>
      </div>
    );
  }

  return (
    <div className="animate-rise-in mx-auto grid w-full max-w-6xl gap-6 py-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <AttentionDocument
        bootstrap={bootstrap}
        attention={attention}
        draft={draft}
        signed={{ at: result.closedAt, folio }}
        className="print-target"
      />

      <aside className="no-print space-y-3 lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
            <CheckCircle2 size={16} /> Atencion firmada
          </p>
          <p className="mt-1 text-xs text-emerald-700">Quedo guardada en la ficha de {bootstrap.patient.firstName}.</p>
          {outcomes.map((item) => (
            <p key={item.label} className="mt-2 flex items-center gap-2 text-xs text-emerald-800">
              <item.icon size={13} /> {item.label}
            </p>
          ))}
        </div>

        {result.warnings.map((warning) => (
          <p key={warning} className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-800">
            {warning}
          </p>
        ))}

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-slate-900/20 transition-all hover:-translate-y-0.5 hover:bg-slate-800"
        >
          <Printer size={16} /> Imprimir o guardar PDF
        </button>
        <Link
          href="/dashboard"
          className="block rounded-full bg-[#50c9d5] px-5 py-3 text-center text-sm font-semibold text-[#080b04] shadow-lg shadow-[#50c9d5]/25 transition-all hover:-translate-y-0.5"
        >
          Siguiente paciente
        </Link>
        <Link href={`/patients/${bootstrap.patient.id}`} className="block text-center text-xs font-medium text-slate-500 hover:text-[#1e737b]">
          Ver ficha del paciente
        </Link>
      </aside>
    </div>
  );
}
