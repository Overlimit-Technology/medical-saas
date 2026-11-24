import { isCrmDemoMode } from "../crmMode";
import { windowInfo } from "@/domain/messaging/inboxRules";
import { MetaChatService, type MetaConversationListItem, type MetaMessageItem } from "../MetaChatService";
import { InboxError } from "../transport";
import { AI_QUOTA_PAUSED_MESSAGE, isAiQuotaExceededError } from "@/server/ai/quota";
import { GeminiAssistantProvider } from "./geminiAssistant";
import { SimulatedAssistantProvider } from "./simulatedAssistant";
import type { AssistantAnswer, AssistantContext, AssistantConversation, ChatAssistantProvider } from "./types";

// "Preguntar a la IA" de la bandeja: elige proveedor, aplica limites y arma el contexto acotado.
//
// Proveedor (CRM_AI_PROVIDER):
//  - "simulado": siempre el simulado.
//  - "gemini": Gemini real. Exige GEMINI_API_KEY y, fuera del modo prototipo, CRM_AI_PATIENT_DATA_OK=1:
//    confirmacion explicita de que la clave es de pago y con condiciones que no entrenan con los datos.
//    La capa gratuita de Gemini NO debe usarse con chats reales de pacientes (docs/CRM-MENSAJERIA.md).
//  - sin valor: simulado en modo prototipo; Gemini en modo real.

export const ASSISTANT_LIMITS = {
  maxConversations: 60,
  maxMessagesPerConversation: 30,
  maxQuestionChars: 500,
  perUserPerMinute: 6,
};

export function dailyClinicLimit() {
  const value = Number(process.env.CRM_AI_DAILY_LIMIT);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 200;
}

const perUser = new Map<string, number[]>();
const perClinicDay = new Map<string, number>();

export function resetAssistantLimitsForTests() {
  perUser.clear();
  perClinicDay.clear();
}

// Limites en memoria por instancia (igual que los del resto de la app): rafaga por usuario y tope diario por sede.
export function checkAssistantLimits(clinicId: string, userId: string, now = Date.now()) {
  const recent = (perUser.get(userId) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= ASSISTANT_LIMITS.perUserPerMinute) {
    perUser.set(userId, recent);
    throw new InboxError("Hiciste muchas preguntas seguidas. Espera un minuto.", 429, "AI_RATE_LIMITED");
  }
  const dayKey = `${clinicId}:${new Date(now).toISOString().slice(0, 10)}`;
  const used = perClinicDay.get(dayKey) ?? 0;
  if (used >= dailyClinicLimit()) {
    throw new InboxError(`La sede llegó al límite diario de ${dailyClinicLimit()} preguntas a la IA. Vuelve mañana.`, 429, "AI_DAILY_LIMIT");
  }
  recent.push(now);
  perUser.set(userId, recent);
  perClinicDay.set(dayKey, used + 1);
}

export type AssistantProviderChoice = { provider: ChatAssistantProvider } | { error: string; code: string };

export function chooseAssistantProvider(env: Record<string, string | undefined> = process.env, demo = isCrmDemoMode()): AssistantProviderChoice {
  const choice = env.CRM_AI_PROVIDER?.trim().toLowerCase();
  if (choice === "simulado" || choice === "mock" || (!choice && demo)) return { provider: new SimulatedAssistantProvider() };
  if (choice && choice !== "gemini") return { error: `CRM_AI_PROVIDER="${choice}" no es valido (usa "simulado" o "gemini").`, code: "AI_NOT_CONFIGURED" };

  const key = env.GEMINI_API_KEY?.trim();
  if (!key) return { error: "La IA de la bandeja no está configurada: falta GEMINI_API_KEY en el servidor.", code: "AI_NOT_CONFIGURED" };
  const paidConfirmed = ["1", "true", "si"].includes(env.CRM_AI_PATIENT_DATA_OK?.trim().toLowerCase() ?? "");
  if (!demo && !paidConfirmed) {
    return {
      error:
        "La IA está bloqueada para chats reales: falta confirmar (CRM_AI_PATIENT_DATA_OK=1) que la clave de Gemini es de pago y con condiciones que no usan los datos para entrenar. La capa gratuita no se debe usar con datos de pacientes.",
      code: "AI_PAID_PLAN_REQUIRED",
    };
  }
  return { provider: new GeminiAssistantProvider(key) };
}

function attachmentLabel(message: MetaMessageItem) {
  const first = message.attachments[0];
  if (!first) return null;
  if (first.type === "image") return "Imagen";
  if (first.type === "audio") return "Audio";
  if (first.type === "video") return "Video";
  return `Documento${first.name ? ` ${first.name}` : ""}`;
}

// Quita la etiqueta "[Imagen]" que el webhook pone como texto cuando hay adjunto.
function cleanText(message: MetaMessageItem) {
  return message.attachments.length ? message.text.replace(/^\[(Imagen|Audio|Video|Documento|Sticker|Archivo)\]\s*/i, "") : message.text;
}

export function buildAssistantContext(
  rows: Array<{ conversation: MetaConversationListItem; messages: MetaMessageItem[] }>,
  now: Date,
  clinicName = "la clínica"
): AssistantContext {
  const conversations: AssistantConversation[] = rows.map(({ conversation, messages }, index) => ({
    ref: `C${index + 1}`,
    id: conversation.id,
    contactName: conversation.contact.displayName,
    channel: conversation.channel,
    status: conversation.status,
    assignedTo: conversation.assignedToLabel,
    unread: conversation.unreadCount,
    waitingReply: conversation.waitingReply,
    windowOpen: windowInfo(conversation.lastInboundAt ? new Date(conversation.lastInboundAt) : null, now).open,
    tags: conversation.tags,
    lastMessageAt: conversation.lastMessageAt ? new Date(conversation.lastMessageAt) : null,
    messages: messages.map((message) => ({
      direction: message.direction,
      text: cleanText(message),
      at: new Date(message.createdAt),
      attachment: attachmentLabel(message),
    })),
  }));
  return { now, clinicName, conversations };
}

/** Revisa la cuota/pausa de IA de la sede para el asistente simulado. Fail-open si no se puede revisar. */
export async function assertSimulatedAssistantAllowed(
  clinicId: string,
  userId: string,
  deps: {
    getPolicy?: (clinicId: string) => Promise<{ blocked: boolean } | null>;
    record?: (row: { clinicId: string; userId: string }) => Promise<void>;
  } = {}
) {
  let blocked = false;
  try {
    if (deps.getPolicy) {
      blocked = Boolean((await deps.getPolicy(clinicId))?.blocked);
    } else {
      const { getClinicAiPolicy } = await import("@/server/ai/usage");
      blocked = Boolean((await getClinicAiPolicy(clinicId))?.evaluation.blocked);
    }
  } catch (error) {
    console.error("[asistente] no se pudo revisar la cuota de IA; se permite la consulta:", error instanceof Error ? error.message : error);
    return;
  }
  if (!blocked) return;
  // Un fallo al registrar el intento bloqueado no debe cambiar el error que ve el usuario (sigue siendo 429).
  await safeRecordAssistantUsage(async () => {
    if (deps.record) {
      await deps.record({ clinicId, userId });
    } else {
      const { recordAiUsage } = await import("@/server/ai/usage");
      await recordAiUsage({
        clinicId,
        userId,
        feature: "INBOX_ASSISTANT",
        provider: "simulado",
        model: "-",
        simulated: true,
        success: false,
        blocked: true,
      });
    }
  });
  throw new InboxError(AI_QUOTA_PAUSED_MESSAGE, 429, "AI_QUOTA_PAUSED");
}

/** Ejecuta un registro de consumo de IA sin propagar errores: si el registro falla, la respuesta igual llega. */
export async function safeRecordAssistantUsage(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.error("[asistente] no se pudo registrar el consumo de IA:", error instanceof Error ? error.message : error);
  }
}

type SimulatedUsageRecorder = (row: {
  clinicId: string;
  userId: string;
  model: string;
  question: string;
  answer: string;
}) => Promise<void>;

async function defaultSimulatedUsageRecorder(row: Parameters<SimulatedUsageRecorder>[0]) {
  const { recordAiUsage } = await import("@/server/ai/usage");
  const promptTokens = Math.ceil(row.question.length / 4);
  const outputTokens = Math.ceil(row.answer.length / 4);
  await recordAiUsage({
    clinicId: row.clinicId,
    userId: row.userId,
    feature: "INBOX_ASSISTANT",
    provider: "simulado",
    model: row.model || "simulado",
    usage: { promptTokens, outputTokens, thoughtsTokens: 0, totalTokens: promptTokens + outputTokens },
    simulated: true,
    success: true,
  });
}

/** Registra el consumo del asistente simulado (simulated=true, no cuenta para cuota ni costo). Nunca lanza. */
export async function recordSimulatedAssistantUsage(
  row: Parameters<SimulatedUsageRecorder>[0],
  record: SimulatedUsageRecorder = defaultSimulatedUsageRecorder
): Promise<void> {
  await safeRecordAssistantUsage(() => record(row));
}

export async function askAssistant(input: { clinicId: string; userId: string; question: string }): Promise<AssistantAnswer> {
  const question = input.question.replace(/\s+/g, " ").trim();
  if (question.length < 3) throw new InboxError("Escribe una pregunta.", 400, "AI_EMPTY");
  if (question.length > ASSISTANT_LIMITS.maxQuestionChars) {
    throw new InboxError(`La pregunta supera los ${ASSISTANT_LIMITS.maxQuestionChars} caracteres.`, 400, "AI_TOO_LONG");
  }
  const choice = chooseAssistantProvider();
  if ("error" in choice) throw new InboxError(choice.error, 503, choice.code);

  // El proveedor real pasa por withAiMetering (cuota y pausa). El simulado no llama a Gemini, pero respeta igual la
  // pausa y la regla PAUSAR de la sede para que el comportamiento sea el mismo en ambos modos.
  if (choice.provider.name === "simulado") await assertSimulatedAssistantAllowed(input.clinicId, input.userId);

  checkAssistantLimits(input.clinicId, input.userId);
  // Solo conversaciones de la sede de la sesion (MetaChatService valida la pertenencia del usuario).
  const rows = await MetaChatService.getAssistantCorpus(input.clinicId, input.userId, {
    maxConversations: ASSISTANT_LIMITS.maxConversations,
    maxMessages: ASSISTANT_LIMITS.maxMessagesPerConversation,
  });
  const context = buildAssistantContext(rows, new Date());
  let answer: AssistantAnswer;
  try {
    const meta = { clinicId: input.clinicId, userId: input.userId };
    answer = await choice.provider.answer(question, context, meta);
  } catch (error) {
    if (error instanceof InboxError) throw error;
    if (isAiQuotaExceededError(error)) throw new InboxError(error.message, 429, "AI_QUOTA_PAUSED");
    throw new InboxError(error instanceof Error ? error.message : "La IA no pudo responder.", 502, "AI_FAILED");
  }
  if (choice.provider.name === "simulado") {
    // El simulado no pasa por Gemini: se registra igual, fuera del try de la respuesta y sin lanzar,
    // para que un fallo del registro no le quite al usuario una respuesta que si se genero.
    await recordSimulatedAssistantUsage({
      clinicId: input.clinicId,
      userId: input.userId,
      model: answer.model,
      question,
      answer: answer.answer,
    });
  }
  return answer;
}
