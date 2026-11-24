import { NextResponse } from "next/server";
import { z } from "zod";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { MAX_PAYMENT_AMOUNT } from "@/server/super-admin/gestion/billingCalc";
import { recordPayment } from "@/server/super-admin/gestion/billingService";
import { gestionErrorResponse, readJson } from "@/server/super-admin/gestion/errors";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    clinicId: z.string().trim().min(1, "Elige un cliente.").max(64),
    period: z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Periodo invalido (usa AAAA-MM)."),
    amount: z.number().int("El monto debe ser un numero entero.").positive("El monto debe ser mayor a 0.").max(MAX_PAYMENT_AMOUNT, "El monto supera el maximo."),
    paidAt: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha de pago invalida."),
    method: z.enum(["TRANSFER", "CARD", "CASH", "OTHER"]),
    reference: z.string().trim().max(120, "La referencia admite hasta 120 caracteres.").nullable().optional(),
    note: z.string().trim().max(500, "La nota admite hasta 500 caracteres.").nullable().optional(),
    reactivate: z.boolean(),
    sendReceipt: z.boolean(),
  })
  .strict();

// Registrar pago manual ("¿Pagó fuera del sistema?"). No hay pasarela: el pago lo informa el super admin.
export async function POST(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Datos invalidos.", 400);
  try {
    const result = await recordPayment(parsed.data, g.actor);
    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return gestionErrorResponse(error, "No se pudo registrar el pago.", "billing/payments POST");
  }
}
