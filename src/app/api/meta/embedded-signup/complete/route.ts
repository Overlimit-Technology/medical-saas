import { NextResponse } from "next/server";
import { z } from "zod";
import { completeEmbeddedSignup } from "@/server/chat-meta/embeddedSignup";
import { toPublicConnection } from "@/server/chat-meta/metaConnections";
import { demoModeBlocked, errorResponse, requireMetaAdmin } from "@/server/chat-meta/metaApi";

export const dynamic = "force-dynamic";

// Los IDs de Meta son numericos. El code vive 30 segundos y es opaco: solo se limita su forma.
const bodySchema = z.object({
  code: z.string().min(8).max(2048).regex(/^[^\s]+$/),
  wabaId: z.string().regex(/^\d{1,32}$/),
  phoneNumberId: z.string().regex(/^\d{1,32}$/),
  businessId: z.string().regex(/^\d{1,32}$/).optional().nullable(),
  eventType: z.string().max(80).optional().nullable(),
});

// Recibe el code y los ids del evento WA_EMBEDDED_SIGNUP (FINISH) y deja la sede conectada.
export async function POST(req: Request) {
  try {
    const session = await requireMetaAdmin(req, { mutating: true });
    const blocked = demoModeBlocked();
    if (blocked) return blocked;

    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ ok: false, error: "Datos invalidos del flujo de Meta." }, { status: 400 });
    }

    const result = await completeEmbeddedSignup({
      clinicId: session.clinicId,
      userId: session.userId,
      code: parsed.data.code,
      wabaId: parsed.data.wabaId,
      phoneNumberId: parsed.data.phoneNumberId,
      businessId: parsed.data.businessId ?? null,
      eventType: parsed.data.eventType ?? null,
    });

    return NextResponse.json({
      ok: true,
      alreadyConnected: result.alreadyConnected,
      connection: toPublicConnection(result.connection),
    });
  } catch (error) {
    return errorResponse(error, "No se pudo completar la conexion con Meta.");
  }
}
