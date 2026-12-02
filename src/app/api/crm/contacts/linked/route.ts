import { NextResponse } from "next/server";

import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";

export const dynamic = "force-dynamic";

/** GET ?key= -> tareas, citas (fecha y estado), eventos, flujos y correos del contacto (D-181). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const key = new URL(req.url).searchParams.get("key") ?? "";
    return NextResponse.json({ ok: true, item: await ContactsService.linked(session, key.slice(0, 80)) });
  } catch (error) {
    return apiError(error, "No se pudo cargar lo vinculado.");
  }
}

