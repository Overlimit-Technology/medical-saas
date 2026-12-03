import { NextResponse } from "next/server";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";

export const dynamic = "force-dynamic";

/** GET /api/me/access -> permisos y acciones de quien está conectado (la pantalla oculta lo que no puede). */
export async function GET() {
  try {
    const s = await requireClinicSession();
    return NextResponse.json({ ok: true, access: { role: s.role, isSuperAdmin: s.isSuperAdmin, permissions: s.permissions, actions: s.actions } });
  } catch (error) {
    return apiError(error, "No se pudo leer tu acceso.");
  }
}
