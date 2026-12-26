import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import type { AuditModule } from "@/lib/audit/catalog";

/** Un evento del Historial de actividades. Solo se agrega: no hay forma de editarlo ni borrarlo desde la app. */
export type AuditInput = {
  clinicId: string | null;
  actorId: string | null;
  /** Si no viene, se busca el nombre de la persona. */
  actorName?: string | null;
  module: AuditModule;
  action: string;
  summary: string;
  entityType?: string | null;
  entityId?: string | null;
  detail?: string | null;
  security?: boolean;
  /** IP y navegador; si no vienen, se leen del pedido en curso. */
  ip?: string | null;
  userAgent?: string | null;
};

/** IP y navegador del pedido en curso (vacíos fuera de un pedido, por ejemplo en un cron). */
export async function requestMeta(req?: Request): Promise<{ ip: string | null; userAgent: string | null }> {
  try {
    const h = req ? req.headers : await headers();
    const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
    return { ip: forwarded || h.get("x-real-ip") || null, userAgent: h.get("user-agent")?.slice(0, 400) || null };
  } catch {
    return { ip: null, userAgent: null };
  }
}

async function nameOf(userId: string | null) {
  if (!userId) return null;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true, profile: { select: { firstName: true, lastName: true } } } });
  if (!user) return null;
  const full = `${user.profile?.firstName ?? ""} ${user.profile?.lastName ?? ""}`.trim();
  return full || user.email;
}

export class AuditService {
  /** Forma antigua (sin sede ni módulo). Se mantiene para los llamados que aún la usan. */
  static async log(event: string, author: string, detail?: string) {
    await prisma.auditLog.create({
      data: {
        event,
        author,
        detail,
      },
    });
  }

  /** Registra un evento del historial. Nunca corta la acción que lo origina: si falla, queda en el log del servidor. */
  static async record(input: AuditInput, req?: Request) {
    try {
      const meta = input.ip !== undefined || input.userAgent !== undefined ? { ip: input.ip ?? null, userAgent: input.userAgent ?? null } : await requestMeta(req);
      const actorName = input.actorName ?? (await nameOf(input.actorId));
      await prisma.auditLog.create({
        data: {
          event: `${input.module}.${input.action}`,
          author: actorName ?? input.actorId ?? "Sistema",
          detail: input.detail ?? null,
          clinicId: input.clinicId,
          actorId: input.actorId,
          actorName,
          module: input.module,
          action: input.action,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          summary: input.summary.slice(0, 500),
          ip: meta.ip,
          userAgent: meta.userAgent,
          security: Boolean(input.security),
        },
      });
    } catch (error) {
      console.error("[audit] no se pudo registrar el evento", input.module, input.action, error);
    }
  }
}
