/**
 * Motivos para abrir la ficha de una persona a la que no se atiende (Ley 20.584, art. 13: la ficha es de quien
 * participa en la atención). Son fijos a propósito: se eligen con un toque y nadie escribe datos clínicos en ellos.
 */
export const CARE_REASONS = [
  { key: "opinion", label: "Me pidieron una opinión", hint: "Otro profesional me consultó por este caso." },
  { key: "replacement", label: "Reemplazo a quien la atiende", hint: "Hoy la atiendo yo." },
  { key: "emergency", label: "Es una urgencia", hint: "Necesito sus datos ahora." },
  { key: "patient_request", label: "La persona pidió ver o corregir su ficha", hint: "Vino, llamó o escribió por eso." },
  { key: "review", label: "Revisión, reclamo o pedido legal", hint: "Hay que responder por esta atención." },
] as const;

export type CareReasonKey = (typeof CARE_REASONS)[number]["key"];

/** Cuánto dura abierta después de elegir el motivo. */
export const CARE_HOURS = 12;

export const isCareReason = (value: unknown): value is CareReasonKey => CARE_REASONS.some((r) => r.key === value);
export const careReasonLabel = (key: string | null | undefined) => CARE_REASONS.find((r) => r.key === key)?.label ?? "Motivo registrado";

/** Código que devuelve la API cuando falta el motivo; la pantalla lo convierte en la tarjeta de motivos. */
export const NOT_IN_CARE = "NOT_IN_CARE";

type ProfileLike = { specialty?: string | null; profession?: { slug?: string | null; name?: string | null } | null } | null | undefined;

/** Área de salud mental de un profesional («Psicología», «Psiquiatría») o null. Sus notas son reservadas. */
export function mentalHealthArea(profile: ProfileLike): string | null {
  const text = `${profile?.profession?.slug ?? ""} ${profile?.profession?.name ?? ""} ${profile?.specialty ?? ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (/psiqui/.test(text)) return "Psiquiatría";
  if (/psicolog|psicoter|salud mental/.test(text)) return "Psicología";
  return null;
}

/** Área reservada de una atención: por quien la hizo; si esa persona ya no tiene profesión, por el tipo de atención. */
export function reservedArea(visit: { attentionSnapshot?: unknown; doctor?: { doctorProfile?: ProfileLike } | null }): string | null {
  const profile = visit.doctor?.doctorProfile;
  const byAuthor = mentalHealthArea(profile);
  if (byAuthor) return byAuthor;
  const known = Boolean(profile?.profession?.slug || profile?.profession?.name || profile?.specialty);
  return !known && (visit.attentionSnapshot as { specialty?: string } | null)?.specialty === "psicologia" ? "Psicología" : null;
}

/** Lo que ve quien no puede leer una nota reservada. */
export const reservedText = (area: string) => `Nota reservada de ${area}. La lee quien atiende a la persona en salud mental.`;
