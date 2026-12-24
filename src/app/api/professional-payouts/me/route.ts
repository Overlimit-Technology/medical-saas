import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession } from "@/server/auth/requireSession";
import { myPayroll } from "@/server/professional-payouts/PayrollService";

export const dynamic = "force-dynamic";

const monthSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Elige un mes válido."),
});

export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();

    const { searchParams } = new URL(req.url);
    const parsed = monthSchema.safeParse({
      month: searchParams.get("month") ?? "",
    });

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "Elige un mes válido." },
        { status: 400 },
      );
    }

    return NextResponse.json({ ok: true, data: await myPayroll(session, parsed.data.month) });
  } catch (error) {
    return apiError(error, "No se pudo cargar tu liquidación.");
  }
}
