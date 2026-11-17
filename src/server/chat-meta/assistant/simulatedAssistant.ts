import { addDaysToDateString, chileDateString, chileLocalToDate, formatChileTime, weekdayOf } from "@/lib/chileTime";
import { CHANNEL_LABELS, STATUS_LABELS, type InboxChannel } from "@/domain/messaging/inboxRules";
import type { AssistantAnswer, AssistantCitation, AssistantContext, AssistantConversation, AssistantMessage, ChatAssistantProvider } from "./types";

// Proveedor simulado y determinista: no inventa nada, solo busca, filtra y resume los datos que recibe.
// Sirve para el modo prototipo y como respaldo sin clave de IA. Mismas entradas -> misma respuesta.

export function fold(text: string) {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[¿?¡!.,;:()"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PRICE = /\b(precio|precios|valor|valores|cuanto (cuesta|sale|vale|cobran)|costo|costos|presupuesto|arancel|tarifa|cobran|fonasa|isapre|particular|descuento)\b/;
const SCHEDULE = /\b(agendar|agenda|reservar|reserva|hora|horas|cita|citas|reagendar|cambiar|disponible|disponibilidad|sabados?|lunes|martes|miercoles|jueves|viernes)\b/;
const COMPLAINT = /\b(reclamo|reclamos|queja|quejas|molest\w*|enojad\w*|insatisfech\w*|atraso|esper(e|a)|mala atencion|pesimo|devolucion|nadie aviso)\b/;
const STOPWORDS = new Set("que quien quienes cual cuales como cuando donde por para con los las del una uno unos unas este esta estos estas ese esa hay han pregunto preguntaron preguntado escribio escribieron sobre semana hoy ayer todos todas algun alguna chats chat conversacion conversaciones mensaje mensajes paciente pacientes contacto contactos dame dime muestrame lista listar busca buscar".split(" "));

type Scope = { label: string; from: Date | null; to: Date | null };

function timeScope(q: string, now: Date): Scope {
  const today = chileDateString(now);
  const startOf = (date: string) => chileLocalToDate(date, "00:00");
  if (/\bhoy\b/.test(q)) return { label: "hoy", from: startOf(today), to: null };
  if (/\bayer\b/.test(q)) return { label: "ayer", from: startOf(addDaysToDateString(today, -1)), to: startOf(today) };
  if (/\besta semana\b|\bsemana\b/.test(q)) {
    const weekday = weekdayOf(today);
    const monday = addDaysToDateString(today, -((weekday + 6) % 7));
    return { label: "esta semana", from: startOf(monday), to: null };
  }
  if (/\beste mes\b|\bmes\b/.test(q)) return { label: "este mes", from: startOf(`${today.slice(0, 8)}01`), to: null };
  const days = q.match(/ultimos? (\d{1,2}) dias/);
  if (days) return { label: `los últimos ${days[1]} días`, from: new Date(now.getTime() - Number(days[1]) * 86_400_000), to: null };
  return { label: "", from: null, to: null };
}

function channelScope(q: string): InboxChannel | null {
  if (/\bwhats ?app\b|\bwsp\b/.test(q)) return "WHATSAPP";
  if (/\binstagram\b|\binsta\b|\big\b/.test(q)) return "INSTAGRAM";
  if (/\bmessenger\b|\bfacebook\b|\bfb\b/.test(q)) return "MESSENGER";
  return null;
}

function inScope(message: AssistantMessage, scope: Scope) {
  if (scope.from && message.at < scope.from) return false;
  if (scope.to && message.at >= scope.to) return false;
  return true;
}

function when(date: Date, now: Date) {
  const day = chileDateString(date);
  const today = chileDateString(now);
  if (day === today) return `hoy ${formatChileTime(date)}`;
  if (day === addDaysToDateString(today, -1)) return `ayer ${formatChileTime(date)}`;
  return new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "short", day: "numeric", month: "short" }).format(date);
}

function clip(text: string, max = 140) {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function cite(conversation: AssistantConversation, excerpt: string): AssistantCitation {
  return { conversationId: conversation.id, ref: conversation.ref, contactName: conversation.contactName, channel: conversation.channel, excerpt: clip(excerpt) };
}

function lastInbound(conversation: AssistantConversation) {
  return [...conversation.messages].reverse().find((message) => message.direction === "INBOUND" && message.text) ?? null;
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

function result(answer: string, citations: AssistantCitation[]): AssistantAnswer {
  return { answer, citations, provider: "simulado", model: "simulado-v1", simulated: true };
}

// Busca la conversacion nombrada en la pregunta (nombre completo, nombre o apellido, o referencia C3).
export function findNamedConversation(q: string, conversations: AssistantConversation[]) {
  const ref = q.match(/\bc(\d{1,3})\b/);
  if (ref) {
    const byRef = conversations.find((item) => item.ref.toLowerCase() === `c${ref[1]}`);
    if (byRef) return byRef;
  }
  let best: { conversation: AssistantConversation; score: number } | null = null;
  for (const conversation of conversations) {
    const parts = fold(conversation.contactName).replace(/^@/, "").split(/[\s.]+/).filter((part) => part.length >= 3);
    const score = parts.filter((part) => new RegExp(`\\b@?${part}\\b`).test(q)).length;
    if (score > 0 && (!best || score > best.score)) best = { conversation, score };
  }
  return best?.conversation ?? null;
}

function summarize(conversation: AssistantConversation, now: Date): AssistantAnswer {
  const visible = conversation.messages.filter((message) => message.direction !== "SYSTEM");
  const inbound = visible.filter((message) => message.direction === "INBOUND");
  const outbound = visible.filter((message) => message.direction === "OUTBOUND");
  const first = inbound[0];
  const lastIn = inbound.at(-1);
  const lastOut = outbound.at(-1);
  const topics = [
    inbound.some((m) => PRICE.test(fold(m.text))) ? "precios" : null,
    inbound.some((m) => SCHEDULE.test(fold(m.text))) ? "horas o citas" : null,
    inbound.some((m) => COMPLAINT.test(fold(m.text))) || conversation.tags.some((tag) => /reclamo/i.test(tag)) ? "un reclamo" : null,
    inbound.some((m) => m.attachment) ? `archivos (${inbound.filter((m) => m.attachment).map((m) => m.attachment).join(", ")})` : null,
  ].filter(Boolean) as string[];

  const lines = [
    `Conversación con ${conversation.contactName} por ${CHANNEL_LABELS[conversation.channel]} (${STATUS_LABELS[conversation.status].toLowerCase()}, ${conversation.assignedTo ? `asignada a ${conversation.assignedTo}` : "sin asignar"}).`,
    first ? `Primer mensaje (${when(first.at, now)}): “${clip(first.text || first.attachment || "", 160)}”.` : "El contacto todavía no ha escrito.",
    topics.length ? `Temas: ${joinNames(topics)}.` : null,
    lastOut ? `Última respuesta de la clínica (${when(lastOut.at, now)}): “${clip(lastOut.text || lastOut.attachment || "", 160)}”.` : "La clínica aún no ha respondido.",
    conversation.waitingReply && lastIn ? `Está esperando respuesta desde ${when(lastIn.at, now)}.` : null,
    conversation.channel === "WHATSAPP" && !conversation.windowOpen ? "La ventana de 24 h de WhatsApp está cerrada: para escribirle hay que usar una plantilla." : null,
  ].filter(Boolean);
  return result(lines.join(" "), [cite(conversation, lastIn?.text || first?.text || lastOut?.text || "")]);
}

function listAnswer(intro: string, emptyText: string, matches: Array<{ conversation: AssistantConversation; message: AssistantMessage | null; note?: string }>, now: Date) {
  if (matches.length === 0) return result(emptyText, []);
  const lines = matches.map(({ conversation, message, note }) => {
    const detail = note ?? (message ? `${when(message.at, now)}: “${clip(message.text || message.attachment || "", 90)}”` : "");
    return `• ${conversation.contactName} (${CHANNEL_LABELS[conversation.channel]}${detail ? `, ${detail}` : ""})`;
  });
  return result(`${intro}\n${lines.join("\n")}`, matches.map(({ conversation, message }) => cite(conversation, message?.text || message?.attachment || lastInbound(conversation)?.text || "")));
}

function byKeyword(context: AssistantContext, pattern: RegExp, scope: Scope, channel: InboxChannel | null, includeTag?: RegExp) {
  const matches: Array<{ conversation: AssistantConversation; message: AssistantMessage | null }> = [];
  for (const conversation of context.conversations) {
    if (channel && conversation.channel !== channel) continue;
    const hit = [...conversation.messages]
      .reverse()
      .find((message) => message.direction === "INBOUND" && message.text && inScope(message, scope) && pattern.test(fold(message.text)));
    if (hit) matches.push({ conversation, message: hit });
    else if (includeTag && conversation.tags.some((tag) => includeTag.test(fold(tag)))) {
      const last = lastInbound(conversation);
      if (!scope.from || (last && inScope(last, scope))) matches.push({ conversation, message: last });
    }
  }
  return matches;
}

function scopeSuffix(scope: Scope, channel: InboxChannel | null) {
  return [scope.label, channel ? `por ${CHANNEL_LABELS[channel]}` : ""].filter(Boolean).join(" ");
}

const HELP =
  "No encontré nada que responda eso en los chats. Prueba con preguntas como: “¿quién preguntó por precios esta semana?”, “resume la conversación con Martín”, “¿qué pacientes están esperando respuesta?”, “¿qué reclamos hay abiertos?” o “¿qué chats de WhatsApp tienen la ventana vencida?”.";

export class SimulatedAssistantProvider implements ChatAssistantProvider {
  readonly name = "simulado" as const;

  async answer(question: string, context: AssistantContext): Promise<AssistantAnswer> {
    return answerSimulated(question, context);
  }
}

export function answerSimulated(question: string, context: AssistantContext): AssistantAnswer {
  const q = fold(question);
  const now = context.now;
  const scope = timeScope(q, now);
  const channel = channelScope(q);
  const suffix = scopeSuffix(scope, channel);
  const pool = context.conversations.filter((item) => !channel || item.channel === channel);

  if (context.conversations.length === 0) return result("Todavía no hay conversaciones en la bandeja de esta sede.", []);

  // 1) Resumen de una conversacion puntual.
  const named = findNamedConversation(q, pool);
  if (/\b(resum\w*|resumen|de que (trata|se trata)|que paso con|que quiere|que necesita|que pidio|cuentame)\b/.test(q) || (named && q.split(" ").length <= 4)) {
    if (named) return summarize(named, now);
    if (/\bresum/.test(q)) {
      const waiting = pool.filter((item) => item.waitingReply);
      const open = pool.filter((item) => item.status === "OPEN").length;
      const pending = pool.filter((item) => item.status === "PENDING").length;
      const resolved = pool.filter((item) => item.status === "RESOLVED").length;
      return listAnswer(
        `Hay ${pool.length} conversaciones${suffix ? ` ${suffix}` : ""}: ${open} abiertas, ${pending} pendientes y ${resolved} resueltas. ${waiting.length} esperan respuesta:`,
        `Hay ${pool.length} conversaciones: ${open} abiertas, ${pending} pendientes y ${resolved} resueltas. Ninguna está esperando respuesta.`,
        waiting.map((conversation) => ({ conversation, message: lastInbound(conversation) })),
        now
      );
    }
  }

  // 2) Esperando respuesta.
  if (/\b(esperando|sin respuesta|sin responder|no (hemos|han) respondido|por responder|pendientes? de respuesta|falta responder|no contestad\w*)\b/.test(q)) {
    const waiting = pool
      .filter((item) => item.waitingReply)
      .sort((a, b) => (lastInbound(a)?.at.getTime() ?? 0) - (lastInbound(b)?.at.getTime() ?? 0));
    return listAnswer(
      `${waiting.length} ${waiting.length === 1 ? "conversación espera" : "conversaciones esperan"} respuesta${channel ? ` por ${CHANNEL_LABELS[channel]}` : ""} (la más antigua primero):`,
      "No hay conversaciones esperando respuesta. ¡Bandeja al día!",
      waiting.map((conversation) => ({ conversation, message: lastInbound(conversation) })),
      now
    );
  }

  // 3) Reclamos.
  if (COMPLAINT.test(q)) {
    const onlyOpen = /\babiert\w*|\bpendiente\w*|\bsin resolver\b/.test(q);
    const matches = byKeyword(context, COMPLAINT, scope, channel, /reclamo|queja/).filter(({ conversation }) => !onlyOpen || conversation.status !== "RESOLVED");
    return listAnswer(
      `${matches.length === 1 ? "Hay 1 conversación" : `Hay ${matches.length} conversaciones`} con reclamos${onlyOpen ? " sin resolver" : ""}${suffix ? ` ${suffix}` : ""}:`,
      `No encontré reclamos${onlyOpen ? " abiertos" : ""}${suffix ? ` ${suffix}` : ""}.`,
      matches.map((match) => ({ ...match, note: `${STATUS_LABELS[match.conversation.status].toLowerCase()}, ${match.conversation.assignedTo ? `a cargo de ${match.conversation.assignedTo}` : "sin asignar"}${match.message ? `: “${clip(match.message.text, 80)}”` : ""}` })),
      now
    );
  }

  // 4) Precios.
  if (PRICE.test(q)) {
    const matches = byKeyword(context, PRICE, scope, channel, /precio|presupuesto/);
    return listAnswer(
      `${matches.length === 1 ? "1 persona preguntó" : `${matches.length} personas preguntaron`} por precios o valores${suffix ? ` ${suffix}` : ""}:`,
      `Nadie preguntó por precios${suffix ? ` ${suffix}` : ""}.`,
      matches,
      now
    );
  }

  // 5) Ventana de 24 h vencida.
  if (/\b(ventana|24 ?h|24 horas|vencid\w*|plantilla\w*)\b/.test(q)) {
    const closed = context.conversations.filter((item) => item.channel === "WHATSAPP" && !item.windowOpen && item.status !== "RESOLVED");
    return listAnswer(
      `${closed.length} ${closed.length === 1 ? "chat de WhatsApp tiene" : "chats de WhatsApp tienen"} la ventana de 24 h cerrada (solo se les puede escribir con una plantilla aprobada):`,
      "Todos los chats de WhatsApp activos tienen la ventana de 24 h abierta.",
      closed.map((conversation) => ({ conversation, message: lastInbound(conversation) })),
      now
    );
  }

  // 6) Horas y citas.
  if (SCHEDULE.test(q)) {
    const matches = byKeyword(context, SCHEDULE, scope, channel, /agendar|reagendar|hora/);
    return listAnswer(
      `${matches.length === 1 ? "1 conversación habla" : `${matches.length} conversaciones hablan`} de agendar o cambiar horas${suffix ? ` ${suffix}` : ""}:`,
      `No encontré pedidos de hora${suffix ? ` ${suffix}` : ""}.`,
      matches,
      now
    );
  }

  // 7) No leidos y sin asignar.
  if (/\b(no leid\w*|sin leer)\b/.test(q)) {
    const unread = pool.filter((item) => item.unread > 0);
    return listAnswer(`${unread.length} conversaciones tienen mensajes sin leer:`, "No hay mensajes sin leer.", unread.map((conversation) => ({ conversation, message: lastInbound(conversation), note: `${conversation.unread} sin leer` })), now);
  }
  if (/\b(sin asignar|nadie asignad\w*|no asignad\w*)\b/.test(q)) {
    const unassigned = pool.filter((item) => !item.assignedTo && item.status !== "RESOLVED");
    return listAnswer(`${unassigned.length} conversaciones abiertas no tienen responsable:`, "Todas las conversaciones abiertas tienen a alguien asignado.", unassigned.map((conversation) => ({ conversation, message: lastInbound(conversation) })), now);
  }

  // 8) Conteos generales.
  if (/\b(cuant\w*|total|resumen general|como (estamos|va))\b/.test(q)) {
    const count = (fn: (item: AssistantConversation) => boolean) => pool.filter(fn).length;
    return result(
      `${suffix ? `Considerando ${suffix}: ` : ""}hay ${pool.length} conversaciones (${count((i) => i.channel === "WHATSAPP")} de WhatsApp, ${count((i) => i.channel === "INSTAGRAM")} de Instagram y ${count((i) => i.channel === "MESSENGER")} de Messenger). ${count((i) => i.status === "OPEN")} abiertas, ${count((i) => i.status === "PENDING")} pendientes, ${count((i) => i.status === "RESOLVED")} resueltas; ${count((i) => i.waitingReply)} esperan respuesta y ${count((i) => i.unread > 0)} tienen mensajes sin leer.`,
      []
    );
  }

  // 9) Busqueda por palabras de la pregunta.
  const words = q.split(" ").filter((word) => word.length > 3 && !STOPWORDS.has(word));
  if (named) return summarize(named, now);
  if (words.length > 0) {
    const pattern = new RegExp(`\\b(${words.map((word) => word.replace(/[^a-z0-9ñ]/g, "")).filter(Boolean).join("|")})`);
    const matches: Array<{ conversation: AssistantConversation; message: AssistantMessage | null }> = [];
    for (const conversation of pool) {
      const hit = [...conversation.messages].reverse().find((message) => message.text && message.direction !== "SYSTEM" && inScope(message, scope) && pattern.test(fold(message.text)));
      if (hit) matches.push({ conversation, message: hit });
    }
    if (matches.length > 0) return listAnswer(`Encontré ${matches.length} ${matches.length === 1 ? "conversación" : "conversaciones"} que mencionan “${words.join(" ")}”:`, HELP, matches, now);
  }
  return result(HELP, []);
}
