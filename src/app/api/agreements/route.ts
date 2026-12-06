import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { createAgreement, listAgreements } from "@/server/agreements/AgreementsService";
import { agreementFail, agreementSchema, badRequest } from "@/server/agreements/agreementsHttp";

export const dynamic = "force-dynamic";

/** GC05 · GET: convenios de la sede con sus tarifas vigentes (?todos=1 incluye los desactivados). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const items = await listAgreements(session, { includeInactive: new URL(req.url).searchParams.get("todos") === "1" });
    return NextResponse.json({ ok: true, items }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return agreementFail(error, "No se pudieron cargar los convenios.");
  }
}

/** GC05 · POST: crea un convenio (Administración). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const body = agreementSchema.safeParse(await req.json().catch(() => null));
    if (!body.success) return badRequest(body.error, "Revisa los datos del convenio.");
    const item = await createAgreement(session, body.data);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return agreementFail(error, "No se pudo crear el convenio.");
  }
}
