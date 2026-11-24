import { NextResponse } from "next/server";
import { requireSuperAdmin } from "@/server/super-admin/guard";
import { getClientAiUsage } from "@/server/super-admin/gestion/aiQuery";
import { gestionErrorResponse } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

// Pestana Consumo de IA de la ficha. ?month=AAAA-MM (por defecto el mes en curso, hora de Chile).
export async function GET(req: Request, context: { params: { clinicId: string } }) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  try {
    const month = new URL(req.url).searchParams.get("month");
    return NextResponse.json({ ok: true, ...(await getClientAiUsage(context.params.clinicId, month)) });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo cargar el consumo de IA.", "clinics/[id]/ai-usage GET");
  }
}
