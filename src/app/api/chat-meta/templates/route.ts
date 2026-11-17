import { NextResponse } from "next/server";
import { errorResponse, requireMetaAdmin, requireMetaChat } from "@/server/chat-meta/metaApi";
import { createTemplateSchema } from "@/server/chat-meta/metaTemplates";
import { getTransport } from "@/server/chat-meta/transport";

export const dynamic = "force-dynamic";

// Lista las plantillas de la cuenta de WhatsApp de la sede (ADMIN o permiso CHAT_META: alimenta el selector).
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const fresh = new URL(req.url).searchParams.get("fresh") === "1";
    const transport = await getTransport();
    const items = await transport.listTemplates(session.clinicId, { fresh });
    return NextResponse.json({ ok: true, items, demo: transport.kind === "demo" });
  } catch (error) {
    return errorResponse(error, "No se pudieron cargar las plantillas.");
  }
}

// Crea una plantilla (en Meta queda en revision; en el prototipo queda "En revision"). Solo ADMIN.
export async function POST(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const parsed = createTemplateSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, code: "VALIDATION", error: parsed.error.issues[0]?.message ?? "Datos inválidos." },
        { status: 400 }
      );
    }
    const transport = await getTransport();
    const created = await transport.createTemplate(session.clinicId, session.userId, parsed.data);
    return NextResponse.json({ ok: true, template: created }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "No se pudo crear la plantilla.");
  }
}
