import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { consentFail, consentStaffSession } from "@/server/consents/consentHttp";

export const dynamic = "force-dynamic";

const schema = z.object({
  patientId: z.string().min(1),
  appointmentId: z.string().min(1).nullish(),
  templateId: z.string().min(1),
  channel: z.enum(["LINK", "KIOSK"]),
  send: z.boolean().optional(),
});

/** PA04 · Crea el pedido de firma: enlace (y lo envía por el canal del paciente) o firma en tableta. */
export async function POST(req: Request) {
  try {
    const session = await consentStaffSession();
    const body = schema.safeParse(await req.json().catch(() => null));
    if (!body.success) return NextResponse.json({ ok: false, error: "Datos inválidos." }, { status: 400 });
    const patient = await prisma.patient.findFirst({ where: { id: body.data.patientId, clinicId: session.clinicId }, select: { id: true } });
    if (!patient) return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    const result = await ConsentRequestService.create({ clinicId: session.clinicId, ...body.data, actor: { userId: session.userId, role: session.role } });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return consentFail(error, "No se pudo crear el pedido de firma.");
  }
}
