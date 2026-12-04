/**
 * PS12 · Teléfonos en formato E.164 (lo que exige WhatsApp): "+56912345678".
 * Chile: móvil de 9 dígitos que empieza en 9, fijo de 9 dígitos (2 a 7), con o sin 56 delante.
 * Otros países solo si vienen con "+" o "00". Lo ambiguo (8 dígitos sin el 9, letras) devuelve null:
 * no se adivina un número.
 */
export function toE164(raw: string | null | undefined): string | null {
  const value = (raw ?? "").trim();
  if (!value || /[a-z]/i.test(value)) return null;
  const international = value.startsWith("+") || value.startsWith("00");
  let digits = value.replace(/\D/g, "");
  if (value.startsWith("00")) digits = digits.slice(2);
  if (international) {
    if (digits.startsWith("56")) return chile(digits.slice(2));
    return digits.length >= 8 && digits.length <= 15 && !digits.startsWith("0") ? `+${digits}` : null;
  }
  if (digits.length === 11 && digits.startsWith("56")) return chile(digits.slice(2));
  return chile(digits);
}

function chile(national: string): string | null {
  return /^[2-9]\d{8}$/.test(national) ? `+56${national}` : null;
}

/** Móvil chileno (los fijos no suelen tener WhatsApp). */
export const isChileanMobile = (e164: string | null | undefined) => Boolean(e164 && /^\+569\d{8}$/.test(e164));

/** Para la API de Meta: sin el "+". */
export const whatsappRecipient = (e164: string) => e164.replace(/^\+/, "");

/** Para mostrar sin exponer todo el número: "+56 9 •••• 5678". */
export function maskPhone(e164: string | null | undefined): string {
  if (!e164) return "";
  const last = e164.slice(-4);
  return e164.startsWith("+569") ? `+56 9 •••• ${last}` : `${e164.slice(0, 3)} •••• ${last}`;
}
