import jsPDF from "jspdf";
import { browserPdfFont } from "@/presentation/common/browserPdfFont";

type FieldValue = {
  label: string;
  value: string;
  fieldType: string;
  options?: string | null;
};

type ExportData = {
  templateName: string;
  patientName: string;
  doctorName: string;
  date: string;
  clinicLogo?: string | null;
  doctorSignatureUrl?: string | null;
  fields: FieldValue[];
};

function formatValue(value: string, fieldType: string): string {
  if (fieldType === "BOOLEAN") return value === "true" ? "Sí" : "No";
  return value;
}

/**
 * jsPDF solo dibuja data URLs, no URLs remotas. El logo y las firmas viven en
 * Cloudinary, asi que los descargamos y convertimos antes de insertarlos. Si falla
 * (red, CORS), devolvemos null y el PDF se genera sin la imagen en vez de romperse.
 */
async function resolveImageDataUrl(src: string): Promise<string | null> {
  if (src.startsWith("data:")) return src;
  try {
    const res = await fetch(src, { mode: "cors" });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function exportRecordPdf(data: ExportData) {
  const doc = new jsPDF();
  await browserPdfFont(doc, JSON.stringify([data.templateName, data.patientName, data.doctorName, data.fields]));
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginLeft = 20;
  const marginRight = 20;
  const contentWidth = pageWidth - marginLeft - marginRight;
  let y = 20;

  // Logo
  if (data.clinicLogo) {
    const logoDataUrl = await resolveImageDataUrl(data.clinicLogo);
    if (logoDataUrl) {
      try {
        // Respetamos la proporcion original en vez de deformar a una caja fija.
        const props = doc.getImageProperties(logoDataUrl);
        const maxW = 40;
        const maxH = 16;
        const scale = Math.min(maxW / props.width, maxH / props.height);
        const logoW = props.width * scale;
        const logoH = props.height * scale;
        doc.addImage(logoDataUrl, "PNG", pageWidth / 2 - logoW / 2, y, logoW, logoH);
        y += logoH + 6;
      } catch {
        // Imagen ilegible: seguimos sin logo.
      }
    }
  }

  // Header
  doc.setFontSize(18);
  doc.setFont("helvetica", "bold");
  doc.text(data.templateName, marginLeft, y);
  y += 10;

  // Separator line
  doc.setDrawColor(200, 200, 200);
  doc.setLineWidth(0.5);
  doc.line(marginLeft, y, pageWidth - marginRight, y);
  y += 8;

  // Patient & Doctor info
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(100, 100, 100);
  doc.text(`Paciente: ${data.patientName}`, marginLeft, y);
  y += 6;
  doc.text(`Doctor: ${data.doctorName}`, marginLeft, y);
  y += 6;
  doc.text(`Fecha: ${data.date}`, marginLeft, y);
  y += 10;

  // Second separator
  doc.line(marginLeft, y, pageWidth - marginRight, y);
  y += 10;

  // Los campos de firma no son texto: se dibujan como bloque al final.
  const regularFields = data.fields.filter((f) => f.fieldType !== "SIGNATURE");
  const signatureFields = data.fields.filter((f) => f.fieldType === "SIGNATURE");

  // Fields
  for (const field of regularFields) {
    // Check page overflow
    if (y > 270) {
      doc.addPage();
      y = 20;
    }

    // Label
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(120, 120, 120);
    doc.text(field.label.toUpperCase(), marginLeft, y);
    y += 5;

    // Value
    doc.setFontSize(11);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(30, 30, 30);
    const displayValue = formatValue(field.value, field.fieldType) || "—";
    const lines = doc.splitTextToSize(displayValue, contentWidth);
    doc.text(lines, marginLeft, y);
    y += lines.length * 5 + 6;
  }

  // Bloque de firmas
  const blocks = signatureFields.length
    ? signatureFields.map((f) => ({
        label: f.label || (f.options === "doctor" ? "Firma del Profesional" : "Firma del Paciente"),
        isDoctor: f.options === "doctor",
      }))
    : [{ label: "Firma del Profesional", isDoctor: true }];

  const signatureDataUrl = data.doctorSignatureUrl
    ? await resolveImageDataUrl(data.doctorSignatureUrl)
    : null;

  const BLOCK_H = 34;
  if (y > 270 - BLOCK_H) {
    doc.addPage();
    y = 20;
  }
  y = Math.max(y + 6, 240);

  const slotW = contentWidth / blocks.length;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    const centerX = marginLeft + slotW * i + slotW / 2;
    const lineW = Math.min(slotW - 8, 60);
    const lineY = y + 16;

    // Solo el profesional lleva firma estampada; el paciente firma a mano.
    if (block.isDoctor && signatureDataUrl) {
      try {
        const props = doc.getImageProperties(signatureDataUrl);
        const scale = Math.min(lineW / props.width, 14 / props.height);
        const w = props.width * scale;
        const h = props.height * scale;
        doc.addImage(signatureDataUrl, "PNG", centerX - w / 2, lineY - h - 1, w, h);
      } catch {
        // Firma ilegible: queda la linea en blanco.
      }
    }

    doc.setDrawColor(120, 120, 120);
    doc.setLineWidth(0.3);
    doc.line(centerX - lineW / 2, lineY, centerX + lineW / 2, lineY);

    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(80, 80, 80);
    doc.text(block.label, centerX, lineY + 5, { align: "center" });

    if (block.isDoctor) {
      doc.setFontSize(8);
      doc.setTextColor(130, 130, 130);
      doc.text(data.doctorName, centerX, lineY + 10, { align: "center" });
    } else {
      doc.setFontSize(8);
      doc.setTextColor(130, 130, 130);
      doc.text("Nombre: ______________________", centerX, lineY + 10, { align: "center" });
    }
  }

  // Footer
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(180, 180, 180);
    doc.text(
      `Generado el ${new Date().toLocaleString("es-CL", { hourCycle: "h23", timeZone: "America/Santiago" })} — Página ${i} de ${pageCount}`,
      marginLeft,
      doc.internal.pageSize.getHeight() - 10
    );
  }

  const fileName = `${data.templateName} - ${data.patientName}.pdf`.replace(/[/\\:*?"<>|]/g, "_");
  doc.save(fileName);
}
