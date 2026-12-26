import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { prisma } from "@/lib/prisma";
import { MessagingService } from "@/server/messaging/MessagingService";

export const dynamic = "force-dynamic";

/** PS12 · Mensajes enviados a un paciente (recordatorios, confirmaciones…): canal, estado y motivo, sin el texto. */
export async function GET(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"], ["PATIENTS", "AGENDA"]);
    const patient = await prisma.patient.findFirst({ where: { id: params.id, clinicId: session.clinicId }, select: { id: true } });
    if (!patient) return NextResponse.json({ ok: false, error: "Paciente no encontrado." }, { status: 404 });
    const items = await MessagingService.forPatient(session.clinicId, patient.id);
    return NextResponse.json({ ok: true, items });
  } catch (error) {
    return apiError(error, "No se pudieron cargar los mensajes.");
  }
}
