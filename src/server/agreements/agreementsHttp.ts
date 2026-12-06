import { NextResponse } from "next/server";
import { z } from "zod";
import { apiError } from "@/server/http/apiError";
import { AgreementError } from "./AgreementsService";

/** GC05 · Respuesta de error de convenios con su estado (404, 409…). */
export function agreementFail(error: unknown, fallback: string) {
  if (error instanceof AgreementError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  return apiError(error, fallback);
}

export function badRequest(error: z.ZodError, fallback: string) {
  return NextResponse.json({ ok: false, error: error.issues[0]?.message ?? fallback }, { status: 400 });
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "La fecha no es válida.");

export const agreementSchema = z.object({
  name: z.string().trim().min(1, "Escribe el nombre del convenio.").max(80),
  kind: z.enum(["ISAPRE", "EMPRESA", "SEGURO", "OTRO"]),
  taxId: z.string().max(20).nullish(),
  contactName: z.string().max(80).nullish(),
  contactEmail: z.string().max(120).nullish(),
  contactPhone: z.string().max(30).nullish(),
  paymentTermDays: z.number().int().min(0).max(365).nullish(),
  notes: z.string().max(500).nullish(),
  active: z.boolean().optional(),
});

export const tariffSchema = z.object({
  treatmentId: z.string().max(60).nullish(),
  price: z.number().int().min(0).max(100_000_000).nullish(),
  coverageKind: z.enum(["PERCENT", "AMOUNT"]),
  coverageValue: z.number().int().min(0).max(100_000_000),
  copay: z.number().int().min(0).max(100_000_000).nullish(),
  validFrom: day,
  validTo: day.nullish(),
});

export const patientAgreementSchema = z.object({
  agreementId: z.string().min(1).max(60),
  memberNumber: z.string().max(40).nullish(),
  holderName: z.string().max(120).nullish(),
  validTo: day.nullish(),
});

export const receivableActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("invoice"), invoiceRef: z.string().trim().min(1, "Escribe el número de la factura.").max(40), invoicedAt: day.nullish() }),
  z.object({ action: z.literal("pay"), paidAmount: z.number().int().min(0).nullish(), paymentRef: z.string().max(60).nullish(), paidAt: day.nullish() }),
  z.object({ action: z.literal("reopen") }),
]);
