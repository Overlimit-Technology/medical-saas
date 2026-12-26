import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { describeWeek, weekOf } from "@/lib/clinic/hours";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import { eventErrorResponse } from "@/server/events/http";
import { dateVars, eventVarDefs, promoVarDefs, STATIC_VARS, type VarDef } from "@/lib/crm/emailVariables";
import { configuredAppOrigin } from "@/server/http/trustedOrigin";
import { reportError } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

/**
 * Catálogo de variables para el editor de correos: las fijas (con los datos reales de la sede como
 * ejemplo), los eventos próximos y las promociones vigentes, más enlaces listos (reserva, reseña,
 * página de cada evento o promoción). Sin datos de pacientes: los ejemplos de persona son ficticios.
 */
export async function GET(req: Request) {
  let clinicId: string;
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN", "SECRETARY", "DOCTOR"], "LEADS");
    clinicId = session.clinicId;
  } catch (error) {
    // Sin sesión o sin permiso no es una falla: no va al registro de errores.
    return eventErrorResponse(error, "No se pudieron cargar las variables.");
  }

  try {
    const now = new Date();

    const [clinic, events, promos] = await Promise.all([
      prisma.clinic.findUnique({
        where: { id: clinicId },
        select: { name: true, address: true, city: true, phone: true, email: true, openingTime: true, closingTime: true, weeklyHours: true, settings: { select: { bookingEnabled: true, bookingKey: true, googleReviewUrl: true } } },
      }),
      prisma.clinicEvent.findMany({
        where: { clinicId, status: "SCHEDULED", endAt: { gte: now } },
        orderBy: { startAt: "asc" },
        take: 20,
        select: { slug: true, title: true, startAt: true, endAt: true, locationText: true },
      }),
      prisma.clinicPromotion.findMany({
        where: { clinicId, archived: false, OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { slug: true, title: true, highlight: true, validUntil: true },
      }),
    ]);

    const real: Record<string, string> = {
      ...dateVars(now),
      clinica: clinic?.name ?? "",
      clinica_direccion: clinic?.address ?? "",
      clinica_ciudad: clinic?.city ?? "",
      clinica_telefono: clinic?.phone ?? "",
      clinica_correo: clinic?.email ?? "",
      clinica_horario: clinic?.openingTime && clinic?.closingTime ? describeWeek(weekOf(clinic)) : "",
    };
    const vars: VarDef[] = [
      ...STATIC_VARS.map((v) => (real[v.key] ? { ...v, sample: real[v.key] } : v)),
      ...events.flatMap((e) => eventVarDefs({ ...e, location: e.locationText })),
      ...promos.flatMap((p) => promoVarDefs(p)),
    ];

    const origin = configuredAppOrigin() ?? new URL(req.url).origin;
    const s = clinic?.settings;
    const links: Array<{ label: string; url: string; group: string }> = [];
    if (s?.bookingEnabled && s.bookingKey) links.push({ label: "Reserva online", url: `${origin}/reservar/${encodeURIComponent(s.bookingKey)}`, group: "La clínica" });
    if (s?.googleReviewUrl) links.push({ label: "Reseña en Google", url: s.googleReviewUrl, group: "La clínica" });
    for (const e of events) links.push({ label: e.title, url: `${origin}/e/${e.slug}`, group: "Eventos" });
    for (const p of promos) links.push({ label: p.title, url: `${origin}/p/${p.slug}`, group: "Promociones" });

    return NextResponse.json({ ok: true, vars, links });
  } catch (error) {
    console.error("[crm/email/variables] GET falló:", error);
    await reportError(error, { source: "api", route: "/api/crm/email/variables", status: 500 });
    return NextResponse.json({ ok: false, error: "No se pudieron cargar las variables." }, { status: 500 });
  }
}
