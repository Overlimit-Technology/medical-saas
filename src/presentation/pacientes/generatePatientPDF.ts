import jsPDF from "jspdf";
import { browserPdfFont } from "@/presentation/common/browserPdfFont";
import { chileDateString } from "@/lib/chileTime";
import type { PatientDetail, PatientAppointment } from "@/domain/patients/entities/Patient";
import type { PatientTreatmentItem } from "./types";
import { professionalName } from "@/lib/people/professionalName";
import { SEX_LABEL, sexOf } from "@/lib/crm/contacts";
import { APPOINTMENT_STATUS } from "./types";

type ImagingStudy = {
  id: string;
  studyName: string;
  studiedAt: string;
  doctorName: string;
  status: string;
  observation: string | null;
};

// ─── Color palette ────────────────────────────────────────────────────────────

const C = {
  indigo:   [79,  70,  229] as [number, number, number],
  white:    [255, 255, 255] as [number, number, number],
  slate900: [15,  23,  42 ] as [number, number, number],
  slate500: [100, 116, 139] as [number, number, number],
  slate100: [241, 245, 249] as [number, number, number],
  slate50:  [248, 250, 252] as [number, number, number],
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function computeAge(birthDate: string | null | undefined): number | null {
  if (!birthDate) return null;
  const birth = new Date(birthDate);
  if (isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return age;
}

function computeFileNumber(patient: PatientDetail): string {
  const d = new Date(patient.createdAt);
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  return `${y}${mo}${da}-${patient.id.slice(-4).toUpperCase()}`;
}

// ─── PDF generator ────────────────────────────────────────────────────────────

export async function generatePatientPDF({
  patient,
  appointments,
  treatments,
  studies,
}: {
  patient: PatientDetail;
  appointments: PatientAppointment[];
  treatments: PatientTreatmentItem[];
  studies: ImagingStudy[];
}) {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  await browserPdfFont(doc, JSON.stringify([patient, appointments, treatments, studies]));
  const PW = doc.internal.pageSize.getWidth();
  const PH = doc.internal.pageSize.getHeight();
  const ML = 14;
  const MR = 14;
  const CW = PW - ML - MR;

  let y = 0;

  // ── Page break guard ──────────────────────────────────────────────────────

  function ensureSpace(needed: number) {
    if (y + needed > PH - 16) {
      doc.addPage();
      y = 24;
    }
  }

  // ── Horizontal rule ───────────────────────────────────────────────────────

  function hRule(color = C.slate100) {
    doc.setDrawColor(...color);
    doc.setLineWidth(0.25);
    doc.line(ML, y, PW - MR, y);
    y += 4;
  }

  // ── Section header ────────────────────────────────────────────────────────

  function sectionHeader(title: string) {
    ensureSpace(16);
    doc.setFillColor(...C.slate50);
    doc.rect(ML, y - 2, CW, 8, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...C.slate500);
    doc.text(title.toUpperCase(), ML + 3, y + 3.5);
    y += 8;
    hRule();
  }

  // ── Two-column label + value pair ─────────────────────────────────────────

  function labelValue(label: string, value: string, x: number, colY: number) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(...C.slate500);
    doc.text(label, x, colY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...C.slate900);
    const clamped = doc.splitTextToSize(value || "-", CW / 2 - 4);
    doc.text(clamped[0] as string, x, colY + 4.5);
  }

  // ── Table header row ──────────────────────────────────────────────────────

  function tableHeader(headers: string[], widths: number[]) {
    doc.setFillColor(...C.slate100);
    doc.rect(ML, y - 3, CW, 7, "F");
    let x = ML + 3;
    headers.forEach((h, i) => {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(...C.slate500);
      doc.text(h, x, y + 1);
      x += widths[i];
    });
    y += 5;
    hRule(C.slate100);
  }

  // ── Table data row ────────────────────────────────────────────────────────

  function tableRow(cells: string[], widths: number[], rowIdx: number) {
    ensureSpace(8);
    if (rowIdx % 2 === 1) {
      doc.setFillColor(...C.slate50);
      doc.rect(ML, y - 3, CW, 7, "F");
    }
    let x = ML + 3;
    cells.forEach((cell, i) => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(...C.slate900);
      const maxW = widths[i] - 3;
      const lines = doc.splitTextToSize(cell, maxW);
      doc.text(lines[0] as string, x, y + 1);
      x += widths[i];
    });
    y += 6;
  }

  // ── Empty state ───────────────────────────────────────────────────────────

  function emptyState(text: string) {
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(...C.slate500);
    doc.text(text, ML + 3, y);
    y += 8;
  }

  // ── Page footer writer (call once at the very end) ────────────────────────

  function writeFooters() {
    const total = doc.getNumberOfPages();
    for (let p = 1; p <= total; p++) {
      doc.setPage(p);
      doc.setFillColor(...C.slate50);
      doc.rect(0, PH - 10, PW, 10, "F");
      doc.setDrawColor(...C.slate100);
      doc.setLineWidth(0.25);
      doc.line(0, PH - 10, PW, PH - 10);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...C.slate500);
      doc.text("Generado con Zensya · Confidencial", ML, PH - 4);
      doc.text(`Página ${p} de ${total}`, PW - MR, PH - 4, { align: "right" });
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // Resumen del paciente
  // ═══════════════════════════════════════════════════════════════════════════

  // Header bar
  doc.setFillColor(...C.indigo);
  doc.rect(0, 0, PW, 18, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...C.white);
  doc.text("Resumen del paciente", ML, 12);

  const dateStr = new Date().toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.text(`Generado el ${dateStr}`, PW - MR, 12, { align: "right" });

  y = 28;

  // ── Datos del paciente ─────────────────────────────────────────────────────

  sectionHeader("Datos del paciente");

  const col1 = ML;
  const col2 = ML + CW / 2;
  const fullName = [patient.firstName, patient.lastName, patient.secondLastName]
    .filter(Boolean)
    .join(" ");
  const age = computeAge(patient.birthDate);
  const fileNumber = computeFileNumber(patient);

  labelValue("Nombre completo", fullName, col1, y);
  labelValue("N° Ficha", fileNumber, col2, y);
  y += 12;

  labelValue("RUN", patient.run, col1, y);
  labelValue("Edad", age !== null ? `${age} años` : "-", col2, y);
  y += 12;

  labelValue("Teléfono", patient.phone ?? "-", col1, y);
  labelValue("Correo", patient.email ?? "-", col2, y);
  y += 12;

  const address = [patient.address, patient.city].filter(Boolean).join(", ");
  labelValue("Dirección", address || "-", col1, y);

  const sex = sexOf(patient.gender);
  labelValue("Sexo", sex ? SEX_LABEL[sex] : "-", col2, y);
  y += 14;

  // ── Historial de consultas ─────────────────────────────────────────────────

  sectionHeader("Citas");

  if (appointments.length === 0) {
    emptyState("Todavía no tiene citas.");
  } else {
    const aWidths = [45, 45, 90];
    tableHeader(["Fecha", "Estado", "Con"], aWidths);

    appointments.forEach((appt, idx) => {
      const doctor = professionalName(appt.doctor, "-");
      tableRow(
        [
          new Date(appt.startAt).toLocaleDateString("es-CL"),
          APPOINTMENT_STATUS[appt.status]?.label ?? "-",
          doctor,
        ],
        aWidths,
        idx
      );
    });
    y += 4;
  }

  // ── Imagenologia ──────────────────────────────────────────────────────────

  ensureSpace(20);
  sectionHeader("Imágenes");

  if (studies.length === 0) {
    emptyState("Todavía no tiene imágenes.");
  } else {
    const iWidths = [65, 32, 55, 28];
    tableHeader(["Estudio", "Fecha", "Profesional", "Estado"], iWidths);

    studies.forEach((s, idx) => {
      tableRow(
        [
          s.studyName,
          new Date(s.studiedAt).toLocaleDateString("es-CL"),
          s.doctorName,
          s.status === "completado" ? "Completado" : "Pendiente",
        ],
        iWidths,
        idx
      );
    });
    y += 4;
  }

  // ── Tratamientos ──────────────────────────────────────────────────────────

  ensureSpace(20);
  sectionHeader("Tratamientos");

  if (treatments.length === 0) {
    emptyState("Todavía no tiene tratamientos.");
  } else {
    const tWidths = [70, 30, 45, 35];
    tableHeader(["Tratamiento", "Estado", "Avance", "Inicio"], tWidths);

    treatments.forEach((t, idx) => {
      const pct =
        t.totalPayments > 0
          ? Math.round((t.paidPayments / t.totalPayments) * 100)
          : 0;
      tableRow(
        [
          t.treatmentName,
          t.status === "in_progress" ? "En progreso" : "Completado",
          `${t.paidPayments}/${t.totalPayments} pagos (${pct}%)`,
          new Date(t.performedAt).toLocaleDateString("es-CL"),
        ],
        tWidths,
        idx
      );
    });
    y += 4;
  }

  // Lo escrito en cada consulta no va aquí: se imprime desde su documento firmado.
  ensureSpace(10);
  emptyState("Lo escrito en cada consulta se imprime desde su documento, en Historia clínica.");

  // ── Footers on every page ─────────────────────────────────────────────────

  writeFooters();

  // ── Save ──────────────────────────────────────────────────────────────────

  const slug = `${patient.firstName}-${patient.lastName}`
    .toLowerCase()
    .replace(/\s+/g, "-");
  const dateSlug = chileDateString(new Date());
  doc.save(`resumen-${slug}-${dateSlug}.pdf`);
}
