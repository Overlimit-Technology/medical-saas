import { NextResponse } from "next/server";
import { getBookingOptions } from "@/server/chat-meta/contactService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

// Profesionales y boxes para "Agendar cita" desde la bandeja.
export async function GET(req: Request) {
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const options = await getBookingOptions(session);
    return NextResponse.json({ ok: true, ...options });
  } catch (error) {
    return errorResponse(error, "No se pudieron cargar los profesionales.", { exposeMessage: true });
  }
}
