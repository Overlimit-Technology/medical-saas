// Servidor falso de Google (OAuth, Business Profile y Places API) para tests y desarrollo (XC07). Nunca habla con
// Google real. Se usa con GOOGLE_API_BASE_URL=<url> y las mismas rutas que Google:
//   POST /token (authorization_code y refresh_token), POST /revoke, GET /v1/userinfo
//   GET /v1/accounts, GET /v1/accounts/{id}/locations, GET /v4/accounts/{id}/locations/{id}/reviews
//   GET /v1/places/{id}, POST /v1/places:searchText
// El refresh token «revocado» responde invalid_grant. CLI: node tests/fakes/fakeGoogle.mjs [puerto]
import http from "node:http";
import { fileURLToPath } from "node:url";

export const FAKE_GOOGLE = { clientId: "fake-google-client", clientSecret: "fake-google-secret", placesKey: "fake-places-key", code: "codigo-ok", refreshToken: "refresh-ok" };

const REVIEWS = [
  { reviewId: "r1", reviewer: { displayName: "Ana Soto" }, starRating: "FIVE", comment: "Excelente atención", createTime: "2026-12-10T15:00:00Z", updateTime: "2026-12-10T15:00:00Z", reviewReply: { comment: "¡Gracias!" } },
  { reviewId: "r2", reviewer: { displayName: "Pedro Díaz" }, starRating: "FOUR", comment: "Muy bien (Translated by Google)\n\n(Original)\nMuy bien", createTime: "2026-12-02T12:00:00Z", updateTime: "2026-12-02T12:00:00Z" },
  { reviewId: "r3", reviewer: { isAnonymous: true }, starRating: "THREE", createTime: "2026-12-01T02:00:00Z", updateTime: "2026-12-01T02:00:00Z" },
  { reviewId: "r4", reviewer: { displayName: "Lucía Rojas" }, starRating: "FIVE", comment: "Recomendada", createTime: "2026-11-20T12:00:00Z", updateTime: "2026-11-20T12:00:00Z" },
];

export function startFakeGoogle({ port = 4040, locations = 1 } = {}) {
  const state = { calls: [], revoked: [] };
  const json = (res, body, status = 200) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };
  const bearer = (req) => (req.headers.authorization ?? "").replace(/^Bearer /, "");
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    const p = url.pathname;
    state.calls.push({ method: req.method, path: p, query: Object.fromEntries(url.searchParams) });
    if (p === "/token" && req.method === "POST") {
      const f = Object.fromEntries(new URLSearchParams(raw));
      if (f.client_id !== FAKE_GOOGLE.clientId || f.client_secret !== FAKE_GOOGLE.clientSecret) return json(res, { error: "invalid_client" }, 401);
      if (f.grant_type === "authorization_code") {
        if (f.code !== FAKE_GOOGLE.code) return json(res, { error: "invalid_grant" }, 400);
        return json(res, { access_token: "access-ok", refresh_token: FAKE_GOOGLE.refreshToken, scope: "https://www.googleapis.com/auth/business.manage openid email" });
      }
      if (f.grant_type === "refresh_token") return f.refresh_token === FAKE_GOOGLE.refreshToken ? json(res, { access_token: "access-ok" }) : json(res, { error: "invalid_grant" }, 400);
      return json(res, { error: "unsupported_grant_type" }, 400);
    }
    if (p === "/revoke") {
      state.revoked.push(new URLSearchParams(raw).get("token"));
      return json(res, {});
    }
    if (p.startsWith("/v1/places")) {
      if (req.headers["x-goog-api-key"] !== FAKE_GOOGLE.placesKey) return json(res, { error: { status: "PERMISSION_DENIED", message: "bad key" } }, 403);
      if (p === "/v1/places:searchText") {
        const q = JSON.parse(raw || "{}").textQuery ?? "";
        return json(res, { places: /kine/i.test(q) ? [{ id: "ChIJplaceKine001", displayName: { text: "Kine Ñuñoa" }, formattedAddress: "Irarrázaval 100, Ñuñoa", rating: 4.6, userRatingCount: 87 }] : [] });
      }
      return json(res, {
        id: decodeURIComponent(p.split("/").pop()),
        displayName: { text: "Kine Ñuñoa" },
        rating: 4.64,
        userRatingCount: 87,
        reviews: [{ name: "places/x/reviews/1", rating: 5, originalText: { text: "Muy buena" }, text: { text: "Very good" }, authorAttribution: { displayName: "Camila" }, publishTime: "2026-12-05T10:00:00Z" }],
      });
    }
    if (bearer(req) !== "access-ok") return json(res, { error: { status: "UNAUTHENTICATED" } }, 401);
    if (p === "/v1/userinfo") return json(res, { email: "dueno@clinica.cl" });
    if (p === "/v1/accounts") return json(res, { accounts: [{ name: "accounts/111", accountName: "Clínica Kine" }] });
    if (p === "/v1/accounts/111/locations") {
      const all = [
        { name: "locations/222", title: "Kine Ñuñoa", storefrontAddress: { addressLines: ["Irarrázaval 100"], locality: "Ñuñoa" } },
        { name: "locations/333", title: "Kine Providencia" },
      ];
      return json(res, { locations: all.slice(0, locations) });
    }
    if (p === "/v4/accounts/111/locations/222/reviews") {
      const second = url.searchParams.get("pageToken") === "p2";
      return json(res, second ? { reviews: REVIEWS.slice(2), averageRating: 4.3, totalReviewCount: 4 } : { reviews: REVIEWS.slice(0, 2), averageRating: 4.3, totalReviewCount: 4, nextPageToken: "p2" });
    }
    return json(res, { error: { message: `ruta no soportada: ${req.method} ${p}` } }, 404);
  });
  return new Promise((resolve) =>
    server.listen(port, "127.0.0.1", () => resolve({ url: `http://127.0.0.1:${server.address().port}`, state: () => state, close: () => new Promise((d) => server.close(d)) }))
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startFakeGoogle({ port: Number(process.argv[2] ?? 4040) }).then((s) => console.log(`Google falso en ${s.url}`));
}
