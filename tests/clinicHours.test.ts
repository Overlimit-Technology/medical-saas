// Días y horario de la sede, feriados calculados y enlaces escritos como habla la gente (no necesita base).
import assert from "node:assert/strict";
import test from "node:test";
import { chileHolidays, holidaysBetween } from "../src/lib/clinic/feriados";
import { dayRange, describeWeek, mainHours, openMinutesBetween, weekOf, widestHours, type WeekHours } from "../src/lib/clinic/hours";
import { socialName, socialUrl, webUrl } from "../src/lib/clinic/links";

const day = { open: "09:00", close: "18:00" };
const short = { open: "09:00", close: "13:00" };
const WEEK: WeekHours = [null, day, day, day, day, day, short];

test("sin horario por día, la sede sigue atendiendo de lunes a sábado con su hora de siempre", () => {
  const week = weekOf({ openingTime: "08:30", closingTime: "19:00" });
  assert.equal(week[0], null);
  assert.deepEqual(week[6], { open: "08:30", close: "19:00" });
  assert.equal(describeWeek(week), "lunes a sábado de 08:30 a 19:00");
  assert.deepEqual(weekOf(null)[1], { open: "08:00", close: "20:00" });
  assert.deepEqual(weekOf({ weeklyHours: "basura", openingTime: "20:00", closingTime: "08:00" })[1], { open: "08:00", close: "20:00" });
});

test("el horario por día gana, y se lee en una frase", () => {
  const week = weekOf({ weeklyHours: WEEK, openingTime: "08:00", closingTime: "20:00" });
  assert.equal(describeWeek(week), "lunes a viernes de 09:00 a 18:00 y sábado de 09:00 a 13:00");
  assert.deepEqual(mainHours(week), day);
  assert.deepEqual(widestHours([null, short, { open: "10:00", close: "20:00" }, null, null, null, null]), { open: "09:00", close: "20:00" });
  assert.equal(dayRange([1, 3, 5]), "lunes, miércoles y viernes");
  assert.equal(dayRange([6, 0]), "sábado y domingo");
  assert.equal(dayRange([0, 1, 2, 3, 4, 5, 6]), "todos los días");
});

test("un día con la hora al revés cuenta como cerrado", () => {
  assert.equal(weekOf({ weeklyHours: [null, { open: "18:00", close: "09:00" }, day, day, day, day, null] })[1], null);
});

test("horas atendidas entre dos fechas", () => {
  // 2026-12-21 es lunes: 5 días de 9 h y un sábado de 4 h.
  assert.equal(openMinutesBetween(WEEK, "2026-12-21", "2026-12-27"), (5 * 9 + 4) * 60);
  assert.equal(openMinutesBetween(WEEK, "2026-12-21", "2026-12-27", 6), 4 * 60);
});

// Listas oficiales del Ministerio del Interior.
const NACIONALES: Record<number, string[]> = {
  2026: ["01-01", "04-03", "04-04", "05-01", "05-21", "06-21", "06-29", "07-16", "08-15", "09-18", "09-19", "10-12", "10-31", "11-01", "12-08", "12-25"],
  2027: ["01-01", "03-26", "03-27", "05-01", "05-21", "06-21", "06-28", "07-16", "08-15", "09-17", "09-18", "09-19", "10-11", "10-31", "11-01", "12-08", "12-25"],
};
for (const [year, days] of Object.entries(NACIONALES)) {
  test(`feriados de ${year}: los mismos de la lista oficial`, () => {
    const national = chileHolidays(Number(year)).filter((h) => !h.regionCode);
    assert.deepEqual(national.map((h) => h.date.slice(5)), days);
  });
}

test("un feriado agregado a mano se suma sin repetirse", () => {
  const found = holidaysBetween("2026-12-24", "2027-01-02", [
    { date: "2026-12-25", name: "Navidad (guardado antes)", regionCode: "" },
    { date: "2026-12-31", name: "Feriado bancario", regionCode: "" },
  ]);
  assert.deepEqual(found.map((h) => h.date), ["2026-12-25", "2026-12-31", "2027-01-01"]);
});

test("redes y página: vale escribir solo el nombre", () => {
  assert.equal(webUrl("miclinica.cl"), "https://miclinica.cl");
  assert.equal(webUrl(""), "");
  assert.equal(socialUrl("instagram", "@miclinica"), "https://instagram.com/miclinica");
  assert.equal(socialUrl("instagram", "instagram.com/miclinica"), "https://instagram.com/miclinica");
  assert.equal(socialUrl("tiktok", "miclinica"), "https://tiktok.com/@miclinica");
  assert.equal(socialName("instagram", "https://www.instagram.com/miclinica/"), "@miclinica");
  assert.equal(socialName("facebook", "https://facebook.com/miclinica"), "miclinica");
});
