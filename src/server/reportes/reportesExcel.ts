import type { Sheet } from "@/lib/export/xlsx";
import type { ReportesData } from "@/server/reportes/ReportesService";

/** F-031 · Libro Excel de Reportes: resumen contra el período anterior, por profesional, por recurso y por campaña (F-043). Sin datos clínicos. */

const KIND: Record<string, string> = { BOX: "Box", ROOM: "Sala", EQUIPMENT: "Equipo" };
const PERIODO: Record<string, string> = { semana: "Últimos 7 días", mes: "Últimos 30 días", trimestre: "Últimos 90 días" };

const change = (cur: number | null, prev: number | null) => (cur === null || prev === null || prev === 0 ? null : Math.round(((cur - prev) / prev) * 100));

export function reportesWorkbook(data: ReportesData, clinicName: string): Sheet[] {
  const k = data.kpis;
  const p = data.prev;
  const row = (label: string, cur: number | null, prev: number | null, unit = "") => [label, cur, prev, cur === null || prev === null ? null : cur - prev, change(cur, prev), unit];
  return [
    {
      name: "Resumen",
      widths: [34, 18, 18, 14, 14, 10],
      rows: [
        ["Indicador", `Del ${data.current.from} al ${data.current.to}`, `Del ${data.previous.from} al ${data.previous.to}`, "Diferencia", "Cambio %", "Unidad"],
        row("Ingresos", k.income, p.income, "CLP"),
        row("Gastos", k.expense, p.expense, "CLP"),
        row("Resultado", k.net, p.net, "CLP"),
        row("Citas atendidas", k.completed, p.completed),
        row("Inasistencias", k.noShow, p.noShow),
        row("Canceladas", k.cancelled, p.cancelled),
        row("Tasa de inasistencia", k.noShowRate, p.noShowRate, "%"),
        row("Ocupación de boxes", k.occupancy, p.occupancy, "%"),
        row("Pacientes nuevos", k.newPatients, p.newPatients),
        row("Ticket promedio por atención", k.avgTicket, p.avgTicket, "CLP"),
        row("Recurrencia (ya se había atendido)", k.recurrence, p.recurrence, "%"),
        row("Retención (volvió del período anterior)", k.retention, p.retention, "%"),
        [],
        ["Sede", clinicName],
        ["Período", PERIODO[data.periodo] ?? data.periodo],
        ["Boxes activos", data.boxes],
      ],
    },
    {
      name: "Por profesional",
      widths: [34, 14, 22, 14, 14],
      rows: [
        ["Profesional", "Atendidas", "Atendidas período anterior", "Inasistencias", "Canceladas"],
        ...data.byDoctor.map((d) => [d.name, d.completed, d.completedPrev, d.noShow, d.cancelled]),
      ],
    },
    {
      name: "Por recurso",
      widths: [30, 12, 10, 16, 14],
      rows: [
        ["Recurso", "Tipo", "Citas", "Minutos agendados", "Ocupación %"],
        ...(data.byResource ?? []).map((r) => [r.name, KIND[r.kind] ?? r.kind, r.appointments, r.bookedMinutes, r.occupancy]),
      ],
    },
    {
      name: "Por campaña",
      widths: [30, 24, 12, 22, 12, 14, 12, 18],
      rows: [
        ["Campaña", "Canal", "Reservas", "Reservas período anterior", "Atendidas", "Inasistencias", "Canceladas", "Pacientes nuevos"],
        ...(data.byCampaign ?? []).map((c) => [c.campaign, c.channel, c.booked, c.bookedPrev, c.completed, c.noShow, c.cancelled, c.newPatients]),
      ],
    },
  ];
}
