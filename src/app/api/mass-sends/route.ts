import { prisma } from "@/lib/prisma";
import { NextResponse } from "next/server";
import { z } from "zod";
import { canRunCampaigns } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { MassSendService } from "@/server/mass/MassSendService";
import { eventErrorResponse } from "@/server/events/http";

export const dynamic = "force-dynamic";

/** GET /api/mass-sends?eventId|promotionId -> envíos hechos (solo quien puede hacer campañas). */
export async function GET(req: Request) {
  try {
    const session = await requireClinicSession();
    const params = new URL(req.url).searchParams;
    const items = await MassSendService.history(session, { eventId: params.get("eventId"), promotionId: params.get("promotionId") });
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cargar el historial de envíos.");
  }
}

const createSchema = z
  .object({
    eventId: z.string().max(60).nullable().optional(),
    promotionId: z.string().max(60).nullable().optional(),
    subject: z.string().trim().min(3, "Escribe el asunto.").max(150),
    message: z.string().trim().min(10, "Escribe el mensaje.").max(4000),
    steps: z.array(z.object({
      subject: z.string().trim().min(3).max(150),
      message: z.string().trim().min(10).max(4000),
      sendAt: z.string().datetime(),
    })).min(2).max(5).optional(),
    patientIds: z.array(z.string().max(60)).min(1, "Elige al menos un paciente.").max(5000),
  })
  .refine((v) => Boolean(v.eventId) !== Boolean(v.promotionId), { message: "Elige un evento o una promoción." });

/** POST /api/mass-sends -> crea el envío (los correos salen con /api/mass-sends/:id/process). */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    const send = await MassSendService.create(session, createSchema.parse(await req.json()));
    return NextResponse.json({ ok: true, ...send }, { status: 201 });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo preparar el envío.");
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await requireClinicSession();
    if (!canRunCampaigns(session)) throw new Error("Acceso denegado: tu cuenta no puede cancelar envíos.");
    const sequenceId = z.string().uuid().parse(new URL(req.url).searchParams.get("sequenceId"));
    const now = new Date();
    const cancelled = await prisma.massSend.updateMany({
      where: { clinicId: session.clinicId, sequenceId, status: "SENDING", scheduledAt: { gt: now } },
      data: { status: "CANCELLED", finishedAt: now },
    });
    return NextResponse.json({ ok: true, cancelled: cancelled.count });
  } catch (error) {
    return eventErrorResponse(error, "No se pudo cancelar la secuencia.");
  }
}
