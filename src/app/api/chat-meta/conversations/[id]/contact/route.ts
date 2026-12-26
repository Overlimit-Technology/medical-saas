import { NextResponse } from "next/server";
import { z } from "zod";
import { getContactCard, linkPatient } from "@/server/chat-meta/contactService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

// Ficha lateral: paciente vinculado y sus ultimas citas (solo de la sede de la sesion).
export async function GET(req: Request, props: Params) {
  const params = await props.params;
  try {
    const session = await requireMetaChat(req, { mutating: false });
    const card = await getContactCard(session, params.id);
    return NextResponse.json({ ok: true, card });
  } catch (error) {
    return errorResponse(error, "No se pudo cargar la ficha del contacto.", { exposeMessage: true });
  }
}

const linkSchema = z.object({ patientId: z.string().min(1).max(64).nullable() });

// Vincula (o desvincula) el contacto con un paciente de la sede.
export async function PUT(req: Request, props: Params) {
  const params = await props.params;
  try {
    const session = await requireMetaChat(req, { mutating: true });
    const parsed = linkSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, code: "VALIDATION", error: "Datos inválidos." }, { status: 400 });
    const conversation = await linkPatient(session, params.id, parsed.data.patientId);
    return NextResponse.json({ ok: true, conversation });
  } catch (error) {
    return errorResponse(error, "No se pudo vincular el paciente.", { exposeMessage: true });
  }
}
