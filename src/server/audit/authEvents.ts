/**
 * Eventos de acceso para el Historial: inicio de sesión, intento fallido, equipo o IP nuevos y cambio de
 * contraseña. El inicio de sesión no tiene sede todavía, así que el evento queda en cada sede activa de la persona.
 */
import { prisma } from "@/lib/prisma";
import { deviceLabel } from "@/lib/audit/catalog";
import { AuditService, requestMeta } from "@/server/audit/AuditService";

async function clinicsOf(userId: string) {
  const rows = await prisma.clinicMembership.findMany({ where: { userId, status: "ACTIVE" }, select: { clinicId: true } });
  return rows.map((r) => r.clinicId);
}

async function inEachClinic(userId: string, fn: (clinicId: string) => Promise<void>) {
  const clinics = await clinicsOf(userId);
  await Promise.all(clinics.map(fn));
}

export async function recordLogin(userId: string, req: Request) {
  try {
    const meta = requestMeta(req);
    const device = deviceLabel(meta.userAgent);
    // Equipo o IP nuevos: ya entró antes, pero nunca desde esta IP con este navegador.
    const [before, known] = await Promise.all([
      prisma.auditLog.count({ where: { actorId: userId, action: "login" } }),
      meta.ip ? prisma.auditLog.count({ where: { actorId: userId, action: "login", ip: meta.ip, userAgent: meta.userAgent } }) : Promise.resolve(1),
    ]);
    await inEachClinic(userId, async (clinicId) => {
      await AuditService.record({ clinicId, actorId: userId, module: "auth", action: "login", summary: `Inició sesión${device ? ` desde ${device}` : ""}`, ...meta });
      if (before > 0 && known === 0) {
        await AuditService.record({ clinicId, actorId: userId, module: "auth", action: "new_device", security: true, summary: `Ingresó desde un equipo o IP que no había usado${meta.ip ? ` (${meta.ip})` : ""}`, ...meta });
      }
    });
  } catch (error) {
    console.error("[audit] inicio de sesión", error);
  }
}

/** Solo se registra si el correo es de una persona del sistema (no se guardan correos desconocidos). */
export async function recordLoginFailed(email: string, req: Request) {
  try {
    const user = await prisma.user.findFirst({ where: { email: { equals: email.trim(), mode: "insensitive" } }, select: { id: true } });
    if (!user) return;
    const meta = requestMeta(req);
    await inEachClinic(user.id, (clinicId) =>
      AuditService.record({ clinicId, actorId: user.id, module: "auth", action: "login_failed", security: true, summary: "Intento de inicio de sesión con contraseña incorrecta", ...meta })
    );
  } catch (error) {
    console.error("[audit] inicio fallido", error);
  }
}

export async function recordPasswordChanged(userId: string, req: Request) {
  const meta = requestMeta(req);
  await inEachClinic(userId, (clinicId) =>
    AuditService.record({ clinicId, actorId: userId, module: "auth", action: "password_changed", security: true, summary: "Cambió su contraseña", ...meta })
  ).catch((error) => console.error("[audit] cambio de contraseña", error));
}
