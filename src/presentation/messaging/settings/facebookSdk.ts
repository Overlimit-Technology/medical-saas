"use client";

// SDK de Facebook para Embedded Signup (WhatsApp) y Facebook Login for Business (Messenger/Instagram).
// Se carga solo al pulsar "Conectar" (nunca en el resto de la app). Extraido de WhatsAppConnectionCard.

export type FacebookSdk = {
  init: (options: Record<string, unknown>) => void;
  login: (
    callback: (response: { authResponse?: { code?: string } | null; status?: string }) => void,
    options: Record<string, unknown>
  ) => void;
};

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

const SDK_URL = "https://connect.facebook.net/en_US/sdk.js";

export function loadFacebookSdk(appId: string, version: string) {
  return new Promise<FacebookSdk>((resolve, reject) => {
    const init = () => {
      if (!window.FB) return reject(new Error("No se pudo cargar el SDK de Facebook."));
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB);
    };
    if (window.FB) return init();
    window.fbAsyncInit = init;
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.onerror = () =>
      reject(new Error("No se pudo cargar el SDK de Facebook. Revisa tu conexion o el bloqueador de anuncios."));
    document.body.appendChild(script);
  });
}

export function isFacebookOrigin(origin: string) {
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && (url.hostname === "facebook.com" || url.hostname.endsWith(".facebook.com"));
  } catch {
    return false;
  }
}

export type SignupEvent =
  | { kind: "FINISH"; phoneNumberId: string; wabaId: string; businessId: string | null; eventType: string | null }
  | { kind: "CANCEL"; step: string | null }
  | { kind: "ERROR"; message: string };

// Mensaje postMessage del flujo (informe 05, seccion 3, paso 4). Solo se aceptan ids numericos.
export function parseSignupEvent(raw: unknown): SignupEvent | null {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object") return null;
  const message = data as { type?: unknown; event?: unknown; data?: Record<string, unknown> };
  if (message.type !== "WA_EMBEDDED_SIGNUP") return null;
  const payload = message.data ?? {};
  const numeric = (value: unknown) => (typeof value === "string" && /^\d{1,32}$/.test(value) ? value : null);

  if (typeof message.event === "string" && message.event.startsWith("FINISH")) {
    const phoneNumberId = numeric(payload.phone_number_id);
    const wabaId = numeric(payload.waba_id);
    if (!phoneNumberId || !wabaId) return { kind: "ERROR", message: "Meta no entrego el numero o la cuenta de WhatsApp." };
    return { kind: "FINISH", phoneNumberId, wabaId, businessId: numeric(payload.business_id), eventType: message.event };
  }
  if (message.event === "CANCEL") {
    return { kind: "CANCEL", step: typeof payload.current_step === "string" ? payload.current_step : null };
  }
  if (message.event === "ERROR") {
    const detail = typeof payload.error_message === "string" ? payload.error_message : "Meta informo un error en el flujo.";
    return { kind: "ERROR", message: detail };
  }
  return null;
}
