import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { ProfessionalInvoicesService } from "@/server/professional-payouts/ProfessionalInvoicesService";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  month: z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mes invalido. Usa el formato YYYY-MM.")
    .optional(),
});

/**
 * Con permiso de Liquidaciones (o administracion): todas las boletas de la sede.
 * DOCTOR: solo las propias. Nadie mas: traen montos que gana cada profesional.
 */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const { searchParams } = new URL(req.url);
    const parsed = querySchema.safeParse({ month: searchParams.get("month") ?? undefined });

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "Mes invalido." },
        { status: 400 }
      );
    }

    const base = { clinicId: session.clinicId, month: parsed.data.month };
    let invoices;

    if (session.role === "ADMIN" || session.isSuperAdmin || session.permissions.includes("LIQUIDACIONES")) {
      invoices = await ProfessionalInvoicesService.list(base);
    } else if (session.role === "DOCTOR") {
      invoices = await ProfessionalInvoicesService.list({ ...base, doctorId: session.userId });
    } else {
      throw new Error("Acceso denegado.");
    }

    return NextResponse.json({ ok: true, data: { invoices, role: session.role } });
  } catch (error) {
    return apiError(error, "No se pudieron cargar las boletas.");
  }
}
