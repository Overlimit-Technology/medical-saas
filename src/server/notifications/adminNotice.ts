import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { sendEmail } from "@/server/notifications/email";

export type AdminNotice = {
  clinicId: string;
  title: string;
  message: string;
  /** Mismo valor = mismo aviso: no se repite (p. ej. «conexión X cortada el día Y»). */
  dedupeKey: string;
  referenceType?: string;
  referenceId?: string;
  /** Enlace dentro de la app para resolverlo («/configuracion/conexiones»). */
  href?: string;
  /** Además de la alerta interna, un correo a cada administrador. Por defecto sí. */
  email?: boolean;
};

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Aviso del sistema a los administradores activos de una sede: alerta interna (campana) y correo.
 * Idempotente por `dedupeKey`. Nunca lanza: un aviso que falla no debe cortar el proceso que lo originó.
 */
export async function notifyClinicAdmins(notice: AdminNotice): Promise<{ created: boolean; emailed: number }> {
  try {
    const admins = await prisma.user.findMany({
      where: { status: "ACTIVE", role: "ADMIN", clinicMemberships: { some: { clinicId: notice.clinicId, status: "ACTIVE" } } },
      select: { id: true, email: true },
      orderBy: { createdAt: "asc" },
    });
    if (!admins.length) return { created: false, emailed: 0 };
    const id = "sys-" + createHash("sha256").update(`${notice.clinicId}|${notice.dedupeKey}`).digest("hex").slice(0, 40);
    const exists = await prisma.internalAlert.findUnique({ where: { id }, select: { id: true } });
    if (exists) return { created: false, emailed: 0 };
    await prisma.internalAlert.create({
      data: {
        id,
        clinicId: notice.clinicId,
        createdById: admins[0].id,
        title: notice.title.slice(0, 200),
        message: notice.message.slice(0, 2000),
        referenceType: notice.referenceType ?? "SYSTEM",
        referenceId: notice.referenceId ?? null,
        recipients: { create: admins.map((a) => ({ userId: a.id, deliveryStatus: notice.email === false ? "SKIPPED" : "SENT" })) },
      },
    });
    let emailed = 0;
    if (notice.email !== false) {
      const base = (process.env.APP_PUBLIC_URL || process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
      const link = notice.href && base ? `<p><a href="${escapeHtml(base + notice.href)}">Revisar en Zensya</a></p>` : "";
      for (const admin of admins) {
        const r = await sendEmail({ origin: "", to: admin.email, subject: notice.title, html: `<p>${escapeHtml(notice.message)}</p>${link}` }).catch(() => null);
        if (r && (r as { ok?: boolean }).ok !== false) emailed += 1;
      }
    }
    return { created: true, emailed };
  } catch (error) {
    console.error("[admin-notice] no se pudo avisar", error instanceof Error ? error.message : error);
    return { created: false, emailed: 0 };
  }
}
