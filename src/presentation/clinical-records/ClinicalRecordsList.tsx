"use client";

import type { ClinicalRecord } from "./ClinicalRecordsViewModel";
import { exportRecordPdf } from "./exportRecordPdf";

type Props = {
  records: ClinicalRecord[];
  patientName: string;
  clinicLogo?: string | null;
  onEdit: (record: ClinicalRecord) => void;
};

export default function ClinicalRecordsList({ records, patientName, clinicLogo, onEdit }: Props) {
  if (records.length === 0) {
    return (
      <p className="text-sm text-ink-3">No hay fichas clínicas registradas.</p>
    );
  }

  const handleExportPdf = async (record: ClinicalRecord) => {
    const doctorName = record.doctor.profile
      ? `${record.doctor.profile.firstName} ${record.doctor.profile.lastName}`
      : "Doctor";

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
        const doctorName = record.doctor.profile
          ? `${record.doctor.profile.firstName} ${record.doctor.profile.lastName}`
          : "Doctor";

        return (
          <div
            key={record.id}
            style={{ animationDelay: `${idx * 25}ms` }}
            className="animate-card-in cursor-pointer rounded-xl border border-line bg-surface p-4 shadow-sm transition-colors hover:bg-surface-2"
            onClick={() => onEdit(record)}
          >
            <div className="flex items-start justify-between">
              <div>
                <h4 className="font-medium text-ink">{record.template.name}</h4>
                <p className="mt-0.5 text-xs text-ink-3">
                  {doctorName} &middot; {new Date(record.createdAt).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short", hourCycle: "h23", timeZone: "America/Santiago" })}
                </p>
              </div>
              <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                <button
                  className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
                  onClick={() => void handleExportPdf(record)}
                >
                  PDF
                </button>
                <button
                  className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
                  onClick={() => onEdit(record)}
                >
                  Editar
                </button>
              </div>
            </div>

            {record.values.length > 0 && (
              <div className="mt-3 grid gap-1.5 text-sm">
                {record.values
                  .sort((a, b) => a.field.position - b.field.position)
                  .slice(0, 4)
                  .map((v) => (
                    <div key={v.id} className="flex gap-2">
                      <span className="text-ink-3">{v.field.label}:</span>
                      <span className="text-ink">{formatValue(v.value, v.field.fieldType)}</span>
                    </div>
                  ))}
                {record.values.length > 4 && (
                  <p className="text-xs text-ink-3">+{record.values.length - 4} campos más</p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function formatValue(value: string, fieldType: string): string {
  if (fieldType === "BOOLEAN") return value === "true" ? "Sí" : "No";
  return value;
}
