/**
 * Qué atiende cada profesional, dicho como lo pediría un paciente: «Kinesiología», «Dermatología». La reserva por
 * internet, la lista de espera y los tratamientos lo usan para no mezclar especialidades en «Cualquier profesional».
 */
export type Area = { key: string; name: string };
export type AreaSource = { profession?: { name: string; slug: string } | null; specialty?: string | null } | null | undefined;

const NAMES: Record<string, string> = {
  medico: "Medicina general",
  odontologo: "Odontología",
  kinesiologo: "Kinesiología",
  psicologo: "Psicología",
  psiquiatra: "Psiquiatría",
  nutricionista: "Nutrición",
  fonoaudiologo: "Fonoaudiología",
  enfermero: "Enfermería",
  matron: "Matronería",
  podologo: "Podología",
  psicopedagogo: "Psicopedagogía",
  "terapeuta-ocupacional": "Terapia ocupacional",
  "trabajador-social": "Trabajo social",
};
/** Aquí la especialidad cambia a quién se necesita: quien ve piel no reemplaza a quien ve embarazos. */
const BY_SPECIALTY = new Set(["medico", "odontologo"]);

const slugify = (text: string) =>
  text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function areaOf(source: AreaSource): Area {
  const slug = source?.profession?.slug ?? "";
  const specialty = source?.specialty?.trim() ?? "";
  if (BY_SPECIALTY.has(slug) && specialty && !/\bgeneral\b/i.test(specialty)) return { key: `${slug}-${slugify(specialty)}`, name: cap(specialty) };
  if (NAMES[slug]) return { key: slug, name: NAMES[slug] };
  const name = source?.profession?.name.trim() || specialty;
  return name ? { key: slugify(name) || "general", name: cap(name) } : { key: "general", name: "Atención general" };
}

/** Las atenciones que ofrece un grupo de profesionales, por nombre y sin repetir. */
export function areasIn<T extends { area: Area }>(people: T[]): Array<Area & { people: T[] }> {
  const byKey = new Map<string, Area & { people: T[] }>();
  for (const p of people) {
    const hit = byKey.get(p.area.key);
    if (hit) hit.people.push(p);
    else byKey.set(p.area.key, { ...p.area, people: [p] });
  }
  return Array.from(byKey.values()).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/**
 * Los tratamientos que hace esa atención. Los que no dicen quién los hace, o lo hacía alguien que ya no está, sirven
 * para cualquiera.
 */
export function treatmentsFor<T extends { area?: string | null }>(items: T[], area: string | null, known: Iterable<string>): T[] {
  const alive = new Set(known);
  return items.filter((t) => !t.area || !area || t.area === area || !alive.has(t.area));
}
