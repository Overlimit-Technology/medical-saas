import { jsPDF } from "jspdf";
import type { Cell, Sheet } from "@/lib/export/xlsx";
import { pdfSafe } from "@/lib/documents/documentTemplate";
import type { Bar } from "@/lib/reportes/panel";
import { drawImage, rgb, type LetterheadInput } from "@/server/documents/documentPdf";
import type { ListRow, PanelData } from "./PanelService";

/** Rediseño fase 5 · Lo que se ve en Reportes, en Excel y en PDF con el logo. Siempre con los filtros puestos. */

const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
const change = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : Math.round(((a - b) / Math.abs(b)) * 100));

type Kind = "money" | "count" | "percent";
function summary(p: PanelData): Array<[string, number | null, number | null, Kind]> {
  const k = p.kpis;
  const v = p.prev;
  return [
    ["Ingresos", k.income, v.income, "money"],
    ["Gastos", k.expense, v.expense, "money"],
    ["Resultado", k.net, v.net, "money"],
    ["Por cobrar hoy", k.debt, null, "money"],
    ["Atenciones", k.completed, v.completed, "count"],
    ["No vinieron", k.noShow, v.noShow, "count"],
    ["Inasistencia", k.noShowRate, v.noShowRate, "percent"],
    ["Canceladas", k.cancelled, v.cancelled, "count"],
    ["Uso de boxes", k.occupancy, v.occupancy, "percent"],
    ["Pacientes atendidos", k.patients, v.patients, "count"],
    ["Pacientes nuevos", k.newPatients, v.newPatients, "count"],
    ["Promedio por atención", k.ticket, v.ticket, "money"],
  ];
}

export function panelSheets(p: PanelData, filters: string, lists: { income: ListRow[]; visits: ListRow[]; expense: ListRow[] }): Sheet[] {
  const table = (title: string, bars: Bar[]): Cell[][] => (bars.length ? [[title, "Este período", "Período anterior"], ...bars.map((b) => [b.label, b.value, b.previous] as Cell[]), []] : []);
  const b = p.bars;
  const rows = (list: ListRow[], amount: boolean): Cell[][] => list.map((r) => [r.date, r.time ?? "", r.title, r.detail, ...(amount ? [r.amount] : [])]);
  const out: Sheet[] = [
    {
      name: "Resumen",
      widths: [30, 18, 18, 12, 60],
      rows: [
        ["Indicador", "Este período", "Período anterior", "Cambio %", filters],
        ...summary(p).map(([label, a, z, kind]) => [kind === "percent" ? `${label} (%)` : label, a, z, kind === "percent" ? null : change(a, z)] as Cell[]),
        [],
        ["Qué mirar hoy", "Por qué"],
        ...p.findings.map((f) => [f.title, f.cause] as Cell[]),
      ],
    },
    {
      name: "Cruces",
      widths: [34, 18, 18],
      rows: [
        ...table("Ingresos por profesional", b.incomeByDoctor), ...table("Ingresos por tratamiento", b.incomeByTreatment), ...table("Ingresos por medio de pago", b.incomeByMethod),
        ...table("Ingresos por convenio", b.incomeByAgreement), ...table("Ingresos por sede", b.incomeByBranch), ...table("Gastos por categoría", b.expenseByCategory),
        ...table("Atenciones por cómo llegó", b.visitsByChannel), ...table("Atenciones por tratamiento", b.visitsByTreatment), ...table("No vinieron, por día", b.noShowByWeekday),
      ],
    },
    {
      name: "Equipo",
      widths: [30, 14, 14, 16, 14, 16, 20],
      rows: [["Profesional", "Atenciones", "No vinieron", "Inasistencia %", "Canceladas", "Ingresos", "Promedio por atención"], ...p.doctors.map((d) => [d.name, d.completed, d.noShow, d.noShowRate, d.cancelled, d.income, d.ticket] as Cell[])],
    },
    { name: "Cobros", widths: [12, 8, 30, 50, 14], rows: [["Fecha", "Hora", "Paciente o concepto", "Detalle", "Monto"], ...rows(lists.income, true)] },
    { name: "Citas", widths: [12, 8, 30, 60], rows: [["Fecha", "Hora", "Paciente", "Detalle"], ...rows(lists.visits, false)] },
  ];
  if (lists.expense.length) out.push({ name: "Gastos", widths: [12, 8, 30, 50, 14], rows: [["Fecha", "Hora", "Gasto", "Detalle", "Monto"], ...rows(lists.expense, true)] });
  if (p.supplies)
    out.push({
      name: "Insumos",
      widths: [34, 18, 40],
      rows: [["Dato", "Valor"], ["En bodega", p.supplies.stockValue], ["Comprado en el período", p.supplies.bought], ["Usado en el período", p.supplies.used], [], ["Se están acabando", "Quedan", "Estado"], ...p.supplies.low.map((s) => [s.name, s.left, s.text] as Cell[])],
    });
  return out;
}

export function panelPdf(p: PanelData, filters: string, letterhead: LetterheadInput): Buffer {
  const doc = new jsPDF({ unit: "mm", format: "letter" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 16;
  const brand = rgb(letterhead.brandColor);
  let y = M;
  const ink = () => doc.setTextColor(22, 34, 48);
  const soft = () => doc.setTextColor(95, 107, 120);
  const fit = (t: string, w: number) => {
    let s = pdfSafe(t);
    if (doc.getTextWidth(s) <= w) return s;
    while (s.length > 1 && doc.getTextWidth(`${s}...`) > w) s = s.slice(0, -1);
    return `${s}...`;
  };
  const room = (h: number) => {
    if (y + h <= H - 18) return;
    doc.addPage();
    y = M;
  };
  const heading = (t: string) => {
    room(20);
    doc.setFont("helvetica", "bold").setFontSize(12);
    ink();
    doc.text(pdfSafe(t), M, y + 5);
    y += 9;
  };

  const logo = drawImage(doc, letterhead.logo, M, y, 38, 16);
  const x = M + (logo.w ? logo.w + 6 : 0);
  doc.setFont("helvetica", "bold").setFontSize(16);
  ink();
  doc.text(fit(`Reporte de ${letterhead.name}`, W - M - x), x, y + 6);
  doc.setFont("helvetica", "normal").setFontSize(9.5);
  soft();
  const lines = doc.splitTextToSize(pdfSafe(filters), W - M - x) as string[];
  doc.text(lines, x, y + 12);
  y += Math.max(logo.h, 12 + lines.length * 4) + 3;
  doc.setDrawColor(...brand).setLineWidth(0.7).line(M, y, W - M, y);
  y += 6;

  // Cifras: tres por fila, con el período anterior debajo.
  const cards = summary(p).filter(([, a]) => a !== null);
  const show = (n: number, k: Kind) => (k === "money" ? clp(n) : k === "percent" ? `${n} %` : n.toLocaleString("es-CL"));
  const cw = (W - M * 2 - 8) / 3;
  cards.forEach(([label, a, z, kind], i) => {
    const col = i % 3;
    if (col === 0) room(23);
    const cx = M + col * (cw + 4);
    doc.setDrawColor(220, 226, 232).setLineWidth(0.3).roundedRect(cx, y, cw, 20, 2, 2);
    doc.setFont("helvetica", "normal").setFontSize(8.5);
    soft();
    doc.text(pdfSafe(label), cx + 3, y + 5);
    doc.setFont("helvetica", "bold").setFontSize(13);
    ink();
    doc.text(pdfSafe(show(a!, kind)), cx + 3, y + 12);
    doc.setFont("helvetica", "normal").setFontSize(7.5);
    soft();
    doc.text(z === null ? "Sin período anterior" : pdfSafe(`Antes: ${show(z, kind)}`), cx + 3, y + 17);
    if (col === 2 || i === cards.length - 1) y += 23;
  });
  y += 2;

  if (p.findings.length) {
    heading("Qué mirar hoy");
    for (const f of p.findings) {
      room(12);
      const dot: [number, number, number] = f.tone === "warn" ? [232, 160, 32] : brand;
      doc.setFillColor(...dot).circle(M + 1.5, y + 2.2, 1.1, "F");
      doc.setFont("helvetica", "bold").setFontSize(10);
      ink();
      doc.text(fit(f.title, W - M * 2 - 6), M + 5, y + 3.4);
      doc.setFont("helvetica", "normal").setFontSize(9);
      soft();
      doc.text(fit(f.cause, W - M * 2 - 6), M + 5, y + 8);
      y += 11;
    }
    y += 2;
  }

  const chart = (title: string, bars: Bar[], kind: Kind) => {
    const rows = bars.filter((b) => b.value > 0).slice(0, 8);
    if (!rows.length) return;
    room(12 + rows.length * 7);
    heading(title);
    const max = Math.max(...rows.map((b) => b.value));
    for (const b of rows) {
      doc.setFont("helvetica", "normal").setFontSize(9);
      ink();
      doc.text(fit(b.label, 56), M, y + 3.6);
      doc.setFillColor(...brand).roundedRect(M + 60, y + 0.6, Math.max(1, (b.value / max) * (W - M * 2 - 90)), 3.8, 1, 1, "F");
      doc.setFont("helvetica", "bold");
      doc.text(pdfSafe(show(b.value, kind)), W - M, y + 3.6, { align: "right" });
      y += 7;
    }
    y += 4;
  };
  const b = p.bars;
  if (p.options.branch.length > 1 && !p.filters.branch) chart("Ingresos por sede", b.incomeByBranch, "money");
  chart("Ingresos por profesional", b.incomeByDoctor, "money");
  chart("Ingresos por tratamiento", b.incomeByTreatment, "money");
  chart("Gastos por categoría", b.expenseByCategory, "money");
  chart("Atenciones por cómo llegó", b.visitsByChannel, "count");
  chart("No vinieron, por día", b.noShowByWeekday, "count");
  if (p.supplies) chart("Insumos usados, en pesos", p.supplies.byProduct, "money");

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i).setFont("helvetica", "normal").setFontSize(8);
    soft();
    doc.text(pdfSafe(`${letterhead.name} · Página ${i} de ${pages}`), W / 2, H - 9, { align: "center" });
  }
  return Buffer.from(doc.output("arraybuffer"));
}
