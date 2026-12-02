import { NextResponse } from "next/server";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { ContactsService } from "@/server/crm/ContactsService";

export const dynamic = "force-dynamic";

const defsSchema = z.object({ defs: z.array(z.object({ key: z.string().max(30).optional(), label: z.string().max(40), type: z.string().max(10), options: z.array(z.string().max(40)).max(20).optional() })).max(30) });
const valuesSchema = z.object({ key: z.string().max(80), values: z.record(z.string().max(30), z.string().max(300)) });

/** GET -> campos personalizados de la sede (D-181). */
export async function GET() {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    return NextResponse.json({ ok: true, items: await ContactsService.fieldDefs(session) });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los campos.");
  }
}

/** PUT { defs } -> reemplaza los campos (solo administración). */
export async function PUT(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = defsSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    return NextResponse.json({ ok: true, items: await ContactsService.saveFieldDefs(session, parsed.data.defs) });
  } catch (error) {
    return apiError(error, "No se pudieron guardar los campos.");
  }
}

/** POST { key, values } -> guarda los valores de un contacto. */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], "LEADS");
    const parsed = valuesSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    return NextResponse.json({ ok: true, values: await ContactsService.setFieldValues(session, parsed.data.key, parsed.data.values) });
  } catch (error) {
    return apiError(error, "No se pudieron guardar los campos.");
  }
}
