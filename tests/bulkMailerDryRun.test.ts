// Envíos masivos: con MAIL_DRY_RUN=1 no se llama a Resend aunque esté su clave (sin base de datos).
import assert from "node:assert/strict";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { sendBulkEmail } from "../src/server/mass/bulkMailer";

test("MAIL_DRY_RUN=1 deja el correo en .email-outbox y no llama a Resend", async () => {
  const prev = { dry: process.env.MAIL_DRY_RUN, key: process.env.RESEND_API_KEY, fetch: globalThis.fetch };
  const outbox = path.join(process.cwd(), ".email-outbox");
  const before = new Set(await readdir(outbox).catch(() => [] as string[]));
  let called = 0;
  process.env.MAIL_DRY_RUN = "1";
  process.env.RESEND_API_KEY = "re_prueba";
  globalThis.fetch = (async () => {
    called++;
    throw new Error("No debería llamar a Resend en modo de prueba.");
  }) as typeof fetch;
  try {
    await sendBulkEmail({ provider: "resend", to: "prueba@example.com", subject: "Prueba", html: "<p>Hola</p>", text: "Hola", fromName: "Clínica", unsubscribeUrl: "https://app.test/baja/x" });
    assert.equal(called, 0);
    const created = (await readdir(outbox)).filter((f) => !before.has(f));
    assert.ok(created.some((f) => f.startsWith("dry-run-")), "el correo quedó guardado en .email-outbox");
    for (const f of created) await rm(path.join(outbox, f), { force: true });
  } finally {
    globalThis.fetch = prev.fetch;
    if (prev.dry === undefined) delete process.env.MAIL_DRY_RUN;
    else process.env.MAIL_DRY_RUN = prev.dry;
    if (prev.key === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prev.key;
  }
});
