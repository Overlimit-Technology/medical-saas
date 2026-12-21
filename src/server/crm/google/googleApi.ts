import { GOOGLE_SCOPE } from "@/lib/reputation/googleReviews";

/**
 * XC07 · Cliente mínimo de las APIs de Google que usa Reputación: OAuth, Business Profile (cuentas, ubicaciones y
 * reseñas v4) y Places API (New).
 *
 * Modo simulado: con `GOOGLE_API_BASE_URL` todas las llamadas van a ese servidor (mismas rutas que Google), como
 * `META_GRAPH_BASE_URL` para Meta. Lo usan los tests (`tests/fakes/fakeGoogle.mjs`) y el desarrollo local. Nunca se
 * prueba contra cuentas reales.
 */
export class GoogleApiError extends Error {
  constructor(message: string, readonly status: number, readonly code: string | null = null) {
    super(message);
    this.name = "GoogleApiError";
  }
}

const fake = () => process.env.GOOGLE_API_BASE_URL?.replace(/\/+$/, "") || null;
const host = (real: string) => fake() ?? real;

export const googleUrls = () => ({
  authorize: `${fake() ?? "https://accounts.google.com"}/o/oauth2/v2/auth`,
  token: `${host("https://oauth2.googleapis.com")}/token`,
  revoke: `${host("https://oauth2.googleapis.com")}/revoke`,
  userinfo: `${host("https://openidconnect.googleapis.com")}/v1/userinfo`,
  accounts: `${host("https://mybusinessaccountmanagement.googleapis.com")}/v1/accounts`,
  locations: (account: string) => `${host("https://mybusinessbusinessinformation.googleapis.com")}/v1/${account}/locations`,
  reviews: (account: string, location: string) => `${host("https://mybusiness.googleapis.com")}/v4/${account}/${location}/reviews`,
  place: (placeId: string) => `${host("https://places.googleapis.com")}/v1/places/${encodeURIComponent(placeId)}`,
  placesSearch: `${host("https://places.googleapis.com")}/v1/places:searchText`,
});

/** Cliente OAuth de Zensya (un solo proyecto de Google Cloud para todas las clínicas). */
export function googleOAuthApp() {
  const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_BUSINESS_CLIENT_SECRET?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

export const placesApiKey = () => process.env.GOOGLE_PLACES_API_KEY?.trim() || null;

export function googleAuthorizeUrl(input: { clientId: string; redirectUri: string; state: string }) {
  const url = new URL(googleUrls().authorize);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", `${GOOGLE_SCOPE} openid email`);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", input.state);
  return url.toString();
}

async function call<T>(url: string, init: RequestInit & { what: string }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, cache: "no-store", signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new GoogleApiError(`Google no respondió (${init.what}). Prueba de nuevo en unos minutos.`, 502);
  }
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok) {
    const err = body?.error as { status?: string; message?: string } | string | undefined;
    const code = typeof err === "string" ? err : err?.status ?? null;
    if (code === "invalid_grant") throw new GoogleApiError("Google revocó el acceso de Zensya. Vuelve a conectar Google.", 401, code);
    if (res.status === 403 && code === "PERMISSION_DENIED") throw new GoogleApiError("Google aún no habilita el acceso a la Business Profile API para Zensya, o la cuenta no administra esta ficha.", 403, code);
    if (res.status === 429) throw new GoogleApiError("Google limitó las consultas por ahora. Se reintenta en la próxima sincronización.", 429, code);
    throw new GoogleApiError(`Google rechazó la consulta (${init.what}).`, res.status, code);
  }
  return (body ?? {}) as T;
}

export async function exchangeCode(input: { clientId: string; clientSecret: string; code: string; redirectUri: string }) {
  const r = await call<{ access_token?: string; refresh_token?: string; scope?: string }>(googleUrls().token, {
    what: "autorización",
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: input.clientId, client_secret: input.clientSecret, code: input.code, redirect_uri: input.redirectUri, grant_type: "authorization_code" }),
  });
  if (!r.access_token) throw new GoogleApiError("Google no entregó el acceso.", 502);
  if (!r.refresh_token) throw new GoogleApiError("Google no entregó un permiso permanente. Quita a Zensya de tu cuenta de Google (myaccount.google.com › Seguridad) y conecta de nuevo.", 400);
  if (r.scope && !r.scope.includes(GOOGLE_SCOPE)) throw new GoogleApiError("Falta el permiso para administrar la ficha de Google. Conecta de nuevo y acepta todos los permisos.", 400);
  return { accessToken: r.access_token, refreshToken: r.refresh_token };
}

export async function refreshAccess(input: { clientId: string; clientSecret: string; refreshToken: string }) {
  const r = await call<{ access_token?: string }>(googleUrls().token, {
    what: "renovar el acceso",
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: input.clientId, client_secret: input.clientSecret, refresh_token: input.refreshToken, grant_type: "refresh_token" }),
  });
  if (!r.access_token) throw new GoogleApiError("Google no entregó el acceso.", 502);
  return r.access_token;
}

export async function revokeToken(token: string) {
  await fetch(googleUrls().revoke, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token }), cache: "no-store", signal: AbortSignal.timeout(8000) }).catch(() => undefined);
}

export async function userEmail(accessToken: string): Promise<string | null> {
  try {
    const r = await call<{ email?: string }>(googleUrls().userinfo, { what: "cuenta", headers: { Authorization: `Bearer ${accessToken}` } });
    return typeof r.email === "string" ? r.email.slice(0, 200) : null;
  } catch {
    return null;
  }
}

export type GoogleLocation = { accountName: string; accountLabel: string; locationName: string; title: string; address: string | null };

/** Todas las ubicaciones de todas las cuentas que administra el usuario que conectó. */
export async function listLocations(accessToken: string): Promise<GoogleLocation[]> {
  const auth = { Authorization: `Bearer ${accessToken}` };
  const accounts = await call<{ accounts?: Array<{ name?: string; accountName?: string }> }>(googleUrls().accounts, { what: "cuentas", headers: auth });
  const out: GoogleLocation[] = [];
  for (const acc of (accounts.accounts ?? []).slice(0, 20)) {
    if (typeof acc.name !== "string") continue;
    let pageToken: string | undefined;
    for (let page = 0; page < 5; page++) {
      const url = new URL(googleUrls().locations(acc.name));
      url.searchParams.set("readMask", "name,title,storefrontAddress");
      url.searchParams.set("pageSize", "100");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const r = await call<{ locations?: Array<{ name?: string; title?: string; storefrontAddress?: { addressLines?: string[]; locality?: string } }>; nextPageToken?: string }>(url.toString(), { what: "ubicaciones", headers: auth });
      for (const l of r.locations ?? []) {
        if (typeof l.name !== "string") continue;
        const address = [...(l.storefrontAddress?.addressLines ?? []), l.storefrontAddress?.locality].filter(Boolean).join(", ") || null;
        out.push({ accountName: acc.name, accountLabel: acc.accountName ?? acc.name, locationName: l.name, title: l.title ?? "Sin nombre", address });
      }
      pageToken = r.nextPageToken;
      if (!pageToken) break;
    }
  }
  return out;
}

export type ReviewsPage = { reviews?: Array<Record<string, unknown>>; averageRating?: number; totalReviewCount?: number; nextPageToken?: string };

/**
 * Páginas de reseñas, de la más reciente a la más antigua, hasta tener las del mes y al menos 10 (máximo 20
 * páginas de 50).
 */
export async function readReviews(accessToken: string, account: string, location: string, monthStart: Date): Promise<ReviewsPage[]> {
  const pages: ReviewsPage[] = [];
  let pageToken: string | undefined;
  let count = 0;
  for (let i = 0; i < 20; i++) {
    const url = new URL(googleUrls().reviews(account, location));
    url.searchParams.set("pageSize", "50");
    url.searchParams.set("orderBy", "updateTime desc");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const page = await call<ReviewsPage>(url.toString(), { what: "reseñas", headers: { Authorization: `Bearer ${accessToken}` } });
    pages.push(page);
    const list = page.reviews ?? [];
    count += list.length;
    const oldest = list.reduce<number>((min, r) => Math.min(min, Date.parse(String(r.updateTime ?? r.createTime ?? "")) || min), Infinity);
    pageToken = page.nextPageToken;
    if (!pageToken || (count >= 10 && oldest < monthStart.getTime())) break;
  }
  return pages;
}

export async function placeDetails(apiKey: string, placeId: string) {
  return call<{ id?: string; displayName?: { text?: string }; rating?: number; userRatingCount?: number; reviews?: Array<Record<string, unknown>>; googleMapsUri?: string }>(googleUrls().place(placeId), {
    what: "ficha pública",
    headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "id,displayName,rating,userRatingCount,reviews,googleMapsUri", "Accept-Language": "es" },
  });
}

export async function searchPlaces(apiKey: string, query: string) {
  const r = await call<{ places?: Array<{ id?: string; displayName?: { text?: string }; formattedAddress?: string; rating?: number; userRatingCount?: number }> }>(googleUrls().placesSearch, {
    what: "buscar el lugar",
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress,places.rating,places.userRatingCount" },
    body: JSON.stringify({ textQuery: query, languageCode: "es", regionCode: "CL", pageSize: 8 }),
  });
  return (r.places ?? []).flatMap((p) => (typeof p.id === "string" ? [{ placeId: p.id, name: p.displayName?.text ?? "Sin nombre", address: p.formattedAddress ?? null, rating: p.rating ?? null, total: p.userRatingCount ?? null }] : []));
}
