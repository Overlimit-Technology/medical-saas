/**
 * Pacientes y agenda de la demo: ~2 meses hacia atrás y 3 semanas hacia adelante, con todos los estados de cita
 * (atendida, no asistió, cancelada, confirmada, en sala, en atención), un plan de sesiones de kine, sesiones grupales
 * y reservas que llegaron por la web.
 */
import { prisma } from "@/lib/prisma";
import { weekdayOf } from "@/lib/chileTime";
import { CLINICS, COMUNAS, DEFAULT_TREATMENT, FIRST_NAMES_F, FIRST_NAMES_M, LAST_NAMES, SHOWCASE, STAFF, type ClinicKey } from "./config";
import type { Ctx } from "./base";
import { addMinutes, at, dayOffset, demoEmail, formatRut, hhmm, log, normalizeRut, rng, today } from "./lib";

export const HISTORY_DAYS = 60;
export const FUTURE_DAYS = 21;

export type PatientRec = {
  id: string;
  clinic: ClinicKey;
  firstName: string;
  lastName: string;
  fullName: string;
  email: string;
  birth: string;
  rut: string;
  showcase?: string;
};

export type ApptRec = {
  id: string;
  clinic: ClinicKey;
  patientId: string;
  doctorId: string;
  boxId: string;
  startAt: Date;
  endAt: Date;
  date: string;
  status: "SCHEDULED" | "CONFIRMED" | "CANCELLED" | "COMPLETED" | "NO_SHOW";
  attention: string;
  treatmentKey: string;
  /** Se atiende con el flujo real de consulta (ficha clínica). */
  consult: boolean;
  /** Pasa por caja (se cobra con el servicio de caja). */
  charge: boolean;
  groupSessionId?: string;
  treatmentPlanId?: string;
  planSessionIndex?: number;
};

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]+/g, "");

/** Días que atiende cada profesional en cada sede (1 = lunes). */
const WORKDAYS: Record<string, Partial<Record<ClinicKey, number[]>>> = {
  demo_u_medicina: { centro: [1, 2, 3, 4], vina: [5] },
  demo_u_odontologia: { centro: [1, 3, 5] },
  demo_u_kinesiologia: { centro: [1, 2, 3, 4, 5] },
  demo_u_psicologia: { centro: [1, 3, 4] },
  demo_u_nutricion: { centro: [2, 5] },
  demo_u_dermatologia: { centro: [2, 4] },
  demo_u_medicina_basica: { basica: [1, 2, 3, 4, 5] },
};

export async function seedPatients(): Promise<PatientRec[]> {
  log("Agenda", "pacientes");
  const r = rng(20261208);
  const out: PatientRec[] = [];
  const usedRut = new Set<number>(SHOWCASE.map((s) => s.rutBody));
  const counts: Record<ClinicKey, number> = { centro: 40, vina: 12, basica: 10 };
  let n = 0;

  const make = (clinic: ClinicKey, p: { firstName: string; lastName: string; second: string; gender: string; birth: string; rutBody: number; showcase?: string }) => {
    n += 1;
    const email = demoEmail(`${slug(p.firstName.split(" ")[0])}.${slug(p.lastName)}${n}`);
    const rec: PatientRec & { data: Parameters<typeof prisma.patient.create>[0]["data"] } = {
      id: `demo_p_${clinic}_${n}`,
      clinic,
      firstName: p.firstName,
      lastName: p.lastName,
      fullName: `${p.firstName} ${p.lastName} ${p.second}`,
      email,
      birth: p.birth,
      rut: formatRut(p.rutBody),
      showcase: p.showcase,
      data: {
        id: `demo_p_${clinic}_${n}`,
        clinicId: CLINICS[clinic].id,
        firstName: p.firstName,
        lastName: p.lastName,
        secondLastName: p.second,
        run: formatRut(p.rutBody),
        runNormalized: normalizeRut(p.rutBody),
        email,
        // Números de demostración (+56 9 0000 XXXX): no corresponden a personas.
        phone: `+5690000${String(1000 + n).slice(-4)}`,
        birthDate: new Date(`${p.birth}T12:00:00Z`),
        gender: p.gender,
        address: `Calle Demo ${100 + n * 7}`,
        city: clinic === "vina" ? "Viña del Mar" : clinic === "basica" ? "Concepción" : r.pick(COMUNAS),
        emergencyContactName: `${r.pick(FIRST_NAMES_F)} ${p.lastName}`,
        emergencyContactPhone: `+5690001${String(1000 + n).slice(-4)}`,
        communicationsConsent: true,
        communicationsConsentAt: at(dayOffset(-HISTORY_DAYS), "10:00"),
        channelConsent: { email: true, whatsapp: true, sms: false, llamada: true },
        crmTags: r.chance(0.3) ? [r.pick(["Convenio empresa", "Referido", "Instagram", "Fonasa", "Isapre"])] : [],
        createdAt: at(dayOffset(-HISTORY_DAYS - r.int(0, 200)), "10:00"),
      },
    };
    out.push(rec);
  };

  for (const s of SHOWCASE) {
    make("centro", { firstName: s.firstName, lastName: s.lastName, second: s.second, gender: s.gender, birth: s.birth, rutBody: s.rutBody, showcase: s.key });
  }
  for (const clinic of Object.keys(counts) as ClinicKey[]) {
    for (let i = 0; i < counts[clinic]; i++) {
      const female = r.chance(0.55);
      let body = r.int(9_000_000, 24_500_000);
      while (usedRut.has(body)) body += 1;
      usedRut.add(body);
      const year = r.int(1950, 2012);
      make(clinic, {
        firstName: female ? r.pick(FIRST_NAMES_F) : r.pick(FIRST_NAMES_M),
        lastName: r.pick(LAST_NAMES),
        second: r.pick(LAST_NAMES),
        gender: female ? "F" : "M",
        birth: `${year}-${String(r.int(1, 12)).padStart(2, "0")}-${String(r.int(1, 28)).padStart(2, "0")}`,
        rutBody: body,
      });
    }
  }
  const rows = out as Array<PatientRec & { data: Parameters<typeof prisma.patient.create>[0]["data"] }>;
  await prisma.patient.createMany({ data: rows.map((p) => p.data) as never });
  return rows.map(({ data: _data, ...p }) => p);
}

export async function seedAgenda(ctx: Ctx, patients: PatientRec[]) {
  log("Agenda", "citas");
  const r = rng(77);
  const holidays = new Set(
    (await prisma.holiday.findMany({ where: { regionCode: "" }, select: { date: true } })).map((h) => h.date)
  );
  const now = new Date();
  const todayStr = today();
  const consultDays = Number(process.env.DEMO_CONSULT_DAYS ?? HISTORY_DAYS);
  // Solo para pruebas rápidas: cobra únicamente los últimos N días.
  const chargeDays = Number(process.env.DEMO_CHARGE_DAYS ?? HISTORY_DAYS);
  const appts: ApptRec[] = [];
  let seq = 0;

  const byClinic = (k: ClinicKey) => patients.filter((p) => p.clinic === k && !p.showcase);
  const showcaseFor = (doctorId: string) => {
    const s = SHOWCASE.find((x) => x.doctor === doctorId);
    return s ? patients.find((p) => p.showcase === s.key) : undefined;
  };

  // Plan de 12 sesiones de kine para la paciente vitrina (2 por semana: lunes y jueves).
  const francisca = patients.find((p) => p.showcase === "francisca")!;
  const kinePlan = await prisma.treatmentPlan.create({
    data: {
      clinicId: ctx.clinics.centro,
      patientId: francisca.id,
      createdBy: "demo_u_kinesiologia",
      name: "Rehabilitación de rodilla derecha (12 sesiones)",
      notes: "Esguince grado II de LCM. Objetivo: volver a trotar.",
      startsAt: at(dayOffset(-35), "09:00"),
      createdAt: at(dayOffset(-35), "09:00"),
      treatments: { create: [{ treatmentId: ctx.treatments.centro.kine_sesion.id, position: 0 }] },
    },
  });
  let planIndex = 0;

  for (const staff of STAFF.filter((s) => s.doctor)) {
    const doc = staff.doctor!;
    for (const clinic of staff.clinics) {
      const days = WORKDAYS[staff.id]?.[clinic] ?? [];
      const pool = [...byClinic(clinic)].sort(() => r.next() - 0.5).slice(0, clinic === "centro" ? 14 : 10);
      const seen = new Set<string>();
      const showcase = clinic === "centro" ? showcaseFor(staff.id) : undefined;
      let showcaseCount = 0;

      for (let d = -HISTORY_DAYS; d <= FUTURE_DAYS; d++) {
        const date = dayOffset(d);
        const wd = weekdayOf(date);
        if (!days.includes(wd)) continue;
        if (holidays.has(date) && date !== todayStr) continue;
        const count = Math.max(1, doc.perDay + r.int(-1, 1));
        let minute = 9 * 60 + (staff.id === "demo_u_psicologia" ? 60 : 0);
        for (let i = 0; i < count; i++) {
          // Paciente vitrina: su profesional la ve con la frecuencia de su tratamiento.
          let patient: PatientRec;
          let planFields: Partial<ApptRec> = {};
          const kineDay = staff.id === "demo_u_kinesiologia" && (wd === 1 || wd === 4) && d >= -35 && planIndex < 12;
          const showcaseDay = showcase && i === 0 && (kineDay || (staff.id !== "demo_u_kinesiologia" && Math.abs(d) % 14 < 2 && showcaseCount < 6));
          if (showcaseDay && showcase) {
            patient = showcase;
            showcaseCount += 1;
            if (kineDay) {
              planFields = { treatmentPlanId: kinePlan.id, planSessionIndex: planIndex + 1 };
              planIndex += 1;
            }
          } else {
            patient = r.pick(pool);
          }
          const pairKey = `${patient.id}:${staff.id}`;
          const first = !seen.has(pairKey);
          seen.add(pairKey);

          const duration = doc.durations;
          const startAt = at(date, hhmm(minute));
          const endAt = addMinutes(startAt, duration);
          minute += duration + r.pick([0, 15, 15, 30]);
          if (minute > 18 * 60) break;

          let status: ApptRec["status"];
          if (endAt < now) {
            const x = r.next();
            status = patient.showcase ? "COMPLETED" : x < 0.07 ? "CANCELLED" : x < 0.13 ? "NO_SHOW" : "COMPLETED";
          } else {
            status = r.chance(0.6) ? "CONFIRMED" : "SCHEDULED";
          }
          const treatments = DEFAULT_TREATMENT[staff.id];
          const treatmentKey = planFields.treatmentPlanId ? "kine_sesion" : first ? treatments[0] : treatments[1 + (seq % Math.max(1, treatments.length - 1))] ?? treatments[0];
          const attention = first ? doc.attention[0] : doc.attention[1 + (seq % Math.max(1, doc.attention.length - 1))] ?? doc.attention[0];
          seq += 1;
          appts.push({
            id: `demo_a_${seq}`,
            clinic,
            patientId: patient.id,
            doctorId: staff.id,
            boxId: ctx.doctorBox[staff.id][clinic]!,
            startAt,
            endAt,
            date,
            status,
            attention,
            treatmentKey,
            consult: status === "COMPLETED" && (d >= -consultDays || Boolean(patient.showcase)),
            charge: status === "COMPLETED" && d >= -chargeDays,
            ...planFields,
          });
        }
      }
    }
  }

  // Sesiones grupales de pilates terapéutico (miércoles 18:00), con 3 a 5 participantes.
  const groupPatients = byClinic("centro").slice(0, 10);
  for (let d = -28; d <= FUTURE_DAYS; d++) {
    const date = dayOffset(d);
    if (weekdayOf(date) !== 3 || (holidays.has(date) && date !== todayStr)) continue;
    const startAt = at(date, "18:30");
    const endAt = addMinutes(startAt, 60);
    const gs = await prisma.groupSession.create({
      data: {
        clinicId: ctx.clinics.centro,
        title: "Pilates terapéutico",
        doctorId: "demo_u_kinesiologia",
        boxId: ctx.boxes.centro["Sala Kine"],
        treatmentId: ctx.treatments.centro.kine_grupal.id,
        startAt,
        endAt,
        capacity: 6,
        notes: "Grupo de columna y core. Traer ropa cómoda.",
        createdById: ctx.recepcionId,
      },
    });
    const n = r.int(3, 5);
    for (const p of [...groupPatients].sort(() => r.next() - 0.5).slice(0, n)) {
      seq += 1;
      const past = endAt < now;
      appts.push({
        id: `demo_a_${seq}`,
        clinic: "centro",
        patientId: p.id,
        doctorId: "demo_u_kinesiologia",
        boxId: ctx.boxes.centro["Sala Kine"],
        startAt,
        endAt,
        date,
        status: past ? (r.chance(0.1) ? "NO_SHOW" : "COMPLETED") : "CONFIRMED",
        attention: "kinesiologia.sesion",
        treatmentKey: "kine_grupal",
        consult: false,
        charge: past && d >= -chargeDays,
        groupSessionId: gs.id,
      });
    }
  }

  // Estados de hoy: lo que ya pasó se atendió; lo que está en curso, en atención; lo siguiente, en sala.
  const todays = appts.filter((a) => a.date === todayStr && !a.groupSessionId).sort((a, b) => +a.startAt - +b.startAt);
  let waiting = 0;
  const extra: Record<string, Record<string, unknown>> = {};
  for (const a of todays) {
    if (a.startAt <= now && a.endAt > now) {
      a.status = "CONFIRMED";
      a.consult = false;
      a.charge = false;
      extra[a.id] = { arrivedAt: addMinutes(a.startAt, -12), calledAt: addMinutes(a.startAt, 1), inAttentionAt: addMinutes(a.startAt, 2) };
    } else if (a.startAt > now && waiting < 2) {
      waiting += 1;
      a.status = "CONFIRMED";
      extra[a.id] = waiting === 1 ? { arrivedAt: addMinutes(now, -9) } : { arrivedAt: addMinutes(now, -3), delayMinutes: null };
    }
  }

  const rows = appts.map((a, i) => {
    const past = a.endAt < now;
    const web = !past && i % 11 === 0;
    return {
      id: a.id,
      clinicId: CLINICS[a.clinic].id,
      patientId: a.patientId,
      doctorId: a.doctorId,
      boxId: a.boxId,
      startAt: a.startAt,
      endAt: a.endAt,
      // Las que se atienden con el flujo real parten confirmadas: la consulta las deja atendidas.
      status: a.consult ? "CONFIRMED" : a.status,
      paymentStatus: "PENDING",
      attentionTypeKey: a.attention,
      treatmentPlanId: a.treatmentPlanId ?? null,
      planSessionIndex: a.planSessionIndex ?? null,
      groupSessionId: a.groupSessionId ?? null,
      isOverbook: false,
      createdBy: web ? null : ctx.recepcionId,
      notes: a.groupSessionId ? null : i % 9 === 0 ? "Paciente pide hora temprano." : null,
      // Ya «recordadas»: el cron no manda recordatorios a la demo.
      reminderSentAt: addMinutes(a.startAt, -24 * 60),
      confirmedAt: a.status === "CONFIRMED" || a.status === "COMPLETED" ? addMinutes(a.startAt, -20 * 60) : null,
      confirmedVia: a.status === "CONFIRMED" || a.status === "COMPLETED" ? (i % 3 === 0 ? "whatsapp" : i % 3 === 1 ? "email" : "reception") : null,
      cancelledAt: a.status === "CANCELLED" ? addMinutes(a.startAt, -26 * 60) : null,
      cancelledVia: a.status === "CANCELLED" ? (i % 2 ? "whatsapp" : "reception") : null,
      arrivedAt: a.status === "COMPLETED" ? addMinutes(a.startAt, -7) : null,
      calledAt: a.status === "COMPLETED" ? addMinutes(a.startAt, 1) : null,
      inAttentionAt: a.status === "COMPLETED" ? addMinutes(a.startAt, 2) : null,
      bookingCampaign: web ? "web" : null,
      utmSource: web ? (i % 2 ? "instagram" : "google") : null,
      utmMedium: web ? (i % 2 ? "social" : "cpc") : null,
      createdAt: addMinutes(a.startAt, -(3 + (i % 10)) * 24 * 60),
      ...(extra[a.id] ?? {}),
    };
  });
  for (let i = 0; i < rows.length; i += 300) {
    await prisma.appointment.createMany({ data: rows.slice(i, i + 300) as never });
  }
  // Un sobrecupo en la agenda de mañana del médico.
  const tomorrow = appts.find((a) => a.doctorId === "demo_u_medicina" && a.startAt > addMinutes(now, 20 * 60) && a.clinic === "centro");
  if (tomorrow) {
    seq += 1;
    const p = byClinic("centro")[3];
    await prisma.appointment.create({
      data: {
        id: `demo_a_${seq}`,
        clinicId: ctx.clinics.centro,
        patientId: p.id,
        doctorId: "demo_u_medicina",
        boxId: tomorrow.boxId,
        startAt: tomorrow.startAt,
        endAt: addMinutes(tomorrow.startAt, 15),
        status: "SCHEDULED",
        isOverbook: true,
        attentionTypeKey: "medicina.control",
        notes: "Sobrecupo: viene a mostrar exámenes.",
        createdBy: ctx.recepcionId,
        reminderSentAt: new Date(),
      },
    });
  }
  log("Agenda", `${appts.length} citas · ${appts.filter((a) => a.consult).length} con ficha`);
  return appts;
}
