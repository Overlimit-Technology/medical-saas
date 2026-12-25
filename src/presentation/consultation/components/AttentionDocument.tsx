"use client";

import type { ConsultationSectionKey } from "@/domain/consultations/entities/Consultation";
import { CONSULTATION_SECTIONS } from "@/domain/consultations/entities/ConsultationCodes";
import { NOTE_FORMATS } from "@/lib/clinical/attentionTypes";
import type { AttentionCopy } from "@/lib/clinical/attentionCopy";
import { saysNoAllergies } from "@/lib/prescriptions/recognize";
import { formatDate, formatDateTime, vitalRows } from "../consultation.utils";
import { displayValue } from "./AttentionFieldInput";
import { FaceMapDiagram } from "./FaceMapInput";
import { OdontogramDiagram } from "./OdontogramInput";
import { nutritionFromBlocks } from "@/lib/clinical/nutrition";

export type Correction = { id: string; at: string; author: string; text: string };

type Props = {
  copy: AttentionCopy;
  /** Se agregaron después de firmar: van aparte, con autor y hora. */
  corrections?: Correction[];
  /** null = borrador (vista previa antes de firmar). */
  signed: { at: string; folio: string } | null;
  className?: string;
};

const has = (value: string | undefined | null) => Boolean(value && value.trim());

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="doc-block break-inside-avoid">
      <h3 className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-accent-strong">{title}</h3>
      <div className="text-[13px] leading-relaxed text-slate-800">{children}</div>
    </section>
  );
}

function Text({ value }: { value: string }) {
  return <p className="whitespace-pre-line">{value.trim()}</p>;
}

/**
 * Documento de la atencion: lo que se firma, se imprime y se entrega al paciente. Solo muestra lo que tiene contenido;
 * la nota privada nunca sale aqui. Firmado, se pinta desde la copia guardada y no desde la pantalla.
 */
export default function AttentionDocument({ copy, signed, corrections = [], className = "" }: Props) {
  const { patient, doctor, attention, draft } = copy;
  const s = draft.sections;
  const section = (key: ConsultationSectionKey) => (has(s[key]) ? s[key]!.trim() : "");

  const vitals = vitalRows(draft.vitals).map((v) => `${v.name} ${v.text}`);

  const moduleBlocks = (attention?.blocks ?? [])
    .map((block) => ({
      title: block.title,
      closure: block.placement === "closure",
      rows: block.fields
        .map((field) => ({ label: field.label, value: displayValue(field, draft.blocks?.[field.id] ?? ""), face: field.kind === "facemap" ? draft.blocks?.[field.id] ?? "" : "", teeth: field.kind === "odontogram" ? draft.blocks?.[field.id] ?? "" : "" }))
        .filter((row) => has(row.value)),
    }))
    .filter((block) => block.rows.length > 0);

  const fmt = (n: number) => new Intl.NumberFormat("es-CL", { maximumFractionDigits: 1 }).format(n);
  const nutrition = attention?.specialty === "nutricion" ? nutritionFromBlocks(draft.blocks, patient, copy.previousFields) : null;
  const nutritionLine = nutrition
    ? [
        nutrition.bmi && `IMC ${fmt(nutrition.bmi)} (${nutrition.bmiLabel})`,
        nutrition.healthyMin && nutrition.healthyMax && `peso saludable ${fmt(nutrition.healthyMin)} a ${fmt(nutrition.healthyMax)} kg`,
        nutrition.whr && `cintura/cadera ${nutrition.whr.toLocaleString("es-CL", { minimumFractionDigits: 2 })}`,
        nutrition.total && `requerimiento estimado ${fmt(nutrition.total)} kcal/día`,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";
  const renderBlock = (block: (typeof moduleBlocks)[number]) => (
    <Block key={block.title} title={block.title}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {block.rows.map((row) => (
          <div key={row.label} className="contents">
            <dt className="text-slate-500">{row.label}</dt>
            <dd className="whitespace-pre-line">
              {row.face ? <FaceMapDiagram value={row.face} className="mb-1 w-36" /> : null}
              {row.teeth ? <OdontogramDiagram value={row.teeth} className="mb-1 w-full max-w-md" /> : null}
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </Block>
  );

  const noteRows = attention
    ? NOTE_FORMATS[attention.noteFormat].fields
        .map((field) => ({ label: field.label, value: draft.blocks?.[field.id] ?? "" }))
        .filter((row) => has(row.value))
    : [];

  const diagnosis = [section("diagnosis"), section("diagnosisCode") && `CIE-10 ${section("diagnosisCode")}`].filter(Boolean).join(" · ");
  const prescriptions = copy.prescriptions.filter(has);
  const allergies = copy.allergies.replace(/\s+/g, " ").trim();
  const empty =
    !section("chiefComplaint") && !vitals.length && !moduleBlocks.length && !noteRows.length && !diagnosis && !section("indications") && !prescriptions.length;

  return (
    <article className={`attention-document rounded-[22px] border border-[#dce3e8] bg-[#ffffff] text-[#0d1b2a] ${className}`}>
      <header className="flex items-start justify-between gap-4 border-b-2 border-accent px-7 pb-4 pt-6">
        <div>
          <p className="font-display text-[15px] font-bold text-slate-900">{copy.clinicName}</p>
          <p className="text-[11px] uppercase tracking-[0.14em] text-slate-500">Registro de atención</p>
        </div>
        <div className="text-right text-[11px] text-slate-500">
          <p>{formatDateTime(copy.startAt)}</p>
          {signed ? <p>Folio {signed.folio}</p> : <p className="font-semibold text-amber-600">Borrador sin firmar</p>}
        </div>
      </header>

      <div className="grid grid-cols-2 gap-x-6 gap-y-1 border-b border-slate-100 px-7 py-4 text-[12px]">
        <p><span className="text-slate-500">Paciente </span><span className="font-semibold">{patient.fullName}</span></p>
        <p><span className="text-slate-500">RUN </span>{patient.run}</p>
        <p><span className="text-slate-500">Edad </span>{patient.age !== null ? `${patient.age} años` : "-"}</p>
        <p><span className="text-slate-500">Atención </span>{attention?.name ?? "Consulta"}</p>
        {patient.record ? <p><span className="text-slate-500">Ficha </span>{patient.record}</p> : null}
        {patient.healthInsurance ? <p><span className="text-slate-500">Previsión </span>{patient.healthInsurance}</p> : null}
        {patient.occupation ? <p><span className="text-slate-500">Ocupación </span>{patient.occupation}</p> : null}
        {patient.guardian ? <p className="col-span-2"><span className="text-slate-500">Responde por la persona </span>{patient.guardian}</p> : null}
        <p className="col-span-2"><span className="text-slate-500">Alergias </span><span className={allergies && !saysNoAllergies(allergies) ? "font-semibold" : undefined}>{allergies || "No informadas"}</span></p>
      </div>

      <div className="space-y-4 px-7 py-5">
        {empty && <p className="text-sm text-slate-500">Lo que vayas registrando aparece acá, tal como se va a imprimir.</p>}
        {section("chiefComplaint") && <Block title="Motivo de consulta"><Text value={section("chiefComplaint")} /></Block>}
        {vitals.length > 0 && <Block title="Signos vitales"><p>{vitals.join(" · ")}</p></Block>}
        {section("anamnesis") && <Block title="Historia"><Text value={section("anamnesis")} /></Block>}
        {section("physicalExam") && <Block title="Examen físico"><Text value={section("physicalExam")} /></Block>}
        {moduleBlocks.filter((block) => !block.closure).map(renderBlock)}
        {nutritionLine && <Block title="Evaluación nutricional"><p>{nutritionLine}</p></Block>}
        {noteRows.length > 0 && (
          <Block title={`Evolución (${NOTE_FORMATS[attention!.noteFormat].label})`}>
            <div className="space-y-1.5">
              {noteRows.map((row) => (
                <p key={row.label} className="whitespace-pre-line"><span className="font-semibold">{row.label}: </span>{row.value.trim()}</p>
              ))}
            </div>
          </Block>
        )}
        {diagnosis && <Block title="Diagnóstico"><Text value={diagnosis} /></Block>}
        {section("procedures") && <Block title={CONSULTATION_SECTIONS.procedures.label}><Text value={section("procedures")} /></Block>}
        {(prescriptions.length > 0 || copy.handwritten) && (
          <Block title={prescriptions.length > 1 ? "Recetas" : "Receta"}>
            <div className="space-y-2">
              {prescriptions.map((text) => (
                <Text key={text} value={text} />
              ))}
              {copy.handwritten && (
                <div>
                  <p className="text-[12px] font-semibold text-slate-600">Escrita a mano, sin revisión de alergias:</p>
                  <Text value={copy.handwritten} />
                </div>
              )}
            </div>
          </Block>
        )}
        {section("indications") && <Block title="Indicaciones"><Text value={section("indications")} /></Block>}
        {moduleBlocks.filter((block) => block.closure).map(renderBlock)}
        {section("carePlan") && <Block title="Plan de tratamiento"><Text value={section("carePlan")} /></Block>}
        {section("referral") && <Block title="Derivación"><Text value={section("referral")} /></Block>}
        {corrections.length > 0 && (
          <Block title={corrections.length > 1 ? "Correcciones después de firmar" : "Corrección después de firmar"}>
            <div className="space-y-2">
              {corrections.map((c) => (
                <div key={c.id}>
                  <p className="text-[12px] text-slate-500">{formatDateTime(c.at)} · {c.author}</p>
                  <Text value={c.text} />
                </div>
              ))}
            </div>
          </Block>
        )}
      </div>

      <footer className="flex items-end justify-between gap-6 px-7 pb-7 pt-6 max-sm:flex-col-reverse max-sm:items-center">
        <p className="text-[10px] max-sm:text-center sm:max-w-[55%] leading-relaxed text-slate-500">
          Documento emitido conforme a la Ley 20.584. {signed ? `Firmado electrónicamente el ${formatDateTime(signed.at)}.` : "Se firma al cerrar la atención."}
        </p>
        <div className="min-w-[200px] text-center">
          {signed && doctor.signature ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={doctor.signature} alt="" className="mx-auto mb-1 h-12 object-contain" />
          ) : (
            <div className="h-12" />
          )}
          <div className="border-t border-slate-400 pt-1.5 text-[12px]">
            <p className="font-semibold text-slate-900">{doctor.name}</p>
            {doctor.specialty && <p className="text-slate-500">{doctor.specialty}</p>}
            {doctor.rut && <p className="text-slate-500">RUT {doctor.rut}</p>}
          </div>
        </div>
      </footer>
      {signed && <p className="sr-only">Emitido {formatDate(signed.at)}</p>}
    </article>
  );
}
