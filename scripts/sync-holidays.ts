/**
 * PA01 · Carga los feriados de Chile de un año en la tabla `Holiday`. No inventa fechas: las toma de una fuente
 * externa y guarda cuál fue en cada fila.
 *
 * Fuentes:
 * - `digital-gob` (por defecto): API de feriados del Gobierno Digital (apis.digital.gob.cl/fl/feriados/<año>).
 * - `nager`: Nager.Date (date.nager.at), conjunto abierto mantenido por la comunidad. Úsala solo si la oficial no
 *   responde, y revisa el resultado contra el Diario Oficial antes de producción.
 * - `file:<ruta.json>`: lista propia [{ "date": "AAAA-MM-DD", "name": "…", "region": "CL-AP" | null }].
 *
 * - Por defecto es una SIMULACIÓN: muestra qué cargaría. Para escribir: `--apply`.
 * - Idempotente: vuelve a correr y actualiza nombres; con `--apply --prune` borra los del año que la fuente ya no trae
 *   (feriados que se movieron de fecha).
 *
 * Uso:
 *   npx tsx scripts/sync-holidays.ts --year=2027
 *   npx tsx scripts/sync-holidays.ts --year=2027 --source=nager --apply
 */
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/prisma";

export type FetchedHoliday = { date: string; name: string; regionCode: string };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const REGION = /^CL-[A-Z]{2}$/;

/** Normaliza y valida lo que entrega la fuente: fechas del año pedido, nombre no vacío, región ISO o nacional. */
export function normalizeHolidays(year: number, rows: Array<{ date?: unknown; name?: unknown; region?: unknown }>): FetchedHoliday[] {
  const out = new Map<string, FetchedHoliday>();
  for (const r of rows) {
    const date = String(r.date ?? "").slice(0, 10);
    const name = String(r.name ?? "").trim();
    const region = r.region ? String(r.region).trim().toUpperCase() : "";
    if (!DAY.test(date) || !date.startsWith(`${year}-`) || !name) continue;
    if (region && !REGION.test(region)) continue;
    out.set(`${date}|${region}`, { date, name: name.slice(0, 160), regionCode: region });
  }
  return Array.from(out.values()).sort((a, b) => a.date.localeCompare(b.date) || a.regionCode.localeCompare(b.regionCode));
}

async function fetchJson(url: string) {
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "feriados-sync" }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`${url} respondió ${res.status}`);
  return res.json();
}

export async function fetchHolidays(year: number, source: string): Promise<{ source: string; rows: FetchedHoliday[] }> {
  if (source === "digital-gob") {
    const data = (await fetchJson(`https://apis.digital.gob.cl/fl/feriados/${year}`)) as Array<{ fecha?: string; nombre?: string }>;
    // La API oficial no informa regiones de forma estructurada: se cargan como nacionales los que trae.
    return { source: "apis.digital.gob.cl", rows: normalizeHolidays(year, data.map((d) => ({ date: d.fecha, name: d.nombre }))) };
  }
  if (source === "nager") {
    const data = (await fetchJson(`https://date.nager.at/api/v3/PublicHolidays/${year}/CL`)) as Array<{ date: string; localName: string; global: boolean; counties: string[] | null }>;
    const rows = data.flatMap((d) => (d.global || !d.counties?.length ? [{ date: d.date, name: d.localName, region: null as string | null }] : d.counties.map((c) => ({ date: d.date, name: d.localName, region: c }))));
    return { source: "date.nager.at", rows: normalizeHolidays(year, rows) };
  }
  if (source.startsWith("file:")) {
    const path = source.slice(5);
    return { source: `archivo ${path.split(/[\\/]/).pop()}`, rows: normalizeHolidays(year, JSON.parse(readFileSync(path, "utf8")) as Array<{ date?: unknown; name?: unknown; region?: unknown }>) };
  }
  throw new Error(`Fuente desconocida: ${source}`);
}

async function main() {
  const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=").slice(1).join("=");
  const year = Number(arg("year") ?? new Date().getFullYear());
  const source = arg("source") ?? "digital-gob";
  const apply = process.argv.includes("--apply");
  const prune = process.argv.includes("--prune");
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new Error("Año inválido (--year=AAAA).");

  const fetched = await fetchHolidays(year, source);
  if (!fetched.rows.length) throw new Error(`La fuente no trajo feriados para ${year}: no se cambia nada.`);
  console.log(`${fetched.rows.length} feriados de ${year} desde ${fetched.source}:`);
  for (const h of fetched.rows) console.log(`  ${h.date}  ${h.regionCode || "nacional"}  ${h.name}`);
  if (!apply) {
    console.log("Simulación: no se escribió nada (usa --apply).");
    return;
  }
  for (const h of fetched.rows) {
    await prisma.holiday.upsert({
      where: { date_regionCode: { date: h.date, regionCode: h.regionCode } },
      create: { date: h.date, year, name: h.name, regionCode: h.regionCode, source: fetched.source },
      update: { name: h.name, source: fetched.source },
    });
  }
  if (prune) {
    const keep = new Set(fetched.rows.map((h) => `${h.date}|${h.regionCode}`));
    const existing = await prisma.holiday.findMany({ where: { year }, select: { id: true, date: true, regionCode: true } });
    const stale = existing.filter((h) => !keep.has(`${h.date}|${h.regionCode}`));
    if (stale.length) await prisma.holiday.deleteMany({ where: { id: { in: stale.map((h) => h.id) } } });
    console.log(`Borrados ${stale.length} que la fuente ya no trae.`);
  }
  console.log("Listo.");
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/sync-holidays.ts")) {
  main()
    .catch((e) => {
      console.error(e instanceof Error ? e.message : e);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
