import { randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import type { SessionContext } from "@/server/auth/requireSession";
import { canCreateEvents } from "@/server/events/EventsService";
import { AuditService } from "@/server/audit/AuditService";
import { cleanBlocks, LandingError, parseBlocks, starterBlocks, type LandingBlock } from "@/lib/landing/landingBlocks";

/**
 * F-048 · Landings armadas con el editor de bloques. Las crean y editan quienes crean eventos y promociones
 * (administración y profesionales); cada una solo la edita quien la creó o administración. La página pública
 * /l/<slug> existe solo mientras está publicada y no archivada. Visitas y clics se miden como los de /p y /e.
 */

const isAdmin = (s: SessionContext) => s.role === "ADMIN" || s.isSuperAdmin === true;
const canManage = (s: SessionContext, p: { createdById: string }) => isAdmin(s) || p.createdById === s.userId;

function slugFor(title: string) {
  const base = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return `${base || "pagina"}-${randomBytes(3).toString("hex")}`;
}

const cleanTitle = (t: unknown) => {
  const title = typeof t === "string" ? t.trim() : "";
  if (!title) throw new LandingError("Ponle un nombre a la página.");
  if (title.length > 120) throw new LandingError("El nombre puede tener hasta 120 caracteres.");
  return title;
};

type Row = { id: string; slug: string; title: string; blocks: unknown; published: boolean; publishedAt: Date | null; archived: boolean; createdById: string; createdAt: Date; updatedAt: Date };

function serialize(p: Row, session: SessionContext, stats?: { views: number; clicks: number }) {
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    blocks: parseBlocks(p.blocks),
    published: p.published,
    publishedAt: p.publishedAt?.toISOString() ?? null,
    archived: p.archived,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
    views: stats?.views ?? 0,
    clicks: stats?.clicks ?? 0,
    can: { manage: canManage(session, p) },
  };
}
export type LandingDto = ReturnType<typeof serialize>;

async function statsFor(ids: string[]) {
  if (!ids.length) return new Map<string, { views: number; clicks: number }>();
  const rows = await prisma.clinicPageView.groupBy({ by: ["landingId", "kind"], where: { landingId: { in: ids } }, _count: { _all: true } });
  const map = new Map<string, { views: number; clicks: number }>();
  for (const r of rows) {
    if (!r.landingId) continue;
    const cur = map.get(r.landingId) ?? { views: 0, clicks: 0 };
    if (r.kind === "cta") cur.clicks += r._count._all;
    else cur.views += r._count._all;
    map.set(r.landingId, cur);
  }
  return map;
}

async function loadOwned(session: SessionContext, id: string) {
  const p = await prisma.clinicLandingPage.findFirst({ where: { id, clinicId: session.clinicId } });
  if (!p) throw new LandingError("No encontramos esa página.", 404);
  if (!canManage(session, p)) throw new Error("Acceso denegado: solo quien creó la página o administración la edita.");
  return p;
}

export const LandingPagesService = {
  async list(session: SessionContext) {
    const rows = await prisma.clinicLandingPage.findMany({ where: { clinicId: session.clinicId }, orderBy: [{ archived: "asc" }, { updatedAt: "desc" }], take: 200 });
    const stats = await statsFor(rows.map((r) => r.id));
    return rows.map((r) => serialize(r, session, stats.get(r.id)));
  },

  async get(session: SessionContext, id: string) {
    const p = await prisma.clinicLandingPage.findFirst({ where: { id, clinicId: session.clinicId } });
    if (!p) throw new LandingError("No encontramos esa página.", 404);
    return serialize(p, session, (await statsFor([p.id])).get(p.id));
  },

  async create(session: SessionContext, input: { title: string }) {
    if (!canCreateEvents(session)) throw new Error("Acceso denegado: solo administración y profesionales crean páginas.");
    const title = cleanTitle(input.title);
    for (let attempt = 0; ; attempt++) {
      try {
        const p = await prisma.clinicLandingPage.create({ data: { clinicId: session.clinicId, slug: slugFor(title), title, blocks: starterBlocks(title) as never, createdById: session.userId } });
        await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "campanas", action: "landing_created", entityType: "landing", entityId: p.id, summary: `Creó la página «${title}»` });
        return serialize(p, session);
      } catch (error) {
        if ((error as { code?: string }).code === "P2002" && attempt < 3) continue;
        throw error;
      }
    }
  },

  /** Guarda nombre y bloques (validados). Si está publicada, el cambio se ve al tiro en el enlace. */
  async update(session: SessionContext, id: string, input: { title?: string; blocks?: unknown }) {
    const cur = await loadOwned(session, id);
    const data: { title?: string; blocks?: LandingBlock[] } = {};
    if (input.title !== undefined) data.title = cleanTitle(input.title);
    if (input.blocks !== undefined) data.blocks = cleanBlocks(input.blocks);
    const p = await prisma.clinicLandingPage.update({ where: { id: cur.id }, data: { ...data, blocks: data.blocks as never } });
    return serialize(p, session, (await statsFor([p.id])).get(p.id));
  },

  async setPublished(session: SessionContext, id: string, published: boolean) {
    const cur = await loadOwned(session, id);
    if (published && cur.archived) throw new LandingError("Saca la página del archivo antes de publicarla.");
    if (published && parseBlocks(cur.blocks).length === 0) throw new LandingError("La página no tiene bloques válidos para publicar.");
    const p = await prisma.clinicLandingPage.update({ where: { id: cur.id }, data: { published, ...(published && !cur.publishedAt ? { publishedAt: new Date() } : {}) } });
    await AuditService.record({ clinicId: session.clinicId, actorId: session.userId, module: "campanas", action: published ? "landing_published" : "landing_unpublished", entityType: "landing", entityId: p.id, summary: `${published ? "Publicó" : "Despublicó"} la página «${p.title}»` });
    return serialize(p, session, (await statsFor([p.id])).get(p.id));
  },

  /** Archivar también la despublica: el enlace deja de funcionar. */
  async setArchived(session: SessionContext, id: string, archived: boolean) {
    const cur = await loadOwned(session, id);
    const p = await prisma.clinicLandingPage.update({ where: { id: cur.id }, data: { archived, ...(archived ? { published: false } : {}) } });
    return serialize(p, session, (await statsFor([p.id])).get(p.id));
  },

  /** Página pública: solo publicada, no archivada y de una sede activa. */
  async getPublic(slug: string) {
    if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
    const p = await prisma.clinicLandingPage.findUnique({
      where: { slug },
      select: {
        title: true,
        blocks: true,
        published: true,
        archived: true,
        clinic: { select: { name: true, city: true, phone: true, logo: true, isActive: true, settings: { select: { brandColor: true, bookingEnabled: true, bookingKey: true } } } },
      },
    });
    if (!p || !p.published || p.archived || !p.clinic.isActive) return null;
    const s = p.clinic.settings;
    return {
      title: p.title,
      blocks: parseBlocks(p.blocks),
      clinic: {
        name: p.clinic.name,
        city: p.clinic.city,
        phone: p.clinic.phone,
        whatsapp: null as string | null,
        logoUrl: p.clinic.logo && /^https:\/\//.test(p.clinic.logo) ? p.clinic.logo : null,
        brandColor: s?.brandColor ?? null,
        bookingUrl: s?.bookingEnabled && s.bookingKey ? `/reservar/${s.bookingKey}` : null,
      },
    };
  },

  /** Datos de la clínica para la vista previa del editor (los mismos que ve el público). */
  async previewClinic(clinicId: string) {
    const c = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { name: true, city: true, phone: true, logo: true, settings: { select: { brandColor: true, bookingEnabled: true, bookingKey: true } } } });
    const s = c?.settings;
    return {
      name: c?.name ?? "",
      city: c?.city ?? null,
      phone: c?.phone ?? null,
      whatsapp: null as string | null,
      logoUrl: c?.logo && /^https:\/\//.test(c.logo) ? c.logo : null,
      brandColor: s?.brandColor ?? null,
      bookingUrl: s?.bookingEnabled && s.bookingKey ? `/reservar/${s.bookingKey}` : null,
    };
  },
};
