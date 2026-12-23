import type { Cell } from "./xlsx";

/** CSV que abre bien en Excel: comillas donde hacen falta y sin que un texto se ejecute como fórmula. */
export function buildCsv(rows: Cell[][], separator = ";"): string {
  const cell = (v: Cell) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /["\r\n;,]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return rows.map((r) => r.map(cell).join(separator)).join("\r\n");
}
