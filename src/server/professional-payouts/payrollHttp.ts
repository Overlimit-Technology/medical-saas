import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { PayrollError } from "./PayrollService";

/** GC03 · Respuesta de error de remuneraciones con su estado. */
export function payrollFail(error: unknown, fallback: string) {
  if (error instanceof PayrollError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  return apiError(error, fallback);
}

export function badRequest(error: z.ZodError, fallback: string) {
  return NextResponse.json({ ok: false, error: error.issues[0]?.message ?? fallback }, { status: 400 });
}

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mes inválido. Usa el formato AAAA-MM.");

export const adjustmentSchema = z.object({
  doctorId: z.string().min(1).max(60),
  month: monthSchema,
  kind: z.enum(["BONUS", "DEDUCTION", "ADVANCE"]),
  mode: z.enum(["AMOUNT", "PERCENT"]),
  /** Pesos, o porcentaje en centésimas (1250 = 12,5 %). */
  value: z.number().int().positive("El monto debe ser mayor que cero.").max(1_000_000_000),
  reason: z.string().trim().min(1, "Escribe el motivo del ajuste.").max(200),
});

export const approvalSchema = z.object({
  month: monthSchema,
  doctorId: z.string().min(1).max(60),
  action: z.enum(["approve", "reopen"]),
});

export const ruleSchema = z.object({
  doctorId: z.string().min(1).max(60),
  treatmentId: z.string().max(60).nullish(),
  agreementId: z.string().max(60).nullish(),
  kind: z.enum(["PERCENT", "AMOUNT"]),
  value: z.number().int().positive("La comisión debe ser mayor que cero.").max(100_000_000),
});
