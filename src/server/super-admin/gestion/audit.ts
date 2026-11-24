import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Registro de auditoria de las acciones del super admin (y del "sistema") sobre un cliente.
// Escribe SuperAdminAuditLog (con clinicId indexado para la pestana Actividad) y, por compatibilidad,
// AuditLog con event = "SUPERADMIN_" + action, para que el historial existente siga funcionando.
// Nunca registrar claves, tokens ni datos de pacientes.

export type SuperAdminAuditAction =
  | "CLINIC_CREATE"
  | "CLINIC_UPDATE"
  | "CLINIC_SUSPEND"
  | "CLINIC_REACTIVATE"
  | "CLINIC_CANCEL"
  | "CLINIC_PAST_DUE"
  | "CLINIC_PAID"
  | "CLINIC_EXTEND_TRIAL"
  | "CLINIC_END_TRIAL_CONVERT"
  | "CLINIC_END_TRIAL_CANCEL"
  | "CLINIC_CHANGE_PLAN"
  | "CLINIC_AI_SETTINGS"
  | "USER_RESET_PASSWORD"
  | "CHARGES_GENERATE"
  | "CHARGE_OVERDUE"
  | "CHARGE_VOID"
  | "CHARGE_REMIND"
  | "PAYMENT_RECORD"
  | "PLAN_CREATE"
  | "PLAN_UPDATE"
  | "AI_SETTINGS_UPDATE";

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

type AuditDb = Pick<Prisma.TransactionClient, "superAdminAuditLog" | "auditLog">;

function toJson(value: unknown): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (value === undefined || value === null) return Prisma.JsonNull;
  // Ida y vuelta por JSON: convierte fechas a texto y descarta funciones.
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/** Escribe la auditoria. Dentro de una transaccion, pasa `tx` para que quede en la misma. */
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
      detail: JSON.stringify({
        clinicId: input.clinicId,
        summary: input.summary,
        before: input.before ?? null,
        after: input.after ?? null,
        note,
      }),
    },
  });
}

/** Igual que recordSuperAdminAction pero con el cliente global (fuera de una transaccion). */
export function recordSuperAdminActionNow(input: SuperAdminAuditInput) {
  return recordSuperAdminAction(prisma, input);
}
