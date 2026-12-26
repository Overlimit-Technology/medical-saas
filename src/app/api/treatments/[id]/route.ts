import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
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
  // Quién lo hace: la atención de src/lib/booking/areas.ts, o null para cualquiera.
  area: z.string().trim().min(1).max(80).nullable().optional(),
});

export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "TREATMENTS", "edit");
    requireRole(session, ["ADMIN"], "TREATMENTS");

    const body = await req.json();
    const parsed = updateTreatmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Revisa el nombre y el precio." }, { status: 400 });
    }
    const deposit = normalizeDeposit(parsed.data.depositMode, parsed.data.depositValue);
    if (!deposit.ok) return NextResponse.json({ ok: false, error: deposit.error }, { status: 400 });

    const item = await TreatmentsService.update(params.id, session.clinicId, parsed.data);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return apiError(error, "No se pudo guardar el tratamiento.");
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "TREATMENTS", "delete");
    requireRole(session, ["ADMIN"], "TREATMENTS");

    return NextResponse.json({ ok: true, ...(await TreatmentsService.remove(params.id, session.clinicId)) });
  } catch (error) {
    return apiError(error, "No se pudo quitar el tratamiento.");
  }
}
