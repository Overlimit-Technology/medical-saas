import { NextResponse } from "next/server";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";
import { LIFECYCLE_ORDER, type Lifecycle } from "@/lib/crm/contacts";

export const dynamic = "force-dynamic";

/**
 * GET /api/crm/contacts -> directorio de contactabilidad: interesados (permiso LEADS) y, con PATIENTS,
 * pacientes sin datos clínicos. Trae ciclo de vida, puntuación, duplicados y las listas guardadas.
 * ?resumen=1 -> solo las cifras (para el inicio del CRM), sin nombres ni teléfonos.
 */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const data = await ContactsService.list(session);
    if (new URL(req.url).searchParams.get("resumen") === "1") {
      const lifecycle = Object.fromEntries(LIFECYCLE_ORDER.map((l) => [l, 0])) as Record<Lifecycle, number>;
      for (const c of data.contacts) lifecycle[c.lifecycle] += 1;
      return NextResponse.json({
        ok: true,
        total: data.contacts.length,
        lifecycle,
        consent: data.contacts.filter((c) => c.consent === true).length,
        duplicates: data.contacts.filter((c) => c.dup.length > 0).length,
      });
    }
    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los contactos.");
  }
}
