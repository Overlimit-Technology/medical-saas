import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chileDateString } from "@/lib/chileTime";
import { decryptSecret, encryptSecret } from "@/lib/secretBox";
import { isAccountName, isLocationName, isPlaceId, summarizeBusinessProfile, summarizePlace, type ReputationSummary, type ReviewItem } from "@/lib/reputation/googleReviews";
import { AuditService } from "@/server/audit/AuditService";
import { notifyClinicAdmins } from "@/server/notifications/adminNotice";
import {
  exchangeCode,
  GoogleApiError,
  googleOAuthApp,
  listLocations,
  placeDetails,
  placesApiKey,
  readReviews,
  refreshAccess,
  revokeToken,
  searchPlaces as searchPlacesApi,
  userEmail,
  type GoogleLocation,
} from "@/server/crm/google/googleApi";

/**
 * XC07 · Reputación en Google por clínica.
 *
 * - «Conectar Google» (solo ADMIN): OAuth con business.manage; el refresh token queda cifrado en
 *   `GoogleReputation` (CREDENTIALS_ENCRYPTION_KEY) y nunca vuelve al navegador. Si la cuenta administra varias
 *   fichas, se elige la ubicación.
 * - Compatibilidad: mientras exista `GOOGLE_BUSINESS_LOCATIONS` (credenciales por clínica escritas a mano), se usa
 *   para las clínicas que aún no conectan.
 * - Respaldo con Places API (`GOOGLE_PLACES_API_KEY`) mientras Google aprueba el acceso: nota y total públicos,
 *   marcados como «dato público».
 * - Sincronización diaria por cron y botón «Sincronizar ahora».
 */
export class ReputationError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "ReputationError";
  }
}

const legacySchema = z.record(z.string(), z.object({ accountId: z.string().regex(/^\d+$/), locationId: z.string().regex(/^\d+$/), refreshToken: z.string().min(1) }));

/** Credenciales escritas a mano en GOOGLE_BUSINESS_LOCATIONS (compatibilidad). */
export function legacyLocation(clinicId: string) {
  try {
    const all = legacySchema.parse(JSON.parse(process.env.GOOGLE_BUSINESS_LOCATIONS ?? "{}"));
    const l = Object.prototype.hasOwnProperty.call(all, clinicId) ? all[clinicId] : undefined;
    return l ? { accountName: `accounts/${l.accountId}`, locationName: `locations/${l.locationId}`, refreshToken: l.refreshToken } : null;
  } catch {
    return null;
  }
}
function legacyClinicIds(): string[] {
  try {
    return Object.keys(legacySchema.parse(JSON.parse(process.env.GOOGLE_BUSINESS_LOCATIONS ?? "{}")));
  } catch {
    return [];
  }
}

const currentMonth = () => chileDateString(new Date()).slice(0, 7);
const monthStart = (month: string) => new Date(`${month}-01T00:00:00-03:00`);

async function accessFor(refreshToken: string) {
  const app = googleOAuthApp();
  if (!app) throw new ReputationError("Falta configurar el cliente de Google de Zensya (GOOGLE_BUSINESS_CLIENT_ID y GOOGLE_BUSINESS_CLIENT_SECRET).", 503);
  return refreshAccess({ ...app, refreshToken });
}

async function saveSummary(clinicId: string, s: ReputationSummary) {
  await prisma.googleReputation.upsert({
    where: { clinicId },
    create: { clinicId, source: s.source, rating: s.rating, totalReviews: s.total, newThisMonth: s.newThisMonth, month: s.month, latestReviews: s.latest as unknown as Prisma.InputJsonValue, syncedAt: new Date(), lastError: null },
    update: { source: s.source, rating: s.rating, totalReviews: s.total, newThisMonth: s.newThisMonth, month: s.month, latestReviews: s.latest as unknown as Prisma.InputJsonValue, syncedAt: new Date(), lastError: null },
  });
}

export const GoogleReputationService = {
  // ── Conectar ───────────────────────────────────────────────────────────────────────────────────────────────────
  /** Canjea el código de Google, guarda el token cifrado y, si hay una sola ficha, la deja elegida y sincroniza. */
  async finishOAuth(input: { clinicId: string; userId: string; code: string; redirectUri: string }) {
    const app = googleOAuthApp();
    if (!app) throw new ReputationError("Falta configurar el cliente de Google de Zensya.", 503);
    const tokens = await exchangeCode({ ...app, code: input.code, redirectUri: input.redirectUri });
    const [email, locations] = await Promise.all([userEmail(tokens.accessToken), listLocations(tokens.accessToken)]);
    const only = locations.length === 1 ? locations[0] : null;
    const data = {
      refreshTokenEnc: encryptSecret(tokens.refreshToken),
      googleEmail: email,
      connectedById: input.userId,
      connectedAt: new Date(),
      status: only ? "CONNECTED" : "PENDING_LOCATION",
      accountName: only?.accountName ?? null,
      locationName: only?.locationName ?? null,
      locationTitle: only?.title ?? null,
      lastError: locations.length ? null : "Esta cuenta de Google no administra ninguna ficha de negocio.",
    };
    await prisma.googleReputation.upsert({ where: { clinicId: input.clinicId }, create: { clinicId: input.clinicId, ...data }, update: data });
    await AuditService.record({
      clinicId: input.clinicId,
      actorId: input.userId,
      module: "configuracion",
      action: "google_connect",
      entityType: "google_reputation",
      summary: `Conectó Google${email ? ` (${email})` : ""}${only ? ` con la ficha «${only.title}»` : ""}`,
    });
    if (only) await this.sync(input.clinicId).catch(() => undefined);
    return { status: data.status, locations: locations.length };
  },

  async locations(clinicId: string): Promise<GoogleLocation[]> {
    const row = await prisma.googleReputation.findUnique({ where: { clinicId }, select: { refreshTokenEnc: true } });
    const token = decryptSecret(row?.refreshTokenEnc);
    if (!token) throw new ReputationError("Primero conecta Google.", 409);
    return listLocations(await accessFor(token));
  },

  async selectLocation(clinicId: string, userId: string, input: { accountName: string; locationName: string }) {
    if (!isAccountName(input.accountName) || !isLocationName(input.locationName)) throw new ReputationError("Ubicación inválida.");
    const options = await this.locations(clinicId);
    const chosen = options.find((l) => l.accountName === input.accountName && l.locationName === input.locationName);
    if (!chosen) throw new ReputationError("Esa ficha no está en la cuenta de Google conectada.", 404);
    await prisma.googleReputation.update({ where: { clinicId }, data: { status: "CONNECTED", accountName: chosen.accountName, locationName: chosen.locationName, locationTitle: chosen.title, lastError: null } });
    await AuditService.record({ clinicId, actorId: userId, module: "configuracion", action: "google_location", entityType: "google_reputation", summary: `Eligió la ficha de Google «${chosen.title}»` });
    return this.sync(clinicId);
  },

  /** Desconecta: revoca el permiso en Google (si responde), borra el token y deja el respaldo público si lo había. */
  async disconnect(clinicId: string, userId: string) {
    const row = await prisma.googleReputation.findUnique({ where: { clinicId }, select: { refreshTokenEnc: true, placeId: true } });
    const token = decryptSecret(row?.refreshTokenEnc);
    if (token) await revokeToken(token);
    await prisma.googleReputation.upsert({
      where: { clinicId },
      create: { clinicId, status: "DISCONNECTED" },
      update: { status: "DISCONNECTED", refreshTokenEnc: null, googleEmail: null, accountName: null, locationName: null, locationTitle: null, connectedById: null, connectedAt: null, lastError: null, ...(row?.placeId ? {} : { source: null, rating: null, totalReviews: null, newThisMonth: null, latestReviews: Prisma.DbNull, syncedAt: null }) },
    });
    await AuditService.record({ clinicId, actorId: userId, module: "configuracion", action: "google_disconnect", entityType: "google_reputation", summary: "Desconectó Google de Reputación" });
  },

  // ── Respaldo público (Places API) ──────────────────────────────────────────────────────────────────────────────
  placesAvailable: () => Boolean(placesApiKey()),

  async searchPlaces(query: string) {
    const key = placesApiKey();
    if (!key) throw new ReputationError("El respaldo con datos públicos no está activo (falta GOOGLE_PLACES_API_KEY).", 503);
    const q = query.replace(/\s+/g, " ").trim().slice(0, 120);
    if (q.length < 3) return [];
    return searchPlacesApi(key, q);
  },

  async selectPlace(clinicId: string, userId: string, input: { placeId: string; name: string }) {
    if (!isPlaceId(input.placeId)) throw new ReputationError("Lugar inválido.");
    const name = input.name.replace(/\s+/g, " ").trim().slice(0, 200) || "Sin nombre";
    await prisma.googleReputation.upsert({ where: { clinicId }, create: { clinicId, placeId: input.placeId, placeName: name }, update: { placeId: input.placeId, placeName: name } });
    await AuditService.record({ clinicId, actorId: userId, module: "configuracion", action: "google_place", entityType: "google_reputation", summary: `Eligió «${name}» como ficha pública de Google` });
    return this.sync(clinicId);
  },

  async clearPlace(clinicId: string) {
    await prisma.googleReputation.updateMany({ where: { clinicId }, data: { placeId: null, placeName: null } });
  },

  // ── Sincronizar ────────────────────────────────────────────────────────────────────────────────────────────────
  /**
   * Lee nota, total, nuevas del mes y últimas 10 reseñas. Prioridad: conexión de la clínica, luego la variable
   * antigua y, al final, el respaldo público. Si Google revocó el acceso, marca la conexión y avisa a Administración.
   */
  async sync(clinicId: string): Promise<ReputationSummary> {
    const row = await prisma.googleReputation.findUnique({ where: { clinicId } });
    const month = currentMonth();
    const connected = row?.status === "CONNECTED" && row.refreshTokenEnc && row.accountName && row.locationName ? { accountName: row.accountName, locationName: row.locationName, refreshToken: decryptSecret(row.refreshTokenEnc) } : null;
    const bp = connected?.refreshToken ? connected : legacyLocation(clinicId);
    try {
      let summary: ReputationSummary;
      if (bp?.refreshToken) {
        const access = await accessFor(bp.refreshToken);
        summary = summarizeBusinessProfile(await readReviews(access, bp.accountName, bp.locationName, monthStart(month)), month);
      } else if (row?.placeId && placesApiKey()) {
        const place = await placeDetails(placesApiKey()!, row.placeId);
        summary = summarizePlace(place as Parameters<typeof summarizePlace>[0], month);
      } else {
        throw new ReputationError("Conecta Google o elige la ficha pública de tu sede para ver la nota.", 409);
      }
      await saveSummary(clinicId, summary);
      return summary;
    } catch (e) {
      const message = e instanceof Error ? e.message : "No se pudo sincronizar con Google.";
      const revoked = e instanceof GoogleApiError && e.code === "invalid_grant" && connected;
      await prisma.googleReputation
        .upsert({ where: { clinicId }, create: { clinicId, lastError: message }, update: { lastError: message, ...(revoked ? { status: "ERROR" } : {}) } })
        .catch(() => undefined);
      if (revoked) {
        await notifyClinicAdmins({
          clinicId,
          title: "Google se desconectó de Reputación",
          message: "Google revocó el acceso de Zensya a la ficha de tu sede. Entra a CRM › Reputación y vuelve a conectar Google.",
          dedupeKey: `google-revoked-${clinicId}-${month}`,
          href: "/crm/reputacion",
          email: true,
        }).catch(() => undefined);
      }
      throw e;
    }
  },

  /** Cron diario: todas las clínicas con conexión, con la variable antigua o con ficha pública elegida. */
  async syncAll() {
    const rows = await prisma.googleReputation.findMany({ where: { OR: [{ status: "CONNECTED" }, { placeId: { not: null } }] }, select: { clinicId: true } });
    const ids = Array.from(new Set([...rows.map((r) => r.clinicId), ...legacyClinicIds()]));
    let ok = 0;
    let failed = 0;
    for (const id of ids) {
      try {
        await this.sync(id);
        ok++;
      } catch {
        failed++;
      }
    }
    return { clinics: ids.length, ok, failed };
  },

  // ── Lo que ve la pantalla y el widget ──────────────────────────────────────────────────────────────────────────
  async overview(clinicId: string) {
    const row = await prisma.googleReputation.findUnique({ where: { clinicId } });
    const legacy = Boolean(legacyLocation(clinicId));
    const latest = Array.isArray(row?.latestReviews) ? (row!.latestReviews as unknown as ReviewItem[]) : [];
    return {
      canConnect: Boolean(googleOAuthApp()),
      placesAvailable: Boolean(placesApiKey()),
      status: (row?.status ?? "DISCONNECTED") as "DISCONNECTED" | "PENDING_LOCATION" | "CONNECTED" | "ERROR",
      legacy,
      googleEmail: row?.googleEmail ?? null,
      locationTitle: row?.locationTitle ?? null,
      placeName: row?.placeName ?? null,
      lastError: row?.lastError ?? null,
      summary: row?.syncedAt
        ? { source: (row.source ?? "business_profile") as ReputationSummary["source"], rating: row.rating, total: row.totalReviews, newThisMonth: row.month === currentMonth() ? row.newThisMonth : null, month: row.month ?? currentMonth(), latest, syncedAt: row.syncedAt.toISOString() }
        : null,
    };
  },
};
