// Reglas puras de las acciones comerciales sobre una sede (sin base de datos, verificables con pruebas).
import { z } from "zod";
import { billingDayFromDate } from "./gestion/billingCalc";

export type CommercialClinic = {
  isActive: boolean;
  billingStatus: "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED";
  monthlyPrice: number | null;
  trialEndsAt: Date | null;
  subscriptionStartedAt: Date | null;
};

const note = z.string().trim().max(500, "La nota admite hasta 500 caracteres.").optional();

// Todos los campos nuevos son opcionales: los clientes antiguos que envian solo { action } siguen funcionando.
export const clinicActionSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("suspend"),
      reason: z.enum(["FALTA_PAGO", "SOLICITUD_CLIENTE", "USO_INDEBIDO", "OTRO"]).optional(),
      note,
      notifyAdmin: z.boolean().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("reactivate"),
      until: z.enum(["NEXT_CHARGE", "GRACE_7", "NONE"]).optional(),
      note,
    })
    .strict(),
  z.object({ action: z.literal("mark_past_due"), note }).strict(),
  z.object({ action: z.literal("mark_paid"), note }).strict(),
  z.object({ action: z.literal("cancel"), note }).strict(),
  z.object({ action: z.literal("extend_trial"), days: z.number().int().min(1).max(90), note }).strict(),
  z.object({ action: z.literal("end_trial"), outcome: z.enum(["convert", "cancel"]), note }).strict(),
  z
    .object({
      action: z.literal("change_plan"),
      planId: z.string().trim().min(1).max(64),
      applyPlanPrice: z.boolean().optional(),
      note,
    })
    .strict(),
]);
export type ClinicAction = z.infer<typeof clinicActionSchema>;

export type ClinicActionAuditAction =
  | "CLINIC_SUSPEND"
  | "CLINIC_REACTIVATE"
  | "CLINIC_PAST_DUE"
  | "CLINIC_PAID"
  | "CLINIC_CANCEL"
  | "CLINIC_EXTEND_TRIAL"
  | "CLINIC_END_TRIAL_CONVERT"
  | "CLINIC_END_TRIAL_CANCEL"
  | "CLINIC_CHANGE_PLAN";

export type ClinicActionData = Partial<{
  isActive: boolean;
  billingStatus: CommercialClinic["billingStatus"];
  trialEndsAt: Date | null;
  subscriptionStartedAt: Date | null;
  canceledAt: Date | null;
  billingDay: number;
  suspendedAt: Date | null;
  suspensionReason: "FALTA_PAGO" | "SOLICITUD_CLIENTE" | "USO_INDEBIDO" | "OTRO" | null;
  suspensionNote: string | null;
  graceUntil: Date | null;
  planId: string | null;
  planName: string | null;
  monthlyPrice: number | null;
}>;

export type ClinicActionPlan =
  | {
      ok: true;
      data: ClinicActionData;
      /** Evento legado de AuditLog (SUPERADMIN_CLINIC_*). */
      event: string;
      /** Accion del registro de auditoria nuevo (SuperAdminAuditLog). */
      action: ClinicActionAuditAction;
    }
  | { ok: false; error: string };

/** Datos externos que algunas acciones necesitan (plan elegido, proximo vencimiento). */
export type ClinicActionContext = {
  plan?: { id: string; name: string; monthlyPrice: number; isActive: boolean } | null;
  nextChargeDueDate?: Date | null;
};

const DAY_MS = 86_400_000;
const fail = (error: string): ClinicActionPlan => ({ ok: false, error });
const ok = (data: ClinicActionData, action: ClinicActionAuditAction): ClinicActionPlan => ({
  ok: true,
  data,
  action,
  event: `SUPERADMIN_${action}`,
});

const clearSuspension = { suspendedAt: null, suspensionReason: null, suspensionNote: null } as const;

export function planClinicAction(
  clinic: CommercialClinic,
  action: ClinicAction,
  now: Date,
  ctx: ClinicActionContext = {}
): ClinicActionPlan {
  const hasPrice = (clinic.monthlyPrice ?? 0) > 0;

  switch (action.action) {
    case "suspend":
      if (!clinic.isActive) return fail("La sede ya esta suspendida.");
      return ok(
        {
          isActive: false,
          suspendedAt: now,
          suspensionReason: action.reason ?? "OTRO",
          suspensionNote: action.note?.trim() ? action.note.trim() : null,
          graceUntil: null,
        },
        "CLINIC_SUSPEND"
      );

    case "reactivate": {
      if (clinic.isActive && clinic.billingStatus !== "CANCELED") return fail("La sede ya tiene acceso.");
      const until = action.until ?? "NONE";
      const graceUntil =
        until === "GRACE_7"
          ? new Date(now.getTime() + 7 * DAY_MS)
          : until === "NEXT_CHARGE"
            ? ctx.nextChargeDueDate ?? null
            : null;
      if (clinic.billingStatus === "CANCELED") {
        // Una sede cancelada que vuelve: con precio pasa a activa (nueva suscripcion), sin precio vuelve a prueba.
        return hasPrice
          ? ok(
              {
                isActive: true,
                billingStatus: "ACTIVE",
                canceledAt: null,
                subscriptionStartedAt: now,
                trialEndsAt: null,
                billingDay: billingDayFromDate(now),
                ...clearSuspension,
                graceUntil,
              },
              "CLINIC_REACTIVATE"
            )
          : ok(
              {
                isActive: true,
                billingStatus: "TRIAL",
                canceledAt: null,
                subscriptionStartedAt: null,
                trialEndsAt: new Date(now.getTime() + 14 * DAY_MS),
                ...clearSuspension,
                graceUntil,
              },
              "CLINIC_REACTIVATE"
            );
      }
      return ok({ isActive: true, ...clearSuspension, graceUntil }, "CLINIC_REACTIVATE");
    }

    case "mark_past_due":
      if (clinic.billingStatus !== "ACTIVE") return fail("Solo una sede activa puede pasar a morosa.");
      return ok({ billingStatus: "PAST_DUE" }, "CLINIC_PAST_DUE");

    case "mark_paid":
      if (clinic.billingStatus !== "PAST_DUE") return fail("La sede no esta morosa.");
      return ok({ billingStatus: "ACTIVE" }, "CLINIC_PAID");

    case "cancel":
      if (clinic.billingStatus === "CANCELED") return fail("La sede ya esta cancelada.");
      return ok({ billingStatus: "CANCELED", canceledAt: now, isActive: false }, "CLINIC_CANCEL");

    case "extend_trial": {
      if (clinic.billingStatus !== "TRIAL") return fail("Solo se puede extender la prueba de una sede en prueba.");
      const base = clinic.trialEndsAt && clinic.trialEndsAt.getTime() > now.getTime() ? clinic.trialEndsAt : now;
      return ok({ trialEndsAt: new Date(base.getTime() + action.days * DAY_MS) }, "CLINIC_EXTEND_TRIAL");
    }

    case "end_trial":
      if (clinic.billingStatus !== "TRIAL") return fail("La sede no esta en prueba.");
      if (action.outcome === "cancel") {
        return ok(
          { billingStatus: "CANCELED", canceledAt: now, isActive: false, trialEndsAt: now },
          "CLINIC_END_TRIAL_CANCEL"
        );
      }
      if (!hasPrice) return fail("Define un precio mensual antes de convertir la prueba en suscripcion.");
      return ok(
        {
          billingStatus: "ACTIVE",
          subscriptionStartedAt: now,
          trialEndsAt: null,
          isActive: true,
          billingDay: billingDayFromDate(now),
        },
        "CLINIC_END_TRIAL_CONVERT"
      );

    case "change_plan": {
      const plan = ctx.plan;
      if (!plan || plan.id !== action.planId) return fail("Plan no encontrado.");
      if (!plan.isActive) return fail("El plan esta desactivado: no se puede asignar.");
      const applyPrice = action.applyPlanPrice ?? true;
      return ok(
        {
          planId: plan.id,
          planName: plan.name,
          ...(applyPrice ? { monthlyPrice: plan.monthlyPrice } : {}),
        },
        "CLINIC_CHANGE_PLAN"
      );
    }
  }
}
