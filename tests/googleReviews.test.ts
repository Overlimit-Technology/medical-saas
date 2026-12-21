// XC07 · Reputación en Google: lectura de la Business Profile API y de Places API (servidor falso, nunca Google real),
// resumen (nota, total, nuevas del mes en hora de Chile, últimas reseñas), compatibilidad con GOOGLE_BUSINESS_LOCATIONS
// y filas del widget de Inicio.
import assert from "node:assert/strict";
import test from "node:test";
import {
  chileMonth,
  formatRating,
  isLocationName,
  isPlaceId,
  reputationWidgetRows,
  starToNumber,
  summarizeBusinessProfile,
  summarizePlace,
} from "../src/lib/reputation/googleReviews";
import { exchangeCode, GoogleApiError, googleAuthorizeUrl, listLocations, placeDetails, readReviews, refreshAccess, searchPlaces } from "../src/server/crm/google/googleApi";
import { legacyLocation } from "../src/server/crm/google/GoogleReputationService";

type Fake = { url: string; state: () => { calls: Array<{ path: string; query: Record<string, string> }> }; close: () => Promise<void> };
type FakeModule = { FAKE_GOOGLE: { clientId: string; clientSecret: string; placesKey: string; code: string; refreshToken: string }; startFakeGoogle: (i: { port: number; locations?: number }) => Promise<Fake> };
const loadFake = () => import("./fakes/fakeGoogle.mjs" as string) as Promise<FakeModule>;

function withEnv(t: test.TestContext, vars: Record<string, string | undefined>) {
  const prev = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  t.after(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

test("XC07 · compatibilidad: GOOGLE_BUSINESS_LOCATIONS solo sirve para la sede configurada", (t) => {
  withEnv(t, { GOOGLE_BUSINESS_LOCATIONS: JSON.stringify({ centro: { accountId: "123", locationId: "456", refreshToken: "test-token" } }) });
  assert.deepEqual(legacyLocation("centro"), { accountName: "accounts/123", locationName: "locations/456", refreshToken: "test-token" });
  assert.equal(legacyLocation("otra"), null);
  assert.equal(legacyLocation("constructor"), null, "no confunde propiedades del objeto con sedes");
  process.env.GOOGLE_BUSINESS_LOCATIONS = "no es json";
  assert.equal(legacyLocation("centro"), null);
});

test("XC07 · resumen de Business Profile: nota y total de Google, nuevas del mes en hora de Chile, texto original", () => {
  const pages = [
    {
      averageRating: 4.26,
      totalReviewCount: 57,
      reviews: [
        { reviewId: "a", reviewer: { displayName: "Ana" }, starRating: "FIVE", comment: "Excelente", createTime: "2026-12-10T15:00:00Z", reviewReply: { comment: "Gracias" } },
        { reviewId: "b", reviewer: { isAnonymous: true }, starRating: "TWO", createTime: "2026-12-01T02:00:00Z" },
      ],
    },
    { reviews: [{ reviewId: "a", createTime: "2026-12-10T15:00:00Z" }, { reviewId: "c", reviewer: { displayName: "Luis" }, starRating: "FOUR", comment: "Good (Translated by Google)\n\n(Original)\nBuena", createTime: "2026-11-15T12:00:00Z" }] },
  ];
  const s = summarizeBusinessProfile(pages, "2026-12");
  assert.equal(s.rating, 4.3);
  assert.equal(s.total, 57);
  assert.equal(s.newThisMonth, 1, "la del 1-12 a las 02:00 UTC es 30-11 en Chile");
  assert.deepEqual(s.latest.map((r) => r.id), ["a", "b", "c"], "sin repetidas y de la más nueva a la más antigua");
  assert.equal(s.latest[0].replied, true);
  assert.equal(s.latest[1].author, "Anónimo");
  assert.equal(s.latest[2].text, "Buena", "se muestra el texto original, no la traducción");
  const computed = summarizeBusinessProfile([{ reviews: pages[0].reviews }], "2026-12");
  assert.equal(computed.rating, 3.5, "sin nota de Google, se calcula con lo leído");
  assert.equal(chileMonth("2026-12-01T02:00:00Z"), "2026-11");
});

test("XC07 · respaldo público (Places): nota y total, sin inventar las nuevas del mes", () => {
  const s = summarizePlace({ rating: 4.64, userRatingCount: 87, reviews: [{ name: "r", rating: 5, originalText: { text: "Muy buena" }, text: { text: "Very good" }, authorAttribution: { displayName: "Camila" }, publishTime: "2026-12-05T10:00:00Z" }] }, "2026-12");
  assert.deepEqual([s.source, s.rating, s.total, s.newThisMonth], ["places", 4.6, 87, null]);
  assert.equal(s.latest[0].text, "Muy buena");
  const rows = reputationWidgetRows(s);
  assert.equal(rows[0].primary, "Nota 4,6 de 5");
  assert.equal(rows[0].status?.label, "Dato público");
  assert.equal(rows[1].status, undefined, "en el dato público no se sabe si está respondida");
});

test("XC07 · formatos y validaciones", () => {
  assert.equal(formatRating(4.7), "4,7");
  assert.equal(formatRating(null), "—");
  assert.equal(starToNumber("FIVE"), 5);
  assert.equal(starToNumber("STAR_RATING_UNSPECIFIED"), null);
  assert.equal(isLocationName("locations/123"), true);
  assert.equal(isLocationName("locations/../x"), false);
  assert.equal(isPlaceId("ChIJplaceKine001"), true);
  assert.equal(isPlaceId("x"), false);
});

test("XC07 · Google falso: conectar, elegir ficha, leer reseñas por páginas y respaldo con Places", async (t) => {
  const { FAKE_GOOGLE, startFakeGoogle } = await loadFake();
  const fake = await startFakeGoogle({ port: 4041, locations: 2 });
  t.after(() => fake.close());
  withEnv(t, { GOOGLE_API_BASE_URL: fake.url });

  const auth = new URL(googleAuthorizeUrl({ clientId: FAKE_GOOGLE.clientId, redirectUri: "https://app/api/crm/google/callback", state: "s1" }));
  assert.equal(auth.origin, fake.url);
  assert.match(auth.searchParams.get("scope") ?? "", /business\.manage/);
  assert.equal(auth.searchParams.get("access_type"), "offline");

  const tokens = await exchangeCode({ clientId: FAKE_GOOGLE.clientId, clientSecret: FAKE_GOOGLE.clientSecret, code: FAKE_GOOGLE.code, redirectUri: "x" });
  assert.equal(tokens.refreshToken, FAKE_GOOGLE.refreshToken);
  const access = await refreshAccess({ clientId: FAKE_GOOGLE.clientId, clientSecret: FAKE_GOOGLE.clientSecret, refreshToken: tokens.refreshToken });

  const locations = await listLocations(access);
  assert.deepEqual(locations.map((l) => l.title), ["Kine Ñuñoa", "Kine Providencia"], "con varias fichas se pide elegir");
  assert.equal(locations[0].address, "Irarrázaval 100, Ñuñoa");

  const pages = await readReviews(access, "accounts/111", "locations/222", new Date("2026-12-01T03:00:00Z"));
  assert.equal(pages.length, 2, "sigue a la página siguiente");
  const s = summarizeBusinessProfile(pages, "2026-12");
  assert.deepEqual([s.rating, s.total, s.newThisMonth, s.latest.length], [4.3, 4, 2, 4]);

  await assert.rejects(refreshAccess({ clientId: FAKE_GOOGLE.clientId, clientSecret: FAKE_GOOGLE.clientSecret, refreshToken: "revocado" }), (e) => e instanceof GoogleApiError && e.code === "invalid_grant" && /Vuelve a conectar/.test(e.message));

  const found = await searchPlaces(FAKE_GOOGLE.placesKey, "kine ñuñoa");
  assert.equal(found[0].placeId, "ChIJplaceKine001");
  const place = summarizePlace((await placeDetails(FAKE_GOOGLE.placesKey, found[0].placeId)) as Parameters<typeof summarizePlace>[0], "2026-12");
  assert.deepEqual([place.rating, place.total], [4.6, 87]);
  await assert.rejects(placeDetails("mala", "ChIJplaceKine001"), GoogleApiError);
});
