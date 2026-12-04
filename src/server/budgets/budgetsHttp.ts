import { NextResponse } from "next/server";
import { z } from "zod";
import { canPerform } from "@/lib/permissions";
import { requireClinicSession } from "@/server/auth/requireSession";
import { apiError } from "@/server/http/apiError";
import { CashError } from "@/server/cash/CashService";
import { cashError } from "@/server/cash/http";
import { BudgetError } from "./BudgetService";

/** GC08 · Ver presupuestos pide ver Pacientes; crearlos, enviarlos o registrar la respuesta pide editar Pacientes. */
export async function budgetSession(need: "view" | "edit") {
  const session = await requireClinicSession();
  if (!canPerform(session, "PATIENTS", need)) throw new Error("Acceso denegado.");
  return session;
}

export function budgetFail(error: unknown, fallback: string) {
  if (error instanceof BudgetError) return NextResponse.json({ ok: false, error: error.message, code: error.code }, { status: error.status });
  if (error instanceof CashError) return cashError(error, fallback);
  return apiError(error, fallback);
}

const discountSchema = z.object({ kind: z.enum(["PERCENT", "AMOUNT"]), value: z.number().int().positive(), reason: z.string().trim().min(1).max(200) });

export const budgetInputSchema = z.object({
  treatmentPlanId: z.string().max(60).nullish(),
  title: z.string().trim().max(120).nullish(),
  lines: z
    .array(
      z.object({
        treatmentId: z.string().max(60).nullish(),
        stage: z.string().trim().max(60).nullish(),
        description: z.string().trim().min(1, "Cada ítem necesita una descripción.").max(200),
        quantity: z.number().int().min(1).max(999),
        unitPrice: z.number().int().min(0).max(100_000_000),
        discount: discountSchema.nullish(),
      }),
    )
    .min(1, "Agrega al menos un ítem al presupuesto.")
    .max(60),
  discount: discountSchema.nullish(),
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish(),
  paymentTerms: z.string().max(600).nullish(),
  notes: z.string().max(1000).nullish(),
  authorization: z.object({ email: z.string().max(200), password: z.string().max(200) }).nullish(),
});

export const respondSchema = z.object({
  action: z.enum(["accept", "reject"]),
  itemIds: z.array(z.string().max(60)).max(60).nullish(),
  name: z.string().trim().max(120).nullish(),
  reason: z.string().trim().max(500).nullish(),
});

export function pdfInline(buffer: Buffer, name: string) {
  const safe = name.replace(/[^A-Za-z0-9 _-]+/g, "").trim() || "presupuesto";
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${safe}.pdf"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
