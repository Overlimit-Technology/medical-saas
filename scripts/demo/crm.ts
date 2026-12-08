/**
 * CRM, marketing, tareas, encuestas y lo demás de la operación. Son registros simples, así que van directo a la base;
 * nada queda programado para enviarse (campañas enviadas o en borrador, flujos en borrador, automatizaciones apagadas).
 */
import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/prisma";
import { CLINICS } from "./config";
import type { Ctx } from "./base";
import type { ApptRec, PatientRec } from "./agenda";
import { addMinutes, at, dayOffset, demoEmail, log, rng, today } from "./lib";

export async function seedCrm(ctx: Ctx, patients: PatientRec[], appts: ApptRec[]) {
  const clinicId = ctx.clinics.centro;
  const r = rng(31);
  const now = new Date();

  log("CRM", "embudo e interesados");
  const pipeline = await prisma.leadPipeline.create({ data: { clinicId, name: "Pacientes nuevos", isDefault: true } });
  const estetica = await prisma.leadPipeline.create({ data: { clinicId, name: "Estética", position: 1 } });
  const colDefs = [
    { name: "Nuevo", color: "#818cf8", probability: 10 },
    { name: "Contactado", color: "#38bdf8", probability: 30 },
    { name: "Evaluación agendada", color: "#f59e0b", probability: 60 },
    { name: "Ganado", color: "#22c55e", probability: 100 },
    { name: "Perdido", color: "#94a3b8", probability: 0 },
  ];
  const cols: string[] = [];
  for (let i = 0; i < colDefs.length; i++) {
    const c = await prisma.leadColumn.create({ data: { clinicId, pipelineId: pipeline.id, position: i, ...colDefs[i] } });
    cols.push(c.id);
  }
  const estCols: string[] = [];
  const estNames = ["Consulta por precio", "Evaluación", "Plan vendido"];
  for (let i = 0; i < estNames.length; i++) {
    const name = estNames[i];
    estCols.push((await prisma.leadColumn.create({ data: { clinicId, pipelineId: estetica.id, name, position: i } })).id);
  }
  const leadNames = ["Paula Ríos", "Martín Olave", "Camila Sáez", "Diego Fuenzalida", "Valeria Ortiz", "Joaquín Lillo", "Antonia Peña", "Cristián Mella", "Fernanda Vidal", "Tomás Aguilera", "Catalina Bustos", "Ignacio Parra", "Josefa Riquelme", "Felipe Cáceres", "Rocío Salinas", "Vicente Molina", "Daniela Navarro", "Benjamín Toro"];
  const channels = ["instagram", "whatsapp", "web", "facebook", "referido", "google"];
  const interests = ["Odontología", "Kinesiología", "Estética facial", "Nutrición", "Psicología", "Medicina general"];
  const converted = patients.filter((p) => p.clinic === "centro" && !p.showcase).slice(20, 23);
  for (let i = 0; i < leadNames.length; i++) {
    const colIndex = i < 5 ? 0 : i < 9 ? 1 : i < 12 ? 2 : i < 15 ? 3 : 4;
    const interest = interests[i % interests.length];
    const est = interest === "Estética facial" && i % 2 === 0;
    const created = at(dayOffset(-r.int(1, 45)), `${r.int(9, 20)}:${String(r.int(0, 59)).padStart(2, "0")}`);
    const lead = await prisma.crmLead.create({
      data: {
        clinicId,
        columnId: est ? estCols[i % 3] : cols[colIndex],
        name: leadNames[i],
        channel: channels[i % channels.length],
        phone: `+5690002${String(1000 + i).slice(-4)}`,
        email: demoEmail(`interesado${i + 1}`),
        sector: interest,
        priority: i % 4 === 0 ? "high" : i % 3 === 0 ? "low" : "medium",
        estimatedBudget: est ? 480000 : r.pick([35000, 45000, 180000, 320000]),
        mainNote: `Pregunta por ${interest.toLowerCase()}. ${r.pick(["Quiere hora en la tarde.", "Tiene Isapre Colmena.", "Viene recomendado por una paciente.", "Pidió precios por WhatsApp."])}`,
        tags: [interest, channels[i % channels.length]],
        converted: colIndex === 3,
        convertedPatientId: colIndex === 3 ? converted[i - 12]?.id ?? null : null,
        followUpDate: colIndex < 3 ? at(dayOffset(r.int(0, 5)), "10:00") : null,
        assignedDoctorId: interest === "Odontología" ? "demo_u_odontologia" : null,
        aiScore: r.int(35, 92),
        aiTemperature: r.pick(["hot", "warm", "cold"]),
        aiSummary: `Interesado en ${interest.toLowerCase()}, respondió rápido y pidió valores.`,
        aiNextAction: colIndex < 2 ? "Llamar y ofrecer evaluación esta semana" : "Confirmar asistencia a la evaluación",
        aiScoredAt: addMinutes(created, 30),
        communicationsConsent: true,
        communicationsConsentAt: created,
        createdAt: created,
      },
    });
    await prisma.crmLeadNote.create({ data: { leadId: lead.id, text: r.pick(["Se le enviaron precios y horarios.", "No contestó, volver a llamar el jueves.", "Agendó evaluación para la próxima semana."]), createdAt: addMinutes(created, 90) } });
    await prisma.crmLeadActivity.create({ data: { leadId: lead.id, type: "created", userId: "demo_u_marketing", userName: "Ignacio Rojas", createdAt: created } });
    if (colIndex > 0) await prisma.crmLeadActivity.create({ data: { leadId: lead.id, type: "moved", fromValue: "Nuevo", toValue: colDefs[colIndex].name, userId: "demo_u_marketing", userName: "Ignacio Rojas", createdAt: addMinutes(created, 60 * 24) } });
  }

  log("CRM", "campañas, flujos y formularios");
  const campaigns = [
    { name: "Mes del corazón · chequeo preventivo", channel: "email", status: "sent", objective: "agendar", segment: "Pacientes 40+ sin control en 6 meses", message: "Este mes tu chequeo preventivo con 20 % de descuento. Agenda en línea.", startsAt: at(dayOffset(-40), "09:00"), endsAt: at(dayOffset(-10), "23:00"), sent: 412, opened: 186, replies: 22, appointments: 17, clicks: 74 },
    { name: "Limpieza dental de verano", channel: "whatsapp", status: "sent", objective: "agendar", segment: "Pacientes de odontología", message: "Hola {nombre}, ¿agendamos tu limpieza antes de las vacaciones?", startsAt: at(dayOffset(-18), "10:00"), endsAt: at(dayOffset(-4), "23:00"), sent: 96, opened: 88, replies: 31, appointments: 12 },
    { name: "Láser despigmentante · Instagram Ads", channel: "instagram", status: "active", objective: "captar", segment: "Mujeres 25-45, Providencia y Ñuñoa", message: "Despídete de las manchas: evaluación gratis.", startsAt: at(dayOffset(-7), "00:00"), endsAt: at(dayOffset(14), "23:00"), budget: 300000, spent: 128500, impressions: 48210, clicks: 1290, leads: 23 },
    { name: "Reactivación pacientes kine", channel: "email", status: "draft", objective: "reactivar", segment: "Sin sesiones en 3 meses", message: "Te extrañamos: retoma tus ejercicios con una sesión de evaluación." },
  ];
  for (const c of campaigns) await prisma.crmCampaign.create({ data: { clinicId, createdById: "demo_u_marketing", ...c, createdAt: c.startsAt ? addMinutes(c.startsAt, -3 * 24 * 60) : now } });
  await prisma.crmFlow.create({
    data: {
      clinicId,
      name: "Bienvenida a nuevos interesados",
      status: "draft",
      trigger: { type: "lead_created" },
      steps: [
        { type: "send_message", channel: "whatsapp", text: "¡Hola! Gracias por escribirnos. ¿Te ayudamos a agendar?" },
        { type: "wait", hours: 24 },
        { type: "create_task", title: "Llamar al interesado" },
      ],
      updatedBy: "demo_u_marketing",
    },
  });
  await prisma.crmForm.create({
    data: {
      clinicId,
      slug: "demo-zensya-evaluacion-estetica",
      name: "Evaluación estética",
      title: "Agenda tu evaluación estética sin costo",
      intro: "Déjanos tus datos y te contactamos hoy.",
      fields: [
        { key: "name", label: "Nombre", type: "text", required: true },
        { key: "phone", label: "Teléfono", type: "tel", required: true },
        { key: "interest", label: "¿Qué te interesa?", type: "select", options: ["Manchas", "Acné", "Rejuvenecimiento"] },
      ],
      thanks: "¡Gracias! Te escribiremos en menos de 2 horas.",
      columnId: estCols[0],
      tags: ["Formulario web"],
      views: 640,
      submissions: 37,
    },
  });

  log("CRM", "eventos, promociones y reputación");
  await prisma.clinicEvent.create({ data: { clinicId, slug: "demo-zensya-charla-dolor-lumbar", title: "Charla: cuida tu espalda en la oficina", description: "Kinesiología te enseña pausas activas y ergonomía.", location: "CLINIC", boxId: ctx.boxes.centro["Sala Kine"], startAt: at(dayOffset(9), "19:00"), endAt: at(dayOffset(9), "20:00"), hostId: "demo_u_kinesiologia", capacity: 15, createdById: "demo_u_marketing" } });
  await prisma.clinicPromotion.create({ data: { clinicId, slug: "demo-zensya-limpieza-verano", title: "Limpieza dental $35.000", description: "Destartraje y pulido con evaluación incluida.", highlight: "-20 %", validUntil: at(dayOffset(25), "23:59"), createdById: "demo_u_marketing" } });
  const comments = ["Excelente atención, muy puntuales.", "La recepción muy amable.", "Me explicaron todo con calma.", "Tuve que esperar 20 minutos.", ""];
  const surveyable = appts.filter((a) => a.status === "COMPLETED" && a.endAt > at(dayOffset(-30), "00:00") && a.endAt < now && !a.groupSessionId);
  let surveys = 0;
  for (const a of surveyable) {
    if (!r.chance(0.55)) continue;
    const score = r.chance(0.08) ? r.int(2, 3) : r.chance(0.3) ? 4 : 5;
    await prisma.satisfactionSurvey.create({
      data: {
        clinicId: CLINICS[a.clinic].id,
        appointmentId: a.id,
        patientId: a.patientId,
        tokenHash: createHash("sha256").update(randomBytes(24)).digest("hex"),
        channel: "EMAIL",
        sentAt: addMinutes(a.endAt, 60),
        expiresAt: addMinutes(a.endAt, 60 * 24 * 7),
        respondedAt: addMinutes(a.endAt, 60 * r.int(2, 30)),
        score,
        comment: score <= 3 ? "Tuve que esperar más de lo que me dijeron." : r.pick(comments) || null,
        createdAt: addMinutes(a.endAt, 60),
      },
    });
    surveys += 1;
  }
  for (const [score, comment] of [[5, "Muy buena atención de la doctora."], [2, "No me devolvieron el llamado."], [4, ""]] as const) {
    await prisma.reviewFeedback.create({ data: { clinicId, score, comment, createdAt: at(dayOffset(-r.int(1, 20)), "18:00") } });
  }

  log("CRM", "tareas, lista de espera, vacaciones y avisos");
  const centroPatients = patients.filter((p) => p.clinic === "centro");
  const tasks = [
    { title: "Llamar a pacientes que no asistieron ayer", type: "CALL", assignedToUserId: ctx.recepcionId, dueAt: at(today(), "11:00"), priority: "HIGH" },
    { title: "Confirmar citas de mañana", type: "CONFIRM", assignedToUserId: ctx.recepcionId, dueAt: at(today(), "16:00") },
    { title: "Cobrar saldo pendiente del presupuesto dental", type: "CHARGE", assignedToUserId: ctx.recepcionId, patientId: centroPatients.find((p) => p.showcase === "javier")?.id, dueAt: at(dayOffset(1), "12:00") },
    { title: "Firmar fichas abiertas de la semana", type: "SIGNATURE", assignedToUserId: "demo_u_medicina", dueAt: at(dayOffset(2), "18:00") },
    { title: "Revisar resultados de TSH de Marcela Díaz", type: "RECORD", assignedToUserId: "demo_u_medicina", patientId: centroPatients.find((p) => p.showcase === "marcela")?.id, dueAt: at(dayOffset(3), "10:00"), requiredPermission: "PATIENTS" },
    { title: "Enviar facturas a Isapre Colmena", type: "OTHER", assignedToUserId: "demo_u_contador", dueAt: at(dayOffset(4), "17:00") },
    { title: "Preparar parrilla de Instagram de enero", type: "OTHER", assignedToUserId: "demo_u_marketing", dueAt: at(dayOffset(6), "17:00") },
    { title: "Pedir cotización de nueva camilla", type: "APPROVAL", assignedToUserId: "demo_u_coordinacion", dueAt: at(dayOffset(-2), "17:00") },
    { title: "Actualizar precios de estética", type: "OTHER", assignedToUserId: ctx.ownerId, status: "DONE", completedAt: at(dayOffset(-5), "15:00"), completedById: ctx.ownerId },
  ];
  for (const t of tasks) await prisma.task.create({ data: { clinicId, createdById: "demo_u_coordinacion", ...t, dueHasTime: true } as never });
  const waitlist = centroPatients.filter((p) => !p.showcase).slice(30, 34);
  for (let i = 0; i < waitlist.length; i++) {
    const p = waitlist[i];
    await prisma.waitlistEntry.create({ data: { clinicId, patientId: p.id, doctorId: ["demo_u_dermatologia", "demo_u_psicologia", "demo_u_odontologia", null][i], fromDate: today(), toDate: dayOffset(14), timePreference: ["morning", "afternoon", "any", "any"][i], priority: i === 0 ? 1 : 0, notes: "Avisar si se libera una hora antes.", createdById: ctx.recepcionId } });
  }
  await prisma.vacationRequest.create({ data: { clinicId, userId: "demo_u_psicologia", startDate: dayOffset(30), endDate: dayOffset(44), note: "Vacaciones de verano", status: "APPROVED", reviewerId: ctx.ownerId, reviewedAt: at(dayOffset(-3), "12:00") } });
  await prisma.vacationRequest.create({ data: { clinicId, userId: "demo_u_kinesiologia", startDate: dayOffset(20), endDate: dayOffset(24), note: "Congreso de kinesiología", status: "PENDING" } });
  await prisma.clinicClosure.create({ data: { clinicId, date: dayOffset(23), kind: "CLOSED", name: "Jornada de capacitación del equipo", createdById: ctx.ownerId } });
  const alert = await prisma.internalAlert.create({ data: { clinicId, createdById: ctx.ownerId, title: "Corte de agua el jueves", message: "El jueves entre 14:00 y 16:00 habrá corte de agua en el edificio. Reagendar procedimientos dentales de ese horario." } });
  for (const u of ["demo_u_recepcion", "demo_u_odontologia", "demo_u_medicina", "demo_u_kinesiologia"]) await prisma.internalAlertRecipient.create({ data: { alertId: alert.id, userId: u } });
  // Automatizaciones de ejemplo, apagadas: la demo nunca envía mensajes.
  await prisma.appointmentAutomation.create({ data: { clinicId, name: "Tarea: llamar si no confirma 24 h antes", enabled: false, trigger: "unconfirmed_before", offsetHours: 24, action: "task", config: { title: "Llamar para confirmar la cita", assign: "SECRETARY", taskType: "CONFIRM", dueHours: 2 }, createdById: ctx.ownerId } });
  await prisma.appointmentAutomation.create({ data: { clinicId, name: "Aviso si no asistió", enabled: false, trigger: "no_show", offsetHours: 0, action: "alert", config: { title: "Paciente no asistió", roles: ["ADMIN", "SECRETARY"] }, createdById: ctx.ownerId } });
  log("CRM", `${surveys} encuestas respondidas`);
}
