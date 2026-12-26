// 1.4 · La caja diaria antigua queda solo para consulta (sin base de datos).
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { LEGACY_CASH_MESSAGE, legacyCashGone } from "../src/server/caja/legacyCash";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

test("1.4: las escrituras antiguas responden 410 con un mensaje claro", async () => {
  const res = legacyCashGone();
  assert.equal(res.status, 410);
  const body = (await res.json()) as { ok: boolean; code: string; error: string };
  assert.equal(body.ok, false);
  assert.equal(body.code, "LEGACY_CASH_READ_ONLY");
  assert.equal(body.error, LEGACY_CASH_MESSAGE);
  assert.match(LEGACY_CASH_MESSAGE, /solo para consulta/);
});

test("1.4: ninguna ruta ni servicio vivo escribe en la caja antigua", () => {
  // Únicos lugares permitidos: el propio servicio antiguo (sin llamadas) y el puente de la caja por turno
  // hacia la cita (AppointmentsService.updatePayment, para agenda y liquidaciones).
  const offenders: string[] = [];
  for (const f of files("src")) {
    if (f.includes(join("src", "domain")) || f.includes(join("src", "data"))) continue; // capa antigua sin uso en pantallas
    const text = readFileSync(f, "utf8");
    if (/PagosService\.(createPaymentEntry|createCashMovement)\(/.test(text)) offenders.push(`${f}: usa PagosService para escribir`);
    if (/CajaService\.close\(/.test(text)) offenders.push(`${f}: cierra la caja diaria antigua`);
    if (/prisma\.cashMovement\.create/.test(text) && !f.endsWith("PagosService.ts")) offenders.push(`${f}: crea CashMovement`);
    if (/AppointmentsService\.updatePayment\(/.test(text) && !f.endsWith("CashService.ts")) offenders.push(`${f}: escribe el cobro antiguo de la cita`);
  }
  assert.deepEqual(offenders, []);
});

test("1.4: el historial de caja solo se mira, no ofrece acciones", () => {
  assert.doesNotMatch(readFileSync("src/presentation/caja/CashHistory.tsx", "utf8"), /method:/);
  assert.doesNotMatch(readFileSync("src/app/api/caja/dia/route.ts", "utf8"), /export (async function|const) (POST|PUT|PATCH|DELETE)/);
  assert.match(readFileSync("src/presentation/caja/CajaTurno.tsx", "utf8"), /"\/caja\/historial"/);
  assert.match(readFileSync("src/presentation/inicio/ProfileHomes.tsx", "utf8"), /assign\("\/caja\/historial"\)/);
});
