/**
 * Documentos de la demo con los servicios reales: plantillas, documentos del paciente (PDF), consentimientos firmados
 * y pendientes, radiografías, fotos clínicas y PDF de exámenes (en Cloudinary, carpeta de la clínica demo),
 * presupuestos, órdenes de examen con resultados y cuentas del portal del paciente.
 */
import { prisma } from "@/lib/prisma";
import { FormTemplatesService } from "@/server/form-templates/FormTemplatesService";
import { PatientDocumentsService } from "@/server/documents/PatientDocumentsService";
import { ConsentRequestService } from "@/server/consents/ConsentRequestService";
import { recordPhotoConsent } from "@/server/consents/PhotoConsent";
import { BudgetService } from "@/server/budgets/BudgetService";
import { ExamOrdersService } from "@/server/exams/ExamOrdersService";
import { StorageService } from "@/server/storage/StorageService";
import { putImagingFile } from "@/server/imaging/imagingStorage";
import type { Ctx } from "./base";
import type { ApptRec, PatientRec } from "./agenda";
import { addMinutes, at, dayOffset, fakePdf, fakeSignatureDataUrl, fakeSkinPhoto, fakeXray, log } from "./lib";

const v = (name: string) => `<span data-variable="${name}"></span>`;

const TEMPLATES = [
  {
    key: "informe",
    name: "Informe médico",
    templateType: "REPORT" as const,
    body: `<h2>Informe médico</h2><p>Paciente: ${v("paciente.nombre")}, RUT ${v("paciente.rut")}, ${v("paciente.edad")}.</p><p>Se deja constancia de que el paciente se encuentra en control en ${v("sede.nombre")} por el cuadro descrito en su ficha clínica, con buena adherencia al tratamiento indicado.</p><p>${v("fecha")}</p><p>${v("profesional.nombre")}<br/>${v("profesional.especialidad")} · RUT ${v("profesional.rut")}</p>`,
  },
  {
    key: "certificado",
    name: "Certificado de atención",
    templateType: "ATTENDANCE_CERTIFICATE" as const,
    body: `<h2>Certificado de atención</h2><p>Certifico que ${v("paciente.nombre")}, RUT ${v("paciente.rut")}, fue atendido(a) en ${v("sede.nombre")} el día ${v("cita.fecha")} a las ${v("cita.hora")}.</p><p>Se extiende a petición del interesado para los fines que estime conveniente.</p><p>${v("profesional.nombre")}</p>`,
  },
  {
    key: "orden_kine",
    name: "Orden de kinesiología",
    templateType: "ORDER" as const,
    body: `<h2>Orden de kinesiología</h2><p>Paciente: ${v("paciente.nombre")} (${v("paciente.rut")}).</p><p>Se indican 12 sesiones de kinesiología motora, 2 por semana, para rehabilitación de rodilla derecha.</p><p>${v("profesional.nombre")} · ${v("fecha")}</p>`,
  },
  {
    key: "indicaciones",
    name: "Indicaciones post procedimiento estético",
    templateType: "GENERIC" as const,
    body: `<h2>Indicaciones después de tu procedimiento</h2><p>${v("paciente.nombre")}, sigue estas indicaciones durante 7 días:</p><ul><li>Protector solar FPS 50 cada 3 horas.</li><li>No exponerte al sol ni a piscinas.</li><li>Lavar la zona con agua tibia y jabón suave.</li></ul><p>Ante enrojecimiento intenso o ampollas, llama a ${v("sede.telefono")}.</p>`,
  },
  {
    key: "consent_odonto",
    name: "Consentimiento endodoncia y rehabilitación",
    templateType: "CONSENT" as const,
    body: `<h2>Consentimiento informado: endodoncia y corona</h2><p>Yo, ${v("paciente.nombre")}, RUT ${v("paciente.rut")}, autorizo a ${v("profesional.nombre")} a realizar el tratamiento de endodoncia y la posterior rehabilitación con corona.</p><p>Se me explicaron los beneficios, riesgos (dolor, inflamación, fractura del diente, necesidad de retratamiento) y alternativas, y pude hacer preguntas.</p>`,
  },
  {
    key: "consent_estetica",
    name: "Consentimiento láser y peeling",
    templateType: "CONSENT" as const,
    body: `<h2>Consentimiento informado: láser y peeling</h2><p>Yo, ${v("paciente.nombre")}, autorizo el procedimiento estético indicado por ${v("profesional.nombre")}.</p><p>Entiendo que puede haber enrojecimiento, descamación o cambios de pigmentación, y que debo seguir las indicaciones de cuidado.</p>`,
  },
];

async function uploadImaging(input: {
  clinicId: string;
  patientId: string;
  buffer: Buffer;
  mime: "image/png" | "application/pdf";
  kind: "XRAY" | "PHOTO" | "EXAM_PDF";
  studyName: string;
  doctorName: string;
  zone?: string | null;
  observation: string;
  studiedAt: Date;
  appointmentId?: string | null;
  uploadedById: string;
  treatmentPlanId?: string | null;
}) {
  const category = input.kind === "EXAM_PDF" ? "DOCUMENT" : "IMAGING";
  const reservationId = await StorageService.reserve({ clinicId: input.clinicId, category, sizeBytes: input.buffer.length, patientId: input.patientId, uploadedById: input.uploadedById });
  const stored = await putImagingFile({ buffer: input.buffer, type: input.mime === "application/pdf" ? { mime: "application/pdf", ext: "pdf" } : { mime: "image/png", ext: "png" }, clinicId: input.clinicId, patientId: input.patientId });
  await StorageService.commit(reservationId, stored, { userId: input.uploadedById, role: "DOCTOR" });
  const row = await prisma.patientImaging.create({
    data: {
      clinicId: input.clinicId,
      patientId: input.patientId,
      studyName: input.studyName,
      doctorName: input.doctorName,
      status: "completado",
      storageKey: stored.storageKey,
      storageProvider: stored.storageProvider,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
      observation: input.observation,
      studiedAt: input.studiedAt,
      createdAt: input.studiedAt,
      kind: input.kind,
      zone: input.zone ?? null,
      appointmentId: input.appointmentId ?? null,
      treatmentPlanId: input.treatmentPlanId ?? null,
    },
  });
  await StorageService.attach(input.clinicId, stored.storageKey, { ownerType: "PatientImaging", ownerId: row.id });
}

export async function seedDocuments(ctx: Ctx, patients: PatientRec[], appts: ApptRec[]) {
  const clinicId = ctx.clinics.centro;
  const owner = { userId: ctx.ownerId, role: "ADMIN" };
  const show = (key: string) => patients.find((p) => p.showcase === key)!;
  const [marcela, javier, francisca, sofia] = ["marcela", "javier", "francisca", "sofia"].map(show);
  const pastOf = (p: PatientRec) => appts.filter((a) => a.patientId === p.id && a.status === "COMPLETED").sort((a, b) => +a.startAt - +b.startAt);
  const futureOf = (p: PatientRec) => appts.filter((a) => a.patientId === p.id && a.startAt > new Date()).sort((a, b) => +a.startAt - +b.startAt);

  log("Documentos", "plantillas");
  const tpl: Record<string, string> = {};
  for (const t of TEMPLATES) {
    const created = (await FormTemplatesService.create(clinicId, owner, { name: t.name, templateType: t.templateType, body: t.body, includeLogo: true, fields: [{ label: "Observaciones", fieldType: "TEXTAREA", position: 0, isRequired: false }] })) as { id: string };
    tpl[t.key] = created.id;
  }
  // El consentimiento de endodoncia se exige antes de atender esa prestación; el estético, antes de un procedimiento.
  await ConsentRequestService.setRequirements(clinicId, tpl.consent_odonto, { treatmentIds: [ctx.treatments.centro.odo_endodoncia.id], attentionTypeKeys: [] }, owner);
  await ConsentRequestService.setRequirements(clinicId, tpl.consent_estetica, { treatmentIds: [ctx.treatments.centro.der_laser.id, ctx.treatments.centro.der_peeling.id], attentionTypeKeys: [] }, owner);

  log("Documentos", "consentimientos");
  // Javier firmó el de endodoncia (por enlace); Sofía tiene el estético pendiente de firma.
  const jReq = (await ConsentRequestService.create({ clinicId, patientId: javier.id, appointmentId: futureOf(javier)[0]?.id ?? null, templateId: tpl.consent_odonto, channel: "LINK", send: false, actor: { userId: "demo_u_odontologia", role: "DOCTOR" } })) as { id: string; token: string };
  await ConsentRequestService.sign(jReq.token, { answer: javier.birth, signerName: javier.fullName, relation: "SELF", signature: fakeSignatureDataUrl(11), accept: true, ip: "190.100.10.20", userAgent: "Demo" });
  await ConsentRequestService.create({ clinicId, patientId: sofia.id, appointmentId: futureOf(sofia)[0]?.id ?? null, templateId: tpl.consent_estetica, channel: "LINK", send: false, actor: { userId: "demo_u_dermatologia", role: "DOCTOR" } });
  await recordPhotoConsent({ clinicId, patientId: sofia.id, signerName: sofia.fullName, relation: "SELF", actorId: "demo_u_dermatologia" });

  log("Documentos", "documentos del paciente");
  const doc = async (p: PatientRec, templateId: string, doctorId: string, a?: ApptRec, title?: string) => {
    const created = (await PatientDocumentsService.create({ clinicId, patientId: p.id, templateId, appointmentId: a?.id ?? null, actor: { userId: doctorId, role: "DOCTOR", clinical: true }, title: title ?? null })) as { id: string };
    if (a) await prisma.$executeRaw`UPDATE "PatientDocument" SET "createdAt" = ${addMinutes(a.endAt, -2)} WHERE id = ${created.id}`;
    await PatientDocumentsService.share({ clinicId, patientId: p.id, id: created.id, via: "portal", actor: { userId: doctorId, role: "DOCTOR", clinical: true } }).catch(() => null);
    return created.id;
  };
  const mPast = pastOf(marcela);
  await doc(marcela, tpl.informe, "demo_u_medicina", mPast[mPast.length - 1]);
  await doc(marcela, tpl.certificado, "demo_u_medicina", mPast[0]);
  await doc(francisca, tpl.orden_kine, "demo_u_kinesiologia", pastOf(francisca)[0]);
  await doc(sofia, tpl.indicaciones, "demo_u_dermatologia", pastOf(sofia)[1] ?? pastOf(sofia)[0]);
  for (const p of patients.filter((x) => x.clinic === "centro" && !x.showcase).slice(0, 6)) {
    const a = pastOf(p).find((x) => x.doctorId === "demo_u_medicina");
    if (a) await doc(p, tpl.certificado, "demo_u_medicina", a);
  }

  log("Documentos", "imágenes y archivos (Cloudinary)");
  const jPast = pastOf(javier);
  await uploadImaging({ clinicId, patientId: javier.id, buffer: fakeXray(1, "dental"), mime: "image/png", kind: "XRAY", studyName: "Radiografía panorámica", doctorName: "Dra. Josefina Vergara", zone: "Arcada completa", observation: "Caries profunda en 3.6 con compromiso pulpar. Resina filtrada en 1.7.", studiedAt: jPast[0]?.startAt ?? at(dayOffset(-40), "10:00"), appointmentId: jPast[0]?.id, uploadedById: "demo_u_odontologia" });
  await uploadImaging({ clinicId, patientId: javier.id, buffer: fakeXray(2, "dental"), mime: "image/png", kind: "XRAY", studyName: "Radiografía periapical 3.6", doctorName: "Dra. Josefina Vergara", zone: "3.6", observation: "Conductometría: longitud de trabajo 21 mm.", studiedAt: jPast[1]?.startAt ?? at(dayOffset(-20), "10:00"), appointmentId: jPast[1]?.id, uploadedById: "demo_u_odontologia" });
  const fPast = pastOf(francisca);
  const plan = await prisma.treatmentPlan.findFirst({ where: { patientId: francisca.id }, select: { id: true } });
  await uploadImaging({ clinicId, patientId: francisca.id, buffer: fakeXray(3, "rodilla"), mime: "image/png", kind: "XRAY", studyName: "Radiografía rodilla derecha AP y lateral", doctorName: "Traumatología externa", zone: "Rodilla derecha", observation: "Sin lesiones óseas. Aumento de partes blandas medial.", studiedAt: fPast[0]?.startAt ?? at(dayOffset(-35), "10:00"), appointmentId: fPast[0]?.id, uploadedById: "demo_u_kinesiologia", treatmentPlanId: plan?.id });
  await uploadImaging({ clinicId, patientId: francisca.id, buffer: fakePdf("Ecografía de rodilla derecha", ["Paciente: Francisca Torres Reyes", "Ligamento colateral medial engrosado, con desgarro parcial de fibras profundas.", "Meniscos sin alteraciones.", "Impresión: esguince grado II de LCM."]), mime: "application/pdf", kind: "EXAM_PDF", studyName: "Ecografía rodilla derecha", doctorName: "Imagenología externa", zone: "Rodilla derecha", observation: "Informe externo traído por la paciente.", studiedAt: fPast[0]?.startAt ?? at(dayOffset(-35), "10:00"), uploadedById: "demo_u_kinesiologia", treatmentPlanId: plan?.id });
  const sPast = pastOf(sofia);
  for (let i = 0; i < Math.min(3, sPast.length || 1); i++) {
    const a = sPast[i];
    await uploadImaging({ clinicId, patientId: sofia.id, buffer: fakeSkinPhoto(20 + i), mime: "image/png", kind: "PHOTO", studyName: i === 0 ? "Foto inicial mejillas" : `Control sesión ${i + 1}`, doctorName: "Dra. Isidora Pérez", zone: "Mejillas", observation: i === 0 ? "Melasma centrofacial, antes del tratamiento." : "Aclaramiento progresivo.", studiedAt: a?.startAt ?? at(dayOffset(-30 + i * 14), "11:00"), appointmentId: a?.id, uploadedById: "demo_u_dermatologia" });
  }
  await uploadImaging({ clinicId, patientId: marcela.id, buffer: fakePdf("Ecografía tiroidea", ["Paciente: Marcela Díaz Fuentes", "Tiroides de tamaño normal, ecoestructura levemente heterogénea.", "Sin nódulos.", "Impresión: compatible con tiroiditis crónica."]), mime: "application/pdf", kind: "EXAM_PDF", studyName: "Ecografía tiroidea", doctorName: "Imagenología externa", zone: "Cuello", observation: "Informe externo.", studiedAt: mPast[0]?.startAt ?? at(dayOffset(-45), "10:00"), uploadedById: "demo_u_medicina" });

  log("Documentos", "presupuestos");
  const cashSession = { userId: ctx.ownerId, clinicId, role: "ADMIN", permissions: [] as string[], isSuperAdmin: false };
  const t = ctx.treatments.centro;
  const jBudget = (await BudgetService.save(cashSession, {
    patientId: javier.id,
    title: "Rehabilitación pieza 3.6 y limpieza",
    lines: [
      { treatmentId: t.odo_limpieza.id, stage: "Etapa 1", description: t.odo_limpieza.name, quantity: 1, unitPrice: t.odo_limpieza.price },
      { treatmentId: t.odo_endodoncia.id, stage: "Etapa 2", description: `${t.odo_endodoncia.name} (3.6)`, quantity: 1, unitPrice: t.odo_endodoncia.price },
      { treatmentId: t.odo_corona.id, stage: "Etapa 3", description: `${t.odo_corona.name} (3.6)`, quantity: 1, unitPrice: t.odo_corona.price },
      { treatmentId: t.odo_resina.id, stage: "Etapa 3", description: `${t.odo_resina.name} (1.7)`, quantity: 1, unitPrice: t.odo_resina.price },
    ],
    discount: { kind: "PERCENT", value: 5, reason: "Pago del plan completo" },
    validUntil: dayOffset(30),
    paymentTerms: "Abono de 50 % al iniciar cada etapa. Hasta 3 cuotas sin interés con tarjeta.",
  })) as { id: string };
  const jItems = await prisma.budgetItem.findMany({ where: { budgetId: jBudget.id }, orderBy: { position: "asc" }, select: { id: true } });
  // «Enviado» solo por el portal del paciente: no sale correo ni WhatsApp.
  await BudgetService.send(cashSession, { id: jBudget.id, via: ["portal"] });
  await BudgetService.staffRespond(cashSession, { id: jBudget.id, action: "accept", itemIds: jItems.slice(0, 3).map((i) => i.id) });
  const sBudget = (await BudgetService.save(cashSession, {
    patientId: sofia.id,
    title: "Plan despigmentante 6 sesiones",
    lines: [
      { treatmentId: t.der_laser.id, description: "Sesión láser despigmentante", quantity: 6, unitPrice: t.der_laser.price },
      { treatmentId: t.der_peeling.id, description: "Peeling de mantención", quantity: 2, unitPrice: t.der_peeling.price },
    ],
    discount: { kind: "AMOUNT", value: 60000, reason: "Promoción de verano" },
    validUntil: dayOffset(20),
    paymentTerms: "Pago por sesión o plan completo con 10 % de descuento.",
    notes: "Incluye control fotográfico en cada sesión.",
  })) as { id: string };
  await BudgetService.send(cashSession, { id: sBudget.id, via: ["portal"] });

  log("Documentos", "órdenes de examen");
  const actor = { userId: "demo_u_medicina", role: "DOCTOR", clinicId };
  const lab = (await ExamOrdersService.saveLab({ ...actor, userId: ctx.ownerId, role: "ADMIN" }, { name: "Laboratorio Clínico Demo", email: "resultados.lab@demo.zensya.cl", phone: "+56 2 2900 1111" })) as { id: string };
  const catalog: Record<string, string> = {};
  for (const [name, code, category] of [
    ["Hemograma completo", "0301045", "Hematología"],
    ["Perfil tiroideo (TSH y T4 libre)", "0303024", "Hormonas"],
    ["Perfil lipídico", "0302034", "Bioquímica"],
    ["Glicemia en ayunas", "0302047", "Bioquímica"],
    ["Hemoglobina glicosilada", "0301041", "Bioquímica"],
    ["Orina completa", "0309022", "Orina"],
  ] as const) {
    const item = (await ExamOrdersService.saveCatalogItem({ ...actor, userId: ctx.ownerId, role: "ADMIN" }, { name, code, category })) as { id: string };
    catalog[name] = item.id;
  }
  const o1 = (await ExamOrdersService.create(actor, { patientId: marcela.id, appointmentId: mPast[0]?.id ?? null, labId: lab.id, indications: "Ayuno de 8 horas. Tomar la levotiroxina después del examen.", items: [{ catalogItemId: catalog["Perfil tiroideo (TSH y T4 libre)"] }, { catalogItemId: catalog["Hemograma completo"] }, { catalogItemId: catalog["Perfil lipídico"] }] })) as { id: string };
  await ExamOrdersService.addResult(actor, {
    id: o1.id,
    patientId: marcela.id,
    confirmPatient: true,
    pdf: fakePdf("Resultados de laboratorio", ["Paciente: Marcela Díaz Fuentes", "TSH: 7,8 uUI/mL (0,4 - 4,0) ALTO", "T4 libre: 0,8 ng/dL (0,9 - 1,7) BAJO", "Hemograma: dentro de rangos normales", "Colesterol total: 214 mg/dL", "LDL: 138 mg/dL"]),
    notes: "TSH elevada y T4L baja: compatible con hipotiroidismo.",
    outOfRange: true,
  });
  await ExamOrdersService.review(actor, { id: o1.id, note: "Se inicia levotiroxina 75 mcg. Control con TSH en 6 semanas." });
  await ExamOrdersService.create(actor, { patientId: marcela.id, appointmentId: mPast[mPast.length - 1]?.id ?? null, labId: lab.id, indications: "Control de TSH a las 6 semanas de tratamiento.", items: [{ catalogItemId: catalog["Perfil tiroideo (TSH y T4 libre)"] }] });
  for (const p of patients.filter((x) => x.clinic === "centro" && !x.showcase).slice(6, 10)) {
    const a = pastOf(p).find((x) => x.doctorId === "demo_u_medicina");
    if (a) await ExamOrdersService.create(actor, { patientId: p.id, appointmentId: a.id, labId: lab.id, indications: "Ayuno de 8 horas.", items: [{ catalogItemId: catalog["Glicemia en ayunas"] }, { catalogItemId: catalog["Hemoglobina glicosilada"] }, { catalogItemId: catalog["Orina completa"] }] });
  }
  if (mPast[0]) await prisma.$executeRaw`UPDATE "ExamOrder" SET "createdAt" = ${addMinutes(mPast[0].endAt, -2)} WHERE id = ${o1.id}`;

  log("Documentos", "portal del paciente");
  for (const p of [marcela, francisca, sofia]) {
    await prisma.patientAccount.create({ data: { clinicId, patientId: p.id, email: p.email, passwordHash: ctx.passwordHash, emailVerifiedAt: at(dayOffset(-30), "20:00"), lastLoginAt: at(dayOffset(-2), "21:15") } });
  }
}
