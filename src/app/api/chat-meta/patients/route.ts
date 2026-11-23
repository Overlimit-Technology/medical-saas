import { NextResponse } from "next/server";
import { searchPatients } from "@/server/chat-meta/contactService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

// Busqueda de pacientes de la sede para "Vincular a paciente" (permiso PATIENTS en modo real).
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const q = new URL(req.url).searchParams.get("q") ?? "";
    const items = await searchPatients(session, q);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return errorResponse(error, "No se pudieron buscar pacientes.", { exposeMessage: true });
  }
}
