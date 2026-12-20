/**
 * 2.6 · Consentimiento unico con detalle por finalidad (Ley 19.628 y Ley 21.719).
 *
 * - Una sola casilla obligatoria: «Acepto los terminos y condiciones y el consentimiento informado», con enlace a una
 *   pagina con secciones separadas (reserva y atencion, WhatsApp, correo, encuestas, datos clinicos).
 * - Publicidad aparte: casilla opcional, desmarcada por defecto (finalidad distinta).
 * - Cada sede edita su texto; cada cambio crea una version nueva. Cada aceptacion guarda version, fecha, origen y canales.
 * - Sin consentimiento solo sale correo transaccional: nunca WhatsApp ni publicidad.
 */
export const CONSENT_SECTION_KEYS = ["datos", "whatsapp", "correo", "encuestas", "clinicos"] as const;
export type ConsentSectionKey = (typeof CONSENT_SECTION_KEYS)[number];
export type ConsentSection = { key: ConsentSectionKey; title: string; body: string };

export type ConsentOrigin = "booking" | "portal" | "reception" | "lead_ads";
export const CONSENT_ORIGIN_LABEL: Record<ConsentOrigin, string> = {
  booking: "Reserva online",
  portal: "Portal del paciente",
  reception: "Recepción",
  lead_ads: "Formulario de Meta (Lead Ads)",
};

export const MANDATORY_CONSENT_LABEL = "Acepto los términos y condiciones y el consentimiento informado";
export const marketingConsentLabel = (clinicName: string) => `Quiero recibir novedades y promociones de ${clinicName} (opcional).`;

/** Plantilla de Zensya (version 0). Cada sede puede editarla. */
export function defaultConsentSections(clinicName: string): ConsentSection[] {
  const c = clinicName || "la clínica";
  return [
    {
      key: "datos",
      title: "Uso de tus datos para la reserva y la atención",
      body: `${c} usa tu nombre, RUN, teléfono y correo para agendar, confirmar y gestionar tus horas, y para atenderte. Solo los ve el equipo de ${c} y los proveedores que prestan el servicio (por ejemplo, Zensya como plataforma), con obligación de confidencialidad.`,
    },
    {
      key: "whatsapp",
      title: "Avisos por WhatsApp",
      body: `Te enviaremos por WhatsApp recordatorios, confirmaciones y cambios de tus horas, y avisos de documentos o pagos. Puedes apagarlos cuando quieras desde el portal del paciente («Mis avisos») o respondiendo al mensaje.`,
    },
    {
      key: "correo",
      title: "Avisos por correo",
      body: `Te enviaremos por correo la confirmación de tus horas, recordatorios y documentos. Los correos necesarios para tu atención (como la confirmación de una hora) se envían siempre.`,
    },
    {
      key: "encuestas",
      title: "Encuestas de satisfacción",
      body: `Después de tu atención podemos pedirte tu opinión con una encuesta corta. Puedes dejar de recibirlas desde el portal del paciente.`,
    },
    {
      key: "clinicos",
      title: "Datos clínicos",
      body: `Tu información de salud es un dato sensible. Se registra en tu ficha clínica solo para tu atención, la ven los profesionales que te atienden y se guarda según la Ley 20.584. Puedes pedir una copia o ejercer tus derechos escribiendo a ${c}.`,
    },
  ];
}

/** Valida lo que guarda la sede: las cinco secciones, con titulo y texto razonables. */
export function validateConsentSections(input: unknown): { ok: true; sections: ConsentSection[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: "Faltan las secciones del consentimiento." };
  const out: ConsentSection[] = [];
  for (const key of CONSENT_SECTION_KEYS) {
    const raw = input.find((s) => s && typeof s === "object" && (s as { key?: unknown }).key === key) as { title?: unknown; body?: unknown } | undefined;
    const title = typeof raw?.title === "string" ? raw.title.trim() : "";
    const body = typeof raw?.body === "string" ? raw.body.trim() : "";
    if (!title || title.length > 120) return { ok: false, error: `La sección «${key}» necesita un título de hasta 120 caracteres.` };
    if (body.length < 20 || body.length > 4000) return { ok: false, error: `La sección «${title}» debe tener entre 20 y 4.000 caracteres.` };
    out.push({ key, title, body });
  }
  return { ok: true, sections: out };
}

/**
 * ¿La persona tiene el consentimiento unico? Registros anteriores a 2.6: cuenta como aceptado si habia aceptado
 * recibir comunicaciones (communicationsConsent = true), para no cortar de golpe los avisos de quien ya habia dicho que si.
 */
export function hasConsent(p: { consentAcceptedAt?: Date | string | null; communicationsConsent?: boolean | null }): boolean {
  return Boolean(p.consentAcceptedAt) || p.communicationsConsent === true;
}

export type ConsentChannels = { whatsapp: boolean; email: boolean; surveys: boolean };
export const ALL_CHANNELS: ConsentChannels = { whatsapp: true, email: true, surveys: true };

/** Preferencias que el paciente cambia en «Mis avisos» (solo booleanos conocidos). */
export function parseNoticePreferences(input: unknown): Partial<ConsentChannels & { marketing: boolean }> {
  const out: Partial<ConsentChannels & { marketing: boolean }> = {};
  if (!input || typeof input !== "object") return out;
  for (const k of ["whatsapp", "email", "surveys", "marketing"] as const) {
    const v = (input as Record<string, unknown>)[k];
    if (typeof v === "boolean") out[k] = v;
  }
  return out;
}
