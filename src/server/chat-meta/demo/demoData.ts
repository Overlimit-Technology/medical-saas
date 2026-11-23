import type { Collection, ObjectId } from "mongodb";
import { getChatDb } from "../chatStore";
import type { MetaConversationDoc, MetaMessageDoc, TeamMember } from "../inboxTypes";
import type { InboxChannel } from "@/domain/messaging/inboxRules";
import { buildDemoSeed, demoTemplateSeed } from "./demoSeed";

// Operaciones sobre el almacen del modo prototipo. Todo vive en getChatDb("demo"): nada de aqui toca
// MongoDB real ni la tabla MetaConnection de Postgres.

export type DemoConnectionState = "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "ERROR";

export type DemoConnectionDoc = {
  clinicId: string;
  channel: InboxChannel;
  state: DemoConnectionState;
  // Paso del flujo simulado de WhatsApp (1 a 3) mientras esta "conectando".
  step: number;
  updatedAt: Date;
};

export type DemoTemplateDoc = {
  clinicId: string;
  name: string;
  category: string;
  language: string;
  status: string;
  body: string;
  examples: string[];
  rejectedReason: string | null;
  createdAt: Date;
};

type DemoMarkerDoc = { clinicId: string; seededAt: Date; seededBy: string };

async function demoDb() {
  return getChatDb("demo");
}

export async function demoCollections() {
  const db = await demoDb();
  return {
    conversations: db.collection("meta_chat_conversations") as Collection<MetaConversationDoc>,
    messages: db.collection("meta_chat_messages") as Collection<MetaMessageDoc>,
    connections: db.collection("crm_connections") as Collection<DemoConnectionDoc>,
    templates: db.collection("crm_templates") as Collection<DemoTemplateDoc>,
    markers: db.collection("crm_seed_markers") as Collection<DemoMarkerDoc>,
  };
}

let markerIndex: Promise<unknown> | null = null;

function isDuplicateKey(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

async function insertSeed(clinicId: string, team: TeamMember[], now: Date) {
  const c = await demoCollections();
  const { conversations, messages } = buildDemoSeed({ clinicId, now, team });
  for (const doc of conversations) await c.conversations.insertOne(doc);
  for (const doc of messages) await c.messages.insertOne(doc);
  for (const channel of ["WHATSAPP", "INSTAGRAM", "MESSENGER"] as const) {
    await c.connections.insertOne({ clinicId, channel, state: "CONNECTED", step: 1, updatedAt: now });
  }
  for (const template of demoTemplateSeed()) {
    await c.templates.insertOne({ clinicId, language: "es", createdAt: now, ...template });
  }
}

// Siembra la sede la primera vez que alguien abre la bandeja en modo prototipo. Idempotente
// (una marca con indice unico evita sembrar dos veces si llegan dos peticiones a la vez).
export async function ensureDemoSeed(clinicId: string, team: TeamMember[], now = new Date()) {
  const c = await demoCollections();
  markerIndex ??= c.markers.createIndex({ clinicId: 1 }, { unique: true }).catch((error) => {
    markerIndex = null;
    throw error;
  });
  await markerIndex;
  if (await c.markers.findOne({ clinicId })) return false;
  try {
    await c.markers.insertOne({ clinicId, seededAt: now, seededBy: team[0]?.id ?? "-" });
  } catch (error) {
    if (isDuplicateKey(error)) return false;
    throw error;
  }
  await insertSeed(clinicId, team, now);
  return true;
}

// "Reiniciar datos de ejemplo": borra todo lo de la sede en el almacen de ejemplo y vuelve a sembrar.
export async function resetDemoData(clinicId: string, team: TeamMember[], now = new Date()) {
  const c = await demoCollections();
  await c.messages.deleteMany({ clinicId });
  await c.conversations.deleteMany({ clinicId });
  await c.connections.deleteMany({ clinicId });
  await c.templates.deleteMany({ clinicId });
  await c.markers.deleteMany({ clinicId });
  clearDemoUploads(clinicId);
  await ensureDemoSeed(clinicId, team, now);
}

// ---------- Conexiones simuladas ----------

export async function getDemoConnections(clinicId: string) {
  const c = await demoCollections();
  const rows = await c.connections.find({ clinicId }).toArray();
  const byChannel = new Map(rows.map((row) => [row.channel, row]));
  return (["WHATSAPP", "INSTAGRAM", "MESSENGER"] as const).map(
    (channel) => byChannel.get(channel) ?? { clinicId, channel, state: "DISCONNECTED" as const, step: 1, updatedAt: new Date(0) }
  );
}

export async function setDemoConnection(clinicId: string, channel: InboxChannel, state: DemoConnectionState, step = 1) {
  const c = await demoCollections();
  await c.connections.updateOne(
    { clinicId, channel },
    { $set: { state, step: Math.min(3, Math.max(1, step)), updatedAt: new Date() }, $setOnInsert: { clinicId, channel } },
    { upsert: true }
  );
}

// ---------- Plantillas simuladas ----------

export async function listDemoTemplates(clinicId: string) {
  const c = await demoCollections();
  return c.templates.find({ clinicId }).sort({ createdAt: -1 }).toArray();
}

export async function createDemoTemplate(clinicId: string, input: { name: string; category: string; language: string; body: string; examples: string[] }) {
  const c = await demoCollections();
  const exists = await c.templates.findOne({ clinicId, name: input.name, language: input.language });
  if (exists) return { duplicate: true as const };
  await c.templates.insertOne({ clinicId, ...input, status: "PENDING", rejectedReason: null, createdAt: new Date() });
  return { duplicate: false as const };
}

// ---------- Estados de entrega simulados ----------

// Meta simulado: un envio pasa a "entregado" a los 2 s y a "leido" a los 6 s (las plantillas quedan
// en entregado). Se calcula al leer, asi funciona igual en servidores sin procesos de fondo.
export const DEMO_DELIVERED_AFTER_MS = 2_000;
export const DEMO_READ_AFTER_MS = 6_000;

export function demoStatusAt(message: Pick<MetaMessageDoc, "status" | "demoSentAt" | "template">, now: Date) {
  if (!message.demoSentAt || message.status === "FAILED" || message.status === "QUEUED") return message.status;
  const elapsed = now.getTime() - new Date(message.demoSentAt).getTime();
  if (!message.template && elapsed >= DEMO_READ_AFTER_MS) return "READ";
  if (elapsed >= DEMO_DELIVERED_AFTER_MS) return message.status === "READ" ? "READ" : "DELIVERED";
  return message.status;
}

export async function advanceDemoStatuses(clinicId: string, conversationId: ObjectId, now = new Date()) {
  const c = await demoCollections();
  const rows = await c.messages
    .find({ clinicId, conversationId, direction: "OUTBOUND", status: { $in: ["SENT", "DELIVERED"] } })
    .toArray();
  for (const row of rows) {
    const next = demoStatusAt(row, now);
    if (next !== row.status) await c.messages.updateOne({ _id: row._id }, { $set: { status: next } });
  }
}

// ---------- Archivos del prototipo ----------

// Archivos subidos desde la bandeja en modo prototipo: solo en memoria del proceso (se pierden al reiniciar).
// En globalThis: cada ruta de Next puede cargar su propia copia del modulo (mismo proceso).
type DemoUpload = { clinicId: string; bytes: Uint8Array; mimeType: string; at: number };
const globalForUploads = globalThis as unknown as { __crmDemoUploads?: Map<string, DemoUpload> };
const uploads = (globalForUploads.__crmDemoUploads ??= new Map<string, DemoUpload>());
const MAX_UPLOADS = 60;

export function saveDemoUpload(clinicId: string, key: string, bytes: Uint8Array, mimeType: string) {
  uploads.set(key, { clinicId, bytes, mimeType, at: Date.now() });
  if (uploads.size > MAX_UPLOADS) {
    const oldest = Array.from(uploads.entries()).sort((a, b) => a[1].at - b[1].at)[0];
    if (oldest) uploads.delete(oldest[0]);
  }
}

function clearDemoUploads(clinicId: string) {
  for (const [key, value] of Array.from(uploads.entries())) if (value.clinicId === clinicId) uploads.delete(key);
}

// Archivos de ejemplo generados al vuelo (nada se descarga de internet).
export function demoAsset(clinicId: string, key: string): { bytes: Uint8Array; mimeType: string } | null {
  const uploaded = uploads.get(key);
  if (uploaded) return uploaded.clinicId === clinicId ? { bytes: uploaded.bytes, mimeType: uploaded.mimeType } : null;
  if (key === "photo") return { bytes: Buffer.from(PHOTO_SVG, "utf8"), mimeType: "image/svg+xml" };
  if (key === "pdf") return { bytes: demoPdf(), mimeType: "application/pdf" };
  if (key === "audio") return { bytes: silentWav(2), mimeType: "audio/wav" };
  // Archivo subido en otra instancia del servidor o antes de reiniciar: aviso en vez de error.
  if (key.startsWith("upload:")) return { bytes: Buffer.from(MISSING_SVG, "utf8"), mimeType: "image/svg+xml" };
  return null;
}

const PHOTO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480"><rect width="640" height="480" fill="#eef2f7"/><ellipse cx="330" cy="250" rx="230" ry="120" fill="#f1d3c2"/><ellipse cx="350" cy="240" rx="60" ry="38" fill="#e7a99a" opacity=".8"/><text x="320" y="440" font-family="sans-serif" font-size="22" text-anchor="middle" fill="#4b5a70">Imagen de ejemplo (prototipo, ficticia)</text></svg>`;
const MISSING_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="200" viewBox="0 0 480 200"><rect width="480" height="200" fill="#eef2f7"/><text x="240" y="105" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#4b5a70">Archivo del prototipo no disponible (se reinicio el servidor)</text></svg>`;

function demoPdf() {
  const text = "Orden de examenes de ejemplo - Clinica Demo (documento ficticio del prototipo)";
  const stream = `BT /F1 14 Tf 40 780 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((obj, index) => {
    offsets.push(body.length);
    body += `${index + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

function silentWav(seconds: number) {
  const sampleRate = 8000;
  const samples = sampleRate * seconds;
  const buffer = Buffer.alloc(44 + samples);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples, 40);
  buffer.fill(128, 44);
  return buffer;
}
