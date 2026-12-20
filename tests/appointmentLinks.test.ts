// 1.5 · Sin detalle de cita antiguo: enlaces a la Agenda y nombre del profesional que nunca queda vacío.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { professionalName } from "../src/lib/people/professionalName";

test("1.5: nombre del profesional: perfil, luego nombre de la cuenta y luego correo", () => {
  assert.equal(professionalName({ profile: { firstName: "Ana", lastName: "Rojas" }, name: "ana", email: "ana@x.cl" }), "Ana Rojas");
  assert.equal(professionalName({ profile: null, name: "Dra. Ana", email: "ana@x.cl" }), "Dra. Ana");
  assert.equal(professionalName({ profile: { firstName: " ", lastName: "" }, name: "  ", email: "ana@x.cl" }), "ana@x.cl");
  assert.equal(professionalName({ profile: null }), "Profesional");
  assert.equal(professionalName(null, "—"), "—");
});

test("1.5: nadie enlaza al detalle de cita antiguo", () => {
  for (const f of [
    "src/presentation/agenda/nueva/AppointmentPanel.tsx",
    "src/presentation/notifications/internal-alerts.mapper.ts",
    "src/server/search/SearchService.ts",
    "src/presentation/pacientes/FichaPaciente.tsx",
  ]) {
    assert.doesNotMatch(readFileSync(f, "utf8"), /`\/appointments\/\$\{/, `${f} todavía enlaza a /appointments/[id]`);
  }
  assert.match(readFileSync("src/server/search/SearchService.ts", "utf8"), /\/agenda\?cita=/);
  assert.match(readFileSync("src/presentation/notifications/internal-alerts.mapper.ts", "utf8"), /\/agenda\?cita=/);
  assert.equal(existsSync("src/presentation/appointments/AppointmentDetail.tsx"), false);
});

test("1.5: /appointments/[id] redirige a la Agenda o a la historia clínica filtrada", () => {
  const page = readFileSync("src/app/(app)/appointments/[id]/page.tsx", "utf8");
  assert.match(page, /redirect\(`\/agenda\?cita=\$\{id\}&ver=fichas`\)/);
  assert.match(page, /tab=clinica&cita=/);
  assert.match(readFileSync("src/presentation/agenda/nueva/AppointmentPanel.tsx", "utf8"), /setMode\("fichas"\)/);
});
