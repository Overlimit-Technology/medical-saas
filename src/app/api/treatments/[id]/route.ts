import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { TreatmentsService } from "@/server/treatments/TreatmentsService";
import { normalizeDeposit } from "@/lib/payments/deposit";

const updateTreatmentSchema = z.object({
  name: z.string().trim().min(1),
  price: z.number().min(0),
  // Codigo Fonasa MLE: 7 digitos o vacio.
  fonasaCode: z.string().trim().regex(/^\d{7}$/).nullable().optional().or(z.literal("")),
  // CR04: control cada N días (1 a 1095) o null.
  controlEveryDays: z.number().int().min(1).max(1095).nullable().optional(),
  // 3.2: abono al reservar en línea.
  depositMode: z.enum(["FIXED", "PERCENT"]).nullable().optional(),
  depositValue: z.number().int().min(1).max(10_000_000).nullable().optional(),
});

export async function PUT(req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "TREATMENTS", "edit");
    requireRole(session, ["ADMIN"], "TREATMENTS");

    const body = await req.json();
    const parsed = updateTreatmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Invalid payload" }, { status: 400 });
    }
    const deposit = normalizeDeposit(parsed.data.depositMode, parsed.data.depositValue);
    if (!deposit.ok) return NextResponse.json({ ok: false, error: deposit.error }, { status: 400 });

    const item = await TreatmentsService.update(params.id, session.clinicId, parsed.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update treatment";
    const status = message.includes("no encontrado") ? 404 : message.includes("existe") ? 409 : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "TREATMENTS", "delete");
    requireRole(session, ["ADMIN"], "TREATMENTS");

    await TreatmentsService.remove(params.id, session.clinicId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete treatment";
    const normalizedMessage = message.toLowerCase();
    const status = normalizedMessage.includes("no encontrado")
      ? 404
      : normalizedMessage.includes("no se puede eliminar")
        ? 409
        : 400;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
