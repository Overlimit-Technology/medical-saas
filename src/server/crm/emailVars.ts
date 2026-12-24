import { prisma } from "@/lib/prisma";
import { dateVars, eventValues, fmtDia, fmtFecha, fmtFechaCorta, fmtFechaSinDia, fmtHora, keysIn, promoValues, STATIC_VARS } from "@/lib/crm/emailVariables";
import type { EmailDesign } from "@/lib/crm/emailDesign";
import { describeWeek, weekOf } from "@/lib/clinic/hours";

/**
 * Valores de las variables de un correo (ver `src/lib/crm/emailVariables.ts`). Se calculan solo las que el
 * correo usa: primero las de la sede (una vez por lote) y después las de cada persona.
 */

/** Todas las variables que aparecen en un diseño y en los textos sueltos (asunto, cuerpo). */
export function designKeys(design: EmailDesign | null, ...texts: string[]): Set<string> {
  const all: string[] = [...texts];
  for (const b of design?.blocks ?? []) {
    if (b.type === "heading" || b.type === "text") all.push(b.text);
    else if (b.type === "button" || b.type === "review") all.push(b.label);
    else if (b.type === "columns") all.push(b.left, b.right);
    else if (b.type === "image") all.push(b.cta, b.overlay?.label ?? "");
    else if (b.type === "video") all.push(b.label);
  }
  return keysIn(...all);
}

const fullName = (first?: string | null, last?: string | null) => [first, last].filter(Boolean).join(" ").trim();

/** Variables de la sede: datos de la clínica, fechas y los eventos o promociones que el correo nombra. */
export async function clinicVars(clinicId: string, keys: Set<string>): Promise<Record<string, string>> {
  const out: Record<string, string> = { ...dateVars() };
  if (Array.from(keys).some((k) => k.startsWith("clinica_"))) {
    const c = await prisma.clinic.findUnique({ where: { id: clinicId }, select: { address: true, city: true, phone: true, email: true, openingTime: true, closingTime: true, weeklyHours: true } });
    Object.assign(out, {
      clinica_direccion: c?.address ?? "",
      clinica_ciudad: c?.city ?? "",
      clinica_telefono: c?.phone ?? "",
      clinica_correo: c?.email ?? "",
      clinica_horario: c?.openingTime && c?.closingTime ? describeWeek(weekOf(c)) : "",
    });
  }
  const eventSlugs = new Set<string>();
  const promoSlugs = new Set<string>();
  keys.forEach((k) => {
    const [kind, slug] = k.split(".");
    if (kind === "evento" && slug) eventSlugs.add(slug);
    if (kind === "promo" && slug) promoSlugs.add(slug);
  });
  if (eventSlugs.size) {
    const events = await prisma.clinicEvent.findMany({ where: { clinicId, slug: { in: Array.from(eventSlugs) } }, select: { slug: true, title: true, startAt: true, endAt: true, locationText: true } });
    for (const e of events) Object.assign(out, eventValues({ ...e, location: e.locationText }));
  }
  if (promoSlugs.size) {
    const promos = await prisma.clinicPromotion.findMany({ where: { clinicId, slug: { in: Array.from(promoSlugs) } }, select: { slug: true, title: true, highlight: true, validUntil: true } });
    for (const p of promos) Object.assign(out, promoValues(p));
  }
  return out;
}

const CITA_KEYS = ["cita_fecha", "cita_fecha_corta", "cita_dia", "cita_hora", "cita_profesional", "ultima_visita"];

/** Variables de quien recibe: correo y, si es paciente (o un interesado ya convertido), su próxima cita. */
export async function personVars(clinicId: string, who: { kind: "patient" | "lead"; refId: string; email?: string | null }, keys: Set<string>): Promise<Record<string, string>> {
  const out: Record<string, string> = { correo: who.email ?? "" };
  if (!CITA_KEYS.some((k) => keys.has(k))) return out;
  for (const k of CITA_KEYS) out[k] = "";
  let patientId: string | null = who.kind === "patient" ? who.refId : null;
  if (who.kind === "lead") {
    const lead = await prisma.crmLead.findFirst({ where: { id: who.refId, clinicId }, select: { convertedPatientId: true } });
    patientId = lead?.convertedPatientId ?? null;
  }
  if (!patientId) return out;
  const now = new Date();
  const [next, last] = await Promise.all([
    prisma.appointment.findFirst({
      where: { clinicId, patientId, startAt: { gte: now }, status: { in: ["SCHEDULED", "CONFIRMED"] } },
      orderBy: { startAt: "asc" },
      select: { startAt: true, doctor: { select: { profile: { select: { firstName: true, lastName: true } } } } },
    }),
    keys.has("ultima_visita") ? prisma.appointment.findFirst({ where: { clinicId, patientId, startAt: { lt: now }, status: "COMPLETED" }, orderBy: { startAt: "desc" }, select: { startAt: true } }) : null,
  ]);
  if (next) {
    Object.assign(out, {
      cita_fecha: fmtFecha(next.startAt),
      cita_fecha_corta: fmtFechaCorta(next.startAt),
      cita_dia: fmtDia(next.startAt),
      cita_hora: fmtHora(next.startAt),
      cita_profesional: fullName(next.doctor.profile?.firstName, next.doctor.profile?.lastName),
    });
  }
  if (last) out.ultima_visita = fmtFechaSinDia(last.startAt);
  return out;
}

/** Datos de ejemplo de la persona (para el correo de prueba). */
export function samplePersonVars(): Record<string, string> {
  return Object.fromEntries(STATIC_VARS.filter((v) => v.group === "persona" || v.group === "cita").map((v) => [v.key, v.sample]));
}
