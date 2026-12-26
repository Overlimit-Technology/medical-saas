import { z } from "zod";
import { verifyPinOf } from "@/server/clinical/clinicalPin";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { SalaAccess, SalaError } from "@/server/sala/SalaAccess";
import { SalaFicha } from "@/server/sala/SalaFicha";
import { clearSala, readSala, writeSala } from "@/server/sala/salaSession";
import { claimsFor, ok, salaFail, salaSession } from "@/server/sala/salaHttp";

export const dynamic = "force-dynamic";

const body = z.object({
  appointmentId: z.string().min(1).max(64),
  professionalId: z.string().min(1).max(64).optional(),
  pin: z.string().max(12).optional(),
  /** Seguir sin autorización: solo la sesión de hoy. */
  limitedRequestId: z.string().min(1).max(64).optional(),
});

/** Abre la ficha de una persona con el PIN del profesional. Sin PIN solo cambia a otro paciente del mismo profesional. */
export async function POST(req: Request) {
  try {
    const session = await salaSession();
    const parsed = body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new SalaError("Datos inválidos.");
    const d = parsed.data;
    const current = await readSala(session);
    // Una ficha a la vez: la anterior queda bloqueada aunque esta no llegue a abrirse.
    await clearSala();

    let professionalId: string;
    let samePin: number | null = null;
    if (d.limitedRequestId) {
      const r = await SalaAccess.proceedLimited({ clinicId: session.clinicId, id: d.limitedRequestId, pin: d.pin ?? "" }, req);
      if (r.appointmentId !== d.appointmentId) throw new SalaError("Datos inválidos.");
      professionalId = r.professionalId;
    } else if (d.pin !== undefined && d.professionalId) {
      await verifyPinOf(d.professionalId, session.clinicId, d.pin);
      professionalId = d.professionalId;
    } else {
      if (!current) throw new SalaError("Pon el PIN para abrir la ficha.", 423, "SALA_LOCKED");
      professionalId = current.u;
      samePin = current.t;
    }
    const grant = await SalaAccess.resolve(session.clinicId, d.appointmentId, professionalId);
    if (samePin !== null && samePin !== grant.professional.pinSetAt) throw new SalaError("Cambió el PIN. Ponlo de nuevo para seguir.", 423, "SALA_LOCKED");
    const item = await SalaFicha.read(session.clinicId, grant);
    await ClinicalAccessService.log({ clinicId: session.clinicId, patientId: grant.patientId, userId: grant.professional.id, action: "OPEN", resource: grant.mode === "limited" ? "sala.limitado" : grant.replacementId ? "sala.reemplazo" : "sala", resourceId: grant.appointmentId, req });
    await writeSala(claimsFor(session, grant));
    return ok(item);
  } catch (error) {
    return salaFail(error, "No se pudo abrir la ficha.");
  }
}
