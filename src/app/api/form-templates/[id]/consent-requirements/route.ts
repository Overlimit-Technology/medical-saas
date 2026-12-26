import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { consentFail } from "@/server/consents/consentHttp";

export const dynamic = "force-dynamic";

const schema = z.object({ treatmentIds: z.array(z.string().min(1)).max(200), attentionTypeKeys: z.array(z.string().min(1).max(120)).max(50) });

/** PA04 · Tratamientos y tipos de atención que piden este consentimiento. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN", "DOCTOR"]);
    return NextResponse.json({ ok: true, ...(await ConsentRequestService.requirementsOf(session.clinicId, params.id)) });
  } catch (error) {
    return consentFail(error, "No se pudieron cargar las asociaciones.");
  }
}

export async function PUT(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["ADMIN"]);
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    await ConsentRequestService.setRequirements(session.clinicId, params.id, body.data, { userId: session.userId, role: session.role });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return consentFail(error, "No se pudieron guardar las asociaciones.");
  }
}
