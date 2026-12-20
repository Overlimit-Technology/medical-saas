import { toE164 } from "@/lib/phone";

/**
 * 2.7 · Lead Ads de Meta (reglas puras).
 * Meta entrega cada respuesta como field_data: [{ name, values: [..] }]. Las preguntas estandar tienen nombres fijos
 * (full_name, first_name, last_name, phone_number, email); las personalizadas, el que puso quien armo el formulario.
 */
export type LeadField = { name: string; values: string[] };
export type FieldTarget = "name" | "phone" | "email" | "note" | "ignore";
export const FIELD_TARGET_LABEL: Record<FieldTarget, string> = { name: "Nombre", phone: "Teléfono", email: "Correo", note: "Nota", ignore: "No guardar" };

const DEFAULT_TARGETS: Record<string, FieldTarget> = {
  full_name: "name",
  first_name: "name",
  last_name: "name",
  phone_number: "phone",
  phone: "phone",
  email: "email",
};

/** Lo que Meta manda, limpio: nombre del campo y sus valores como texto. */
export function parseFieldData(input: unknown): LeadField[] {
  if (!Array.isArray(input)) return [];
  return input
    .map((f) => {
      const name = typeof (f as { name?: unknown })?.name === "string" ? ((f as { name: string }).name).slice(0, 120) : "";
      const raw = (f as { values?: unknown })?.values;
      const values = Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string").map((v) => v.trim().slice(0, 1000)) : [];
      return { name, values };
    })
    .filter((f) => f.name);
}

export function targetFor(field: string, map: Record<string, FieldTarget>): FieldTarget {
  return map[field] ?? DEFAULT_TARGETS[field] ?? "note";
}

export type MappedLead = { name: string; phone: string; email: string; notes: Array<{ label: string; value: string }> };

/** Aplica el mapeo de la sede (o el estandar) y arma el contacto. Telefono a +56 cuando se puede. */
export function mapLeadFields(fields: LeadField[], map: Record<string, FieldTarget> = {}): MappedLead {
  const names: string[] = [];
  let phone = "";
  let email = "";
  const notes: Array<{ label: string; value: string }> = [];
  for (const f of fields) {
    const value = f.values.join(", ").trim();
    if (!value) continue;
    const target = targetFor(f.name, map);
    if (target === "name") names.push(value);
    else if (target === "phone" && !phone) phone = normalizeLeadPhone(value);
    else if (target === "email" && !email) email = value.toLowerCase();
    else if (target === "note" || (target === "phone" && phone) || (target === "email" && email)) notes.push({ label: humanLabel(f.name), value });
  }
  return { name: names.join(" ").replace(/\s+/g, " ").trim() || "Interesado de Meta", phone, email, notes };
}

/** Telefono normalizado (+56 9 ...) o, si no se puede, los digitos tal cual. */
export function normalizeLeadPhone(value: string): string {
  return toE164(value) ?? value.replace(/[^\d+]/g, "");
}

export const humanLabel = (field: string) => {
  const s = field.replace(/[_-]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** La casilla de consentimiento del formulario de Meta: alguna «custom disclaimer» marcada. */
export function consentFromDisclaimers(input: unknown): boolean {
  if (!Array.isArray(input)) return false;
  return input.some((d) => {
    const v = (d as { is_checked?: unknown })?.is_checked;
    return v === true || v === "1" || v === 1 || v === "true";
  });
}

/** Mismo contacto: mismo telefono normalizado o mismo correo. */
export function sameContact(a: { phone?: string | null; email?: string | null }, b: { phone?: string | null; email?: string | null }): boolean {
  const pa = toE164(a.phone ?? "");
  const pb = toE164(b.phone ?? "");
  if (pa && pb && pa === pb) return true;
  const ea = (a.email ?? "").trim().toLowerCase();
  const eb = (b.email ?? "").trim().toLowerCase();
  return Boolean(ea && eb && ea === eb);
}

export function parseFieldMap(input: unknown): Record<string, FieldTarget> {
  const out: Record<string, FieldTarget> = {};
  if (!input || typeof input !== "object" || Array.isArray(input)) return out;
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (typeof v === "string" && v in FIELD_TARGET_LABEL) out[k.slice(0, 120)] = v as FieldTarget;
  }
  return out;
}
