"use client";

import { useState } from "react";
import { Lock } from "lucide-react";
import { reservedText } from "@/lib/clinical/careReasons";
import { Button } from "@/presentation/ui";
import type { ClinicalRecord } from "./ClinicalRecordsViewModel";
import { exportRecordPdf } from "./exportRecordPdf";
import { professionalName } from "@/lib/people/professionalName";

type Props = {
  records: ClinicalRecord[];
  patientName: string;
  clinicLogo?: string | null;
  /** No se pudieron cargar: nunca se muestra como si no hubiera fichas. */
  error?: string | null;
  onRetry?: () => void;
  onEdit: (record: ClinicalRecord) => void;
};

const PREVIEW = 4;

export default function ClinicalRecordsList({ records, patientName, clinicLogo, error, onRetry, onEdit }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);

  if (error) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p role="alert" className="text-sm text-danger">{error}</p>
        {onRetry ? <Button size="sm" variant="secondary" onClick={onRetry}>Reintentar</Button> : null}
      </div>
    );
  }
  if (records.length === 0) {
    return (
      <p className="text-sm text-ink-3">No hay fichas clínicas registradas.</p>
    );
  }

  const handleExportPdf = async (record: ClinicalRecord) => {
    const doctorName = professionalName(record.doctor);

    const sortedValues = [...record.values].sort((a, b) => a.field.position - b.field.position);

    await exportRecordPdf({
      templateName: record.template.name,
      patientName,
      doctorName,
      date: new Date(record.createdAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short", hourCycle: "h23", timeZone: "America/Santiago" }),
      clinicLogo: record.template.includeLogo === false ? null : (clinicLogo ?? null),
      doctorSignatureUrl: record.doctor.profile?.signatureUrl ?? null,
      fields: sortedValues.map((v) => ({
        label: v.field.label,
        value: v.value,
        fieldType: v.field.fieldType,
        options: v.field.options,
      })),
    });
  };

  return (
    <div className="space-y-3">
      {records.map((record, idx) => {
        const doctorName = professionalName(record.doctor);
        const values = [...record.values].sort((a, b) => a.field.position - b.field.position);
        const open = openId === record.id;

        return (
          <div
            key={record.id}
            style={{ animationDelay: `${idx * 25}ms` }}
            className="animate-card-in rounded-xl border border-line bg-surface p-4 shadow-sm"
          >
            <div className="flex items-start justify-between">
              <div>
                <h4 className="font-medium text-ink">{record.template.name}</h4>
                <p className="mt-0.5 text-xs text-ink-3">
                  {doctorName} &middot; {new Date(record.createdAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short", hourCycle: "h23", timeZone: "America/Santiago" })}
                </p>
              </div>
              <div className={record.reserved ? "hidden" : "flex items-center gap-1"}>
                <button
                  className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
                  onClick={() => void handleExportPdf(record)}
                >
                  PDF
                </button>
                {record.canEdit !== false ? (
                  <button
                    className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
                    onClick={() => onEdit(record)}
                  >
                    Editar
                  </button>
                ) : null}
              </div>
            </div>

            {record.reserved ? (
              <p className="mt-3 flex items-start gap-2 text-sm text-ink-3">
                <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> {reservedText(record.reserved)}
              </p>
            ) : values.length > 0 ? (
              <div className="mt-3 grid gap-1.5 text-sm">
                {(open ? values : values.slice(0, PREVIEW)).map((v) => (
                  <div key={v.id} className="flex gap-2">
                    <span className="shrink-0 text-ink-3">{v.field.label}:</span>
                    <span className="min-w-0 whitespace-pre-wrap break-words text-ink">{formatValue(v.value, v.field.fieldType)}</span>
                  </div>
                ))}
                {values.length > PREVIEW ? (
                  <button type="button" aria-expanded={open} onClick={() => setOpenId(open ? null : record.id)} className="justify-self-start text-sm font-medium text-accent-strong hover:underline">
                    {open ? "Ver menos" : `Ver todo (${values.length - PREVIEW} más)`}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function formatValue(value: string, fieldType: string): string {
  if (fieldType === "BOOLEAN") return value === "true" ? "Sí" : "No";
  if (fieldType === "SIGNATURE") return "Firmada";
  return value;
}
