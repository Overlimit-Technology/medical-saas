import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { ClinicSettingsService } from "@/server/clinic-settings/ClinicSettingsService";

export const dynamic = "force-dynamic";

const percentageSchema = z
  .number()
  .finite()
  .min(0)
  .max(100)
  .refine((value) => Number(value.toFixed(2)) === value, {
    message: "Cada porcentaje debe tener como maximo 2 decimales.",
  });

const professionalPayoutSettingsSchema = z.object({
  clinicPercentage: percentageSchema,
  siiPercentage: percentageSchema,
});

export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LIQUIDACIONES");
    const item = await ClinicSettingsService.getProfessionalPayoutSettings(session.clinicId);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return apiError(error, "Error al cargar configuracion de liquidaciones.");
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LIQUIDACIONES");
    const body = await req.json();
    const parsed = professionalPayoutSettingsSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "Datos invalidos." },
        { status: 400 }
      );
    }

    await ClinicSettingsService.upsertProfessionalPayoutSettings(
      session.clinicId,
      parsed.data
    );

    return NextResponse.json({ ok: true, item: parsed.data });
  } catch (error) {
    return apiError(error, "Error al guardar configuracion de liquidaciones.");
  }
}
