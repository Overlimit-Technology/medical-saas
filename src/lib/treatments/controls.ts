import { addDaysToDateString, chileDateString } from "@/lib/chileTime";

/**
 * CR04 · Controles vencidos (regla pura, sin base).
 *
 * Un tratamiento con `controlEveryDays` pide control N días después de la última vez que el paciente se lo hizo.
 * Está vencido cuando esa fecha ya pasó, el paciente no tiene ninguna hora futura agendada y no han pasado más de
 * `maxOverdueDays` (después de eso se deja de insistir: ya no es un control, es un paciente que no volvió).
 */

export type ControlTreatment = { id: string; name: string; controlEveryDays: number };
export type DoneTreatment = { patientId: string; treatmentId: string; at: Date };
export type OverdueControl = {
  patientId: string;
  treatmentId: string;
  treatmentName: string;
  lastDate: string;
  dueDate: string;
  overdueDays: number;
};

const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);

export function overdueControls(input: {
  treatments: ControlTreatment[];
  done: DoneTreatment[];
  bookedPatientIds: Set<string>;
  today: string;
  maxOverdueDays?: number;
}): OverdueControl[] {
  const max = input.maxOverdueDays ?? 180;
  const byId = new Map(input.treatments.filter((t) => t.controlEveryDays > 0).map((t) => [t.id, t]));
  const last = new Map<string, DoneTreatment>();
  for (const d of input.done) {
    if (!byId.has(d.treatmentId)) continue;
    const key = `${d.patientId}:${d.treatmentId}`;
    const prev = last.get(key);
    if (!prev || d.at > prev.at) last.set(key, d);
  }
  const out: OverdueControl[] = [];
  last.forEach((d) => {
    if (input.bookedPatientIds.has(d.patientId)) return;
    const t = byId.get(d.treatmentId)!;
    const lastDate = chileDateString(d.at);
    const dueDate = addDaysToDateString(lastDate, t.controlEveryDays);
    const overdueDays = dayDiff(dueDate, input.today);
    if (overdueDays <= 0 || overdueDays > max) return;
    out.push({ patientId: d.patientId, treatmentId: t.id, treatmentName: t.name, lastDate, dueDate, overdueDays });
  });
  return out.sort((a, b) => b.overdueDays - a.overdueDays || a.patientId.localeCompare(b.patientId));
}
