import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { CashError } from "@/server/cash/CashService";
import { cashError } from "@/server/cash/http";
import { ExpenseError } from "./ExpensesService";

/** GC02 · Respuesta de error de gastos con su estado. */
export function expenseFail(error: unknown, fallback: string) {
  if (error instanceof ExpenseError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  if (error instanceof CashError) return cashError(error, fallback);
  return apiError(error, fallback);
}

export function badRequest(error: z.ZodError, fallback: string) {
  return NextResponse.json({ ok: false, error: error.issues[0]?.message ?? fallback }, { status: 400 });
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida.");
export const methodSchema = z.enum(["CASH", "DEBIT", "CREDIT", "TRANSFER", "OTHER"]);

export const expenseSchema = z.object({
  supplierId: z.string().max(60).nullish(),
  categoryId: z.string().max(60).nullish(),
  costCenterId: z.string().max(60).nullish(),
  description: z.string().trim().min(1, "Escribe en qué se gastó.").max(200),
  amount: z.number().int().positive("El monto debe ser mayor a $0.").max(1_000_000_000),
  date: day,
  dueDate: day.nullish(),
  documentRef: z.string().max(60).nullish(),
  notes: z.string().max(500).nullish(),
  paid: z.object({ date: day, method: methodSchema }).nullish(),
});

export const payActionSchema = z.object({ action: z.literal("pay"), date: day.nullish(), method: methodSchema, fromShift: z.boolean().optional() });

export const supplierSchema = z.object({
  name: z.string().trim().min(1, "Escribe el nombre del proveedor.").max(120),
  taxId: z.string().max(20).nullish(),
  contactName: z.string().max(80).nullish(),
  email: z.string().max(120).nullish(),
  phone: z.string().max(30).nullish(),
  notes: z.string().max(500).nullish(),
  active: z.boolean().optional(),
});

export const nameSchema = z.object({ name: z.string().trim().min(1, "Escribe el nombre.").max(80), active: z.boolean().optional() });
