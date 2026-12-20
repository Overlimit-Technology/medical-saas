import { createHash, timingSafeEqual } from "node:crypto";
import { checkEncryptionKey } from "@/lib/secretBox";

// Configuracion global de ZENSYA como Tech Provider de Meta (una sola app para todas las sedes).
// Ver docs/CRM-META-TECH-PROVIDER.md.

// Version recomendada por la documentacion de Embedded Signup al 9-nov-2026 (informe 05).
export const DEFAULT_GRAPH_API_VERSION = "v27.0";

export type MetaEnvVariable =
  | "META_APP_ID"
  | "META_APP_SECRET"
  | "META_EMBEDDED_SIGNUP_CONFIG_ID"
  | "META_WEBHOOK_VERIFY_TOKEN"
  | "CREDENTIALS_ENCRYPTION_KEY";

const REQUIRED: Array<{ name: MetaEnvVariable; purpose: string }> = [
  { name: "META_APP_ID", purpose: "ID de la app de Meta (Configuracion de la app > Basica)" },
  { name: "META_APP_SECRET", purpose: "Clave secreta de la app (firma de webhooks y canje del code)" },
  { name: "META_EMBEDDED_SIGNUP_CONFIG_ID", purpose: "config_id de Facebook Login for Business (Embedded Signup)" },
  { name: "META_WEBHOOK_VERIFY_TOKEN", purpose: "Texto secreto para verificar el webhook en el panel de Meta" },
  { name: "CREDENTIALS_ENCRYPTION_KEY", purpose: "Clave de 32 bytes (base64 o hex) para cifrar los tokens" },
];

function read(name: string) {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

export function isProduction() {
  return process.env.NODE_ENV === "production";
}

// Hosts de Graph reales. En produccion NO se puede redirigir el trafico a otro servidor.
export function getGraphBaseUrl() {
  const override = read("META_GRAPH_BASE_URL");
  if (override && !isProduction()) return override.replace(/\/+$/, "");
  return "https://graph.facebook.com";
}

// Modo de prueba de Embedded Signup: nunca en produccion y solo si Graph apunta a un servidor falso.
export function isSignupTestMode() {
  return !isProduction() && Boolean(read("META_GRAPH_BASE_URL"));
}

export function getGraphApiVersion() {
  const version = read("META_GRAPH_API_VERSION");
  return version && /^v\d+\.\d+$/.test(version) ? version : DEFAULT_GRAPH_API_VERSION;
}

export function getGraphUrl() {
  return `${getGraphBaseUrl()}/${getGraphApiVersion()}`;
}

export type MetaEnvStatus = {
  configured: boolean;
  missing: Array<{ name: string; purpose: string }>;
  problems: string[];
};

export function getMetaEnvStatus(): MetaEnvStatus {
  const missing = REQUIRED.filter((item) => !read(item.name)).map(({ name, purpose }) => ({ name, purpose }));
  const problems: string[] = [];
  const key = checkEncryptionKey();
  // Si la clave falta ya aparece en "missing"; aqui solo se informa si esta mal formada.
  if (!key.ok && key.code !== "KEY_MISSING") problems.push(key.message);
  return { configured: missing.length === 0 && problems.length === 0, missing, problems };
}

export class MetaNotConfiguredError extends Error {
  constructor(readonly status: MetaEnvStatus) {
    const parts = [
      ...status.missing.map((item) => item.name),
      ...status.problems,
    ];
    super(
      `Meta no esta configurado en el servidor. Falta o es invalido: ${parts.join(", ")}. Revisa docs/CRM-META-TECH-PROVIDER.md.`
    );
    this.name = "MetaNotConfiguredError";
  }
}

export function requireMetaEnv() {
  const status = getMetaEnvStatus();
  if (!status.configured) throw new MetaNotConfiguredError(status);
  return {
    appId: read("META_APP_ID") as string,
    appSecret: read("META_APP_SECRET") as string,
    configId: read("META_EMBEDDED_SIGNUP_CONFIG_ID") as string,
    verifyToken: read("META_WEBHOOK_VERIFY_TOKEN") as string,
  };
}

// Compara en tiempo constante (se hashean ambos para igualar el largo).
export function safeEqual(a: string, b: string) {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

// Valores publicos que necesita el navegador para abrir el flujo (nunca el secreto).
export function getPublicEmbeddedSignupConfig() {
  const status = getMetaEnvStatus();
  if (!status.configured) return null;
  return {
    appId: read("META_APP_ID") as string,
    configId: read("META_EMBEDDED_SIGNUP_CONFIG_ID") as string,
    graphApiVersion: getGraphApiVersion(),
  };
}

// Messenger e Instagram: configuracion de Facebook Login for Business con permisos de paginas
// (pages_show_list, pages_manage_metadata, pages_messaging, instagram_manage_messages...).
// 2.7: para Lead Ads la configuracion tambien debe pedir leads_retrieval y pages_manage_ads (y pages_read_engagement).
// Es distinta de la de Embedded Signup de WhatsApp. Si falta, esas tarjetas explican que variable falta.
export function getPagesLoginConfigId() {
  return read("META_PAGES_LOGIN_CONFIG_ID");
}

export function getPublicPagesLoginConfig() {
  const status = getMetaEnvStatus();
  const configId = getPagesLoginConfigId();
  if (!status.configured || !configId) return null;
  return { appId: read("META_APP_ID") as string, configId, graphApiVersion: getGraphApiVersion() };
}

// El webhook solo necesita estas dos; si faltan responde 503 con el nombre de la variable.
export function getAppSecret() {
  return read("META_APP_SECRET");
}

export function getVerifyToken() {
  return read("META_WEBHOOK_VERIFY_TOKEN");
}
