import { cookies, headers } from "next/headers";
import { CLINIC_CHANGED, TAB_CLINIC_HEADER, clinicMismatch } from "@/lib/auth/tabClinic";
import { allowedWhileReadOnly } from "@/lib/billing/subscription";
import { prisma } from "@/lib/prisma";
import { readMgSession } from "@/server/auth/mgSession";
import { readMgClinic } from "@/server/clinics/mgClinic";

export type SessionContext = {
  userId: string;
  role: string;
  isSuperAdmin: boolean;
  permissions: string[];
  /** Acciones por módulo (ver, crear, editar, eliminar, exportar). null = todas las de los módulos concedidos. */
  actions: unknown;
  clinicId: string;
};

async function readSessionCookie() {
  const sessionCookie = (await cookies()).get("mg_session")?.value;
  const session = await readMgSession(sessionCookie);
  if (!session) {
    throw new Error("No autorizado.");
  }
  return session;
}

/**
 * PS08: una cookie emitida antes de cambiar o restablecer la contraseña trae una versión vieja y deja de valer.
 * Las cookies anteriores a PS08 no traen versión y se toman como 0.
 */
export function sessionVersionMatches(cookieVersion: number | undefined, dbVersion: number | null | undefined) {
  return (cookieVersion ?? 0) === (dbVersion ?? 0);
}

/** Lee la cookie de sesión y comprueba su versión en la base; null si no sirve (sin lanzar). */
export async function readValidSession(cookieValue: string | undefined) {
  const session = await readMgSession(cookieValue);
  if (!session) return null;
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { sessionVersion: true } });
  return user && sessionVersionMatches(session.sv, user.sessionVersion) ? session : null;
}

export const TWO_FACTOR_SETUP_MESSAGE = "Debes activar el segundo factor (2FA) para continuar.";

/**
 * Sesión válida de cualquier persona del equipo (incluido el super-admin).
 * PS06: si la política exige 2FA y aún no lo activa, solo pasan las rutas que lo permiten
 * (configurar el 2FA, cambiar la contraseña y la presencia).
 */
export async function requireAuthSession(options: { allowPendingTwoFactor?: boolean } = {}) {
  const session = await readSessionCookie();
  if (session.mfaSetup && !options.allowPendingTwoFactor) {
    throw new Error(TWO_FACTOR_SETUP_MESSAGE);
  }
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: { sessionVersion: true } });
  if (!user || !sessionVersionMatches(session.sv, user.sessionVersion)) {
    throw new Error("No autorizado.");
  }
  return session;
}

/**
 * Sesión 8: el rol y los permisos se leen de la base en cada pedido (no de la cookie), para que un
 * cambio de perfil o de permisos rija al tiro y una cuenta suspendida deje de operar.
 */
async function freshUser(userId: string, sessionVersion: number | undefined) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, permissions: true, actions: true, isSuperAdmin: true, status: true, sessionVersion: true },
  });
  if (!user || user.status !== "ACTIVE" || !sessionVersionMatches(sessionVersion, user.sessionVersion)) {
    throw new Error("No autorizado.");
  }
  return user;
}

export class SubscriptionLockedError extends Error {
  status = 423;
  code = "SUBSCRIPTION_READ_ONLY";
  constructor() {
    super("Tu cuenta está en solo lectura porque la suscripción tiene un pago atrasado. Puedes ver todo, pero no crear ni modificar. Un administrador puede pagar en Configuración › Plan; al pagar se reactiva sola.");
    this.name = "SubscriptionLockedError";
  }
}

/** La pantalla que guarda es de otra sede: en otra pestaña se cambió la activa. */
export class ClinicChangedError extends Error {
  status = 409;
  code = CLINIC_CHANGED;
  constructor() {
    super("No se guardó: en otra pestaña cambiaste de sede y esta pantalla es de la anterior. Elige en cuál seguir y guarda de nuevo.");
    this.name = "ClinicChangedError";
  }
}

async function assertSameClinic(clinicId: string) {
  const said = await headers().then((h) => h.get(TAB_CLINIC_HEADER), () => null);
  if (clinicMismatch(said, clinicId)) throw new ClinicChangedError();
}

async function assertWritableRequest() {
  let method: string | null = null;
  let path = "";
  try {
    const h = await headers();
    method = h.get("x-zs-method");
    path = h.get("x-zs-path") ?? "";
  } catch {
    return; // Fuera de un pedido (página del servidor): solo lee.
  }
  if (method && !allowedWhileReadOnly(method, path)) throw new SubscriptionLockedError();
}

/**
 * 3.5 · Para server actions (no pasan por la parte de src/proxy.ts que marca los pedidos a la API): si la sede está en solo lectura por un pago
 * atrasado, no se permite escribir.
 */
export async function assertClinicWritable(clinicId: string) {
  const c = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { billingReadOnlyAt: true } });
  if (c?.billingReadOnlyAt) throw new SubscriptionLockedError();
}

export async function requireClinicSession(): Promise<SessionContext> {
  // La versión de sesión se revisa en freshUser (una sola consulta a la persona por pedido).
  const session = await readSessionCookie();
  if (session.mustChangePassword) {
    throw new Error("Debes cambiar tu contraseña.");
  }
  if (session.mfaSetup) {
    throw new Error(TWO_FACTOR_SETUP_MESSAGE);
  }

  const clinicCookie = (await cookies()).get("mg_clinic")?.value;
  const clinic = await readMgClinic(clinicCookie);
  if (clinic && clinic.userId === session.userId) {
    // Una sede suspendida o cancelada por el super admin deja de operar aunque la cookie siga vigente.
    // El super admin no se bloquea: necesita poder reactivarla.
    // Sede y usuario se consultan en paralelo: esto corre en cada llamada a la API.
    const [current, fresh] = await Promise.all([
      session.isSuperAdmin !== true
        ? prisma.clinic.findUnique({ where: { id: clinic.clinicId }, select: { isActive: true, billingReadOnlyAt: true } })
        : Promise.resolve({ isActive: true, billingReadOnlyAt: null }),
      freshUser(session.userId, session.sv),
    ]);
    if (!current || !current.isActive) {
      throw new Error("La sede está suspendida. Contacta a soporte.");
    }
    // 3.5: suscripción impaga por 7 días = solo lectura. Se puede ver todo (fichas incluidas, por razones
    // clínicas) y pagar, pero no crear ni cambiar. El método lo pone src/proxy.ts en cada pedido a la API.
    if (current.billingReadOnlyAt) await assertWritableRequest();
    await assertSameClinic(clinic.clinicId);
    return {
      userId: session.userId,
      role: fresh.role,
      isSuperAdmin: fresh.isSuperAdmin === true,
      permissions: fresh.permissions ?? [],
      actions: fresh.actions ?? null,
      clinicId: clinic.clinicId,
    };
  }

  if (session.isSuperAdmin === true) {
    const fallbackMembership = await prisma.clinicMembership.findFirst({
      where: {
        userId: session.userId,
        status: "ACTIVE",
        clinic: { isActive: true },
      },
      orderBy: [{ clinic: { name: "asc" } }, { createdAt: "asc" }],
      select: { clinicId: true },
    });

    if (fallbackMembership?.clinicId) {
      await assertSameClinic(fallbackMembership.clinicId);
      const fresh = await freshUser(session.userId, session.sv);
      return {
        userId: session.userId,
        role: fresh.role,
        isSuperAdmin: fresh.isSuperAdmin === true,
        permissions: fresh.permissions ?? [],
        actions: fresh.actions ?? null,
        clinicId: fallbackMembership.clinicId,
      };
    }
  }

  throw new Error("Clínica no seleccionada.");
}

export { requireRole } from "./requireRole";
