/**
 * 3.4 · Cruce de la cartola del banco con los pagos anotados en Zensya («Tarjeta en máquina externa»).
 * Primero por código de autorización (si ambos lo tienen y el monto calza); después por monto y hora con tolerancia,
 * eligiendo siempre el par más cercano en el tiempo. Cada pago se usa una sola vez.
 */
/** toleranceMinutes: tolerancia propia (por ejemplo, 12 h para una cartola que no trae la hora). */
export type BankItem = { id: string; machine: string; at: Date; amount: number; authCode: string | null; toleranceMinutes?: number };
export type ZensyaItem = { id: string; machine: string; at: Date; amount: number; authCode: string | null };
export type MatchPair = { bankId: string; zensyaId: string; by: "AUTH" | "AMOUNT_TIME"; minutesApart: number };
export type MatchResult = { matches: MatchPair[]; bankOnly: string[]; zensyaOnly: string[] };

const sameMachine = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const normAuth = (v: string | null) => (v ? v.replace(/\s/g, "").replace(/^0+/, "").toUpperCase() : "");
const minutes = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) / 60_000;

export function matchStatement(bank: BankItem[], zensya: ZensyaItem[], toleranceMinutes: number): MatchResult {
  const usedZ = new Set<string>();
  const usedB = new Set<string>();
  const matches: MatchPair[] = [];

  // 1) Código de autorización (el más confiable). Se acepta hasta un día de diferencia: la cartola puede traer la hora de liquidación.
  for (const b of bank) {
    const code = normAuth(b.authCode);
    if (!code) continue;
    const z = zensya.find((x) => !usedZ.has(x.id) && sameMachine(x.machine, b.machine) && x.amount === b.amount && normAuth(x.authCode) === code && minutes(x.at, b.at) <= 24 * 60);
    if (!z) continue;
    usedZ.add(z.id);
    usedB.add(b.id);
    matches.push({ bankId: b.id, zensyaId: z.id, by: "AUTH", minutesApart: Math.round(minutes(z.at, b.at)) });
  }

  // 2) Monto + hora dentro de la tolerancia: todos los pares posibles, del más cercano al más lejano.
  const candidates: Array<{ b: BankItem; z: ZensyaItem; d: number }> = [];
  for (const b of bank) {
    if (usedB.has(b.id)) continue;
    for (const z of zensya) {
      if (usedZ.has(z.id) || !sameMachine(z.machine, b.machine) || z.amount !== b.amount) continue;
      // Si ambos traen autorización y no coincide, no es el mismo cobro.
      if (normAuth(z.authCode) && normAuth(b.authCode) && normAuth(z.authCode) !== normAuth(b.authCode)) continue;
      const d = minutes(z.at, b.at);
      if (d <= (b.toleranceMinutes ?? toleranceMinutes)) candidates.push({ b, z, d });
    }
  }
  candidates.sort((x, y) => x.d - y.d);
  for (const c of candidates) {
    if (usedB.has(c.b.id) || usedZ.has(c.z.id)) continue;
    usedB.add(c.b.id);
    usedZ.add(c.z.id);
    matches.push({ bankId: c.b.id, zensyaId: c.z.id, by: "AMOUNT_TIME", minutesApart: Math.round(c.d) });
  }

  return {
    matches,
    bankOnly: bank.filter((b) => !usedB.has(b.id)).map((b) => b.id),
    zensyaOnly: zensya.filter((z) => !usedZ.has(z.id)).map((z) => z.id),
  };
}

export type ReportLine = { day: string; machine: string; bankTotal: number; zensyaTotal: number; matched: number; bankOnly: number; zensyaOnly: number; difference: number };

/** Resumen por día y máquina (el día es el de Chile, «YYYY-MM-DD»). */
export function dailyReport(
  items: Array<{ day: string; machine: string; source: "BANK" | "ZENSYA"; amount: number; state: "MATCHED" | "BANK_ONLY" | "ZENSYA_ONLY" | "REVIEWED" }>
): ReportLine[] {
  const map = new Map<string, ReportLine>();
  for (const it of items) {
    const key = `${it.day}|${it.machine}`;
    const line = map.get(key) ?? { day: it.day, machine: it.machine, bankTotal: 0, zensyaTotal: 0, matched: 0, bankOnly: 0, zensyaOnly: 0, difference: 0 };
    if (it.source === "BANK") line.bankTotal += it.amount;
    else line.zensyaTotal += it.amount;
    if (it.state === "MATCHED" && it.source === "BANK") line.matched++;
    if (it.state === "BANK_ONLY") line.bankOnly++;
    if (it.state === "ZENSYA_ONLY") line.zensyaOnly++;
    line.difference = line.bankTotal - line.zensyaTotal;
    map.set(key, line);
  }
  return Array.from(map.values()).sort((a, b) => (a.day === b.day ? a.machine.localeCompare(b.machine, "es") : a.day < b.day ? 1 : -1));
}

/** Tolerancia en minutos (1 a 240; por defecto 15). */
export const toleranceMinutes = (v: number | null | undefined) => (!v || !Number.isFinite(v) ? 15 : Math.min(240, Math.max(1, Math.round(v))));
