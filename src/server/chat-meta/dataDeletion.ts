import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";

// "Data Deletion Request Callback" de Meta: cuando una persona quita la app desde su cuenta de Facebook,
// Meta hace POST con `signed_request=<firma>.<payload>` (ambos en base64url). La firma es HMAC-SHA256
// del texto del payload con el App Secret. Se responde {url, confirmation_code}.
// Formato segun la documentacion de Meta para apps con Facebook Login; NO esta en el informe 05.
// ZENSYA no guarda datos de la cuenta personal de Facebook de nadie (solo ids de las sedes), por lo que la
// solicitud se registra en AuditLog y la procesa manualmente el contacto de privacidad.

export const DELETION_EVENT = "META_DATA_DELETION_REQUEST";

export type DeletionPayload = { userId: string };

function fromBase64Url(value: string) {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

export function parseSignedRequest(signedRequest: string, appSecret: string): DeletionPayload | null {
  if (!appSecret || typeof signedRequest !== "string" || signedRequest.length > 4096) return null;
  const parts = signedRequest.split(".");
  if (parts.length !== 2) return null;
  const [signature, payload] = parts;
  if (!/^[\w-]+$/.test(signature) || !/^[\w-]+$/.test(payload)) return null;

  const expected = createHmac("sha256", appSecret).update(payload, "utf8").digest();
  const received = fromBase64Url(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;

  try {
    const data = JSON.parse(fromBase64Url(payload).toString("utf8")) as { algorithm?: unknown; user_id?: unknown };
    if (typeof data.algorithm !== "string" || data.algorithm.toUpperCase() !== "HMAC-SHA256") return null;
    if (typeof data.user_id !== "string" || !/^\d{1,32}$/.test(data.user_id)) return null;
    return { userId: data.user_id };
  } catch {
    return null;
  }
}

export function newConfirmationCode() {
  return randomBytes(8).toString("hex").toUpperCase();
}

export function isValidConfirmationCode(code: string) {
  return /^[0-9A-F]{16}$/.test(code);
}

export async function recordDeletionRequest(userId: string) {
  const code = newConfirmationCode();
  await prisma.auditLog.create({
    data: { event: DELETION_EVENT, author: "meta-callback", detail: `code=${code};fbUserId=${userId};status=RECEIVED` },
  });
  return code;
}

export async function findDeletionRequest(code: string) {
  if (!isValidConfirmationCode(code)) return null;
  const row = await prisma.auditLog.findFirst({
    where: { event: DELETION_EVENT, detail: { startsWith: `code=${code};` } },
    orderBy: { occurredAt: "desc" },
  });
  if (!row) return null;
  const status = /status=(\w+)/.exec(row.detail ?? "")?.[1] ?? "RECEIVED";
  return { code, receivedAt: row.occurredAt, status };
}

// Base publica para armar la URL de estado que se devuelve a Meta.
export function publicBaseUrl(req: Request) {
  const configured = process.env.APP_PUBLIC_URL?.trim() || process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "localhost";
  const proto = req.headers.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}
