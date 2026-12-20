import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { canUseCaja } from "@/lib/navigation";
import { addDaysToDateString, chileDateString, chileLocalToDate, chileStartOfDay } from "@/lib/chileTime";
import { formatCLP } from "@/lib/format/clp";
import { buildXlsx } from "@/lib/export/xlsx";
import { customMapping, detectPreset, findHeaderRow, normalizeStatement, PRESETS, readStatementFile, rowFingerprint, type ColumnMapping, type DateOrder, type PresetKey } from "@/lib/reconciliation/statement";
import { dailyReport, matchStatement, toleranceMinutes } from "@/lib/reconciliation/match";
import { AuditService } from "@/server/audit/AuditService";
import { addPayments, CashError, createSale, isAdmin, type CashSession } from "./CashService";

/**
 * 3.4 · Caja › Conciliación: máquinas de bancos sin convenio. Se carga la cartola (CSV o Excel), se cruza con los
 * pagos «Tarjeta en máquina externa» y cada diferencia se resuelve creando el pago faltante o marcándola revisada.
 */

// Vercel acepta hasta 4,5 MB por solicitud: 3 MB de archivo ≈ 4 MB en base64.
const MAX_FILE_BYTES = 3 * 1024 * 1024;
const requireCajaAccess = (s: CashSession) => {
  if (!canUseCaja(s)) throw new CashError("Acceso denegado.", "AUTH_REQUIRED");
};
const requireAdmin = (s: CashSession) => {
  if (!isAdmin(s)) throw new CashError("Solo Administración puede cambiar esto.", "AUTH_REQUIRED");
};
const audit = (s: CashSession, action: string, summary: string, detail?: unknown) =>
  AuditService.record({ clinicId: s.clinicId, actorId: s.userId, module: "caja", action, summary, entityType: "reconciliation", detail: detail ? JSON.stringify(detail) : undefined }).catch(() => undefined);

const decode = (base64: string) => {
  const bytes = new Uint8Array(Buffer.from(base64, "base64"));
  if (!bytes.length) throw new CashError("El archivo está vacío.");
  if (bytes.length > MAX_FILE_BYTES) throw new CashError("El archivo pesa más de 3 MB. Sube solo el período que quieres revisar.");
  return bytes;
};

// ---------------------------------------------------------------------------
// Máquinas, tolerancia y mapeos
// ---------------------------------------------------------------------------

export async function addMachine(s: CashSession, rawName: string) {
  requireAdmin(s);
  const name = rawName.trim().slice(0, 60);
  if (name.length < 2) throw new CashError("Escribe el nombre de la máquina (por ejemplo «BCI»).");
  const row = await prisma.externalCardMachine.upsert({ where: { clinicId_name: { clinicId: s.clinicId, name } }, create: { clinicId: s.clinicId, name }, update: { active: true } });
  await audit(s, "machine_add", `Agregó la máquina externa «${name}»`);
  return row;
}

export async function setMachineActive(s: CashSession, id: string, active: boolean) {
  requireAdmin(s);
  const row = await prisma.externalCardMachine.findFirst({ where: { id, clinicId: s.clinicId } });
  if (!row) throw new CashError("Máquina no encontrada.", "NOT_FOUND");
  await prisma.externalCardMachine.update({ where: { id }, data: { active } });
  await audit(s, active ? "machine_on" : "machine_off", `${active ? "Activó" : "Desactivó"} la máquina externa «${row.name}»`);
}

export async function setTolerance(s: CashSession, minutes: number) {
  requireAdmin(s);
  const value = toleranceMinutes(minutes);
  await prisma.clinic.update({ where: { id: s.clinicId }, data: { reconcileToleranceMinutes: value } });
  await audit(s, "tolerance", `Tolerancia de la conciliación: ${value} min`);
  return value;
}

export async function deleteMapping(s: CashSession, id: string) {
  requireCajaAccess(s);
  await prisma.statementMapping.deleteMany({ where: { id, clinicId: s.clinicId } });
}

// ---------------------------------------------------------------------------
// Carga de la cartola
// ---------------------------------------------------------------------------

/** Vista previa: encabezados, primeras filas y formato reconocido, para el asistente. */
export async function previewStatement(s: CashSession, base64: string) {
  requireCajaAccess(s);
  let table: string[][];
  try {
    table = readStatementFile(decode(base64));
  } catch (error) {
    if (error instanceof CashError) throw error;
    throw new CashError("No pudimos leer el archivo. Sube un CSV o un Excel (.xlsx).");
  }
  const hi = findHeaderRow(table);
  const headers = (table[hi] ?? []).filter(Boolean);
  return { headers, sample: table.slice(hi + 1, hi + 6), rowCount: Math.max(0, table.length - hi - 1), preset: detectPreset(headers) };
}

export type ImportInput = {
  fileName: string;
  base64: string;
  machineName: string;
  preset?: PresetKey | null;
  mappingId?: string | null;
  custom?: { date: string; time?: string | null; amount: string; authCode?: string | null; last4?: string | null; dateOrder?: DateOrder } | null;
  saveAs?: string | null;
};

export async function importStatement(s: CashSession, input: ImportInput) {
  requireCajaAccess(s);
  const machine = await prisma.externalCardMachine.findFirst({ where: { clinicId: s.clinicId, name: input.machineName } });
  if (!machine) throw new CashError("Elige una máquina de la lista.");
  let mapping: ColumnMapping;
  let format: string;
  if (input.preset && PRESETS[input.preset]) {
    mapping = PRESETS[input.preset].mapping;
    format = input.preset;
  } else if (input.mappingId) {
    const saved = await prisma.statementMapping.findFirst({ where: { id: input.mappingId, clinicId: s.clinicId } });
    if (!saved) throw new CashError("Ese mapeo ya no existe.");
    mapping = saved.mapping as unknown as ColumnMapping;
    format = `mapeo:${saved.name}`;
  } else if (input.custom?.date && input.custom.amount) {
    mapping = customMapping(input.custom);
    format = "propio";
  } else throw new CashError("Elige el formato del archivo o indica qué columna es la fecha y cuál el monto.");

  const table = readStatementFile(decode(input.base64));
  const norm = normalizeStatement(table, mapping);
  if (norm.missing.length) throw new CashError(`No encontramos la columna de ${norm.missing.join(" y ")}. Revisa el formato o usa el asistente.`);
  if (!norm.rows.length) throw new CashError("El archivo no tiene ventas que podamos leer.");

  const saveAs = input.saveAs?.trim().slice(0, 60);
  if (saveAs && format === "propio") {
    await prisma.statementMapping.upsert({
      where: { clinicId_name: { clinicId: s.clinicId, name: saveAs } },
      create: { clinicId: s.clinicId, name: saveAs, mapping: mapping as unknown as Prisma.InputJsonValue },
      update: { mapping: mapping as unknown as Prisma.InputJsonValue },
    });
    format = `mapeo:${saveAs}`;
  }

  const days = norm.rows.map((r) => r.date).sort();
  const imp = await prisma.statementImport.create({
    data: { clinicId: s.clinicId, machineName: machine.name, format, fileName: input.fileName.slice(0, 200), rowCount: norm.rows.length, skipped: norm.skipped, dateFrom: days[0], dateTo: days[days.length - 1], createdById: s.userId },
  });
  const created = await prisma.statementLine.createMany({
    skipDuplicates: true,
    data: norm.rows.map((r) => ({
      clinicId: s.clinicId,
      importId: imp.id,
      machineName: machine.name,
      day: r.date,
      occurredAt: chileLocalToDate(r.date, r.time ?? "12:00"),
      hasTime: Boolean(r.time),
      amount: r.amount,
      authCode: r.authCode,
      last4: r.last4,
      fingerprint: rowFingerprint(machine.name, r),
      raw: r.raw as Prisma.InputJsonValue,
    })),
  });
  const duplicates = norm.rows.length - created.count;
  if (duplicates) await prisma.statementImport.update({ where: { id: imp.id }, data: { duplicates } });
  await audit(s, "statement_import", `Cargó la cartola de «${machine.name}» (${created.count} ventas)`, { fileName: input.fileName, format, duplicates, skipped: norm.skipped });
  return { importId: imp.id, imported: created.count, duplicates, skipped: norm.skipped, from: days[0], to: days[days.length - 1] };
}

// ---------------------------------------------------------------------------
// Cruce y reporte
// ---------------------------------------------------------------------------

export type ReconItem = {
  key: string;
  source: "BANK" | "ZENSYA";
  state: "MATCHED" | "BANK_ONLY" | "ZENSYA_ONLY" | "REVIEWED";
  id: string;
  machine: string;
  day: string;
  at: string;
  hasTime: boolean;
  amount: number;
  authCode: string | null;
  last4: string | null;
  label: string;
  matchedWith: string | null;
  note: string | null;
};

export async function reconcile(s: CashSession, input: { from: string; to: string; machine?: string | null }) {
  requireCajaAccess(s);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.from) || !/^\d{4}-\d{2}-\d{2}$/.test(input.to) || input.from > input.to) throw new CashError("Rango de fechas no válido.");
  const clinic = await prisma.clinic.findUnique({ where: { id: s.clinicId }, select: { reconcileToleranceMinutes: true } });
  const tolerance = toleranceMinutes(clinic?.reconcileToleranceMinutes);
  const machineFilter = input.machine ? { equals: input.machine, mode: "insensitive" as const } : undefined;
  const start = new Date(chileStartOfDay(input.from).getTime() - 24 * 3_600_000);
  const end = new Date(chileStartOfDay(addDaysToDateString(input.to, 1)).getTime() + 24 * 3_600_000);

  const [lines, payments] = await Promise.all([
    prisma.statementLine.findMany({ where: { clinicId: s.clinicId, day: { gte: input.from, lte: input.to }, ...(machineFilter ? { machineName: machineFilter } : {}) }, orderBy: { occurredAt: "asc" } }),
    prisma.salePayment.findMany({
      where: { clinicId: s.clinicId, method: "EXTERNAL_CARD", status: "APPROVED", createdAt: { gte: start, lt: end }, ...(machineFilter ? { externalMachine: machineFilter } : {}) },
      orderBy: { createdAt: "asc" },
      select: { id: true, amount: true, createdAt: true, externalMachine: true, authCode: true, last4: true, sale: { select: { number: true } } },
    }),
  ]);
  const reviews = await prisma.reconciliationReview.findMany({ where: { clinicId: s.clinicId, salePaymentId: { in: payments.map((p) => p.id) } } });
  const reviewed = new Map(reviews.map((r) => [r.salePaymentId, r]));
  const locked = new Set(lines.filter((l) => l.status === "CREATED" || l.status === "REVIEWED").map((l) => l.salePaymentId).filter(Boolean));

  const bankPool = lines.filter((l) => l.status === "BANK_ONLY" || l.status === "MATCHED");
  const zPool = payments.filter((p) => !reviewed.has(p.id) && !locked.has(p.id));
  const result = matchStatement(
    bankPool.map((l) => ({ id: l.id, machine: l.machineName, at: l.occurredAt, amount: l.amount, authCode: l.authCode, toleranceMinutes: l.hasTime ? undefined : 12 * 60 })),
    zPool.map((p) => ({ id: p.id, machine: p.externalMachine ?? "", at: p.createdAt, amount: p.amount, authCode: p.authCode })),
    tolerance
  );
  const pairOfBank = new Map(result.matches.map((m) => [m.bankId, m.zensyaId]));
  const pairOfZ = new Map(result.matches.map((m) => [m.zensyaId, m.bankId]));

  // Se guarda el resultado en las líneas de la cartola (para el reporte y para no repetir el trabajo).
  const updates = bankPool
    .map((l) => {
      const z = pairOfBank.get(l.id) ?? null;
      const status = z ? "MATCHED" : "BANK_ONLY";
      return l.status === status && l.salePaymentId === z ? null : prisma.statementLine.update({ where: { id: l.id }, data: { status, salePaymentId: z } });
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
  if (updates.length) await prisma.$transaction(updates);

  const items: ReconItem[] = [];
  for (const l of lines) {
    const z = pairOfBank.get(l.id) ?? (l.status === "CREATED" ? l.salePaymentId : null);
    const state: ReconItem["state"] = l.status === "REVIEWED" ? "REVIEWED" : z ? "MATCHED" : "BANK_ONLY";
    items.push({
      key: `b-${l.id}`,
      source: "BANK",
      state,
      id: l.id,
      machine: l.machineName,
      day: l.day,
      at: l.occurredAt.toISOString(),
      hasTime: l.hasTime,
      amount: l.amount,
      authCode: l.authCode,
      last4: l.last4,
      label: l.status === "CREATED" ? "Pago creado desde la conciliación" : state === "BANK_ONLY" ? `La máquina cobró ${formatCLP(l.amount)} y no se anotó` : "Venta en la cartola",
      matchedWith: z,
      note: l.note,
    });
  }
  for (const p of payments) {
    const day = chileDateString(p.createdAt);
    if (day < input.from || day > input.to) continue;
    const bank = pairOfZ.get(p.id) ?? lines.find((l) => l.salePaymentId === p.id && l.status === "CREATED")?.id ?? null;
    const review = reviewed.get(p.id);
    items.push({
      key: `z-${p.id}`,
      source: "ZENSYA",
      state: bank ? "MATCHED" : review ? "REVIEWED" : "ZENSYA_ONLY",
      id: p.id,
      machine: p.externalMachine ?? "Sin máquina",
      day,
      at: p.createdAt.toISOString(),
      hasTime: true,
      amount: p.amount,
      authCode: p.authCode,
      last4: p.last4,
      label: `Cobro N.º ${p.sale.number}`,
      matchedWith: bank,
      note: review?.note ?? null,
    });
  }
  const report = dailyReport(items.map((i) => ({ day: i.day, machine: i.machine, source: i.source, amount: i.amount, state: i.state })));
  return { tolerance, items, report, summary: { matched: result.matches.length, bankOnly: items.filter((i) => i.state === "BANK_ONLY").length, zensyaOnly: items.filter((i) => i.state === "ZENSYA_ONLY").length } };
}

/** Datos de la pantalla: máquinas, mapeos guardados, últimas cargas y el cruce del rango. */
export async function reconciliationScreen(s: CashSession, input: { from: string; to: string; machine?: string | null }) {
  requireCajaAccess(s);
  const [machines, mappings, imports, data] = await Promise.all([
    prisma.externalCardMachine.findMany({ where: { clinicId: s.clinicId }, orderBy: { name: "asc" }, select: { id: true, name: true, active: true } }),
    prisma.statementMapping.findMany({ where: { clinicId: s.clinicId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.statementImport.findMany({ where: { clinicId: s.clinicId }, orderBy: { createdAt: "desc" }, take: 8, select: { id: true, machineName: true, fileName: true, rowCount: true, duplicates: true, dateFrom: true, dateTo: true, createdAt: true } }),
    reconcile(s, input),
  ]);
  return { machines, mappings, imports: imports.map((i) => ({ ...i, createdAt: i.createdAt.toISOString() })), isAdmin: isAdmin(s), ...data };
}

// ---------------------------------------------------------------------------
// Resolver diferencias
// ---------------------------------------------------------------------------

/** «Solo en el banco» → crea el pago que faltó anotar (en la caja abierta de quien lo resuelve). */
export async function createMissingPayment(s: CashSession, lineId: string) {
  requireCajaAccess(s);
  const line = await prisma.statementLine.findFirst({ where: { id: lineId, clinicId: s.clinicId } });
  if (!line) throw new CashError("Venta no encontrada.", "NOT_FOUND");
  if (line.status !== "BANK_ONLY") throw new CashError("Esa venta ya está resuelta.", "CONFLICT");
  const when = `${line.day.split("-").reverse().join("-")}${line.hasTime ? ` ${new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(line.occurredAt)}` : ""}`;
  const sale = await createSale(s, {
    items: [{ description: `Cobro con tarjeta sin anotar · ${line.machineName} ${when}`.slice(0, 200), quantity: 1, unitPrice: line.amount }],
    notes: `Creado desde Caja › Conciliación (cartola de ${line.machineName}).`,
  });
  await addPayments(s, { saleId: sale.id, payments: [{ method: "EXTERNAL_CARD", amount: line.amount, externalMachine: line.machineName, authCode: line.authCode, last4: line.last4 }] });
  const pay = await prisma.salePayment.findFirst({ where: { saleId: sale.id, method: "EXTERNAL_CARD" }, orderBy: { createdAt: "desc" }, select: { id: true } });
  await prisma.statementLine.update({ where: { id: line.id }, data: { status: "CREATED", salePaymentId: pay?.id ?? null, reviewedById: s.userId, reviewedAt: new Date() } });
  await audit(s, "statement_create_payment", `Creó el pago faltante de ${formatCLP(line.amount)} (${line.machineName})`, { lineId, saleId: sale.id });
  return { saleId: sale.id, number: sale.number };
}

/** Marca una diferencia como revisada (con nota opcional). */
export async function markReviewed(s: CashSession, input: { source: "BANK" | "ZENSYA"; id: string; note?: string | null; undo?: boolean }) {
  requireCajaAccess(s);
  const note = input.note?.trim().slice(0, 300) || null;
  if (input.source === "BANK") {
    const line = await prisma.statementLine.findFirst({ where: { id: input.id, clinicId: s.clinicId } });
    if (!line) throw new CashError("Venta no encontrada.", "NOT_FOUND");
    if (input.undo) {
      if (line.status !== "REVIEWED") return;
      await prisma.statementLine.update({ where: { id: line.id }, data: { status: "BANK_ONLY", reviewedById: null, reviewedAt: null, note: null } });
    } else {
      if (line.status !== "BANK_ONLY") throw new CashError("Esa venta ya está resuelta.", "CONFLICT");
      await prisma.statementLine.update({ where: { id: line.id }, data: { status: "REVIEWED", reviewedById: s.userId, reviewedAt: new Date(), note } });
    }
  } else {
    const pay = await prisma.salePayment.findFirst({ where: { id: input.id, clinicId: s.clinicId }, select: { id: true } });
    if (!pay) throw new CashError("Pago no encontrado.", "NOT_FOUND");
    if (input.undo) await prisma.reconciliationReview.deleteMany({ where: { salePaymentId: pay.id, clinicId: s.clinicId } });
    else await prisma.reconciliationReview.upsert({ where: { salePaymentId: pay.id }, create: { clinicId: s.clinicId, salePaymentId: pay.id, reviewedById: s.userId, note }, update: { note, reviewedById: s.userId } });
  }
  await audit(s, input.undo ? "statement_unreview" : "statement_review", `${input.undo ? "Reabrió" : "Marcó como revisada"} una diferencia de la conciliación`, { source: input.source, id: input.id, note });
}

/** Excel con el resumen por día y máquina y el detalle. */
export async function exportReconciliation(s: CashSession, input: { from: string; to: string; machine?: string | null }) {
  const data = await reconcile(s, input);
  const STATE: Record<ReconItem["state"], string> = { MATCHED: "Calza", BANK_ONLY: "Solo en el banco", ZENSYA_ONLY: "Solo en Zensya", REVIEWED: "Revisado" };
  const hm = (i: ReconItem) => (i.hasTime ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(i.at)) : "");
  return buildXlsx([
    {
      name: "Resumen",
      widths: [12, 18, 16, 16, 14, 10, 16, 16],
      rows: [["Día", "Máquina", "Total banco", "Total Zensya", "Diferencia", "Calzan", "Solo en el banco", "Solo en Zensya"], ...data.report.map((l) => [l.day, l.machine, l.bankTotal, l.zensyaTotal, l.difference, l.matched, l.bankOnly, l.zensyaOnly])],
    },
    {
      name: "Detalle",
      widths: [12, 8, 18, 10, 14, 18, 10, 30, 30],
      rows: [["Día", "Hora", "Máquina", "Origen", "Monto", "Estado", "Autorización", "Detalle", "Nota"], ...data.items.map((i) => [i.day, hm(i), i.machine, i.source === "BANK" ? "Banco" : "Zensya", i.amount, STATE[i.state], i.authCode ?? "", i.label, i.note ?? ""])],
    },
  ]);
}
