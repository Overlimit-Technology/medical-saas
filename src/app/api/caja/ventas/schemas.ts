import { z } from "zod";

export const authorization = z.object({ email: z.string().email(), password: z.string().min(1).max(200) }).optional().nullable();
export const method = z.enum(["CASH", "DEBIT", "CREDIT", "TRANSFER", "BONO", "OTHER", "EXTERNAL_CARD"]);
const discount = z.object({ kind: z.enum(["PERCENT", "AMOUNT"]), value: z.coerce.number().int().positive(), reason: z.string().trim().min(1).max(200), presetId: z.string().optional().nullable() });
export const payment = z.object({ method, amount: z.coerce.number().int().positive(), received: z.coerce.number().int().min(0).optional().nullable(), reference: z.string().max(80).optional().nullable(), attachmentUrl: z.string().url().max(500).optional().nullable(), externalMachine: z.string().trim().max(60).optional().nullable(), authCode: z.string().max(20).optional().nullable(), last4: z.string().max(19).optional().nullable() });

export const saleSchema = z.object({
  patientId: z.string().min(1).optional().nullable(),
  appointmentId: z.string().min(1).optional().nullable(),
  doctorId: z.string().min(1).optional().nullable(),
  items: z
    .array(z.object({ treatmentId: z.string().min(1).optional().nullable(), description: z.string().max(200).optional().nullable(), quantity: z.coerce.number().int().min(1).max(999).optional(), unitPrice: z.coerce.number().int().min(0).optional().nullable(), doctorId: z.string().optional().nullable(), discount: discount.optional().nullable() }))
    .min(1)
    .max(40),
  discount: discount.optional().nullable(),
  insurance: z.object({ provider: z.string().max(60), bonoNumber: z.string().max(40).optional().nullable(), bonoAmount: z.coerce.number().int().min(0).optional().nullable(), copago: z.coerce.number().int().min(0).optional().nullable() }).optional().nullable(),
  agreementId: z.string().min(1).max(60).optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  payments: z.array(payment).max(6).optional(),
  authorization,
});

export const saleActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pay"), payments: z.array(payment).min(1).max(6) }),
  z.object({ action: z.literal("void"), reason: z.string().trim().min(1).max(300), authorization }),
  z.object({ action: z.literal("refund"), amount: z.coerce.number().int().positive(), method, reason: z.string().trim().min(1).max(300), authorization }),
]);
