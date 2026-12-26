import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { createSessionCookieValue, renewedUntil } from "@/lib/session";
import { readMgSession } from "@/server/auth/mgSession";
import { sessionVersionMatches } from "@/server/auth/requireSession";
import { getSharedConfig, readDevice } from "@/server/auth/sharedDevice";
import { createMgClinicToken, readMgClinic } from "@/server/clinics/mgClinic";

/**
 * La sesión dura 8 horas desde el último uso. Antes eran 8 horas fijas desde el ingreso y se cortaba en plena atención.
 * La pantalla avisa solo cuando alguien toca o escribe: las consultas automáticas de la app no la mantienen viva.
 */
export type SessionState = {
  userId: string;
  /** Vencimiento, en segundos. */
  exp: number;
  clinicId: string | null;
  /** Lo que tiene que resolver antes de seguir trabajando. */
  pending: "password" | "code" | null;
};

async function read() {
  const session = await readMgSession((await cookies()).get("mg_session")?.value);
  if (!session) return null;
  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: { status: true, sessionVersion: true, role: true, permissions: true, isSuperAdmin: true },
  });
  if (user?.status !== "ACTIVE" || !sessionVersionMatches(session.sv, user.sessionVersion)) return null;
  const clinic = await readMgClinic((await cookies()).get("mg_clinic")?.value);
  return { session, user, clinic: clinic?.userId === session.userId ? clinic : null };
}

const stateOf = ({ session, clinic }: NonNullable<Awaited<ReturnType<typeof read>>>, exp = session.exp): SessionState => ({
  userId: session.userId,
  exp,
  clinicId: clinic?.clinicId ?? null,
  pending: session.mustChangePassword ? "password" : session.mfaSetup ? "code" : null,
});

/** ¿Sigue abierta? Preguntar no la alarga. */
export async function currentSession(): Promise<SessionState | null> {
  const current = await read();
  return current && stateOf(current);
}

/** En un equipo compartido no pasa del plazo que puso la sede para volver a pedir la contraseña. */
async function sharedLimit(userId: string) {
  const device = await readDevice();
  const profile = device?.p.find((p) => p.u === userId);
  if (!device || !profile) return Infinity;
  const { enabled, maxHours } = await getSharedConfig(device.clinicId);
  return enabled ? profile.a + maxHours * 3600 : Infinity;
}

/** Alguien la está usando: se alarga junto con la sede elegida. */
export async function renewSession(): Promise<SessionState | null> {
  const current = await read();
  if (!current) return null;
  const { session, user, clinic } = current;
  const next = renewedUntil(Math.floor(Date.now() / 1000), session, await sharedLimit(session.userId));
  const secret = process.env.SESSION_SECRET;
  if (!next || !secret) return stateOf(current);

  const options = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/", expires: new Date(next.exp * 1000) };
  (await cookies()).set(
    "mg_session",
    createSessionCookieValue({ ...session, role: user.role, permissions: user.permissions, isSuperAdmin: user.isSuperAdmin, exp: next.exp, st: next.startedAt }, secret),
    options,
  );
  if (clinic) (await cookies()).set("mg_clinic", await createMgClinicToken({ userId: session.userId, clinicId: clinic.clinicId, setAt: clinic.setAt, exp: next.exp }), options);
  return stateOf(current, next.exp);
}
