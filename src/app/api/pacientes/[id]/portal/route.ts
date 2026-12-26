import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { requireAction } from "@/server/auth/requireAction";
import { PortalLinkService } from "@/server/portal/PortalLinkService";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET -> si el paciente tiene un enlace vigente. POST -> crea uno nuevo (revoca el anterior). DELETE -> lo revoca. Requiere PATIENTS. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "PATIENTS");
    return NextResponse.json({ ok: true, data: await PortalLinkService.status(session.clinicId, params.id) });
  } catch (error) {
    return apiError(error, "No se pudo consultar el acceso.");
  }
}

export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "PATIENTS", "edit");
    requireRole(session, ["ADMIN"], "PATIENTS");
    const { token, expiresAt } = await PortalLinkService.createAccess({ clinicId: session.clinicId, patientId: params.id, userId: session.userId });
    const origin = new URL(req.url).origin;
    return NextResponse.json({ ok: true, data: { url: `${origin}/enlace/${token}`, expiresAt } });
  } catch (error) {
    if (error instanceof Error && error.message === "Paciente no encontrado.") return NextResponse.json({ ok: false, error: error.message }, { status: 404 });
    return apiError(error, "No se pudo crear el acceso.");
  }
}

export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireAction(session, "PATIENTS", "delete");
    requireRole(session, ["ADMIN"], "PATIENTS");
    await PortalLinkService.revoke({ clinicId: session.clinicId, patientId: params.id, userId: session.userId });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo revocar el acceso.");
  }
}
