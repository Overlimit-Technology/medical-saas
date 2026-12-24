"use client";

import { useEffect, useState } from "react";
import { Loader2, Printer } from "lucide-react";
import { CLINICAL_LOCKED_EVENT } from "@/data/consultations/ConsultationsRepository";
import { reservedText } from "@/lib/clinical/careReasons";

type Summary = {
  patient: { fullName: string; run: string; age: number | null; gender: string | null; phone: string | null; email: string | null };
  background: { allergies: string; diseases: string; medications: string; surgeries: string };
  visits: Array<{
    date: string;
    professional: string;
    specialty: string | null;
    attention: string;
    reserved?: string | null;
    chiefComplaint: string;
    diagnosis: string;
    evolution: string;
    prescription: string;
    indications: string;
    carePlan: string;
    referral: string;
  }>;
  plans: Array<{ name: string; done: number; total: number }>;
};

const dateFmt = new Intl.DateTimeFormat("es-CL", { dateStyle: "long" });
const shortFmt = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium" });

function Row({ label, value }: { label: string; value: string }) {
  if (!value.trim()) return null;
  return (
    <div className="grid grid-cols-[130px_minmax(0,1fr)] gap-3 text-[13px]">
      <dt className="text-slate-500">{label}</dt>
      <dd className="whitespace-pre-line text-slate-800">{value}</dd>
    </div>
  );
}

/** Resumen clinico imprimible: antecedentes, atenciones cerradas y planes en curso. Sin codigos ni montos. */
export default function PatientClinicalSummary({ patientId }: { patientId: string }) {
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    void fetch(`/api/patients/${patientId}/clinical-summary`).then(async (res) => {
      const body = (await res.json().catch(() => null)) as { ok?: boolean; item?: Summary; error?: string } | null;
      if (!alive) return;
      if (res.status === 423) {
        window.dispatchEvent(new CustomEvent(CLINICAL_LOCKED_EVENT));
        return;
      }
      if (body?.ok && body.item) setData(body.item);
      else setError(body?.error ?? "No se pudo generar el resumen.");
    });
    const onUnlock = () => setReload((n) => n + 1);
    window.addEventListener("zensya:clinical-unlocked", onUnlock);
    return () => {
      alive = false;
      window.removeEventListener("zensya:clinical-unlocked", onUnlock);
    };
  }, [patientId, reload]);

  if (error) return <p className="mx-auto mt-10 max-w-md rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</p>;
  if (!data) return <div className="grid h-60 place-items-center"><Loader2 className="animate-spin text-slate-300" /></div>;

  const { patient, background, visits, plans } = data;
  const bg = [
    { label: "Alergias", value: background.allergies, alert: true },
    { label: "Enfermedades", value: background.diseases },
    { label: "Medicamentos", value: background.medications },
    { label: "Cirugías", value: background.surgeries },
  ];

  return (
    <div className="mx-auto max-w-4xl py-4">
      <div className="no-print mb-4 flex justify-end">
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-slate-900/20">
          <Printer size={15} /> Imprimir o guardar PDF
        </button>
      </div>

      <article className="print-target rounded-2xl border border-slate-200 bg-white px-8 py-7 text-slate-800 shadow-sm">
        <header className="flex items-end justify-between border-b-2 border-accent pb-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] text-slate-400">Resumen clínico</p>
            <h1 className="font-display text-2xl font-bold text-slate-900">{patient.fullName}</h1>
            <p className="text-sm text-slate-500">
              RUN {patient.run}
              {patient.age !== null ? ` · ${patient.age} años` : ""}
              {patient.gender ? ` · ${patient.gender}` : ""}
            </p>
          </div>
          <p className="text-right text-[11px] text-slate-400">Emitido el {dateFmt.format(new Date())}</p>
        </header>

        <section className="mt-5 break-inside-avoid">
          <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em] text-accent-strong">Antecedentes</h2>
          <dl className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
            {bg.map((item) => (
              <div key={item.label} className="text-[13px]">
                <dt className={`text-[11px] font-semibold ${item.alert && item.value.trim() && !/^sin /i.test(item.value) ? "text-rose-600" : "text-slate-500"}`}>{item.label}</dt>
                <dd className="whitespace-pre-line">{item.value.trim() || "Sin registro"}</dd>
              </div>
            ))}
          </dl>
        </section>

        {plans.length > 0 && (
          <section className="mt-6 break-inside-avoid">
            <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em] text-accent-strong">Planes en curso</h2>
            <ul className="space-y-1 text-[13px]">
              {plans.map((plan) => (
                <li key={plan.name}>{plan.name} · sesión {plan.done} de {plan.total}</li>
              ))}
            </ul>
          </section>
        )}

        <section className="mt-6">
          <h2 className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-accent-strong">Atenciones ({visits.length})</h2>
          {visits.length === 0 && <p className="text-sm text-slate-400">Todavía no hay atenciones cerradas.</p>}
          <ol className="space-y-4">
            {visits.map((visit) => (
              <li key={visit.date} className="break-inside-avoid rounded-xl border border-slate-100 p-4">
                <p className="text-sm font-semibold text-slate-900">
                  {shortFmt.format(new Date(visit.date))} · {visit.attention}
                </p>
                <p className="mb-2.5 text-xs text-slate-500">
                  {visit.professional}
                  {visit.specialty ? ` · ${visit.specialty}` : ""}
                </p>
                {visit.reserved ? <p className="mb-1 text-[13px] text-slate-500">{reservedText(visit.reserved)}</p> : null}
                <dl className="space-y-1">
                  <Row label="Motivo" value={visit.chiefComplaint} />
                  <Row label="Diagnóstico" value={visit.diagnosis} />
                  <Row label="Evolución" value={visit.evolution} />
                  <Row label="Receta" value={visit.prescription} />
                  <Row label="Indicaciones" value={visit.indications} />
                  <Row label="Plan" value={visit.carePlan} />
                  <Row label="Derivación" value={visit.referral} />
                </dl>
              </li>
            ))}
          </ol>
        </section>

        <p className="mt-8 text-[10px] text-slate-400">
          Documento con datos sensibles (Ley 20.584). Su emisión quedó registrada en el registro de accesos de la ficha.
        </p>
      </article>
    </div>
  );
}
