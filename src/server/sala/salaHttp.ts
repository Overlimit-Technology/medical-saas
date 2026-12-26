import { NextResponse } from "next/server";
import { requireClinicSession, requireRole, type SessionContext } from "@/server/auth/requireSession";
import { clinicalError } from "@/server/clinical/clinicalRoute";
import { ClinicalLockedError } from "@/server/clinical/clinicalPin";
import { SalaAccess, SalaError, type SalaGrant } from "./SalaAccess";
import { clearSala, readSala, writeSala, type SalaClaims } from "./salaSession";

/** La sala se abre con cualquier cuenta que vea la agenda; los datos clínicos piden además el PIN del profesional. */
export async function salaSession() {
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"], ["AGENDA"]);
  return session;
}

export const claimsFor = (session: SessionContext, grant: SalaGrant): SalaClaims => ({ s: session.userId, u: grant.professional.id, c: session.clinicId, a: grant.appointmentId, t: grant.professional.pinSetAt });

/** Ficha abierta en este computador: revisa la llave y, de nuevo, que el acceso siga vigente. Renueva el plazo. */
export async function openGrant() {
  const session = await salaSession();
  const claims = await readSala(session);
  if (!claims) throw new SalaError("La ficha se bloqueó. Pon tu PIN para seguir.", 423, "SALA_LOCKED");
  const grant = await SalaAccess.resolve(session.clinicId, claims.a, claims.u);
  if (grant.professional.pinSetAt !== claims.t) {
    await clearSala();
    throw new SalaError("Cambió el PIN. Ponlo de nuevo para seguir.", 423, "SALA_LOCKED");
  }
  await writeSala(claims);
  return { session, grant };
}

export function salaFail(error: unknown, fallback: string) {
  if (error instanceof SalaError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: error.status });
  if (error instanceof ClinicalLockedError) {
    const message = error.code === "PIN_SETUP" ? "Esa persona aún no crea su PIN. Se crea en Mi perfil › Seguridad, desde su cuenta." : "PIN bloqueado por varios intentos. Espera 10 minutos o crea uno nuevo en Mi perfil › Seguridad.";
    return NextResponse.json({ ok: false, error: message, code: error.code }, { status: 423 });
  }
  return clinicalError(error, fallback);
}

export const ok = (item: unknown) => NextResponse.json({ ok: true, item }, { headers: { "Cache-Control": "no-store" } });
