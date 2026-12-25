import assert from "node:assert/strict";
import test from "node:test";
import { EXPECTED_JOBS, evaluateReadiness, readinessSummary } from "../src/server/system/readiness";

const NOW = new Date("2026-12-11T15:00:00Z");
const fullEnv = {
  DATABASE_URL: "x", SESSION_SECRET: "x", CLINICAL_DATA_KEY: "x", CREDENTIALS_ENCRYPTION_KEY: "x", UNSUBSCRIBE_SECRET: "x",
  PATIENT_PORTAL_SECRET: "x", APP_PUBLIC_URL: "https://app.zensya.cl", CRON_SECRET: "x", RESEND_API_KEY: "x",
  RESEND_FROM_EMAIL: "x", RESEND_WEBHOOK_SECRET: "x", CLOUDINARY_API_SECRET: "x", MONGODB_URI: "x", META_ACCESS_TOKEN: "x", ERROR_ALERT_EMAIL: "x",
  GEMINI_API_KEY: "x",
};
type Run = { lastStatus: string; lastAt: Date; lastOkAt: Date | null };
const allJobsOk = new Map<string, Run>(EXPECTED_JOBS.map((j) => [j.name, { lastStatus: "OK", lastAt: new Date(NOW.getTime() - 60_000), lastOkAt: new Date(NOW.getTime() - 60_000) }]));
const input = (over: Partial<Parameters<typeof evaluateReadiness>[0]> = {}) => ({
  env: fullEnv as Record<string, string | undefined>,
  now: NOW,
  jobs: allJobsOk,
  holidaysByYear: new Map([[2026, 18], [2027, 19]]),
  crypto: { status: "ok", message: "" },
  ...over,
});
const item = (groups: ReturnType<typeof evaluateReadiness>, key: string) => groups.flatMap((g) => g.items).find((i) => i.key === key)!;

test("todo configurado: nada por resolver", () => {
  const s = readinessSummary(evaluateReadiness(input()));
  assert.equal(s.fail, 0);
  assert.equal(s.warn, 0);
});

test("cada punto en rojo dice qué falta, sin mostrar valores", () => {
  const groups = evaluateReadiness(input({ env: { ...fullEnv, CRON_SECRET: "", APP_PUBLIC_URL: undefined } }));
  const cron = item(groups, "CRON_SECRET");
  assert.equal(cron.status, "fail");
  assert.match(cron.detail, /Falta CRON_SECRET/);
  assert.equal(item(groups, "APP_PUBLIC_URL o NEXT_PUBLIC_APP_URL").status, "fail");
  assert.ok(!JSON.stringify(groups).includes("https://app.zensya.cl"), "no expone valores");
});

test("crons: nunca corrió, atrasado y correcto", () => {
  const jobs = new Map(allJobsOk);
  jobs.delete("waitlist");
  jobs.set("crm-flows", { lastStatus: "OK", lastAt: new Date(NOW.getTime() - 3 * 3600_000), lastOkAt: new Date(NOW.getTime() - 3 * 3600_000) });
  jobs.set("payables-due", { lastStatus: "OK", lastAt: new Date(NOW.getTime() - 20 * 3600_000), lastOkAt: new Date(NOW.getTime() - 20 * 3600_000) });
  jobs.set("messaging-queue", { lastStatus: "FAILED", lastAt: new Date(NOW.getTime() - 60_000), lastOkAt: null });
  const g = evaluateReadiness(input({ jobs }));
  assert.equal(item(g, "waitlist").status, "fail");
  assert.match(item(g, "waitlist").detail, /Nunca ha corrido/);
  assert.equal(item(g, "crm-flows").status, "fail");
  assert.equal(item(g, "payables-due").status, "ok");
  assert.equal(item(g, "messaging-queue").status, "warn");
});

test("de noche los avisos frecuentes no se revisan: eso no es un atraso", () => {
  const at = (iso: string) => ({ lastStatus: "OK", lastAt: new Date(iso), lastOkAt: new Date(iso) });
  const jobs = new Map(allJobsOk).set("waitlist", at("2026-12-12T00:50:00Z")); // 21:50 en Chile
  assert.equal(item(evaluateReadiness(input({ jobs, now: new Date("2026-12-12T09:30:00Z") })), "waitlist").status, "ok", "06:30");
  assert.equal(item(evaluateReadiness(input({ jobs, now: new Date("2026-12-12T12:00:00Z") })), "waitlist").status, "fail", "09:00");
});

test("feriados, clave clínica, IA simulada y correo en simulación", () => {
  const g = evaluateReadiness(
    input({
      holidaysByYear: new Map([[2027, 19]]),
      crypto: { status: "mismatch", message: "La clave no coincide" },
      env: { ...fullEnv, GEMINI_API_KEY: undefined, MAIL_DRY_RUN: "1" },
    }),
  );
  assert.equal(item(g, "holidays-2026").status, "fail");
  assert.equal(item(g, "holidays-2027").status, "ok");
  assert.equal(item(g, "crypto").status, "fail");
  assert.equal(item(g, "ai").status, "warn");
  assert.equal(item(g, "mail-dry-run").status, "fail");
});

test("enlaces públicos: en producción nunca localhost", async () => {
  const keys = ["NODE_ENV", "APP_PUBLIC_URL", "NEXT_PUBLIC_APP_URL", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_ENV"] as const;
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  const env = process.env as Record<string, string | undefined>;
  const set = (v: Partial<Record<(typeof keys)[number], string>>) => {
    for (const k of keys) delete env[k];
    Object.assign(env, v);
  };
  const { publicAppUrl } = await import("../src/server/appointments/actionLink");
  try {
    set({ NODE_ENV: "production" });
    assert.throws(() => publicAppUrl(), /APP_PUBLIC_URL/);
    set({ NODE_ENV: "production", VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "app.zensya.cl", VERCEL_URL: "zensya-abc.vercel.app" });
    assert.equal(publicAppUrl(), "https://app.zensya.cl");
    set({ NODE_ENV: "production", VERCEL_ENV: "preview", VERCEL_PROJECT_PRODUCTION_URL: "app.zensya.cl", VERCEL_URL: "zensya-abc.vercel.app" });
    assert.equal(publicAppUrl(), "https://zensya-abc.vercel.app");
    set({ NODE_ENV: "production", APP_PUBLIC_URL: "https://app.zensya.cl/" });
    assert.equal(publicAppUrl(), "https://app.zensya.cl");
    set({ NODE_ENV: "development" });
    assert.equal(publicAppUrl(), "http://localhost:3000");
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete env[k];
      else env[k] = saved[k];
    }
  }
});
