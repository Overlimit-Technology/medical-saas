import { prisma } from "@/lib/prisma";
import { chileDateString, chileStartOfDay, addDaysToDateString, formatChileTime } from "@/lib/chileTime";
import { originOf } from "@/lib/reportes/campaigns";
import { NONE, type Facts, type Ref, type VisitFact } from "@/lib/reportes/panel";
import { METHOD_LABEL, type Method } from "@/server/cash/CashService";
import { firstShiftAt } from "@/server/cash/moneyRowsService";

/**
 * Rediseño fase 5 · Hechos del panel de Reportes para una sede y un rango de días: citas, dinero, gastos y saldos,
 * cada uno con profesional, tratamiento, convenio y cómo llegó. Lo cobrado usa las mismas definiciones que Inicio
 * (`src/lib/cash/moneyRows.ts`): caja por turno desde el primer turno de la sede y la caja antigua antes de eso.
 */

const MAX_ROWS = 20_000;
const nameOf = (p?: { firstName: string; lastName: string } | null) => (p ? `${p.firstName} ${p.lastName}`.trim() : "");
const slug = (s: string) => s.trim().toLowerCase().slice(0, 120);
const ref = (label: string | null | undefined, none: string): Ref => (label?.trim() ? { id: slug(label), label: label.trim() } : { id: NONE, label: none });
const NO_DOCTOR = "Sin profesional";
const NO_AGREEMENT = "Sin convenio";
const methodLabel = (m: string | null) => (m ? METHOD_LABEL[m as Method] ?? m : "");

type Origin = { bookingCampaign: string | null; utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; createdBy: string | null };
export function channelOf(a: Origin): Ref {
  const o = originOf(a);
  if (o) return o.channel !== "Sin canal" ? ref(o.channel, "") : ref(o.campaign, "");
  return a.createdBy ? ref("Agendada por el equipo", "") : ref("Reserva por internet", "");
}
const UNKNOWN_CHANNEL: Ref = { id: NONE, label: "Sin cita asociada" };

const APPOINTMENT = {
  id: true, clinicId: true, patientId: true, doctorId: true, startAt: true, endAt: true, status: true,
  bookingCampaign: true, utmSource: true, utmMedium: true, utmCampaign: true, createdBy: true,
  patient: { select: { firstName: true, lastName: true } },
  doctor: { select: { email: true, profile: { select: { firstName: true, lastName: true } } } },
  box: { select: { name: true } },
  treatmentPlan: { select: { treatments: { orderBy: { position: "asc" as const }, select: { treatment: { select: { name: true } } } } } },
  paymentHistory: { select: { patientTreatment: { select: { treatment: { select: { name: true } } } } } },
} as const;

const SALE = {
  id: true, number: true, patientId: true, appointmentId: true, doctorId: true, agreementId: true,
  items: { select: { id: true, description: true, treatmentId: true, total: true, doctorId: true } },
} as const;

/** Reparte un monto entre los ítems en proporción a su total, en pesos enteros y sin perder ninguno. */
function split(amount: number, items: Array<{ total: number }>): number[] {
  const base = items.reduce((a, i) => a + i.total, 0);
  let left = amount;
  return items.map((i, n) => {
    const part = n === items.length - 1 ? left : Math.round((amount * i.total) / base);
    left -= part;
    return part;
  });
}

/** Gastos de la sede: lo que salió de la caja y lo pagado por fuera. Un gasto pagado desde la caja se cuenta una vez. */
export async function loadExpenses(clinicId: string, from: string, to: string, cutoff?: Date | null) {
  const cut = cutoff === undefined ? await firstShiftAt(clinicId) : cutoff;
  const gte = chileStartOfDay(from);
  const lt = chileStartOfDay(addDaysToDateString(to, 1));
  const [entries, expenses, legacy] = await Promise.all([
    prisma.cashEntry.findMany({ where: { clinicId, type: "EXPENSE", voidedAt: null, createdAt: { gte, lt } }, select: { id: true, amount: true, description: true, createdAt: true, category: { select: { name: true } } }, take: MAX_ROWS }),
    prisma.expense.findMany({ where: { clinicId, status: "PAID", cashEntryId: null, paidDate: { gte: from, lte: to } }, select: { id: true, amount: true, description: true, paidDate: true, category: { select: { name: true } }, supplier: { select: { name: true } } }, take: MAX_ROWS }),
    !cut || gte < cut
      ? prisma.cashMovement.findMany({ where: { clinicId, type: "EXPENSE", recordedAt: { gte, lt: cut && cut < lt ? cut : lt } }, select: { id: true, amount: true, description: true, recordedAt: true }, take: MAX_ROWS })
      : [],
  ]);
  return [
    ...entries.map((e) => ({ id: e.id, date: chileDateString(e.createdAt), amount: e.amount, category: e.category?.name ?? "Sin categoría", concept: e.description, supplier: "" })),
    ...expenses.map((e) => ({ id: e.id, date: e.paidDate!, amount: e.amount, category: e.category?.name ?? "Sin categoría", concept: e.description, supplier: e.supplier?.name ?? "" })),
    ...legacy.map((e) => ({ id: e.id, date: chileDateString(e.recordedAt), amount: Math.round(Number(e.amount)), category: "Sin categoría", concept: e.description, supplier: "" })),
  ];
}

export async function loadFacts(clinic: { id: string; name: string }, from: string, to: string): Promise<{ facts: Facts; truncated: boolean }> {
  const clinicId = clinic.id;
  const branch: Ref = { id: clinic.id, label: clinic.name };
  const gte = chileStartOfDay(from);
  const lt = chileStartOfDay(addDaysToDateString(to, 1));
  const window = { gte, lt };
  const cutoff = await firstShiftAt(clinicId);
  const legacyWindow = { gte, lt: cutoff && cutoff < lt ? cutoff : lt };
  const needLegacy = !cutoff || gte < cutoff;

  const [appointments, payments, refunds, manual, openSales, legacyPayments, legacyIncome, expenses, agreements] = await Promise.all([
    prisma.appointment.findMany({ where: { clinicId, startAt: window }, select: APPOINTMENT, orderBy: { startAt: "desc" }, take: MAX_ROWS }),
    prisma.salePayment.findMany({ where: { clinicId, status: { not: "VOIDED" }, createdAt: window }, select: { id: true, amount: true, method: true, createdAt: true, sale: { select: SALE } }, orderBy: { createdAt: "desc" }, take: MAX_ROWS }),
    prisma.refund.findMany({ where: { clinicId, createdAt: window }, select: { id: true, amount: true, method: true, createdAt: true, sale: { select: SALE } }, take: MAX_ROWS }),
    prisma.cashEntry.findMany({ where: { clinicId, type: "INCOME", voidedAt: null, createdAt: window }, select: { id: true, amount: true, method: true, description: true, createdAt: true }, take: MAX_ROWS }),
    prisma.sale.findMany({ where: { clinicId, createdAt: window, status: { in: ["OPEN", "PARTIAL"] }, balance: { gt: 0 } }, select: { ...SALE, balance: true, createdAt: true }, take: MAX_ROWS }),
    needLegacy
      ? prisma.paymentHistory.findMany({
          where: { recordedAt: legacyWindow, status: { in: ["PAID", "PENDING"] }, patientTreatment: { patient: { clinicId } } },
          select: { id: true, amount: true, status: true, method: true, recordedAt: true, appointmentId: true, patientTreatment: { select: { patientId: true, treatment: { select: { name: true } } } } },
          take: MAX_ROWS,
        })
      : [],
    needLegacy ? prisma.cashMovement.findMany({ where: { clinicId, type: "INCOME", recordedAt: legacyWindow }, select: { id: true, amount: true, method: true, description: true, recordedAt: true }, take: MAX_ROWS }) : [],
    loadExpenses(clinicId, from, to, cutoff),
    prisma.agreement.findMany({ where: { clinicId }, select: { id: true, name: true } }),
  ]);

  // Lo que hace falta para etiquetar: citas de los cobros, convenio y primera atención de cada persona, y nombres.
  const sales = [...payments.map((p) => p.sale), ...refunds.map((r) => r.sale), ...openSales];
  const known = new Map(appointments.map((a) => [a.id, a]));
  const missing = Array.from(new Set([...sales.map((s) => s.appointmentId), ...legacyPayments.map((p) => p.appointmentId)])).filter((id): id is string => Boolean(id) && !known.has(id!));
  const visitPatients = Array.from(new Set(appointments.map((a) => a.patientId)));
  const moneyPatients = Array.from(new Set([...sales.map((s) => s.patientId), ...legacyPayments.map((p) => p.patientTreatment.patientId)].filter((id): id is string => Boolean(id))));
  const doctorIds = Array.from(new Set(sales.flatMap((s) => [s.doctorId, ...s.items.map((i) => i.doctorId)]).filter((id): id is string => Boolean(id))));
  const treatmentIds = Array.from(new Set(sales.flatMap((s) => s.items.map((i) => i.treatmentId)).filter((id): id is string => Boolean(id))));
  const [extra, apptSales, own, firsts, people, doctors, treatments] = await Promise.all([
    missing.length ? prisma.appointment.findMany({ where: { clinicId, id: { in: missing } }, select: APPOINTMENT }) : [],
    appointments.length ? prisma.sale.findMany({ where: { clinicId, appointmentId: { in: appointments.map((a) => a.id) }, status: { not: "VOIDED" } }, select: { appointmentId: true, agreementId: true, items: { select: { treatmentId: true, description: true } } } }) : [],
    visitPatients.length ? prisma.patientAgreement.findMany({ where: { clinicId, active: true, patientId: { in: visitPatients } }, select: { patientId: true, agreementId: true } }) : [],
    visitPatients.length ? prisma.appointment.groupBy({ by: ["patientId"], _min: { startAt: true }, where: { clinicId, status: "COMPLETED", patientId: { in: visitPatients } } }) : [],
    moneyPatients.length ? prisma.patient.findMany({ where: { clinicId, id: { in: moneyPatients } }, select: { id: true, firstName: true, lastName: true } }) : [],
    doctorIds.length ? prisma.user.findMany({ where: { id: { in: doctorIds } }, select: { id: true, email: true, profile: { select: { firstName: true, lastName: true } } } }) : [],
    treatmentIds.length ? prisma.treatment.findMany({ where: { id: { in: treatmentIds } }, select: { id: true, name: true } }) : [],
  ]);
  for (const a of extra) known.set(a.id, a);
  const agreementName = new Map(agreements.map((a) => [a.id, a.name]));
  const saleOf = new Map(apptSales.map((s) => [s.appointmentId!, s]));
  const ownAgreement = new Map(own.map((o) => [o.patientId, o.agreementId]));
  const first = new Map(firsts.map((x) => [x.patientId, x._min.startAt?.getTime()]));
  const person = new Map(people.map((p) => [p.id, nameOf(p)]));
  const doctorRef = new Map<string, Ref>(doctors.map((d) => [d.id, { id: d.id, label: nameOf(d.profile) || d.email }]));
  const treatmentName = new Map(treatments.map((t) => [t.id, t.name]));
  const agreementRef = (id: string | null | undefined) => ref(id ? agreementName.get(id) : null, NO_AGREEMENT);
  const uniq = (rows: Ref[]) => Array.from(new Map(rows.filter((r) => r.id !== NONE).map((r) => [r.id, r])).values());
  const doctorOf = (a: (typeof appointments)[number]): Ref => ({ id: a.doctorId, label: nameOf(a.doctor.profile) || a.doctor.email });
  const treatmentsOf = (a: (typeof appointments)[number]) => {
    const plan = a.treatmentPlan?.treatments.map((t) => t.treatment.name) ?? [];
    const sold = saleOf.get(a.id)?.items.flatMap((i) => (i.treatmentId ? [treatmentName.get(i.treatmentId) ?? i.description] : [])) ?? [];
    const names = plan.length ? plan : sold.length ? sold : a.paymentHistory ? [a.paymentHistory.patientTreatment.treatment.name] : [];
    return uniq(names.map((n) => ref(n, "")));
  };

  const visits: VisitFact[] = appointments.map((a) => {
    const sale = saleOf.get(a.id);
    const time = formatChileTime(a.startAt);
    return {
      id: a.id, branch, doctor: doctorOf(a), treatments: treatmentsOf(a), channel: channelOf(a),
      agreement: agreementRef(sale ? sale.agreementId : ownAgreement.get(a.patientId)),
      date: chileDateString(a.startAt), time, hour: Number(time.slice(0, 2)),
      minutes: Math.max(0, (a.endAt.getTime() - a.startAt.getTime()) / 60_000),
      status: a.status, patientId: a.patientId, patient: nameOf(a.patient), box: a.box.name,
      firstVisit: a.status === "COMPLETED" && first.get(a.patientId) === a.startAt.getTime(),
    };
  });

  const fromSale = (s: (typeof sales)[number], id: string, amount: number, at: Date, method: string, sign: 1 | -1, note: string) => {
    const appt = s.appointmentId ? known.get(s.appointmentId) : undefined;
    const items = s.items.filter((i) => i.total > 0);
    const base = {
      branch, agreement: agreementRef(s.agreementId), channel: appt ? channelOf(appt) : UNKNOWN_CHANNEL,
      date: chileDateString(at), patient: s.patientId ? person.get(s.patientId) ?? "" : "", method,
    };
    const doctor = (d: string | null) => (d && doctorRef.get(d)) || (appt ? doctorOf(appt) : { id: NONE, label: NO_DOCTOR });
    if (!items.length) return [{ ...base, id, doctor: doctor(s.doctorId), treatments: [], amount: sign * amount, concept: note || `Cobro ${s.number}` }];
    const parts = split(amount, items);
    return items.map((i, n) => ({
      ...base,
      id: `${id}-${i.id}`,
      doctor: doctor(i.doctorId ?? s.doctorId),
      treatments: i.treatmentId ? uniq([ref(treatmentName.get(i.treatmentId) ?? i.description, "")]) : [],
      amount: sign * parts[n],
      concept: note ? `${note} · ${i.description}` : i.description,
    }));
  };
  const loose = (id: string, amount: number, at: Date, method: string | null, concept: string) => ({
    id, branch, doctor: { id: NONE, label: NO_DOCTOR }, treatments: [], agreement: ref(null, NO_AGREEMENT), channel: UNKNOWN_CHANNEL,
    date: chileDateString(at), patient: "", method: methodLabel(method), amount, concept,
  });
  const fromLegacy = (p: (typeof legacyPayments)[number]) => {
    const appt = p.appointmentId ? known.get(p.appointmentId) : undefined;
    return {
      ...loose(p.id, Math.round(Number(p.amount)), p.recordedAt, p.method, p.patientTreatment.treatment.name),
      ...(appt ? { doctor: doctorOf(appt), channel: channelOf(appt) } : {}),
      treatments: uniq([ref(p.patientTreatment.treatment.name, "")]),
      patient: person.get(p.patientTreatment.patientId) ?? "",
    };
  };

  return {
    facts: {
      visits,
      money: [
        ...payments.flatMap((p) => fromSale(p.sale, p.id, p.amount, p.createdAt, methodLabel(p.method), 1, "")),
        ...refunds.flatMap((r) => fromSale(r.sale, r.id, r.amount, r.createdAt, methodLabel(r.method), -1, "Devolución")),
        ...manual.map((m) => loose(m.id, m.amount, m.createdAt, m.method, m.description)),
        ...legacyPayments.filter((p) => p.status === "PAID").map(fromLegacy),
        ...legacyIncome.map((m) => loose(m.id, Math.round(Number(m.amount)), m.recordedAt, m.method, m.description)),
      ],
      debts: [
        ...openSales.flatMap((s) => fromSale(s, s.id, s.balance, s.createdAt, "", 1, "")),
        ...legacyPayments.filter((p) => p.status === "PENDING").map(fromLegacy),
      ],
      expenses: expenses.map((e) => ({ ...e, branch })),
    },
    truncated: [appointments, payments, expenses].some((x) => x.length >= MAX_ROWS),
  };
}
