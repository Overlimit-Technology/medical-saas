import { NextResponse } from "next/server";
import { errorResponse, requireMetaAdmin, requireMetaChat } from "@/server/chat-meta/metaApi";
import { createClinicTemplate, createTemplateSchema, listClinicTemplates } from "@/server/chat-meta/metaTemplates";

export const dynamic = "force-dynamic";

// Lista las plantillas de la cuenta de WhatsApp de la sede (ADMIN o permiso CHAT_META: alimenta el selector).
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const fresh = new URL(req.url).searchParams.get("fresh") === "1";
    const items = await listClinicTemplates(session.clinicId, { fresh });
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return errorResponse(error, "No se pudieron cargar las plantillas.");
  }
}

// Crea una plantilla en Meta (queda en revision). Solo ADMIN.
export async function POST(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const parsed = createTemplateSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, code: "VALIDATION", error: parsed.error.issues[0]?.message ?? "Datos invalidos." },
        { status: 400 }
      );
    }
    const created = await createClinicTemplate(session.clinicId, session.userId, parsed.data);
    return NextResponse.json({ ok: true, template: created }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "No se pudo crear la plantilla.");
  }
}
