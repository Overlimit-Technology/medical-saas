/**
 * Ficha clínica de la demo: cada cita atendida pasa por el flujo real de consulta (iniciar → cerrar), que cifra los
 * datos clínicos con la clave de producción. Después se corrigen las fechas para que queden en el día de la cita.
 */
import { prisma } from "@/lib/prisma";
import { ConsultationsService } from "@/server/consultations/ConsultationsService";
import type { ConsultationDraft } from "@/domain/consultations/entities/Consultation";
import { CLINICS } from "./config";
import type { ApptRec, PatientRec } from "./agenda";
import { addMinutes, inBatches, log, rng } from "./lib";

async function retry<T>(fn: () => Promise<T>, tries = 5): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (i < tries - 1 && /Transaction API error|timed out|Connection terminated|ECONNRESET|expired transaction|Unable to start a transaction|deadlock|timeout/i.test(msg)) {
        await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
        continue;
      }
      throw e;
    }
  }
}

const hash = (s: string) => s.split("").reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);

const MED_DX = [
  { dx: "Hipertensión arterial esencial", code: "I10", cc: "Control de presión arterial", rx: "Losartán 50 mg, 1 comprimido cada 12 horas" },
  { dx: "Infección respiratoria aguda alta", code: "J06.9", cc: "Dolor de garganta y fiebre hace 3 días", rx: "Paracetamol 500 mg, 2 comprimidos cada 8 horas por 5 días" },
  { dx: "Lumbago mecánico", code: "M54.5", cc: "Dolor lumbar después de levantar peso", rx: "Ibuprofeno 400 mg cada 8 horas por 5 días, con comida" },
  { dx: "Diabetes mellitus tipo 2", code: "E11.9", cc: "Control de diabetes y resultados de hemoglobina glicosilada", rx: "Metformina 850 mg, 1 comprimido con almuerzo y cena" },
  { dx: "Gastritis aguda", code: "K29.1", cc: "Ardor en la boca del estómago", rx: "Omeprazol 20 mg en ayunas por 30 días" },
  { dx: "Cefalea tensional", code: "G44.2", cc: "Dolor de cabeza en las tardes", rx: "Paracetamol 1 g si hay dolor, máximo 3 veces al día" },
  { dx: "Dislipidemia mixta", code: "E78.2", cc: "Revisión de perfil lipídico", rx: "Atorvastatina 20 mg, 1 comprimido en la noche" },
  { dx: "Rinitis alérgica", code: "J30.4", cc: "Estornudos y congestión nasal en las mañanas", rx: "Loratadina 10 mg, 1 al día por 14 días" },
];

function medicina(r: ReturnType<typeof rng>, p: PatientRec, first: boolean): ConsultationDraft {
  const d = p.showcase === "marcela" ? { dx: "Hipotiroidismo primario", code: "E03.9", cc: first ? "Cansancio, caída del pelo y aumento de peso" : "Control de hipotiroidismo con exámenes", rx: "Levotiroxina 75 mcg en ayunas, todos los días" } : MED_DX[hash(p.id) % MED_DX.length];
  const sys = r.int(112, 148);
  return {
    sections: {
      chiefComplaint: d.cc,
      anamnesis: first
        ? `Paciente consulta por ${d.cc.toLowerCase()}. Sin antecedentes de hospitalizaciones. Vive con su familia, trabaja en oficina. Niega tabaco; alcohol ocasional.`
        : `Refiere buena adherencia al tratamiento indicado. ${r.pick(["Se siente mejor.", "Persisten molestias leves.", "Sin efectos adversos."])}`,
      allergies: r.pick(["No refiere", "No refiere", "Penicilina (rash)", "AINEs"]),
      currentMedication: first ? r.pick(["Ninguno", "Anticonceptivo oral", "Vitamina D"]) : d.rx,
      physicalExam: `Buen estado general, hidratado. Cardiopulmonar sin hallazgos. Abdomen blando, indoloro. ${r.pick(["Faringe eritematosa.", "Sin adenopatías.", "Tiroides no palpable."])}`,
      diagnosis: d.dx,
      diagnosisCode: d.code,
      prescription: d.rx,
      indications: "Control en 4 semanas con exámenes. Consultar en urgencia si hay fiebre sobre 39 °C o dificultad para respirar.",
      carePlan: first ? "Se solicitan exámenes de laboratorio. Educación sobre el tratamiento." : "Mantener tratamiento. Reforzar actividad física.",
    },
    vitals: {
      systolicBp: String(sys),
      diastolicBp: String(sys - r.int(38, 50)),
      heartRate: String(r.int(62, 92)),
      temperature: (36 + r.int(1, 12) / 10).toFixed(1),
      oxygenSaturation: String(r.int(95, 99)),
      weight: String(r.int(55, 92)),
      height: String(r.int(152, 184)),
    },
    blocks: {
      "note.s": d.cc,
      "note.o": "PA y signos vitales dentro de rango. Examen físico sin hallazgos de alarma.",
      "note.a": d.dx,
      "note.p": `${d.rx}. Control en 4 semanas.`,
    },
  };
}

function odontologia(r: ReturnType<typeof rng>, p: PatientRec, attention: string): ConsultationDraft {
  const piece = p.showcase === "javier" ? "3.6" : r.pick(["1.6", "2.6", "3.6", "4.6", "1.1", "2.4"]);
  if (attention === "odontologia.evaluacion") {
    return {
      sections: { chiefComplaint: "Sensibilidad al frío y control general", diagnosis: `Caries dentinaria pieza ${piece}`, indications: "Cepillado 3 veces al día con pasta 1.450 ppm de flúor. Uso de seda dental." },
      vitals: {},
      blocks: {
        "odo.extraoral": "Sin asimetrías. ATM sin ruidos.",
        "odo.intraoral": "Mucosas sanas. Placa bacteriana en sector posterior.",
        "odo.hygiene": "Regular",
        "odo.periodontal": "Gingivitis",
        "odo.teeth": JSON.stringify([piece, "1.7"]),
        "odo.findings": `Caries oclusal profunda en ${piece}. Resina antigua filtrada en 1.7.`,
        "odo.xrays": JSON.stringify(["Periapical"]),
        "odo.plan": `1) Destartraje. 2) Endodoncia ${piece}. 3) Corona ${piece}. 4) Resina 1.7.`,
        "note.s": "Sensibilidad al frío en zona molar inferior izquierda.",
        "note.o": `Caries profunda ${piece}, test de frío positivo prolongado.`,
        "note.a": `Pulpitis irreversible ${piece}.`,
        "note.p": "Presupuesto por etapas. Iniciar con destartraje.",
      },
    };
  }
  return {
    sections: { chiefComplaint: attention === "odontologia.control" ? "Control post tratamiento" : "Continuar plan de tratamiento", indications: "Evitar comer por 2 horas. Analgésico si hay dolor." },
    vitals: {},
    blocks: {
      "odo.treated": JSON.stringify([piece]),
      "odo.procedure": r.pick(["Destartraje y pulido", "Restauración con resina", "Endodoncia (1ª sesión)"]),
      "odo.anesthesia": "Infiltrativa",
      "odo.anesthetic": "Lidocaína 2% con epinefrina, 1 tubo",
      "odo.materials": "Resina Filtek Z350 lote 2026-08",
      "odo.healing": "Normal",
      "odo.hygiene": "Buena",
      "odo.plan": "Avanza según lo planificado.",
      "odo.next": "Corona definitiva",
      "note.s": "Sin dolor desde la última sesión.",
      "note.o": "Encía sana, restauraciones en buen estado.",
      "note.a": "Evolución favorable.",
      "note.p": "Continuar con la siguiente etapa del presupuesto.",
    },
  };
}

function kinesiologia(r: ReturnType<typeof rng>, p: PatientRec, attention: string, n: number): ConsultationDraft {
  const zone = p.showcase === "francisca" ? "Rodilla derecha, cara medial" : r.pick(["Hombro derecho", "Columna lumbar", "Tobillo izquierdo", "Cervical"]);
  const eva = String(Math.max(1, 7 - Math.floor(n / 2)));
  const base = { "pain.eva": eva, "pain.zone": zone };
  if (attention === "kinesiologia.evaluacion") {
    return {
      sections: { chiefComplaint: `Dolor en ${zone.toLowerCase()} hace 3 semanas`, diagnosis: p.showcase === "francisca" ? "Esguince grado II ligamento colateral medial rodilla derecha" : "Síndrome de dolor miofascial" },
      vitals: {},
      blocks: {
        ...base,
        "kine.rom": "Flexión 100° (normal 135°). Extensión completa.",
        "kine.strength": "3",
        "kine.tests": "Valgo forzado positivo a 30°. Lachman negativo.",
        "kine.goals": JSON.stringify(["Disminuir el dolor", "Recuperar rango de movimiento", "Volver al deporte"]),
        "kine.sessions": "12",
        "note.s": `Dolor ${eva}/10 al subir escaleras.`,
        "note.o": "Derrame leve. Marcha con apoyo antiálgico.",
        "note.a": "Lesión ligamentosa en etapa subaguda.",
        "note.p": "Plan de 12 sesiones, 2 por semana.",
      },
    };
  }
  return {
    sections: { chiefComplaint: "Sesión de rehabilitación" },
    vitals: {},
    blocks: {
      ...base,
      "kine.techniques": JSON.stringify(["Terapia manual", "Ejercicio terapéutico", r.pick(["Electroterapia", "Calor / frío", "Gimnasio"])]),
      "kine.exercises": "Sentadilla parcial 3x12, puente glúteo 3x15, bicicleta 10 min, propiocepción en bosu 3x30 s.",
      "kine.tolerance": r.pick(["Buena", "Buena", "Regular"]),
      "kine.rom": `Flexión ${Math.min(135, 100 + n * 4)}°.`,
      "kine.strength": String(Math.min(5, 3 + Math.floor(n / 4))),
      "kine.progress": String(Math.min(10, 3 + n)),
      "note.s": `Llega con dolor ${eva}/10. Toleró bien la sesión anterior.`,
      "note.o": "Mejor control de rodilla en apoyo unipodal.",
      "note.a": "Evolución favorable.",
      "note.p": "Progresar carga. Ejercicios en casa 3 veces por semana.",
    },
  };
}

function psicologia(r: ReturnType<typeof rng>, attention: string): ConsultationDraft {
  if (attention === "psicologia.entrevista") {
    return {
      sections: { chiefComplaint: r.pick(["Ansiedad y problemas para dormir", "Estrés laboral", "Duelo por pérdida familiar"]), privateNote: "Explorar relación con figura paterna en próximas sesiones." },
      vitals: {},
      blocks: {
        "psi.history": "Síntomas desde hace 4 meses, coincidiendo con cambio de trabajo. Dificultad para conciliar el sueño.",
        "psi.support": "Pareja y dos amigas cercanas. Buena relación con su madre.",
        "psi.risk": "Sin riesgo",
        "note.free": "Primera entrevista. Se establece encuadre y se acuerda frecuencia semanal.",
      },
    };
  }
  return {
    sections: { chiefComplaint: "Sesión de seguimiento" },
    vitals: {},
    blocks: {
      "psi.mood": String(r.int(4, 8)),
      "psi.risk": "Sin riesgo",
      "note.d": "Relata una semana con menos episodios de ansiedad. Aplicó técnica de respiración.",
      "note.a": "Mayor conciencia de pensamientos automáticos. Avance en objetivos.",
      "note.p": "Registro de pensamientos durante la semana. Próxima sesión en 7 días.",
    },
  };
}

function nutricion(r: ReturnType<typeof rng>, n: number): ConsultationDraft {
  const weight = (84 - n * 0.8 + r.int(-3, 3) / 10).toFixed(1);
  return {
    sections: { chiefComplaint: n === 0 ? "Bajar de peso y ordenar la alimentación" : "Control nutricional" },
    vitals: { weight, height: "165" },
    blocks: {
      "body.weight": weight,
      "body.height": "165",
      "nutri.kcal": "1800",
      "nutri.menu.breakfast": "1 taza de leche descremada\n1/2 marraqueta integral con palta\n1 fruta",
      "nutri.menu.snack1": "1 yogur proteico",
      "nutri.menu.lunch": "Ensalada libre, 1 presa de pollo o pescado, 3/4 taza de legumbres",
      "nutri.menu.tea": "Té sin azúcar con 1/2 pan integral y quesillo",
      "nutri.menu.dinner": "Tortilla de verduras con ensalada",
      "nutri.menu.notes": "Agua: 8 vasos al día. Caminar 30 minutos diarios.",
    },
  };
}

function dermo(r: ReturnType<typeof rng>, p: PatientRec, attention: string): ConsultationDraft {
  const zone = p.showcase === "sofia" ? "Mejillas y frente" : r.pick(["Rostro", "Espalda", "Cuello"]);
  const dx = p.showcase === "sofia" ? "Melasma" : r.pick(["Acné inflamatorio", "Queratosis seborreica", "Rosácea"]);
  return {
    sections: { chiefComplaint: attention === "dermo.evaluacion" ? `Manchas en ${zone.toLowerCase()}` : "Sesión de tratamiento", diagnosis: dx, indications: "Fotoprotección FPS 50 cada 3 horas. No exponerse al sol por 7 días." },
    vitals: {},
    blocks: {
      "dermo.zone": zone,
      "dermo.phototype": "III",
      "dermo.findings": `${dx} en ${zone.toLowerCase()}, patrón centrofacial.`,
      "dermo.photos": "true",
      "dermo.procedure": attention === "dermo.procedimiento" ? r.pick(["Peeling de ácido mandélico 30%", "Láser Q-Switch 1064 nm"]) : "",
      "dermo.product": "Lote DEMO-2611",
      "dermo.reaction": "Eritema leve que cede en 20 minutos.",
      "dermo.satisfaction": String(r.int(7, 10)),
      "dermo.evolution": "Aclaramiento de 30% respecto de las fotos iniciales.",
      "note.s": "Refiere mejoría de las manchas.",
      "note.o": `${dx} en ${zone.toLowerCase()}.`,
      "note.a": dx,
      "note.p": "Continuar plan de sesiones cada 2 semanas.",
    },
  };
}

function draftFor(a: ApptRec, p: PatientRec, n: number): ConsultationDraft {
  const r = rng(hash(a.id));
  const sp = a.attention.split(".")[0];
  if (sp === "odontologia") return odontologia(r, p, a.attention);
  if (sp === "kinesiologia") return kinesiologia(r, p, a.attention, n);
  if (sp === "psicologia") return psicologia(r, a.attention);
  if (sp === "nutricion") return nutricion(r, n);
  if (sp === "dermo") return dermo(r, p, a.attention);
  return medicina(r, p, n === 0);
}

export async function seedClinical(appts: ApptRec[], patients: PatientRec[]) {
  const todo = appts.filter((a) => a.consult).sort((a, b) => +a.startAt - +b.startAt);
  log("Ficha", `${todo.length} atenciones con el flujo de consulta`);
  const byId = new Map(patients.map((p) => [p.id, p]));
  const visitIndex = new Map<string, number>();
  const nth = new Map<string, number>();
  for (const a of todo) {
    const k = `${a.patientId}:${a.doctorId}`;
    const n = visitIndex.get(k) ?? 0;
    nth.set(a.id, n);
    visitIndex.set(k, n + 1);
  }

  // Se procesa por paciente (en orden de fecha) para que el consentimiento y los «arrastres» queden coherentes.
  const groups = new Map<string, ApptRec[]>();
  for (const a of todo) groups.set(a.patientId, [...(groups.get(a.patientId) ?? []), a]);
  let done = 0;
  await inBatches(Array.from(groups.values()), 6, async (list) => {
    for (const a of list) {
      const p = byId.get(a.patientId)!;
      const clinicId = CLINICS[a.clinic].id;
      const scope = { clinicId, appointmentId: a.id, doctorId: a.doctorId, authorId: a.doctorId };
      const visit = await retry(() => ConsultationsService.start({ ...scope, input: { attentionTypeKey: a.attention, consent: { signerName: p.fullName } } }));
      await retry(() => ConsultationsService.close({ ...scope, input: { draft: draftFor(a, p, nth.get(a.id) ?? 0), followUp: null, charge: null, outcome: "COMPLETED" } }));
      const started = addMinutes(a.startAt, 2);
      const closed = addMinutes(a.endAt, -3);
      await prisma.$executeRaw`UPDATE "ClinicalVisit" SET "startedAt" = ${started}, "createdAt" = ${started} WHERE id = ${visit.id}`;
      await prisma.$executeRaw`UPDATE "Observation" SET "effectiveAt" = ${started}, "issuedAt" = ${closed}, "createdAt" = ${started}, "updatedAt" = ${closed} WHERE "clinicalVisitId" = ${visit.id}`;
      done += 1;
      if (done % 50 === 0) log("Ficha", `${done}/${todo.length}`);
    }
  });

  // El consentimiento de atención queda con la fecha de la primera cita del paciente.
  await prisma.$executeRaw`
    UPDATE "PatientConsent" pc SET "grantedAt" = sub.first_at
    FROM (SELECT "patientId", MIN("startAt") AS first_at FROM "Appointment" WHERE "clinicId" LIKE 'demo_clinic_%' GROUP BY "patientId") sub
    WHERE pc."patientId" = sub."patientId" AND pc."clinicId" LIKE 'demo_clinic_%' AND pc.scope = 'ATTENTION'`;

  // Las citas que no pasaron por el flujo (más antiguas o grupales) quedan atendidas tal cual.
  log("Ficha", "listo");
}
