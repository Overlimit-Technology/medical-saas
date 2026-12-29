import { prisma } from "@/lib/prisma";
import { readVideoLink } from "@/lib/agenda/videoCall";
import { AuditService } from "@/server/audit/AuditService";
import { requireFeature } from "@/server/plans/EntitlementsService";

export const BAD_LINK = "Ese enlace no sirve. Copia la dirección completa de tu videollamada; tiene que empezar con https://.";
const NO_ROOM = "Este profesional todavía no tiene un enlace de videollamada. Escribe uno para esta cita o guárdalo en su ficha de Equipo.";

type Db = Pick<typeof prisma, "clinicMembership">;

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** PA08 · Enlace fijo de cada profesional y enlace de cada cita por videollamada. */
export const VideoCallService = {
  async roomOf(clinicId: string, userId: string, db: Db = prisma): Promise<string | null> {
    return (await db.clinicMembership.findUnique({ where: { userId_clinicId: { userId, clinicId } }, select: { videoLink: true } }))?.videoLink ?? null;
  },

  /** Guarda el enlace fijo. Las citas que vienen con el enlace anterior pasan al nuevo; las que tienen uno propio no se tocan. */
  async setRoom(clinicId: string, userId: string, text: string | null, actorId: string, now = new Date()) {
    const link = text?.trim() ? readVideoLink(text) : null;
    if (text?.trim() && !link) throw new Error(BAD_LINK);
    if (link) await requireFeature(clinicId, "telemedicine");
    const before = await this.roomOf(clinicId, userId);
    if (before === link) return { link, moved: 0 };
    const moved = await prisma.$transaction(async (tx) => {
      const done = await tx.clinicMembership.updateMany({ where: { clinicId, userId, status: "ACTIVE" }, data: { videoLink: link } });
      if (!done.count) throw new Error("No encontramos a esa persona en el equipo.");
      if (!before || !link) return 0;
      return (await tx.appointment.updateMany({ where: { clinicId, doctorId: userId, videoLink: before, status: { in: ["SCHEDULED", "CONFIRMED"] }, endAt: { gt: now } }, data: { videoLink: link } })).count;
    });
    await AuditService.record({
      clinicId,
      actorId,
      module: "usuarios",
      action: "video_link_updated",
      entityType: "user",
      entityId: userId,
      summary: link ? "Cambió un enlace de videollamada" : "Quitó un enlace de videollamada",
      detail: moved ? `citas actualizadas: ${moved}` : undefined,
    });
    return { link, moved };
  },

  /**
   * Qué enlace queda en la cita. `undefined` = no cambia.
   * Al pasar la cita a otra persona, el enlace fijo de la anterior se cambia por el de quien la toma.
   */
  async linkFor(input: { clinicId: string; doctorId: string; video?: boolean; videoLink?: string | null; current?: { doctorId: string; videoLink: string | null } }, db: Db = prisma): Promise<string | null | undefined> {
    const { clinicId, doctorId, current } = input;
    if (input.video === false) return null;
    if (input.video === true) {
      if (!current?.videoLink) await requireFeature(clinicId, "telemedicine");
      if (input.videoLink?.trim()) {
        const link = readVideoLink(input.videoLink);
        if (!link) throw new Error(BAD_LINK);
        return link;
      }
      const room = await this.roomOf(clinicId, doctorId, db);
      if (!room) throw new Error(NO_ROOM);
      return room;
    }
    if (current?.videoLink && doctorId !== current.doctorId && current.videoLink === (await this.roomOf(clinicId, current.doctorId, db))) {
      const room = await this.roomOf(clinicId, doctorId, db);
      if (!room) throw new Error(NO_ROOM);
      return room;
    }
    return undefined;
  },

  /** Botón de los correos. El enlace va también escrito, por si el botón no abre. */
  emailHtml(items: { link: string; label?: string }[]) {
    return items
      .map(({ link, label }) => {
        const u = escapeHtml(link);
        return `<div style="margin:24px 0 8px;text-align:center"><p style="margin:0 0 10px;font-size:15px"><strong>Tu cita${label ? ` de las ${escapeHtml(label)}` : ""} es por videollamada.</strong> Conéctate 5 minutos antes desde un lugar tranquilo.</p><a href="${u}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Entrar a la videollamada</a></div><p style="font-size:12px;color:#64748b;text-align:center">Si el botón no funciona, copia este enlace: ${u}</p>`;
      })
      .join("");
  },
};
