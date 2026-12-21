import type { Block } from "@/lib/documents/documentTemplate";

/**
 * PA04 · Piezas puras de la firma de consentimientos: quién firma, verificación de identidad, firma dibujada y texto
 * plano de la copia firmada. Sin base ni red.
 */

export const SIGNER_RELATIONS = [
  { value: "SELF", label: "Paciente" },
  { value: "PARENT", label: "Madre o padre" },
  { value: "GUARDIAN", label: "Tutor o representante legal" },
  { value: "OTHER", label: "Otro representante" },
] as const;
export type SignerRelation = (typeof SIGNER_RELATIONS)[number]["value"];

const normRun = (v: string) => v.replace(/[^0-9kK]/g, "").toUpperCase().replace(/^0+/, "");

/** Fecha guardada como día (medianoche UTC) → AAAA-MM-DD. */
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Acepta AAAA-MM-DD o DD-MM-AAAA (con / o -). */
export function parseDayInput(value: string): string | null {
  const v = value.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

/** La respuesta coincide con la ficha: fecha de nacimiento si está registrada; si no, el RUT completo. */
export function consentAnswerMatches(answer: string, patient: { birthDate: Date | null; run: string | null }): boolean {
  if (!answer || answer.length > 40) return false;
  if (patient.birthDate) return parseDayInput(answer) === isoDay(patient.birthDate);
  if (!patient.run) return false;
  const a = normRun(answer);
  return a.length >= 7 && a === normRun(patient.run);
}

/** Firma dibujada: imagen PNG en data URL, de un tamaño razonable (máximo ~300 KB). */
export function isSignatureDataUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.startsWith("data:image/png;base64,")) return false;
  const b64 = value.slice("data:image/png;base64,".length);
  if (b64.length < 200 || b64.length > 400_000 || !/^[A-Za-z0-9+/=]+$/.test(b64)) return false;
  const head = Buffer.from(b64.slice(0, 12), "base64");
  return head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
}

/** Texto plano de la copia firmada (se guarda en el consentimiento). */
export function blocksToText(title: string, blocks: Block[]): string {
  const lines = [title, ""];
  for (const b of blocks) {
    if (b.kind === "pagebreak") continue;
    if (b.kind === "table") {
      for (const row of b.rows) lines.push(row.cells.map((c) => c.map((r) => r.text).join("").replace(/\s+/g, " ").trim()).join(" | "));
      continue;
    }
    const text = b.runs.map((r) => r.text).join("").trim();
    lines.push(b.kind === "li" ? `${b.marker} ${text}` : text);
  }
  return lines.join("\n").trim();
}
