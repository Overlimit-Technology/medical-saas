// F-043 · Reservas online por campaña en Reportes (sin base).
// Ejecutar: npm run test:campanas-reportes
import assert from "node:assert/strict";
import { test } from "node:test";
import { campaignStats, originOf, type OriginRow } from "../src/lib/reportes/campaigns";

const row = (patientId: string, status: string, o: Partial<OriginRow>): OriginRow => ({
  patientId,
  status,
  bookingCampaign: null,
  utmSource: null,
  utmMedium: null,
  utmCampaign: null,
  ...o,
});

test("origen legible: `c` manda sobre utm_campaign; canal con fuente y medio", () => {
  assert.deepEqual(originOf({ bookingCampaign: "IG octubre", utmSource: "instagram", utmMedium: "paid", utmCampaign: "otra" }), {
    key: "ig octubre|instagram / paid",
    campaign: "IG octubre",
    channel: "instagram / paid",
  });
  assert.equal(originOf({ bookingCampaign: null, utmSource: "google", utmMedium: null, utmCampaign: "brand" })?.campaign, "brand");
  assert.equal(originOf({ bookingCampaign: "  ", utmSource: "fb", utmMedium: null, utmCampaign: null })?.campaign, "Sin nombre de campaña");
  assert.equal(originOf({ bookingCampaign: "volante", utmSource: null, utmMedium: null, utmCampaign: null })?.channel, "Sin canal");
  assert.equal(originOf({ bookingCampaign: null, utmSource: " ", utmMedium: "cpc", utmCampaign: null }), null, "sin campaña ni fuente no cuenta");
});

test("agrupa, cuenta resultados, compara y atribuye pacientes nuevos una sola vez", () => {
  const ig = { bookingCampaign: "IG", utmSource: "instagram" };
  const cur = [
    row("p1", "COMPLETED", ig),
    row("p2", "NO_SHOW", ig),
    row("p3", "CANCELLED", { bookingCampaign: "ig", utmSource: "Instagram" }), // mismo grupo sin importar mayúsculas
    row("p1", "SCHEDULED", { bookingCampaign: "Volante" }), // p1 ya contó como nuevo en IG
    row("p4", "COMPLETED", { utmSource: "google", utmCampaign: "marca" }),
    row("p5", "COMPLETED", {}), // sin origen: no aparece
  ];
  const prev = [row("x", "COMPLETED", ig), row("y", "COMPLETED", { bookingCampaign: "Navidad" })];
  const stats = campaignStats(cur, prev, new Set(["p1", "p3", "p4"]));
  assert.deepEqual(
    stats.map((s) => [s.campaign, s.channel, s.booked, s.bookedPrev, s.completed, s.noShow, s.cancelled, s.newPatients]),
    [
      ["IG", "instagram", 3, 1, 1, 1, 1, 2],
      ["marca", "google", 1, 0, 1, 0, 0, 1],
      ["Volante", "Sin canal", 1, 0, 0, 0, 0, 0],
      ["Navidad", "Sin canal", 0, 1, 0, 0, 0, 0],
    ]
  );
  assert.deepEqual(campaignStats([], [], new Set()), []);
});
