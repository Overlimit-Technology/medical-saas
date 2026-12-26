import { NextResponse } from "next/server";
import { z } from "zod";
import { bookAppointment } from "@/server/chat-meta/contactService";
import { errorResponse, requireMetaChat } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  professionalId: z.string().min(1).max(64),
  boxId: z.string().min(1).max(64).nullable().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  durationMin: z.coerce.number().int().min(10).max(240).default(30),
});

// "Agendar cita" desde la ficha lateral (requiere permiso de agenda en modo real).
export async function POST(req: Request, props: Params) {
  const params = await props.params;
  try {
    const session = await requireMetaChat(req, { mutating: true });
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ ok: false, code: "VALIDATION", error: "Revisa profesional, fecha y hora." }, { status: 400 });
    const result = await bookAppointment(session, params.id, { ...parsed.data, boxId: parsed.data.boxId ?? null });
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return errorResponse(error, "No se pudo agendar la cita.", { exposeMessage: true });
  }
}
