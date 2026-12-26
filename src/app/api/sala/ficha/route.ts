import { z } from "zod";
import { ClinicalAccessService } from "@/server/clinical/ClinicalAccessService";
import { logEditThrottled } from "@/server/clinical/clinicalRoute";
import { SalaError } from "@/server/sala/SalaAccess";
import { SalaFicha } from "@/server/sala/SalaFicha";
import { clearSala, readSala } from "@/server/sala/salaSession";
import { ok, openGrant, salaFail, salaSession } from "@/server/sala/salaHttp";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const values = z.record(z.string().max(80), z.string().max(8000));
// La cita viaja en cada pedido: si la pestaña quedó con otra ficha, no se escribe en la equivocada.
const appointmentId = z.string().min(1).max(64);
const draft = z.object({ appointmentId, values, baseVersion: z.number().int().min(0).nullable().optional() });
const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), appointmentId, typeKey: z.string().min(1).max(80), signerName: z.string().trim().min(2).max(120).nullable().optional() }),
  draft.extend({ action: z.literal("close") }),
  z.object({ action: z.literal("correct"), appointmentId, text: z.string().max(8000) }),
  z.object({ action: z.literal("note"), appointmentId, key: z.enum(["allergies", "contraindications"]), text: z.string().trim().min(2).max(500) }),
  z.object({ action: z.literal("touch"), appointmentId }),
]);

async function grantFor(id: string) {
  const g = await openGrant();
  if (g.grant.appointmentId !== id) throw new SalaError("La ficha se bloqueó porque se abrió otra. Pon tu PIN para seguir.", 423, "SALA_LOCKED");
  return g;
}

/** Guarda el avance. */
export async function PATCH(req: Request) {
  try {
    const parsed = draft.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new SalaError("Datos inválidos.");
    const { session, grant } = await grantFor(parsed.data.appointmentId);
    const { version } = await SalaFicha.save(session.clinicId, grant, parsed.data);
    await logEditThrottled({ clinicId: session.clinicId, patientId: grant.patientId, userId: grant.professional.id, resource: "sala", resourceId: grant.appointmentId, req });
    return ok({ version });
  } catch (error) {
    return salaFail(error, "No se pudo guardar.");
  }
}

export async function POST(req: Request) {
  try {
    const parsed = action.safeParse(await req.json().catch(() => null));
    if (!parsed.success) throw new SalaError("Datos inválidos.");
    const d = parsed.data;
    const { session, grant } = await grantFor(d.appointmentId);
    if (d.action === "touch") return ok({ open: true });
    const entry = { clinicId: session.clinicId, patientId: grant.patientId, userId: grant.professional.id, resource: "sala", resourceId: grant.appointmentId, req };
    if (d.action === "start") {
      await SalaFicha.start(session.clinicId, grant, d);
      await ClinicalAccessService.log({ ...entry, action: "EDIT" });
    } else if (d.action === "note") {
      await SalaFicha.note(session.clinicId, grant, d);
      await ClinicalAccessService.log({ ...entry, action: "EDIT", resource: "patient.background", resourceId: grant.patientId });
    } else if (d.action === "correct") {
      await SalaFicha.correct(session.clinicId, grant, d.text);
      await ClinicalAccessService.log({ ...entry, action: "EDIT" });
    } else {
      await SalaFicha.close(session.clinicId, grant, d);
      await ClinicalAccessService.log({ ...entry, action: "CLOSE" });
      // Quien reemplaza pierde el acceso al cerrar.
      if (grant.replacementId) {
        await clearSala();
        return ok(null);
      }
    }
    return ok(await SalaFicha.read(session.clinicId, grant));
  } catch (error) {
    return salaFail(error, "No se pudo completar.");
  }
}

/** Bloquea la ficha. */
export async function DELETE(req: Request) {
  try {
    const session = await salaSession();
    const claims = await readSala(session);
    await clearSala();
    if (claims) {
      const appt = await prisma.appointment.findFirst({ where: { id: claims.a, clinicId: session.clinicId }, select: { patientId: true } });
      await ClinicalAccessService.log({ clinicId: session.clinicId, patientId: appt?.patientId ?? "-", userId: claims.u, action: "LOCK", resource: "sala", resourceId: claims.a, req });
    }
    return ok(null);
  } catch (error) {
    return salaFail(error, "No se pudo bloquear la ficha.");
  }
}
