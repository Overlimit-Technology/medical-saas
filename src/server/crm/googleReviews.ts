import { z } from "zod";
import { chileDateString } from "@/lib/chileTime";

const configSchema = z.record(z.string(), z.object({
  accountId: z.string().regex(/^\d+$/),
  locationId: z.string().regex(/^\d+$/),
  refreshToken: z.string().min(1),
}));

function credentials(clinicId: string) {
  const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_BUSINESS_CLIENT_SECRET;
  try {
    const locations = configSchema.parse(JSON.parse(process.env.GOOGLE_BUSINESS_LOCATIONS ?? "{}"));
    const location = Object.prototype.hasOwnProperty.call(locations, clinicId) ? locations[clinicId] : undefined;
    return clientId && clientSecret && location ? { clientId, clientSecret, ...location } : null;
  } catch {
    return null;
  }
}

export function canSyncGoogleReviews(clinicId: string) {
  return Boolean(credentials(clinicId));
}

const tokenSchema = z.object({ access_token: z.string().min(1) });
const reviewsSchema = z.object({
  reviews: z.array(z.object({ reviewId: z.string().min(1), createTime: z.string().datetime() })).default([]),
  nextPageToken: z.string().optional(),
});

export async function countGoogleReviews(clinicId: string, month: string) {
  const config = credentials(clinicId);
  if (!config) throw new Error("Google Business Profile no está configurado para esta sede.");

  const access = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: config.clientId, client_secret: config.clientSecret,
      refresh_token: config.refreshToken, grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!access.ok) throw new Error("No se pudo autorizar Google Business Profile.");
  const { access_token: accessToken } = tokenSchema.parse(await access.json());
  const url = new URL(`https://mybusiness.googleapis.com/v4/accounts/${config.accountId}/locations/${config.locationId}/reviews`);
  url.searchParams.set("pageSize", "50");
  url.searchParams.set("fields", "reviews(reviewId,createTime),nextPageToken");
  const ids = new Set<string>();

  for (let page = 0; page < 40; page += 1) {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!response.ok) throw new Error("No se pudieron consultar las reseñas de la sede.");
    const result = reviewsSchema.parse(await response.json());
    for (const review of result.reviews) {
      if (chileDateString(new Date(review.createTime)).slice(0, 7) === month) ids.add(review.reviewId);
    }
    if (!result.nextPageToken) return ids.size;
    url.searchParams.set("pageToken", result.nextPageToken);
  }
  throw new Error("Google devolvió más páginas de las que se pueden sincronizar en una consulta.");
}
