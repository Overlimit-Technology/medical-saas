/**
 * Rediseño fase 4 · Sesión clínica de la sala: el computador sigue con la cuenta de quien lo abrió y, aparte, esta
 * cookie dice qué profesional puso su PIN y qué cita puede ver. Vale para UNA cita, dura poco y solo sirve en /api/sala.
 * Es solo la llave: en cada pedido se vuelve a revisar en la base que el acceso siga vigente (SalaAccess).
 */
import { cookies } from "next/headers";
import { signPayload, verifyPayload } from "@/server/security/signedCookie";
import { CLINICAL_IDLE_SECONDS } from "@/server/clinical/clinicalPin";

const COOKIE = "mg_sala";
/** Margen sobre los 2 minutos en que se bloquea la pantalla. */
export const SALA_SECONDS = CLINICAL_IDLE_SECONDS + 60;

export type SalaClaims = {
  /** Cuenta con la que está abierto el computador. */
  s: string;
  /** Profesional que puso su PIN. */
  u: string;
  c: string;
  a: string;
  /** Cuándo creó ese PIN: si lo cambia, esta llave deja de servir. */
  t: number;
};
type Signed = SalaClaims & { k: "sala"; exp: number };

// Firma propia: una cookie de otra parte de la app no sirve aquí, ni al revés.
function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value) throw new Error("SESSION_SECRET no está definido");
  return `${value}:sala`;
}

const now = () => Math.floor(Date.now() / 1000);

export const signSala = (claims: SalaClaims, seconds = SALA_SECONDS) => signPayload({ ...claims, k: "sala", exp: now() + seconds }, secret());

/** Lee la llave solo si es de esta cuenta y esta clínica, y no ha vencido. */
export async function verifySala(token: string | undefined, session: { userId: string; clinicId: string }): Promise<SalaClaims | null> {
  const p = await verifyPayload<Signed>(token, secret()).catch(() => null);
  if (!p || p.k !== "sala" || p.exp <= now() || p.s !== session.userId || p.c !== session.clinicId) return null;
  return { s: p.s, u: p.u, c: p.c, a: p.a, t: p.t };
}

const options = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/api" } as const;

export async function writeSala(claims: SalaClaims) {
  (await cookies()).set(COOKIE, await signSala(claims), { ...options, maxAge: SALA_SECONDS });
}
export const readSala = async (session: { userId: string; clinicId: string }) => verifySala((await cookies()).get(COOKIE)?.value, session);
export async function clearSala() {
  (await cookies()).set(COOKIE, "", { ...options, maxAge: 0 });
}
