import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { ApiAuthError, ApiKeyService } from "@/server/api/ApiKeyService";

export const dynamic = "force-dynamic";

/** DELETE · F-062: revoca una llave (deja de funcionar al tiro; queda en la lista como revocada). */
export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    await ApiKeyService.revoke(session.clinicId, params.id, session.userId, req);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ApiAuthError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    return apiError(error, "No se pudo revocar la llave.");
  }
}
