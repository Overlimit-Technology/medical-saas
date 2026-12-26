import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Auditoría de las acciones del super-admin (y del «sistema») sobre una clínica. Reescrito desde feat-superadmin
 * (src/server/super-admin/gestion/audit.ts) para 3.5: escribe SuperAdminAuditLog y, por compatibilidad, AuditLog con
 * event = "SUPERADMIN_" + acción. Nunca registrar claves, tokens, datos de tarjeta ni datos de pacientes.
 */
export type SuperAdminAuditAction =
  | "CLINIC_SUSPEND"
  | "CLINIC_REACTIVATE"
  | "CLINIC_READ_ONLY"
  | "CLINIC_UNLOCK"
  | "CLINIC_CHANGE_PLAN"
  | "CLINIC_BILLING_UPDATE"
  | "CHARGES_GENERATE"
  | "CHARGE_CREATE"
  | "CHARGE_OVERDUE"
  | "CHARGE_VOID"
  | "CHARGE_REMIND"
  | "CHARGE_CARD_ATTEMPT"
  | "PAYMENT_RECORD"
  | "BILLING_SETTINGS_UPDATE";

export type AuditActor = { userId: string | null; email: string };
export const SYSTEM_ACTOR: AuditActor = { userId: null, email: "sistema" };

export type SuperAdminAuditInput = {
  actor: AuditActor;
  clinicId: string | null;
  action: SuperAdminAuditAction;
  summary: string;
  before?: unknown;
  after?: unknown;
  note?: string | null;
};

type AuditDb = Pick<Prisma.TransactionClient | typeof prisma, "superAdminAuditLog" | "auditLog">;

function toJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (value === undefined || value === null) return Prisma.JsonNull;
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/** Escribe la auditoría. Dentro de una transacción, pasa `tx` para que quede en la misma. */
export async function recordSuperAdminAction(db: AuditDb, input: SuperAdminAuditInput): Promise<void> {
  const note = input.note?.trim() ? input.note.trim().slice(0, 1000) : null;
  await db.superAdminAuditLog.create({
    data: {
      actorUserId: input.actor.userId,
      actorEmail: input.actor.email,
      clinicId: input.clinicId,
      action: input.action,
      summary: input.summary.slice(0, 500),
      before: toJson(input.before),
      after: toJson(input.after),
      note,
    },
  });
  await db.auditLog.create({
    data: {
      event: `SUPERADMIN_${input.action}`,
      author: input.actor.email,
      clinicId: input.clinicId,
      actorId: input.actor.userId,
      detail: JSON.stringify({ summary: input.summary, before: input.before ?? null, after: input.after ?? null, note }),
    },
  });
}

export function recordSuperAdminActionNow(input: SuperAdminAuditInput) {
  return recordSuperAdminAction(prisma, input).catch(() => undefined);
}
