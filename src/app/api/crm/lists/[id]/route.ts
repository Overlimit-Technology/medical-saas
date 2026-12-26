import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";
import type { ContactFilters } from "@/lib/crm/contacts";
import { listPatchSchema } from "../../schemas";

/** PATCH /api/crm/lists/:id -> renombrar o reemplazar los filtros de una lista guardada. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = listPatchSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    await ContactsService.updateList(session, params.id, { name: parsed.data.name, filters: parsed.data.filters as ContactFilters | undefined });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo actualizar la lista.");
  }
}

/** DELETE /api/crm/lists/:id */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    await ContactsService.deleteList(session, params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo eliminar la lista.");
  }
}
