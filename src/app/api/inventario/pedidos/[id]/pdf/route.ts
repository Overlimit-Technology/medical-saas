import { jsPDF } from "jspdf";
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { pdfSafe } from "@/lib/documents/documentTemplate";
import { InventoryError } from "@/lib/inventory/inventory";
import { requireClinicSession } from "@/server/auth/requireSession";
import { drawImage, rgb } from "@/server/documents/documentPdf";
import { imageBytes } from "@/server/documents/PatientDocumentsService";
import { inventoryFail } from "@/server/inventory/http";
import { assertManage } from "@/server/inventory/InventoryService";

export const dynamic = "force-dynamic";

/** GET /api/inventario/pedidos/[id]/pdf → el pedido en una hoja con el logo de la clínica. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    assertManage(session);
    const [order, clinic] = await Promise.all([
      prisma.inventoryOrder.findFirst({ where: { id: params.id, clinicId: session.clinicId }, include: { lines: { include: { product: { select: { name: true, unit: true } } } } } }),
      prisma.clinic.findUniqueOrThrow({ where: { id: session.clinicId }, select: { name: true, address: true, phone: true, email: true, logo: true, settings: { select: { logoBase64: true, brandColor: true } } } }),
    ]);
    if (!order) throw new InventoryError("No encontramos ese pedido.", 404);
    const doc = new jsPDF({ unit: "mm", format: "letter" });
    const W = doc.internal.pageSize.getWidth();
    const M = 18;
    const logo = drawImage(doc, await imageBytes(clinic.logo ?? clinic.settings?.logoBase64), M, M, 40, 18);
    let y = M + (logo.h ? logo.h + 8 : 4);
    doc.setFont("helvetica", "bold").setFontSize(16).setTextColor(22, 34, 48);
    doc.text(pdfSafe(`Pedido de ${clinic.name}`), M, y);
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(95, 107, 120);
    doc.text(pdfSafe([`Para: ${order.supplierName}`, `Fecha: ${chileDateString(order.createdAt).split("-").reverse().join("-")}`].join("   ")), M, y + 7);
    doc.text(pdfSafe([clinic.address, clinic.phone, clinic.email].filter(Boolean).join(" · ")), M, y + 12);
    doc.setDrawColor(...rgb(clinic.settings?.brandColor)).setLineWidth(0.7).line(M, y + 16, W - M, y + 16);
    y += 25;
    doc.setFontSize(11).setTextColor(22, 34, 48);
    for (const l of order.lines) {
      if (y > 255) {
        doc.addPage();
        y = M + 6;
      }
      doc.setFont("helvetica", "normal").text((doc.splitTextToSize(pdfSafe(l.product.name), W - M * 2 - 45) as string[])[0], M, y);
      doc.setFont("helvetica", "bold").text(pdfSafe(`${l.quantity} ${l.product.unit}`), W - M, y, { align: "right" });
      doc.setDrawColor(226, 231, 236).setLineWidth(0.2).line(M, y + 3, W - M, y + 3);
      y += 9;
    }
    return new Response(new Uint8Array(doc.output("arraybuffer")), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="pedido-${chileDateString(order.createdAt)}.pdf"`, "Cache-Control": "private, no-store" } });
  } catch (error) {
    return inventoryFail(error, "No se pudo armar el PDF.");
  }
}
