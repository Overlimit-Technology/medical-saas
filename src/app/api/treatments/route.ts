import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { TreatmentsService } from "@/server/treatments/TreatmentsService";
import { normalizeDeposit } from "@/lib/payments/deposit";

const createTreatmentSchema = z.object({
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

export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "TREATMENTS");

    const items = await TreatmentsService.list(session.clinicId);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los tratamientos.");
  }
}

export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireAction(session, "TREATMENTS", "create");
    requireRole(session, ["ADMIN"], "TREATMENTS");

    const body = await req.json();
    const parsed = createTreatmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Revisa el nombre y el precio." }, { status: 400 });
    }
    const deposit = normalizeDeposit(parsed.data.depositMode, parsed.data.depositValue);
    if (!deposit.ok) return NextResponse.json({ ok: false, error: deposit.error }, { status: 400 });

    const item = await TreatmentsService.create(session.clinicId, parsed.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return apiError(error, "No se pudo agregar el tratamiento.");
  }
}
