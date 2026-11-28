import { randomBytes } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chileDateString, chileLocalToDate } from "@/lib/chileTime";
import type { SessionContext } from "@/server/auth/requireSession";
import { EventError, canCreateEvents } from "@/server/events/EventsService";
import { campaignIdFor } from "@/server/campaigns/campaignRef";

/**
 * Promociones de la clínica: página pública /p/<slug> con imagen, lo que se destaca, vigencia y un
 * botón (por defecto a la reserva online). Se comparten y se envían igual que los eventos.
 */

export type PromotionInput = {
  title: string;
  description?: string;
  coverUrl?: string | null;
  highlight?: string | null;
  validUntil?: string | null; // AAAA-MM-DD, inclusive
  ctaUrl?: string | null;
  campaignId?: string | null;
};

const isAdmin = (s: SessionContext) => s.role === "ADMIN" || s.isSuperAdmin === true;
const canManage = (s: SessionContext, p: { createdById: string }) => isAdmin(s) || p.createdById === s.userId;

const INCLUDE = {
  createdBy: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } },
  campaign: { select: { id: true, name: true } },
} satisfies Prisma.ClinicPromotionInclude;
type Row = Prisma.ClinicPromotionGetPayload<{ include: typeof INCLUDE }>;

function slugFor(title: string) {
  const base = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return `${base || "promo"}-${randomBytes(3).toString("hex")}`;
}

function serialize(p: Row, session: SessionContext, now: Date) {
  const name = `${p.createdBy.profile?.firstName ?? ""} ${p.createdBy.profile?.lastName ?? ""}`.trim() || p.createdBy.email;
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    description: p.description,
    coverUrl: p.coverUrl,
    highlight: p.highlight,
    validUntil: p.validUntil ? p.validUntil.toISOString() : null,
    validUntilDate: p.validUntil ? chileDateString(p.validUntil) : null,
    ctaUrl: p.ctaUrl,
    campaignId: p.campaignId,
    campaignName: p.campaign?.name ?? null,
    archived: p.archived,
    expired: Boolean(p.validUntil && p.validUntil < now),
    createdByName: name,
    createdAt: p.createdAt.toISOString(),
    can: { manage: canManage(session, p) },
  };
}

export type PromotionDto = ReturnType<typeof serialize>;

async function clean(clinicId: string, input: PromotionInput) {
  let campaignId: string | null;
  try {
    campaignId = await campaignIdFor(clinicId, input.campaignId);
  } catch (error) {
    throw new EventError(error instanceof Error ? error.message : "La campaña no es válida.");
  }
  const coverUrl = input.coverUrl?.trim() || null;
  if (coverUrl && !coverUrl.startsWith("https://res.cloudinary.com/")) throw new EventError("La imagen no es válida.");
  const ctaUrl = input.ctaUrl?.trim() || null;
  if (ctaUrl && !/^https?:\/\/\S+$/i.test(ctaUrl)) throw new EventError("El enlace del botón tiene que empezar con https://.");
  let validUntil: Date | null = null;
  if (input.validUntil) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.validUntil)) throw new EventError("Revisa la fecha de vigencia.");
    validUntil = chileLocalToDate(input.validUntil, "23:59");
  }
  return {
    title: input.title.trim(),
    description: (input.description ?? "").trim(),
    coverUrl,
    highlight: input.highlight?.trim() || null,
    validUntil,
    ctaUrl,
    campaignId,
  };
}

export class PromotionsService {
  static async list(session: SessionContext, now = new Date()) {
    const rows = await prisma.clinicPromotion.findMany({
      where: { clinicId: session.clinicId },
      include: INCLUDE,
      orderBy: { createdAt: "desc" },
    });
    return rows.map((p) => serialize(p, session, now));
  }

  static async create(session: SessionContext, input: PromotionInput, now = new Date()) {
    if (!canCreateEvents(session)) throw new Error("Acceso denegado: solo administración y profesionales crean promociones.");
    const data = await clean(session.clinicId, input);
    if (data.validUntil && data.validUntil < now) throw new EventError("La vigencia ya pasó.");
    for (let attempt = 0; ; attempt++) {
      try {
        const row = await prisma.clinicPromotion.create({
          data: { ...data, clinicId: session.clinicId, slug: slugFor(data.title), createdById: session.userId },
          include: INCLUDE,
        });
        return serialize(row, session, now);
      } catch (error) {
        if ((error as { code?: string }).code === "P2002" && attempt < 3) continue;
        throw error;
      }
    }
  }

  static async update(session: SessionContext, id: string, input: PromotionInput, now = new Date()) {
    const current = await prisma.clinicPromotion.findFirst({ where: { id, clinicId: session.clinicId }, select: { createdById: true } });
    if (!current) throw new EventError("No encontramos la promoción.", "NOT_FOUND");
    if (!canManage(session, current)) throw new Error("Acceso denegado: solo quien creó la promoción la edita.");
    const row = await prisma.clinicPromotion.update({ where: { id }, data: await clean(session.clinicId, input), include: INCLUDE });
    return serialize(row, session, now);
  }

  static async setArchived(session: SessionContext, id: string, archived: boolean, now = new Date()) {
    const current = await prisma.clinicPromotion.findFirst({ where: { id, clinicId: session.clinicId }, select: { createdById: true } });
    if (!current) throw new EventError("No encontramos la promoción.", "NOT_FOUND");
    if (!canManage(session, current)) throw new Error("Acceso denegado: solo quien creó la promoción la archiva.");
    const row = await prisma.clinicPromotion.update({ where: { id }, data: { archived }, include: INCLUDE });
    return serialize(row, session, now);
  }

  /** Datos de la página pública /p/<slug>. */
  static async getPublic(slug: string, now = new Date()) {
    const p = await prisma.clinicPromotion.findUnique({
      where: { slug },
      include: {
        clinic: {
          select: {
            name: true,
            city: true,
            phone: true,
            logo: true,
            isActive: true,
            settings: { select: { brandColor: true, bookingEnabled: true, bookingKey: true } },
          },
        },
      },
    });
    if (!p || !p.clinic.isActive) throw new EventError("No encontramos esta promoción.", "NOT_FOUND");
    const booking = p.clinic.settings?.bookingEnabled && p.clinic.settings.bookingKey ? `/reservar/${p.clinic.settings.bookingKey}` : null;
    return {
      promotion: {
        title: p.title,
        description: p.description,
        coverUrl: p.coverUrl,
        highlight: p.highlight,
        validUntil: p.validUntil ? p.validUntil.toISOString() : null,
        over: p.archived || Boolean(p.validUntil && p.validUntil < now),
        ctaUrl: p.ctaUrl ?? booking,
        ctaIsBooking: !p.ctaUrl && Boolean(booking),
      },
      clinic: {
        name: p.clinic.name,
        city: p.clinic.city,
        phone: p.clinic.phone,
        logoUrl: p.clinic.logo && /^https:\/\//.test(p.clinic.logo) ? p.clinic.logo : null,
        brandColor: p.clinic.settings?.brandColor ?? null,
      },
    };
  }
}
