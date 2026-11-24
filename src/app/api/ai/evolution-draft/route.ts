import { NextResponse } from "next/server";
import { apiError } from "@/server/http/apiError";
import { z } from "zod";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { generateEvolutionDraft } from "@/server/ai/features/evolutionDraft";
import { isAiRateLimited } from "@/server/ai/rateLimit";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  notes: z
    .string()
    .trim()
    .min(10, "Escribe al menos una frase con las notas de la consulta.")
    .max(4000, "Las notas son demasiado largas (maximo 4000 caracteres)."),
  /** Si el dictado es de una atención, se usa para borrar el nombre del paciente antes de enviarlo. */
  appointmentId: z.string().min(1).optional().nullable(),
});

/**
 * Prototipo: genera un borrador de evolucion a partir de notas libres.
 * Solo se envia el texto de las notas (nunca nombre, RUN ni otros datos del paciente).
 */
export async function POST(req: Request) {
  try {
    const session = await requireClinicSession();
    requireRole(session.role, ["DOCTOR"]);

    if (isAiRateLimited(session.userId)) {
      return NextResponse.json(
        { ok: false, error: "Demasiadas solicitudes. Espera un minuto." },
        { status: 429 }
      );
    }

    const parsed = bodySchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "Datos invalidos." },
        { status: 400 }
      );
    }

    let names: string[] = [];
    if (parsed.data.appointmentId) {
      const appt = await prisma.appointment.findFirst({
        where: { id: parsed.data.appointmentId, clinicId: session.clinicId, doctorId: session.userId },
        select: { patient: { select: { firstName: true, lastName: true, secondLastName: true } } },
      });
      if (appt) names = [appt.patient.firstName, appt.patient.lastName, appt.patient.secondLastName ?? "", ...appt.patient.firstName.split(/\s+/)];
    }
    const result = await generateEvolutionDraft(parsed.data.notes, names, {
      clinicId: session.clinicId,
      userId: session.userId,
      feature: "EVOLUTION_DRAFT",
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return apiError(error, "No se pudo generar el borrador.");
  }
}
