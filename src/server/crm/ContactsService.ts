import type { Prisma, TaskType } from "@prisma/client";
import { FlowEngine } from "@/server/crm/flows/FlowEngine";
import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/permissions";
import { parseChannelConsent, type ConsentChannel } from "@/lib/crm/contacts";
import { chileDateString } from "@/lib/chileTime";
import { engagementScore, engagementTier, leadEngagementEvents, type EngagementEvent } from "@/lib/crm/engagement";
import {
  CALL_OUTCOME_LABEL,
  contactKey,
  normalizeEmail,
  normalizePhone,
  parseContactKey,
  type CallOutcome,
  type ContactDTO,
  type ContactFilters,
  type Lifecycle,
  ageFrom,
  sexOf,
} from "@/lib/crm/contacts";
import { AuditService } from "@/server/audit/AuditService";
import { dueFrom } from "@/server/tareas/TareasService";
import { LeadsService } from "@/server/leads/LeadsService";

/**
 * Contactos del CRM (fase 1): interesados + pacientes en un directorio de contactabilidad.
 * - Los pacientes solo aparecen con el permiso PATIENTS, y nunca con datos clínicos.
 * - Un interesado convertido se muestra una vez, como paciente (con su origen y etiquetas).
 * - Ciclo de vida y puntuación se calculan al leer (no se guardan): nunca quedan desactualizados.
 * Cambios de consentimiento, exportaciones e importaciones quedan en AuditLog (solo ids y cifras).
 */

export type ContactsSession = { userId: string; role: string; permissions: string[]; isSuperAdmin: boolean; clinicId: string };

const DAY = 86_400_000;
const MAX_PATIENTS = 5000;
const MAX_LEADS = 5000;
const canPatients = (s: ContactsSession) => hasPermission(s.role, s.permissions, "PATIENTS", s.isSuperAdmin === true);
const audit = (event: string, s: ContactsSession, detail: string) =>
  AuditService.log(event, s.userId, `clinic=${s.clinicId} ${detail}`).catch((e) => console.error("[audit]", e));

const stageKind = (name: string) => {
  const n = name.toLowerCase();
  return n.includes("ganad") ? "won" : n.includes("perdid") ? "lost" : "open";
};

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const latest = (...dates: Array<Date | string | null | undefined>) => {
  let best: number | null = null;
  for (const d of dates) {
    if (!d) continue;
    const t = typeof d === "string" ? Date.parse(d) : d.getTime();
    if (Number.isFinite(t) && (best === null || t > best)) best = t;
  }
  return best === null ? null : new Date(best).toISOString();
};
const asTags = (v: Prisma.JsonValue | null | undefined): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const cleanTag = (t: string) => t.trim().replace(/\s+/g, " ").slice(0, 40);

export class ContactsService {
  static async list(s: ContactsSession, now = new Date()) {
    const withPatients = canPatients(s);
    const since24m = new Date(now.getTime() - 730 * DAY);
    const since180 = new Date(now.getTime() - 180 * DAY);
    const since12m = new Date(now.getTime() - 365 * DAY);

    await LeadsService.ensureDefaultPipeline(s.clinicId);
    const [columns, leads, patients, visits, upcoming, recentAppts, registrations, lists] = await Promise.all([
      prisma.leadColumn.findMany({
        where: { clinicId: s.clinicId },
        select: { id: true, name: true, color: true, position: true, pipelineId: true, pipeline: { select: { name: true } } },
      }),
      prisma.crmLead.findMany({
        where: { clinicId: s.clinicId, archived: false },
        select: {
          id: true, name: true, phone: true, email: true, channel: true, tags: true, createdAt: true, columnId: true,
          converted: true, convertedPatientId: true, followUpDate: true, communicationsConsent: true, communicationsConsentAt: true, channelConsent: true, customFields: true,
          messages: { select: { direction: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 60 },
          notes: { select: { createdAt: true }, orderBy: { createdAt: "desc" }, take: 60 },
          activities: { select: { type: true, toValue: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 60 },
        },
        orderBy: { createdAt: "desc" },
        take: MAX_LEADS,
      }),
      withPatients
        ? prisma.patient.findMany({
            where: { clinicId: s.clinicId },
            select: {
              id: true, firstName: true, lastName: true, phone: true, email: true, isActive: true, createdAt: true, crmTags: true, crmFields: true, communicationsConsent: true, communicationsConsentAt: true, channelConsent: true,
              // Segmentación (D-211): solo datos administrativos.
              birthDate: true, gender: true, city: true,
            },
            orderBy: { createdAt: "desc" },
            take: MAX_PATIENTS,
          })
        : Promise.resolve([]),
      withPatients
        ? prisma.appointment.groupBy({
            by: ["patientId"],
            where: { clinicId: s.clinicId, status: "COMPLETED", startAt: { gte: since24m, lte: now } },
            _count: { _all: true },
            _max: { startAt: true },
          })
        : Promise.resolve([]),
      withPatients
        ? prisma.appointment.groupBy({
            by: ["patientId"],
            where: { clinicId: s.clinicId, status: { in: ["SCHEDULED", "CONFIRMED"] }, startAt: { gt: now } },
            _min: { startAt: true },
          })
        : Promise.resolve([]),
      withPatients
        ? prisma.appointment.findMany({
            where: { clinicId: s.clinicId, createdAt: { gte: since180 } },
            select: { patientId: true, createdAt: true, startAt: true, status: true },
            take: 20000,
          })
        : Promise.resolve([]),
      prisma.clinicEventRegistration.findMany({
        where: { clinicId: s.clinicId, createdAt: { gte: since180 } },
        select: { patientId: true, leadId: true, createdAt: true },
        take: 20000,
      }),
      prisma.crmSmartList.findMany({
        where: { clinicId: s.clinicId, scope: "contacts" },
        orderBy: { createdAt: "asc" },
        select: { id: true, name: true, filters: true, createdById: true },
      }),
    ]);

    // Segmentación (D-211): inasistencias y lo pagado en la caja en 12 meses, por paciente.
    const [noShows, paid] = withPatients
      ? await Promise.all([
          prisma.appointment.groupBy({
            by: ["patientId"],
            where: { clinicId: s.clinicId, status: "NO_SHOW", startAt: { gte: since12m, lte: now } },
            _count: { _all: true },
          }),
          prisma.sale.groupBy({
            by: ["patientId"],
            where: { clinicId: s.clinicId, patientId: { not: null }, status: { notIn: ["VOIDED", "REFUNDED"] }, createdAt: { gte: since12m } },
            _sum: { paidTotal: true },
          }),
        ])
      : [[], []];
    const noShowBy = new Map(noShows.map((r) => [r.patientId, r._count._all]));
    const paidBy = new Map(paid.map((r) => [r.patientId ?? "", r._sum.paidTotal ?? 0]));

    // Etapas: tipo y lugar entre las abiertas de su embudo (para "calificado").
    const byPipeline = new Map<string, typeof columns>();
    for (const c of columns) {
      const k = c.pipelineId ?? "";
      byPipeline.set(k, [...(byPipeline.get(k) ?? []), c]);
    }
    const openIndex = new Map<string, number>();
    for (const cols of Array.from(byPipeline.values())) {
      cols.filter((c) => stageKind(c.name) === "open").sort((a, b) => a.position - b.position).forEach((c, i) => openIndex.set(c.id, i));
    }
    const columnById = new Map(columns.map((c) => [c.id, c]));

    const visitBy = new Map(visits.map((v) => [v.patientId, { count: v._count._all, last: v._max.startAt }]));
    const nextBy = new Map(upcoming.map((u) => [u.patientId, u._min.startAt]));
    const apptEvents = new Map<string, EngagementEvent[]>();
    const lastBooking = new Map<string, Date>();
    for (const a of recentAppts) {
      const list = apptEvents.get(a.patientId) ?? [];
      list.push({ kind: "appointmentBooked", at: a.createdAt });
      if (a.status === "COMPLETED" && a.startAt <= now) list.push({ kind: "appointmentAttended", at: a.startAt });
      apptEvents.set(a.patientId, list);
      if (!lastBooking.has(a.patientId) || a.createdAt > lastBooking.get(a.patientId)!) lastBooking.set(a.patientId, a.createdAt);
    }
    const signups = new Map<string, Date[]>();
    for (const r of registrations) {
      for (const key of [r.patientId ? contactKey("patient", r.patientId) : null, r.leadId ? contactKey("lead", r.leadId) : null]) {
        if (key) signups.set(key, [...(signups.get(key) ?? []), r.createdAt]);
      }
    }

    // Interesados convertidos cuyo paciente se ve: se fusionan en el paciente.
    const patientIds = new Set(patients.map((p) => p.id));
    const leadOfPatient = new Map<string, (typeof leads)[number]>();
    for (const l of leads) if (l.convertedPatientId && patientIds.has(l.convertedPatientId)) leadOfPatient.set(l.convertedPatientId, l);

    const contacts: ContactDTO[] = [];

    // Aperturas y clics de campañas de correo de los últimos 6 meses (D-181).
    const emailEv = new Map<string, EngagementEvent[]>();
    const engaged = await prisma.crmEmailRecipient.findMany({
      where: { campaign: { clinicId: s.clinicId }, OR: [{ openedAt: { gte: since180 } }, { clickedAt: { gte: since180 } }] },
      select: { kind: true, refId: true, openedAt: true, clickedAt: true },
      take: 5000,
    });
    for (const r of engaged) {
      const k = contactKey(r.kind === "patient" ? "patient" : "lead", r.refId);
      const list = emailEv.get(k) ?? [];
      if (r.openedAt) list.push({ kind: "emailOpened", at: r.openedAt });
      if (r.clickedAt) list.push({ kind: "emailClicked", at: r.clickedAt });
      emailEv.set(k, list);
    }
    const fieldsOf = (v: Prisma.JsonValue | undefined) =>
      v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => typeof x === "string" || typeof x === "number").map(([k, x]) => [k, String(x)])) : {};

    for (const p of patients) {
      const lead = leadOfPatient.get(p.id);
      const v = visitBy.get(p.id);
      const next = nextBy.get(p.id) ?? null;
      const lastVisit = v?.last ?? null;
      const recentVisit = lastVisit && now.getTime() - lastVisit.getTime() <= 365 * DAY;
      const lifecycle: Lifecycle = !p.isActive
        ? "inactivo"
        : (v?.count ?? 0) >= 2 && recentVisit
          ? "recurrente"
          : !next && ((lastVisit && !recentVisit) || (!lastVisit && now.getTime() - p.createdAt.getTime() > 365 * DAY))
            ? "inactivo"
            : "paciente";
      const key = contactKey("patient", p.id);
      const events: EngagementEvent[] = [
        ...(apptEvents.get(p.id) ?? []),
        ...(signups.get(key) ?? []).map((at) => ({ kind: "eventSignup" as const, at })),
        ...(lead ? leadEngagementEvents(lead) : []),
        ...(emailEv.get(key) ?? []),
        ...(lead ? emailEv.get(contactKey("lead", lead.id)) ?? [] : []),
      ];
      const score = engagementScore(events, now);
      const leadTouch = lead ? latest(lead.messages[0]?.createdAt, lead.notes[0]?.createdAt) : null;
      contacts.push({
        key,
        kind: "patient",
        leadId: lead?.id ?? null,
        patientId: p.id,
        name: `${p.firstName} ${p.lastName}`.trim(),
        phone: p.phone ?? lead?.phone ?? "",
        email: p.email ?? lead?.email ?? "",
        tags: Array.from(new Set([...asTags(p.crmTags), ...(lead ? asTags(lead.tags) : [])])),
        consent: p.communicationsConsent,
        consentAt: iso(p.communicationsConsentAt),
        channels: parseChannelConsent(p.channelConsent),
        lifecycle,
        score,
        tier: engagementTier(score),
        lastTouchAt: latest(lastVisit && lastVisit <= now ? lastVisit : null, lastBooking.get(p.id), leadTouch),
        createdAt: (lead && lead.createdAt < p.createdAt ? lead.createdAt : p.createdAt).toISOString(),
        channel: lead?.channel ?? null,
        stage: null,
        visits: v?.count ?? 0,
        lastVisitAt: iso(lastVisit),
        nextVisitAt: iso(next),
        followUpDate: null,
        dup: [],
        fields: { ...(lead ? fieldsOf(lead.customFields) : {}), ...fieldsOf(p.crmFields) },
        segment: {
          age: ageFrom(p.birthDate, now),
          sex: sexOf(p.gender),
          city: p.city?.trim() || null,
          birthMonth: p.birthDate ? p.birthDate.getUTCMonth() + 1 : null,
          noShows12m: noShowBy.get(p.id) ?? 0,
          paid12m: paidBy.get(p.id) ?? 0,
        },
      });
    }

    for (const l of leads) {
      if (l.convertedPatientId && leadOfPatient.get(l.convertedPatientId)?.id === l.id) continue;
      const col = columnById.get(l.columnId);
      const kind = col ? stageKind(col.name) : "open";
      const lifecycle: Lifecycle = l.converted
        ? "paciente"
        : kind === "lost"
          ? "inactivo"
          : kind === "won" || (openIndex.get(l.columnId) ?? 0) >= 1
            ? "calificado"
            : "interesado";
      const key = contactKey("lead", l.id);
      const events = [...leadEngagementEvents(l), ...(signups.get(key) ?? []).map((at) => ({ kind: "eventSignup" as const, at })), ...(emailEv.get(key) ?? [])];
      const score = engagementScore(events, now);
      contacts.push({
        key,
        kind: "lead",
        leadId: l.id,
        patientId: l.convertedPatientId,
        name: l.name.trim() || "Sin nombre",
        phone: l.phone,
        email: l.email,
        tags: asTags(l.tags),
        consent: l.communicationsConsent,
        consentAt: iso(l.communicationsConsentAt),
        channels: parseChannelConsent(l.channelConsent),
        lifecycle,
        score,
        tier: engagementTier(score),
        lastTouchAt: latest(l.messages[0]?.createdAt, l.notes[0]?.createdAt),
        createdAt: l.createdAt.toISOString(),
        channel: l.channel,
        stage: col ? { name: col.name, color: col.color, pipeline: col.pipeline?.name ?? null } : null,
        visits: 0,
        lastVisitAt: null,
        nextVisitAt: null,
        followUpDate: iso(l.followUpDate),
        dup: [],
        fields: fieldsOf(l.customFields),
        segment: null,
      });
    }

    // Posibles duplicados: mismo teléfono (últimos 9 dígitos) o mismo correo.
    const groups = new Map<string, string[]>();
    for (const c of contacts) {
      const phone = normalizePhone(c.phone);
      const email = normalizeEmail(c.email);
      if (phone) groups.set(`p:${phone}`, [...(groups.get(`p:${phone}`) ?? []), c.key]);
      if (email) groups.set(`e:${email}`, [...(groups.get(`e:${email}`) ?? []), c.key]);
    }
    const dupOf = new Map<string, Set<string>>();
    for (const keys of Array.from(groups.values())) {
      if (keys.length < 2) continue;
      for (const k of keys) {
        const set = dupOf.get(k) ?? new Set<string>();
        for (const other of keys) if (other !== k) set.add(other);
        dupOf.set(k, set);
      }
    }
    for (const c of contacts) c.dup = Array.from(dupOf.get(c.key) ?? []);

    contacts.sort((a, b) => (b.lastTouchAt ?? b.createdAt).localeCompare(a.lastTouchAt ?? a.createdAt));

    return {
      contacts,
      tags: Array.from(new Set(contacts.flatMap((c) => c.tags))).sort((a, b) => a.localeCompare(b)),
      channels: Array.from(new Set(contacts.map((c) => c.channel).filter((x): x is string => Boolean(x)))).sort(),
      cities: Array.from(new Set(contacts.map((c) => c.segment?.city).filter((x): x is string => Boolean(x)))).sort((a, b) => a.localeCompare(b, "es")),
      canPatients: withPatients,
      truncated: leads.length >= MAX_LEADS || patients.length >= MAX_PATIENTS,
      lists: lists.map((l) => ({ id: l.id, name: l.name, filters: (l.filters ?? {}) as ContactFilters, mine: l.createdById === s.userId })),
    };
  }

  /** Separa las claves en interesados y pacientes de la sede (los pacientes, solo con PATIENTS). */
  private static async resolve(s: ContactsSession, keys: string[]) {
    const parsed = keys.map(parseContactKey).filter((k): k is NonNullable<ReturnType<typeof parseContactKey>> => k !== null);
    const leadIds = Array.from(new Set(parsed.filter((k) => k.kind === "lead").map((k) => k.id)));
    const patientIds = Array.from(new Set(parsed.filter((k) => k.kind === "patient").map((k) => k.id)));
    if (patientIds.length && !canPatients(s)) throw new Error("Acceso denegado.");
    const [leads, patients] = await Promise.all([
      leadIds.length ? prisma.crmLead.findMany({ where: { clinicId: s.clinicId, id: { in: leadIds } }, select: { id: true, tags: true } }) : Promise.resolve([]),
      patientIds.length ? prisma.patient.findMany({ where: { clinicId: s.clinicId, id: { in: patientIds } }, select: { id: true, crmTags: true } }) : Promise.resolve([]),
    ]);
    if (leads.length !== leadIds.length || patients.length !== patientIds.length) throw new Error("Algunos contactos no son de esta sede.");
    return { leads, patients };
  }

  /** Etiquetas en lote (Seedly "Add/Remove tag"). */
  static async updateTags(s: ContactsSession, keys: string[], add: string[], remove: string[]) {
    const plus = Array.from(new Set(add.map(cleanTag).filter(Boolean)));
    const minus = new Set(remove.map(cleanTag).filter(Boolean));
    if (!plus.length && !minus.size) throw new Error("Elige qué etiqueta agregar o quitar.");
    const { leads, patients } = await ContactsService.resolve(s, keys.slice(0, 500));
    const next = (current: Prisma.JsonValue) => Array.from(new Set([...asTags(current).filter((t) => !minus.has(t)), ...plus])).slice(0, 30);
    await prisma.$transaction([
      ...leads.map((l) => prisma.crmLead.update({ where: { id: l.id }, data: { tags: next(l.tags) } })),
      ...patients.map((p) => prisma.patient.update({ where: { id: p.id }, data: { crmTags: next(p.crmTags) } })),
    ]);
    // Disparador «Se agrega una etiqueta» (D-179): solo interesados y solo etiquetas que no tenían.
    for (const l of leads) {
      const had = new Set(asTags(l.tags).map((t) => t.toLowerCase()));
      for (const tag of plus) if (!had.has(tag.toLowerCase())) await FlowEngine.emit(s.clinicId, { type: "tag_added", tag }, l.id);
    }
    return { updated: leads.length + patients.length };
  }

  /** Consentimiento de comunicaciones (Ley 19.628 / 21.719): queda la fecha y el registro en AuditLog. */
  static async setConsent(s: ContactsSession, key: string, consent: boolean | null) {
    const k = parseContactKey(key);
    if (!k) throw new Error("Contacto inválido.");
    const data = { communicationsConsent: consent, communicationsConsentAt: consent === null ? null : new Date() };
    if (k.kind === "patient") {
      if (!canPatients(s)) throw new Error("Acceso denegado.");
      const r = await prisma.patient.updateMany({ where: { id: k.id, clinicId: s.clinicId }, data });
      if (!r.count) throw new Error("Contacto no encontrado.");
    } else {
      const r = await prisma.crmLead.updateMany({ where: { id: k.id, clinicId: s.clinicId }, data });
      if (!r.count) throw new Error("Contacto no encontrado.");
    }
    await audit("crm.consent", s, `${k.kind}=${k.id} consentimiento=${consent === null ? "sin_respuesta" : consent}`);
    return { consent, consentAt: data.communicationsConsentAt?.toISOString() ?? null };
  }

  /**
   * Consentimiento por canal (correo, WhatsApp, SMS, llamadas) de un interesado o, desde PS12, de un paciente.
   * Un «no» en un canal bloquea ese canal para todo envío, incluso los avisos de citas (MessagingService).
   */
  static async setChannelConsent(s: ContactsSession, key: string, channel: ConsentChannel, granted: boolean) {
    const k = parseContactKey(key);
    if (!k) throw new Error("Contacto no encontrado.");
    if (k.kind === "patient") {
      const patient = await prisma.patient.findFirst({ where: { id: k.id, clinicId: s.clinicId }, select: { id: true, channelConsent: true } });
      if (!patient) throw new Error("Contacto no encontrado.");
      const channels = { ...parseChannelConsent(patient.channelConsent), [channel]: granted };
      await prisma.patient.update({ where: { id: patient.id }, data: { channelConsent: channels as Prisma.InputJsonObject } });
      await audit("crm.consent.canal", s, `patient=${k.id} canal=${channel} consentimiento=${granted}`);
      return { channels };
    }
    const lead = await prisma.crmLead.findFirst({ where: { id: k.id, clinicId: s.clinicId }, select: { id: true, channelConsent: true } });
    if (!lead) throw new Error("Contacto no encontrado.");
    const channels = { ...parseChannelConsent(lead.channelConsent), [channel]: granted };
    await prisma.crmLead.update({ where: { id: lead.id }, data: { channelConsent: channels as Prisma.InputJsonObject } });
    await audit("crm.consent.canal", s, `lead=${k.id} canal=${channel} consentimiento=${granted}`);
    return { channels };
  }

  /** La pantalla arma el CSV con lo que ya ve; aquí solo queda el registro de quién exportó cuánto. */
  static async logExport(s: ContactsSession, count: number, list: string) {
    await audit("crm.contacts.export", s, `contactos=${count} lista=${list.slice(0, 60).replace(/\s+/g, "_")}`);
  }

  /**
   * Importar (CSV ya leído en la pantalla): cada fila entra como interesado en la primera etapa del
   * embudo principal, con la etiqueta "Importado". Se salta quien ya existe (mismo teléfono o correo).
   */
  static async importLeads(s: ContactsSession, rows: Array<{ name: string; phone?: string; email?: string; channel?: string; tags?: string[] }>, userName: string | null) {
    const pipelineId = await LeadsService.ensureDefaultPipeline(s.clinicId);
    const first = await prisma.leadColumn.findFirst({ where: { clinicId: s.clinicId, pipelineId }, orderBy: { position: "asc" }, select: { id: true, name: true } });
    if (!first) throw new Error("Falta crear las etapas de venta en Configuración.");
    const [leads, patients] = await Promise.all([
      prisma.crmLead.findMany({ where: { clinicId: s.clinicId }, select: { phone: true, email: true } }),
      prisma.patient.findMany({ where: { clinicId: s.clinicId }, select: { phone: true, email: true } }),
    ]);
    const known = new Set<string>();
    for (const c of [...leads, ...patients]) {
      const p = normalizePhone(c.phone);
      const e = normalizeEmail(c.email);
      if (p) known.add(`p:${p}`);
      if (e) known.add(`e:${e}`);
    }
    const channels = new Set(["instagram", "whatsapp", "facebook", "telegram", "tiktok", "email", "phone", "website", "referral", "other"]);
    const skipped: Array<{ row: number; reason: string }> = [];
    const toCreate: Prisma.CrmLeadCreateManyInput[] = [];
    rows.slice(0, 1000).forEach((r, i) => {
      const name = (r.name ?? "").trim().slice(0, 120);
      const phone = (r.phone ?? "").trim().slice(0, 40);
      const email = (r.email ?? "").trim().toLowerCase().slice(0, 160);
      if (!name) return void skipped.push({ row: i + 1, reason: "Sin nombre" });
      const p = normalizePhone(phone);
      const e = normalizeEmail(email);
      if (!p && !e) return void skipped.push({ row: i + 1, reason: "Sin teléfono ni correo" });
      if ((p && known.has(`p:${p}`)) || (e && known.has(`e:${e}`))) return void skipped.push({ row: i + 1, reason: "Ya existe" });
      if (p) known.add(`p:${p}`);
      if (e) known.add(`e:${e}`);
      const channel = (r.channel ?? "").trim().toLowerCase();
      toCreate.push({
        clinicId: s.clinicId,
        columnId: first.id,
        name,
        phone,
        email: e ?? "",
        channel: channels.has(channel) ? channel : "other",
        tags: Array.from(new Set(["Importado", ...(r.tags ?? []).map(cleanTag).filter(Boolean)])).slice(0, 20),
      });
    });
    const created = toCreate.length ? await prisma.crmLead.createManyAndReturn({ data: toCreate, select: { id: true } }) : [];
    if (created.length) {
      await prisma.crmLeadActivity.createMany({ data: created.map((l) => ({ leadId: l.id, type: "created", toValue: first.name, userName: userName ?? "Importación" })) });
    }
    await audit("crm.contacts.import", s, `creados=${created.length} omitidos=${skipped.length}`);
    return { created: created.length, skipped };
  }

  /**
   * Resultado de una llamada en cola (Seedly "Dialer"): queda como tarea hecha en Seguimiento y, si es
   * interesado, como nota en su ficha. "Volver a llamar" crea la próxima llamada; "Le interesa" avanza
   * de etapa y "No le interesa" lo pasa a Perdido.
   */
  static async logCall(s: ContactsSession, input: { key: string; outcome: CallOutcome; note?: string | null; callbackDays?: number | null }, userName: string | null) {
    const k = parseContactKey(input.key);
    if (!k) throw new Error("Contacto inválido.");
    const label = CALL_OUTCOME_LABEL[input.outcome];
    if (!label) throw new Error("Resultado inválido.");
    const note = input.note?.trim().slice(0, 500) || null;
    let name = "";
    let leadId: string | null = null;
    let patientId: string | null = null;
    let moved: string | null = null;

    if (k.kind === "patient") {
      if (!canPatients(s)) throw new Error("Acceso denegado.");
      const p = await prisma.patient.findFirst({ where: { id: k.id, clinicId: s.clinicId }, select: { id: true, firstName: true, lastName: true } });
      if (!p) throw new Error("Contacto no encontrado.");
      name = `${p.firstName} ${p.lastName.charAt(0)}.`.trim();
      patientId = p.id;
    } else {
      const l = await prisma.crmLead.findFirst({ where: { id: k.id, clinicId: s.clinicId }, select: { id: true, name: true, columnId: true, column: { select: { pipelineId: true, position: true } } } });
      if (!l) throw new Error("Contacto no encontrado.");
      name = l.name.trim() || "Interesado";
      leadId = l.id;
      await prisma.crmLeadNote.create({ data: { leadId: l.id, text: `Llamada: ${label}.${note ? ` ${note}` : ""}` } });
      // Avanzar o cerrar en su propio embudo.
      if (input.outcome === "interesado" || input.outcome === "no_interesa") {
        const stages = await prisma.leadColumn.findMany({ where: { clinicId: s.clinicId, pipelineId: l.column.pipelineId }, orderBy: { position: "asc" }, select: { id: true, name: true } });
        const target =
          input.outcome === "no_interesa"
            ? stages.find((c) => stageKind(c.name) === "lost")
            : (() => {
                const open = stages.filter((c) => stageKind(c.name) === "open");
                const i = open.findIndex((c) => c.id === l.columnId);
                return i >= 0 ? open[i + 1] ?? stages.find((c) => stageKind(c.name) === "won") : undefined;
              })();
        if (target && target.id !== l.columnId) {
          await LeadsService.updateLead(s.clinicId, l.id, { columnId: target.id }, userName ?? undefined);
          moved = target.name;
        }
      }
      if (input.outcome === "volver_a_llamar" || input.outcome === "no_contesta") {
        const days = input.outcome === "no_contesta" ? 1 : Math.min(60, Math.max(1, input.callbackDays ?? 2));
        await prisma.crmLead.update({ where: { id: l.id }, data: { followUpDate: new Date(`${chileDateString(new Date(Date.now() + days * DAY))}T00:00:00.000Z`) } });
      }
    }

    // Registro en Seguimiento: la llamada hecha y, si corresponde, la próxima.
    const base = {
      clinicId: s.clinicId,
      type: "CALL" as TaskType,
      origin: "MANUAL" as const,
      createdById: s.userId,
      assignedToUserId: s.userId,
      leadId,
      patientId,
      requiredPermission: leadId ? "LEADS" : null,
      tags: ["Llamadas"],
    };
    const done = await prisma.task.create({
      data: { ...base, title: `Llamada a ${name}: ${label}`.slice(0, 200), notes: note, status: "DONE", completedAt: new Date(), completedById: s.userId, ...dueFrom(chileDateString(new Date()), null) },
      select: { id: true },
    });
    let next: { id: string } | null = null;
    if (input.outcome === "volver_a_llamar") {
      const days = Math.min(60, Math.max(1, input.callbackDays ?? 2));
      next = await prisma.task.create({
        data: { ...base, title: `Volver a llamar a ${name}`.slice(0, 200), notes: note, ...dueFrom(chileDateString(new Date(Date.now() + days * DAY)), null) },
        select: { id: true },
      });
    }
    await audit("crm.call", s, `${k.kind}=${k.id} resultado=${input.outcome} tarea=${done.id}${next ? ` proxima=${next.id}` : ""}`);
    return { ok: true, moved, nextTaskId: next?.id ?? null };
  }

  // ── Listas guardadas ──────────────────────────────────────────────────────

  static async createList(s: ContactsSession, name: string, filters: ContactFilters) {
    const count = await prisma.crmSmartList.count({ where: { clinicId: s.clinicId, scope: "contacts" } });
    if (count >= 50) throw new Error("La sede ya tiene 50 listas. Elimina alguna antes de crear otra.");
    const l = await prisma.crmSmartList.create({
      data: { clinicId: s.clinicId, name, scope: "contacts", filters: filters as Prisma.InputJsonValue, createdById: s.userId },
      select: { id: true, name: true, filters: true, createdById: true },
    });
    return { id: l.id, name: l.name, filters: l.filters as ContactFilters, mine: true };
  }

  static async updateList(s: ContactsSession, id: string, patch: { name?: string; filters?: ContactFilters }) {
    const r = await prisma.crmSmartList.updateMany({
      where: { id, clinicId: s.clinicId },
      data: { ...(patch.name ? { name: patch.name } : {}), ...(patch.filters ? { filters: patch.filters as Prisma.InputJsonValue } : {}) },
    });
    if (!r.count) throw new Error("Lista no encontrada.");
  }

  static async deleteList(s: ContactsSession, id: string) {
    const r = await prisma.crmSmartList.deleteMany({ where: { id, clinicId: s.clinicId } });
    if (!r.count) throw new Error("Lista no encontrada.");
  }

  // ─── Campos personalizados (D-181) ─────────────────────────────────────────
  static async fieldDefs(s: ContactsSession) {
    const rows = await prisma.crmCustomField.findMany({ where: { clinicId: s.clinicId }, orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
    return rows.map((r) => ({ id: r.id, key: r.key, label: r.label, type: r.type as "text" | "number" | "date" | "select", options: Array.isArray(r.options) ? (r.options as string[]) : [] }));
  }

  /** Reemplaza las definiciones (solo administración). Los valores guardados de campos borrados se conservan ocultos. */
  static async saveFieldDefs(s: ContactsSession, defs: Array<{ key?: string; label: string; type: string; options?: string[] }>) {
    if (!(s.role === "ADMIN" || s.isSuperAdmin)) throw new Error("Solo administración puede cambiar los campos.");
    const clean = defs.slice(0, 30).map((d, i) => {
      const label = d.label.trim().slice(0, 40);
      if (!label) throw new Error("Cada campo necesita un nombre.");
      const type = ["text", "number", "date", "select"].includes(d.type) ? d.type : "text";
      const key = (d.key || label).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || `campo_${i + 1}`;
      const options = type === "select" ? (d.options ?? []).map((o) => o.trim().slice(0, 40)).filter(Boolean).slice(0, 20) : [];
      if (type === "select" && !options.length) throw new Error(`Agrega opciones a «${label}».`);
      return { key, label, type, options, position: i };
    });
    if (new Set(clean.map((c) => c.key)).size !== clean.length) throw new Error("Hay dos campos con el mismo nombre.");
    await prisma.$transaction([
      prisma.crmCustomField.deleteMany({ where: { clinicId: s.clinicId, key: { notIn: clean.map((c) => c.key) } } }),
      ...clean.map((c) =>
        prisma.crmCustomField.upsert({
          where: { clinicId_key: { clinicId: s.clinicId, key: c.key } },
          create: { clinicId: s.clinicId, ...c },
          update: { label: c.label, type: c.type, options: c.options, position: c.position },
        }),
      ),
    ]);
    audit("crm.fields.update", s, `count=${clean.length}`);
    return this.fieldDefs(s);
  }

  static async setFieldValues(s: ContactsSession, key: string, values: Record<string, string>) {
    const defs = await this.fieldDefs(s);
    const allowed = new Map(defs.map((d) => [d.key, d]));
    const clean: Record<string, string> = {};
    for (const [k, v] of Object.entries(values)) {
      const d = allowed.get(k);
      if (!d) continue;
      const val = String(v ?? "").trim().slice(0, 300);
      if (!val) continue;
      if (d.type === "number" && !/^-?\d+([.,]\d+)?$/.test(val)) throw new Error(`«${d.label}» debe ser un número.`);
      if (d.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(val)) throw new Error(`«${d.label}» debe ser una fecha.`);
      if (d.type === "select" && !d.options.includes(val)) throw new Error(`Elige una opción de «${d.label}».`);
      clean[k] = val;
    }
    const { leads, patients } = await ContactsService.resolve(s, [key]);
    if (!leads.length && !patients.length) throw new Error("Contacto no encontrado.");
    if (leads[0]) await prisma.crmLead.update({ where: { id: leads[0].id }, data: { customFields: clean } });
    if (patients[0]) await prisma.patient.update({ where: { id: patients[0].id }, data: { crmFields: clean } });
    return clean;
  }

  // ─── Vinculados (D-181) ────────────────────────────────────────────────────
  /** Lo vinculado a un contacto: tareas, citas (solo fecha y estado), eventos, flujos y correos. Nunca datos clínicos. */
  static async linked(s: ContactsSession, key: string) {
    const parsed = parseContactKey(key);
    if (!parsed) throw new Error("Contacto no válido.");
    let leadIds: string[] = [];
    let patientId: string | null = null;
    if (parsed.kind === "lead") {
      const l = await prisma.crmLead.findFirst({ where: { id: parsed.id, clinicId: s.clinicId }, select: { id: true } });
      if (!l) throw new Error("Contacto no encontrado.");
      leadIds = [l.id];
    } else {
      if (!canPatients(s)) throw new Error("Acceso denegado.");
      const p = await prisma.patient.findFirst({ where: { id: parsed.id, clinicId: s.clinicId }, select: { id: true } });
      if (!p) throw new Error("Contacto no encontrado.");
      patientId = p.id;
      leadIds = (await prisma.crmLead.findMany({ where: { clinicId: s.clinicId, convertedPatientId: p.id }, select: { id: true } })).map((x) => x.id);
    }
    const leadOr = leadIds.length ? [{ leadId: { in: leadIds } }] : [];
    const [tasks, appointments, registrations, runs, emails] = await Promise.all([
      prisma.task.findMany({
        where: { clinicId: s.clinicId, OR: [...leadOr, ...(patientId ? [{ patientId }] : [])] },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { id: true, title: true, status: true, dueAt: true },
      }),
      patientId
        ? prisma.appointment.findMany({ where: { clinicId: s.clinicId, patientId }, orderBy: { startAt: "desc" }, take: 12, select: { id: true, startAt: true, status: true } })
        : Promise.resolve([]),
      prisma.clinicEventRegistration.findMany({
        where: { clinicId: s.clinicId, OR: [...leadOr, ...(patientId ? [{ patientId }] : [])] },
        orderBy: { occurrenceAt: "desc" },
        take: 12,
        select: { id: true, occurrenceAt: true, status: true, event: { select: { title: true } } },
      }),
      leadIds.length
        ? prisma.crmFlowRun.findMany({ where: { leadId: { in: leadIds } }, orderBy: { createdAt: "desc" }, take: 12, select: { id: true, status: true, createdAt: true, flow: { select: { id: true, name: true } } } })
        : Promise.resolve([]),
      prisma.crmEmailRecipient.findMany({
        where: { campaign: { clinicId: s.clinicId }, OR: [...(leadIds.length ? [{ kind: "lead", refId: { in: leadIds } }] : []), ...(patientId ? [{ kind: "patient", refId: patientId }] : [])] },
        orderBy: { sentAt: "desc" },
        take: 12,
        select: { id: true, status: true, sentAt: true, openedAt: true, clickedAt: true, campaign: { select: { id: true, name: true } } },
      }),
    ]);
    return {
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, dueAt: t.dueAt?.toISOString() ?? null })),
      appointments: appointments.map((a) => ({ id: a.id, startAt: a.startAt.toISOString(), status: a.status })),
      events: registrations.map((r) => ({ id: r.id, title: r.event.title, at: r.occurrenceAt.toISOString(), status: r.status })),
      flows: runs.map((r) => ({ id: r.id, flowId: r.flow.id, name: r.flow.name, status: r.status, at: r.createdAt.toISOString() })),
      emails: emails.map((e) => ({ id: e.id, campaignId: e.campaign.id, name: e.campaign.name, status: e.status, sentAt: e.sentAt?.toISOString() ?? null, opened: Boolean(e.openedAt), clicked: Boolean(e.clickedAt) })),
    };
  }

  // ─── Fusionar duplicados (D-181) ───────────────────────────────────────────
  /**
   * Interesado + interesado: todo lo del segundo (notas, mensajes, actividad, tareas, inscripciones, flujos,
   * correos) pasa al que se mantiene, se unen etiquetas y campos, y el segundo se borra.
   * Interesado + paciente: el interesado queda vinculado al paciente (se ve una sola vez, como paciente).
   * Dos pacientes no se fusionan desde el CRM (sus fichas clínicas no se tocan desde aquí).
   */
  static async merge(s: ContactsSession, keepKey: string, removeKey: string, userName: string | null) {
    const keep = parseContactKey(keepKey);
    const drop = parseContactKey(removeKey);
    if (!keep || !drop || keepKey === removeKey) throw new Error("Elige dos contactos distintos.");
    if (keep.kind === "patient" && drop.kind === "patient") throw new Error("Dos pacientes no se fusionan desde el CRM: pídeselo a administración.");
    if (keep.kind === "patient" || drop.kind === "patient") {
      if (!canPatients(s)) throw new Error("Acceso denegado.");
      const patientId = keep.kind === "patient" ? keep.id : drop.id;
      const leadId = keep.kind === "lead" ? keep.id : drop.id;
      const [p, l] = await Promise.all([
        prisma.patient.findFirst({ where: { id: patientId, clinicId: s.clinicId }, select: { id: true, crmTags: true } }),
        prisma.crmLead.findFirst({ where: { id: leadId, clinicId: s.clinicId }, select: { id: true, tags: true } }),
      ]);
      if (!p || !l) throw new Error("Contacto no encontrado.");
      await prisma.$transaction([
        prisma.crmLead.update({ where: { id: l.id }, data: { converted: true, convertedPatientId: p.id } }),
        prisma.patient.update({ where: { id: p.id }, data: { crmTags: Array.from(new Set([...asTags(p.crmTags), ...asTags(l.tags)])).slice(0, 30) } }),
        prisma.crmLeadActivity.create({ data: { leadId: l.id, type: "converted", toValue: "Vinculado a paciente (fusión de contactos)", userName } }),
      ]);
      audit("crm.contacts.merge", s, `lead=${l.id} patient=${p.id}`);
      return { key: contactKey("patient", p.id) };
    }
    const [a, b] = await Promise.all([
      prisma.crmLead.findFirst({ where: { id: keep.id, clinicId: s.clinicId } }),
      prisma.crmLead.findFirst({ where: { id: drop.id, clinicId: s.clinicId } }),
    ]);
    if (!a || !b) throw new Error("Contacto no encontrado.");
    const fields = { ...((b.customFields ?? {}) as Record<string, unknown>), ...((a.customFields ?? {}) as Record<string, unknown>) };
    await prisma.$transaction([
      prisma.crmLeadNote.updateMany({ where: { leadId: b.id }, data: { leadId: a.id } }),
      prisma.crmLeadMessage.updateMany({ where: { leadId: b.id }, data: { leadId: a.id } }),
      prisma.crmLeadActivity.updateMany({ where: { leadId: b.id }, data: { leadId: a.id } }),
      prisma.task.updateMany({ where: { leadId: b.id }, data: { leadId: a.id } }),
      prisma.taskItem.updateMany({ where: { leadId: b.id }, data: { leadId: a.id } }),
      prisma.clinicEventRegistration.updateMany({ where: { leadId: b.id }, data: { leadId: a.id } }),
      prisma.crmFlowRun.updateMany({ where: { leadId: b.id }, data: { leadId: a.id } }),
      prisma.crmEmailRecipient.updateMany({ where: { kind: "lead", refId: b.id }, data: { refId: a.id } }),
      prisma.crmLead.update({
        where: { id: a.id },
        data: {
          tags: Array.from(new Set([...asTags(a.tags), ...asTags(b.tags)])).slice(0, 30),
          phone: a.phone || b.phone,
          email: a.email || b.email,
          mainNote: [a.mainNote, b.mainNote].filter(Boolean).join("\n\n").slice(0, 5000),
          customFields: fields as Prisma.InputJsonValue,
          ...(a.communicationsConsent === null && b.communicationsConsent !== null ? { communicationsConsent: b.communicationsConsent, communicationsConsentAt: b.communicationsConsentAt } : {}),
        },
      }),
      prisma.crmLeadActivity.create({ data: { leadId: a.id, type: "merged", toValue: `Se fusionó con «${b.name}»`, userName } }),
      prisma.crmLead.delete({ where: { id: b.id } }),
    ]);
    audit("crm.contacts.merge", s, `keep=${a.id} removed=${b.id}`);
    return { key: contactKey("lead", a.id) };
  }

  // ─── Papelera (D-181): interesados archivados ──────────────────────────────
  static async trash(s: ContactsSession) {
    const rows = await prisma.crmLead.findMany({
      where: { clinicId: s.clinicId, archived: true },
      orderBy: { updatedAt: "desc" },
      take: 500,
      select: { id: true, name: true, phone: true, email: true, channel: true, updatedAt: true },
    });
    return rows.map((r) => ({ key: contactKey("lead", r.id), name: r.name || "Sin nombre", phone: r.phone, email: r.email, channel: r.channel, at: r.updatedAt.toISOString() }));
  }

  static async restore(s: ContactsSession, keys: string[], userName: string | null) {
    const ids = keys.map(parseContactKey).filter((k): k is { kind: "lead"; id: string } => k?.kind === "lead").map((k) => k.id);
    for (const id of ids) await LeadsService.unarchiveLead(s.clinicId, id, userName ?? undefined).catch(() => null);
    return { restored: ids.length };
  }

  /** Borra para siempre interesados de la papelera (solo administración). */
  static async purge(s: ContactsSession, keys: string[]) {
    if (!(s.role === "ADMIN" || s.isSuperAdmin)) throw new Error("Solo administración puede vaciar la papelera.");
    const ids = keys.map(parseContactKey).filter((k): k is { kind: "lead"; id: string } => k?.kind === "lead").map((k) => k.id);
    const r = await prisma.crmLead.deleteMany({ where: { clinicId: s.clinicId, archived: true, id: { in: ids } } });
    audit("crm.contacts.purge", s, `count=${r.count}`);
    return { deleted: r.count };
  }
}
