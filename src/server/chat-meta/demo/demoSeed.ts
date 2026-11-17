import { ObjectId } from "mongodb";
import type {
  DemoPatientProfile,
  MetaConversationDoc,
  MetaMessageDoc,
  MetaMessageStatus,
  TeamMember,
} from "../inboxTypes";
import type { InboxChannel, InboxStatus } from "@/domain/messaging/inboxRules";

// Datos de ejemplo del modo prototipo. TODO es inventado: "Clínica Demo", telefonos +56 9 0000 01xx,
// correos @ejemplo.cl. No hay datos reales de nadie. Las horas se calculan desde "ahora" para que la
// ventana de 24 h y los "hace X min" se vean realistas cada vez que se reinicia.

const MIN = 60_000;
const HOUR = 60 * MIN;

type SeedMessage =
  | { k: "in"; ago: number; text: string; attachment?: SeedAttachment }
  | { k: "out"; ago: number; text: string; by: number | "auto"; status: MetaMessageStatus; template?: string; attachment?: SeedAttachment }
  | { k: "sys"; ago: number; text: string };

type SeedAttachment = { type: "image" | "audio" | "document"; mimeType: string; name: string; size: number; demoAsset: string; durationSec?: number };

type SeedConversation = {
  key: string;
  channel: InboxChannel;
  name: string;
  externalUserId: string;
  phone: string | null;
  username: string | null;
  status: InboxStatus;
  // Indice en el equipo (0 = quien abre la bandeja por primera vez) o null = sin asignar.
  assignee: number | null;
  unread: number;
  tags: string[];
  patient: (DemoPatientProfile & { id: string }) | null;
  messages: SeedMessage[];
};

const DAY = 24 * HOUR;

function iso(now: Date, offsetMs: number, hour?: number, minute = 0) {
  const date = new Date(now.getTime() + offsetMs);
  if (hour !== undefined) date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

// Pacientes ficticios del prototipo (tambien se usan en "Vincular a paciente").
export function demoPatients(now: Date): Array<DemoPatientProfile & { id: string }> {
  return [
    {
      id: "demo_pac_martin",
      fullName: "Martín Herrera",
      email: "martin.herrera@ejemplo.cl",
      age: "34 años",
      insurance: "Isapre",
      appointments: [{ startAt: iso(now, -97 * DAY, 16), specialty: "Traumatología", professional: "Dr. Tomás Fuentes", status: "Atendida" }],
    },
    {
      id: "demo_pac_francisca",
      fullName: "Francisca Lagos",
      email: "francisca.lagos@ejemplo.cl",
      age: "41 años",
      insurance: "Fonasa tramo B",
      appointments: [
        { startAt: iso(now, 2 * DAY, 10), specialty: "Dermatología", professional: "Dra. Valentina Soto", status: "Por reagendar" },
        { startAt: iso(now, -167 * DAY, 12, 30), specialty: "Dermatología", professional: "Dra. Valentina Soto", status: "Atendida" },
      ],
    },
    {
      id: "demo_pac_rodrigo",
      fullName: "Rodrigo Valdés",
      email: "rodrigo.valdes@ejemplo.cl",
      age: "57 años",
      insurance: "Fonasa tramo D",
      appointments: [{ startAt: iso(now, 0, 8, 30), specialty: "Medicina general", professional: "Dra. Paula Contreras", status: "Atendida" }],
    },
    {
      id: "demo_pac_antonia",
      fullName: "Antonia Reyes",
      email: "antonia.reyes@ejemplo.cl",
      age: "29 años",
      insurance: "Isapre",
      appointments: [{ startAt: iso(now, -20 * DAY, 15), specialty: "Dermatología", professional: "Dra. Valentina Soto", status: "Atendida" }],
    },
    {
      id: "demo_pac_hernan",
      fullName: "Hernán Castro",
      email: "hernan.castro@ejemplo.cl",
      age: "63 años",
      insurance: "Fonasa tramo C",
      appointments: [{ startAt: iso(now, -15 * DAY, 9), specialty: "Kinesiología", professional: "Felipe Araya", status: "Atendida" }],
    },
    {
      id: "demo_pac_diego",
      fullName: "Diego Morales",
      email: "diego.morales@ejemplo.cl",
      age: "46 años",
      insurance: "Isapre",
      appointments: [{ startAt: iso(now, -7 * DAY, 17, 30), specialty: "Traumatología", professional: "Dr. Tomás Fuentes", status: "Atendida" }],
    },
    {
      id: "demo_pac_josefa",
      fullName: "Josefa Muñoz",
      email: "josefa.munoz@ejemplo.cl",
      age: "38 años",
      insurance: "Fonasa tramo B",
      appointments: [],
    },
    {
      id: "demo_pac_catalina",
      fullName: "Catalina Vera",
      email: "catalina.vera@ejemplo.cl",
      age: "25 años",
      insurance: "Particular",
      appointments: [],
    },
  ];
}

function seedConversations(now: Date): SeedConversation[] {
  const p = Object.fromEntries(demoPatients(now).map((item) => [item.id, item]));
  return [
    {
      key: "c1", channel: "WHATSAPP", name: "Josefa Muñoz", externalUserId: "56900000101", phone: "+56 9 0000 0101", username: null,
      status: "OPEN", assignee: null, unread: 2, tags: ["Nuevo contacto", "Consulta de precio"], patient: null,
      messages: [
        { k: "in", ago: 16 * MIN, text: "Hola, buenos días. ¿Cuánto cuesta la consulta con dermatología?" },
        { k: "in", ago: 14 * MIN, text: "¿Atienden por Fonasa o solo particular? Gracias." },
      ],
    },
    {
      key: "c2", channel: "WHATSAPP", name: "Martín Herrera", externalUserId: "56900000102", phone: "+56 9 0000 0102", username: null,
      status: "OPEN", assignee: 0, unread: 1, tags: ["Paciente", "Agendar hora"], patient: p.demo_pac_martin,
      messages: [
        { k: "in", ago: 83 * MIN, text: "Hola, necesito una hora con traumatología. Me torcí el tobillo jugando a la pelota el fin de semana." },
        { k: "out", ago: 76 * MIN, by: 0, status: "READ", text: "Hola Martín, te ayudo. El Dr. Tomás Fuentes tiene disponible el miércoles a las 11:30 o el jueves a las 16:00. ¿Cuál te acomoda?" },
        { k: "in", ago: 71 * MIN, text: "El miércoles a las 11:30 me sirve." },
        { k: "out", ago: 69 * MIN, by: 0, status: "READ", text: "Perfecto. Te dejo la hora reservada y te llega la confirmación por aquí." },
        { k: "in", ago: 68 * MIN, text: "Buenísimo, gracias." },
      ],
    },
    {
      key: "c3", channel: "WHATSAPP", name: "Francisca Lagos", externalUserId: "56900000103", phone: "+56 9 0000 0103", username: null,
      status: "PENDING", assignee: 0, unread: 0, tags: ["Paciente", "Reagendar"], patient: p.demo_pac_francisca,
      messages: [
        { k: "out", ago: 19 * HOUR + 12 * MIN, by: "auto", status: "READ", template: "recordatorio_cita", text: "Hola Francisca, te recordamos tu hora en Clínica Demo el jueves a las 10:00 con Dra. Valentina Soto. Responde 1 para confirmar o 2 para reagendar." },
        { k: "in", ago: 19 * HOUR + 1 * MIN, text: "2" },
        { k: "in", ago: 19 * HOUR, text: "No voy a alcanzar a llegar el jueves por la pega. ¿Se puede cambiar para el lunes en la tarde?" },
        { k: "out", ago: 18 * HOUR + 52 * MIN, by: 0, status: "DELIVERED", text: "Hola Francisca, reviso la agenda de la Dra. Soto y te confirmo mañana a primera hora." },
        { k: "sys", ago: 18 * HOUR + 51 * MIN, text: "{0} marcó la conversación como Pendiente" },
      ],
    },
    {
      key: "c4", channel: "WHATSAPP", name: "Rodrigo Valdés", externalUserId: "56900000104", phone: "+56 9 0000 0104", username: null,
      status: "OPEN", assignee: 1, unread: 1, tags: ["Reclamo", "Paciente"], patient: p.demo_pac_rodrigo,
      messages: [
        { k: "in", ago: 52 * MIN, text: "Buenos días. Quiero dejar un reclamo: tenía hora a las 8:30 y me atendieron a las 9:20. Nadie avisó del atraso." },
        { k: "in", ago: 51 * MIN, text: "Además tuve que pagar el estacionamiento completo. Espero una respuesta." },
        { k: "sys", ago: 45 * MIN, text: "{0} asignó la conversación a {1}" },
        { k: "out", ago: 42 * MIN, by: 1, status: "READ", text: "Rodrigo, lamentamos mucho la espera de hoy. Estoy revisando que paso con la agenda de la mañana y te escribo antes de las 13:00 con una respuesta." },
        { k: "in", ago: 31 * MIN, text: "Ok, quedo atento." },
      ],
    },
    {
      key: "c5", channel: "WHATSAPP", name: "Antonia Reyes", externalUserId: "56900000105", phone: "+56 9 0000 0105", username: null,
      status: "OPEN", assignee: 2, unread: 1, tags: ["Paciente", "Control dermatología"], patient: p.demo_pac_antonia,
      messages: [
        { k: "in", ago: 40 * MIN, text: "", attachment: { type: "image", mimeType: "image/svg+xml", name: "foto_brazo.jpg", size: 1_468_006, demoAsset: "photo" } },
        { k: "in", ago: 40 * MIN - 20_000, text: "Doctora, le mando la foto de cómo va la mancha del brazo después de la crema. Está menos roja, pero me pica en la noche." },
        { k: "in", ago: 38 * MIN, text: "", attachment: { type: "audio", mimeType: "audio/wav", name: "nota_de_voz.ogg", size: 61_000, demoAsset: "audio", durationSec: 38 } },
        { k: "out", ago: 22 * MIN, by: 2, status: "READ", text: "Gracias, Antonia. Se ve mejor que en el control. Sigue con la crema 5 días más y evita el sol directo. Si aumenta la picazón, agenda un control." },
        { k: "in", ago: 11 * MIN, text: "Muchas gracias, doctora." },
      ],
    },
    {
      key: "c6", channel: "WHATSAPP", name: "Hernán Castro", externalUserId: "56900000106", phone: "+56 9 0000 0106", username: null,
      status: "PENDING", assignee: 0, unread: 0, tags: ["Paciente", "Presupuesto"], patient: p.demo_pac_hernan,
      messages: [
        { k: "in", ago: 2 * DAY + 3 * HOUR, text: "Hola, ¿me pueden mandar el presupuesto de las 10 sesiones de kinesiología?" },
        { k: "out", ago: 2 * DAY + 2 * HOUR + 45 * MIN, by: 0, status: "READ", text: "Hola Hernán, se lo pido a administración y se lo envío por aquí." },
        { k: "sys", ago: 1 * DAY + 3 * HOUR, text: "La ventana de 24 horas de WhatsApp se cerró" },
      ],
    },
    {
      key: "c7", channel: "INSTAGRAM", name: "Catalina Vera", externalUserId: "990000000000107", phone: null, username: "catalina.demo",
      status: "OPEN", assignee: null, unread: 1, tags: ["Instagram", "Estética"], patient: null,
      messages: [
        { k: "sys", ago: 6 * MIN, text: "Respondió a una historia de @clinica.demo" },
        { k: "in", ago: 6 * MIN, text: "¡Hola! Vi su publicación de limpieza facial. ¿Qué precio tiene y si hay horas los sábados?" },
      ],
    },
    {
      key: "c8", channel: "MESSENGER", name: "Diego Morales", externalUserId: "990000000000108", phone: null, username: null,
      status: "RESOLVED", assignee: 0, unread: 0, tags: ["Paciente", "Exámenes"], patient: p.demo_pac_diego,
      messages: [
        { k: "in", ago: 21 * HOUR, text: "", attachment: { type: "document", mimeType: "application/pdf", name: "orden_examenes.pdf", size: 225_280, demoAsset: "pdf" } },
        { k: "in", ago: 21 * HOUR - MIN, text: "Hola, el Dr. Fuentes me dio esta orden. ¿Ustedes toman radiografía de rodilla o tengo que ir a otro lado?" },
        { k: "out", ago: 20 * HOUR + 42 * MIN, by: 0, status: "READ", text: "Hola Diego, sí, la radiografía de rodilla se toma aquí mismo. Puede venir sin hora de lunes a viernes entre 8:00 y 17:00 con la orden impresa o en el celular." },
        { k: "in", ago: 20 * HOUR + 38 * MIN, text: "Perfecto, voy mañana. ¡Gracias!" },
        { k: "sys", ago: 20 * HOUR + 30 * MIN, text: "{0} marcó la conversación como Resuelta" },
      ],
    },
  ];
}

function memberAt(team: TeamMember[], index: number | null): TeamMember | null {
  if (index === null || team.length === 0) return null;
  return team[index % team.length] ?? null;
}

function fillNames(text: string, team: TeamMember[], conv: SeedConversation) {
  return text
    .replace("{0}", memberAt(team, 0)?.name ?? "Recepción")
    .replace("{1}", memberAt(team, conv.assignee)?.name ?? "Administración");
}

export function buildDemoSeed(input: { clinicId: string; now: Date; team: TeamMember[] }) {
  const { clinicId, now, team } = input;
  const conversations: MetaConversationDoc[] = [];
  const messages: MetaMessageDoc[] = [];

  for (const seed of seedConversations(now)) {
    const conversationId = new ObjectId();
    const assignee = memberAt(team, seed.assignee);
    const sorted = [...seed.messages].sort((a, b) => b.ago - a.ago);
    const lastInbound = sorted.filter((m) => m.k === "in").at(-1);
    const lastVisible = sorted.filter((m) => m.k !== "sys").at(-1);

    for (const message of sorted) {
      const createdAt = new Date(now.getTime() - message.ago);
      const base = {
        conversationId,
        clinicId,
        channel: seed.channel,
        externalMessageId: message.k === "sys" ? null : `demo.seed.${seed.key}.${message.ago}`,
        createdAt,
        rawPayload: null,
        attachments: "attachment" in message && message.attachment
          ? [{ type: message.attachment.type, url: null, mimeType: message.attachment.mimeType, name: message.attachment.name, mediaId: null, size: message.attachment.size, durationSec: message.attachment.durationSec ?? null, demoAsset: message.attachment.demoAsset }]
          : [],
      };
      if (message.k === "in") {
        messages.push({ ...base, direction: "INBOUND", senderType: "CONTACT", senderUserId: null, senderLabel: seed.name, text: message.text, status: "RECEIVED" });
      } else if (message.k === "out") {
        const author = message.by === "auto" ? null : memberAt(team, message.by);
        messages.push({
          ...base,
          direction: "OUTBOUND",
          senderType: message.by === "auto" ? "SYSTEM" : "USER",
          senderUserId: author?.id ?? null,
          senderLabel: message.by === "auto" ? "Automático" : author?.name ?? "Clínica Demo",
          text: message.text,
          status: message.status,
          template: message.template ? { name: message.template, language: "es" } : null,
        });
      } else {
        messages.push({ ...base, direction: "SYSTEM", senderType: "SYSTEM", senderUserId: null, senderLabel: "Sistema", text: fillNames(message.text, team, seed), status: "RECEIVED" });
      }
    }

    const lastAt = lastVisible ? new Date(now.getTime() - lastVisible.ago) : now;
    conversations.push({
      _id: conversationId,
      clinicId,
      channel: seed.channel,
      status: seed.status,
      contact: {
        externalUserId: seed.externalUserId,
        displayName: seed.name,
        phone: seed.phone,
        username: seed.username,
        avatarUrl: null,
        notes: null,
      },
      assignedToUserId: assignee?.id ?? null,
      assignedToLabel: assignee?.name ?? null,
      lastMessageText: lastVisible ? previewOf(lastVisible) : null,
      lastMessageAt: lastAt,
      unreadCount: seed.unread,
      createdAt: new Date(now.getTime() - (sorted[0]?.ago ?? 0)),
      updatedAt: lastAt,
      metaThreadId: null,
      metaAccountId: null,
      lastInboundAt: lastInbound ? new Date(now.getTime() - lastInbound.ago) : null,
      lastDirection: lastVisible?.k === "in" ? "INBOUND" : "OUTBOUND",
      tags: seed.tags,
      patientId: seed.patient?.id ?? null,
      statusChangedAt: null,
      demoProfile: seed.patient ? stripId(seed.patient) : null,
    });
  }

  return { conversations, messages };
}

function stripId(patient: DemoPatientProfile & { id: string }): DemoPatientProfile {
  return { fullName: patient.fullName, email: patient.email, age: patient.age, insurance: patient.insurance, appointments: patient.appointments };
}

function previewOf(message: SeedMessage) {
  if ("attachment" in message && message.attachment && !message.text) {
    return message.attachment.type === "image" ? "[Imagen]" : message.attachment.type === "audio" ? "[Audio]" : `[Documento] ${message.attachment.name}`;
  }
  return message.text;
}

// Plantillas de WhatsApp de ejemplo (mismas del diseno aprobado).
export function demoTemplateSeed() {
  return [
    { name: "recordatorio_cita", category: "UTILITY", status: "APPROVED", body: "Hola {{1}}, te recordamos tu hora en Clínica Demo el {{2}} a las {{3}}. Responde 1 para confirmar o 2 para reagendar.", examples: ["Josefa", "jueves 19 de noviembre", "10:00"], rejectedReason: null },
    { name: "seguimiento_consulta", category: "UTILITY", status: "APPROVED", body: "Hola {{1}}, te escribimos de Clínica Demo para retomar tu consulta. ¿Podemos ayudarte con algo más? Responde este mensaje y te atendemos.", examples: ["Josefa"], rejectedReason: null },
    { name: "presupuesto_listo", category: "UTILITY", status: "APPROVED", body: "Hola {{1}}, tu presupuesto de {{2}} ya está listo. Responde este mensaje y te lo enviamos por aquí.", examples: ["Hernán", "10 sesiones de kinesiología"], rejectedReason: null },
    { name: "resultados_disponibles", category: "UTILITY", status: "PENDING", body: "Hola {{1}}, tus resultados de {{2}} ya están disponibles. Puedes retirarlos en recepción o pedirlos por este chat.", examples: ["Josefa", "laboratorio"], rejectedReason: null },
    { name: "campana_invierno", category: "MARKETING", status: "REJECTED", body: "Este invierno cuida tu salud: agenda tu chequeo preventivo en Clínica Demo con {{1}} de descuento.", examples: ["[DESCUENTO]"], rejectedReason: "Meta la rechazó: la variable no puede ir sin texto de ejemplo y la oferta debe explicar sus condiciones." },
    { name: "codigo_verificacion", category: "AUTHENTICATION", status: "APPROVED", body: "{{1}} es tu código de verificación de Clínica Demo. Por tu seguridad, no lo compartas.", examples: ["482913"], rejectedReason: null },
  ];
}
