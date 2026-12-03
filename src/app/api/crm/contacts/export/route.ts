import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { requireAction } from "@/server/auth/requireAction";
import { ContactsService } from "@/server/crm/ContactsService";
import { exportSchema } from "../../schemas";

/**
 * POST /api/crm/contacts/export -> deja en AuditLog quién exportó cuántos contactos (Ley 19.628).
 * El CSV lo arma la pantalla con lo que ya tiene cargado (no hay datos nuevos que entregar).
 */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    requireAction(session, "LEADS", "export");
    const parsed = exportSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: parsed.error.issues[0]?.message ?? "Datos inválidos." }, { status: 400 });
    await ContactsService.logExport(session, parsed.data.count, parsed.data.list);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiError(error, "No se pudo registrar la exportación.");
  }
}
