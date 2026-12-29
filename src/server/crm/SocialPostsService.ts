import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import { networkNames, postTitle, readNetworks, socialPostInput, type SocialPostDto } from "@/lib/crm/social";
import { canRunCampaigns } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { AuditService } from "@/server/audit/AuditService";
import type { SessionContext } from "@/server/auth/requireSession";
import { EventError } from "@/server/events/EventsService";
import { requireFeature } from "@/server/plans/EntitlementsService";
import { syncTaskRules } from "@/server/tareas/rules";

/** F-047 · Publicaciones de las redes de la clínica: se planifican aquí y las publica una persona. */

const DAY = 86_400_000;
/** Las publicadas se muestran por tres meses. */
const HISTORY_DAYS = 90;

type Row = Awaited<ReturnType<typeof prisma.socialPost.findFirstOrThrow>>;
const dto = (p: Row, names?: Map<string, string>): SocialPostDto => ({
  id: p.id,
  text: p.text,
  networks: readNetworks(p.networks),
  imageUrl: p.imageUrl,
  scheduledAt: p.scheduledAt?.toISOString() ?? null,
  publishedAt: p.publishedAt?.toISOString() ?? null,
  createdBy: names?.get(p.createdById) ?? null,
});

function data(raw: unknown) {
  const { when, imageUrl, ...rest } = socialPostInput.parse(raw);
  return { ...rest, imageUrl: imageUrl || null, scheduledAt: when ? chileLocalToDate(when.slice(0, 10), when.slice(11)) : null };
}

async function own(session: SessionContext, id: string) {
  const p = await prisma.socialPost.findFirst({ where: { id, clinicId: session.clinicId } });
  if (!p) throw new EventError("Esa publicación ya no existe.", "NOT_FOUND");
  return p;
}

async function mayEdit(session: SessionContext) {
  if (!canRunCampaigns(session)) throw new Error("Acceso denegado: tu cargo no permite preparar publicaciones.");
  await requireFeature(session.clinicId, "social_networks");
}

/** El recordatorio aparece o se cierra al tiro en Tareas. */
const refresh = (clinicId: string) => syncTaskRules(clinicId, { force: true, only: ["PUBLICAR_REDES"] }).catch(() => undefined);
const audit = (session: SessionContext, action: string, p: Row, verb: string, req?: Request) =>
  AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "campanas", action, entityType: "social_post", entityId: p.id, summary: `${verb} para ${networkNames(p.networks)}: «${postTitle(p.text)}»` }, req);

export class SocialPostsService {
  static async list(session: SessionContext, now = new Date()): Promise<SocialPostDto[]> {
    const rows = await prisma.socialPost.findMany({
      where: { clinicId: session.clinicId, OR: [{ publishedAt: null }, { publishedAt: { gte: new Date(now.getTime() - HISTORY_DAYS * DAY) } }] },
      orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
      take: 1000,
    });
    const users = await prisma.user.findMany({ where: { id: { in: Array.from(new Set(rows.map((r) => r.createdById))) } }, select: { id: true, profile: { select: { firstName: true, lastName: true } } } });
    const names = new Map(users.map((u) => [u.id, `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim()]));
    return rows.map((r) => dto(r, names));
  }

  static async create(session: SessionContext, raw: unknown, req?: Request) {
    await mayEdit(session);
    const p = await prisma.socialPost.create({ data: { ...data(raw), clinicId: session.clinicId, createdById: session.userId } });
    await audit(session, "social_post_created", p, "Preparó una publicación", req);
    await refresh(session.clinicId);
    return dto(p);
  }

  static async update(session: SessionContext, id: string, raw: unknown, req?: Request) {
    await mayEdit(session);
    if ((await own(session, id)).publishedAt) throw new EventError("Ya está publicada. Para usarla otra vez, repítela.", "CLOSED");
    const p = await prisma.socialPost.update({ where: { id }, data: data(raw) });
    await audit(session, "social_post_changed", p, "Editó una publicación", req);
    await refresh(session.clinicId);
    return dto(p);
  }

  /** «Ya la publiqué», o deshacerlo. */
  static async setPublished(session: SessionContext, id: string, published: boolean, req?: Request, now = new Date()) {
    await mayEdit(session);
    if (Boolean((await own(session, id)).publishedAt) === published) return dto(await own(session, id));
    const p = await prisma.socialPost.update({ where: { id }, data: published ? { publishedAt: now, publishedById: session.userId } : { publishedAt: null, publishedById: null } });
    await audit(session, published ? "social_post_published" : "social_post_unpublished", p, published ? "Marcó como publicada" : "Volvió a dejar pendiente una publicación", req);
    await refresh(session.clinicId);
    return dto(p);
  }

  static async remove(session: SessionContext, id: string, req?: Request) {
    await mayEdit(session);
    const p = await own(session, id);
    await prisma.socialPost.delete({ where: { id } });
    await audit(session, "social_post_deleted", p, "Borró una publicación", req);
    await refresh(session.clinicId);
  }

  /** Lo que toca publicar hoy o quedó pendiente en las últimas dos semanas (para Tareas). */
  static async due(clinicId: string, now: Date) {
    const today = chileLocalToDate(chileDateString(now), "00:00");
    const rows = await prisma.socialPost.findMany({
      where: { clinicId, publishedAt: null, scheduledAt: { gte: new Date(today.getTime() - 14 * DAY), lt: new Date(today.getTime() + DAY) } },
      orderBy: { scheduledAt: "asc" },
      take: 50,
    });
    if (!rows.length) return [];
    // Si quien la preparó ya no trabaja en la sede, la ve administración.
    const active = await prisma.clinicMembership.findMany({ where: { clinicId, status: "ACTIVE", userId: { in: rows.map((r) => r.createdById) } }, select: { userId: true } });
    return rows.map((r) => ({ id: r.id, title: `Publicar en ${networkNames(r.networks)} · ${postTitle(r.text)}`, at: r.scheduledAt!, owner: active.some((m) => m.userId === r.createdById) ? r.createdById : null }));
  }
}
