import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { consentFail, consentStaffSession } from "@/server/consents/consentHttp";
import { ClinicalLockedError, unlockWithPin } from "@/server/clinical/clinicalPin";

export const dynamic = "force-dynamic";

const schema = z.object({ pin: z.string().max(12).optional() });

/**
 * PA04 · Anula un pedido de firma. La tableta en recepción solo se cierra antes de firmar con el PIN de quien la abrió
 * (si tiene PIN); así el paciente no puede salir de la pantalla de firma por su cuenta.
 */
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await consentStaffSession();
    const body = schema.safeParse(await req.json().catch(() => ({})));
    if (!body.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const request = await prisma.consentRequest.findFirst({ where: { id: params.id, clinicId: session.clinicId }, select: { channel: true, status: true } });
    if (!request) return NextResponse.json({ ok: false, error: "Pedido no encontrado." }, { status: 404 });
    if (request.channel === "KIOSK" && request.status === "PENDING") {
      const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { clinicalPinHash: true } });
      if (user?.clinicalPinHash) {
        if (!body.data.pin) return NextResponse.json({ ok: false, error: "Escribe tu PIN para salir de la firma.", code: "PIN_REQUIRED" }, { status: 423 });
        try {
          await unlockWithPin(session, body.data.pin);
        } catch (error) {
          const message = error instanceof ClinicalLockedError ? error.message : error instanceof Error ? error.message : "PIN incorrecto.";
          return NextResponse.json({ ok: false, error: message }, { status: 403 });
        }
      }
    }
    const result = await ConsentRequestService.cancel(session.clinicId, params.id, { userId: session.userId, role: session.role });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return consentFail(error, "No se pudo anular el pedido.");
  }
}
