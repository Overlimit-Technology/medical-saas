import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { chileDateString } from "@/lib/chileTime";
import { BUILTIN_LISTS, CALL_OUTCOMES, matchesContact, type CallOutcome } from "@/lib/crm/contacts";
import type { SessionContext } from "@/server/auth/requireSession";
import { ContactsService } from "@/server/crm/ContactsService";

/**
 * Reportes del CRM (D-184): llamadas (desde las llamadas registradas en Contactos, que quedan como
 * tareas «Llamadas») y audiencia (crecimiento de interesados y pacientes, consentimientos, bajas y
 * listas). El reporte del embudo se calcula en la pantalla con los datos de Interesados.
 */

const DAY = 86_400_000;
/** Contestó (hubo conversación) vs. no contestó. */
const CONNECTED: CallOutcome[] = ["volver_a_llamar", "interesado", "agendo", "no_interesa"];

function weekKey(d: Date) {
  const day = chileDateString(d);
  const date = new Date(`${day}T12:00:00Z`);
  const dow = (date.getUTCDay() + 6) % 7; // lunes = 0
  return new Date(date.getTime() - dow * DAY).toISOString().slice(0, 10);
}

export class ReportsService {
  static async calls(session: SessionContext, days = 30) {
    const since = new Date(Date.now() - days * DAY);
    const tasks = await prisma.task.findMany({
      where: { clinicId: session.clinicId, type: "CALL", status: "DONE", completedAt: { gte: since }, tags: { array_contains: ["Llamadas"] } },
      select: { title: true, completedAt: true, completedById: true, leadId: true, patientId: true },
      orderBy: { completedAt: "asc" },
      take: 5000,
    });
    const labelToKey = new Map(CALL_OUTCOMES.map((o) => [o.label.toLowerCase(), o.key]));
    const outcomeOf = (title: string): CallOutcome | null => {
      const tail = title.split(":").pop()?.trim().toLowerCase() ?? "";
      return labelToKey.get(tail) ?? null;
    };
    const byOutcome = Object.fromEntries(CALL_OUTCOMES.map((o) => [o.key, 0])) as Record<CallOutcome, number>;
    const agents = new Map<string, { total: number; connected: number }>();
    const dayKeys = Array.from({ length: days }, (_, i) => chileDateString(new Date(since.getTime() + (i + 1) * DAY)));
    const byDay = new Map(dayKeys.map((d) => [d, { total: 0, connected: 0 }]));
    let connected = 0;
    for (const t of tasks) {
      const o = outcomeOf(t.title);
      if (o) byOutcome[o]++;
      const isConn = o ? CONNECTED.includes(o) : false;
      if (isConn) connected++;
      const a = agents.get(t.completedById ?? "") ?? { total: 0, connected: 0 };
      a.total++;
      if (isConn) a.connected++;
      agents.set(t.completedById ?? "", a);
      const d = byDay.get(chileDateString(t.completedAt!));
      if (d) {
        d.total++;
        if (isConn) d.connected++;
      }
    }
    const users = await prisma.user.findMany({ where: { id: { in: Array.from(agents.keys()).filter(Boolean) } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } });
    const nameOf = (id: string) => {
      const u = users.find((x) => x.id === id);
      return u ? (u.profile ? `${u.profile.firstName} ${u.profile.lastName}`.trim() : u.email) : "Sin registrar";
    };
    return {
      total: tasks.length,
      connected,
      contacts: new Set(tasks.map((t) => t.leadId ?? t.patientId ?? "")).size,
      byOutcome: CALL_OUTCOMES.map((o) => ({ key: o.key, label: o.label, count: byOutcome[o.key] })),
      byAgent: Array.from(agents, ([id, a]) => ({ name: nameOf(id), ...a })).sort((x, y) => y.total - x.total),
      byDay: Array.from(byDay, ([day, v]) => ({ day, ...v })),
    };
  }

  static async audience(session: SessionContext, weeks = 12) {
    const since = new Date(Date.now() - weeks * 7 * DAY);
    const withPatients = hasPermission(session.role, session.permissions, "PATIENTS", session.isSuperAdmin);
    const [leads, patients, data] = await Promise.all([
      prisma.crmLead.findMany({ where: { clinicId: session.clinicId, createdAt: { gte: since } }, select: { createdAt: true } }),
      withPatients ? prisma.patient.findMany({ where: { clinicId: session.clinicId, createdAt: { gte: since } }, select: { createdAt: true } }) : Promise.resolve([]),
      ContactsService.list({ userId: session.userId, role: session.role, permissions: session.permissions, isSuperAdmin: session.isSuperAdmin, clinicId: session.clinicId }),
    ]);
    const keys = Array.from({ length: weeks }, (_, i) => weekKey(new Date(since.getTime() + (i + 1) * 7 * DAY)));
    const rows = new Map(keys.map((k) => [k, { week: k, leads: 0, patients: 0, consents: 0, optOuts: 0 }]));
    for (const l of leads) {
      const r = rows.get(weekKey(l.createdAt));
      if (r) r.leads++;
    }
    for (const p of patients) {
      const r = rows.get(weekKey(p.createdAt));
      if (r) r.patients++;
    }
    for (const c of data.contacts) {
      if (!c.consentAt) continue;
      const r = rows.get(weekKey(new Date(c.consentAt)));
      if (!r) continue;
      if (c.consent === true) r.consents++;
      if (c.consent === false) r.optOuts++;
    }
    const now = new Date();
    const lists = [
      ...BUILTIN_LISTS.map((l) => ({ name: l.name, count: data.contacts.filter((c) => matchesContact(c, l.filters, now)).length, saved: false })),
      ...data.lists.map((l) => ({ name: l.name, count: data.contacts.filter((c) => matchesContact(c, l.filters, now)).length, saved: true })),
    ];
    return {
      totals: {
        contacts: data.contacts.length,
        consent: data.contacts.filter((c) => c.consent === true).length,
        optOut: data.contacts.filter((c) => c.consent === false).length,
        unknown: data.contacts.filter((c) => c.consent === null).length,
        withEmail: data.contacts.filter((c) => c.email).length,
      },
      weeks: Array.from(rows.values()),
      lists,
    };
  }
}
