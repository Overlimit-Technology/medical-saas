import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";
import type { ContactFilters } from "@/lib/crm/contacts";
import { listSchema } from "../schemas";

/** POST /api/crm/lists -> guarda los filtros actuales de Contactos como lista de la sede. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = listSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    const item = await ContactsService.createList(session, parsed.data.name, parsed.data.filters as ContactFilters);
    return NextResponse.json({ ok: true, item }, { status: 201 });
  } catch (error) {
    return apiError(error, "No se pudo guardar la lista.");
  }
}
