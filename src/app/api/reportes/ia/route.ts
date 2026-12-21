import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { getReportes } from "@/server/reportes/ReportesService";
import { apiError } from "@/server/http/apiError";
import { isAiRateLimited } from "@/server/ai/rateLimit";
import { reportNarrative } from "@/server/ai/features/reportNarrative";

export const dynamic = "force-dynamic";

const bodySchema = z.object({ periodo: z.enum(["semana", "mes", "trimestre"]).default("mes"), question: z.string().max(300).nullish() });

/** POST /api/reportes/ia { periodo, question? } -> lectura del período (reglas y, si hay clave, IA). Solo cifras agregadas. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "REPORTES");
    if (await isAiRateLimited(session.userId)) return NextResponse.json({ ok: false, error: "Demasiadas consultas seguidas. Espera un minuto." }, { status: 429 });
    const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const data = await getReportes(session.clinicId, parsed.data.periodo);
    const result = await reportNarrative(data, parsed.data.question);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return apiError(error, "No se pudo leer el período.");
  }
}
