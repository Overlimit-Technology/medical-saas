// Estado visible de un cliente (sede) en el panel de gestion. Funcion pura, sin base de datos.
// Orden: Suspendido > En prueba > Pago vencido > Activo (docs/SUPERADMIN-GESTION.md, seccion 2).
import type { BillingStatus, ClientStatus } from "./dto";

export type ClientStatusInput = {
  isActive: boolean;
  billingStatus: BillingStatus;
  trialEndsAt: Date | null;
};

export type DerivedClientStatus = { status: ClientStatus; label: string; note: string | null };

const DAY_MS = 86_400_000;

export const CLIENT_STATUS_LABELS: Record<ClientStatus, string> = {
  ACTIVO: "Activo",
  EN_PRUEBA: "En prueba",
  PAGO_VENCIDO: "Pago vencido",
  SUSPENDIDO: "Suspendido",
};

/** Dias de prueba que quedan (redondeo hacia arriba); 0 o negativo = vencida. */
export function trialDaysLeft(trialEndsAt: Date | null, now: Date): number | null {
  if (!trialEndsAt) return null;
  return Math.ceil((trialEndsAt.getTime() - now.getTime()) / DAY_MS);
}

export function deriveClientStatus(clinic: ClientStatusInput, now: Date): DerivedClientStatus {
  if (!clinic.isActive) {
    return clinic.billingStatus === "CANCELED"
      ? { status: "SUSPENDIDO", label: "Cancelado", note: null }
      : { status: "SUSPENDIDO", label: CLIENT_STATUS_LABELS.SUSPENDIDO, note: null };
  }
  if (clinic.billingStatus === "TRIAL") {
    const left = trialDaysLeft(clinic.trialEndsAt, now);
    const note =
      left === null ? null : left <= 0 ? "Prueba vencida" : `Prueba: ${left} ${left === 1 ? "día" : "días"}`;
    return { status: "EN_PRUEBA", label: CLIENT_STATUS_LABELS.EN_PRUEBA, note };
  }
  if (clinic.billingStatus === "PAST_DUE") {
    return { status: "PAGO_VENCIDO", label: CLIENT_STATUS_LABELS.PAGO_VENCIDO, note: null };
  }
  // ACTIVE (y el caso raro CANCELED con acceso, que se muestra como activo hasta que se suspenda).
  return { status: "ACTIVO", label: CLIENT_STATUS_LABELS.ACTIVO, note: null };
}

export type ClientStatusFilter = "todos" | "activo" | "prueba" | "vencido" | "suspendido";

/** Filtro equivalente en SQL (Prisma where) para paginar en la base. */
export function statusFilterWhere(filter: ClientStatusFilter) {
  switch (filter) {
    case "suspendido":
      return { isActive: false };
    case "prueba":
      return { isActive: true, billingStatus: "TRIAL" as const };
    case "vencido":
      return { isActive: true, billingStatus: "PAST_DUE" as const };
    case "activo":
      return { isActive: true, billingStatus: { in: ["ACTIVE" as const, "CANCELED" as const] } };
    default:
      return {};
  }
}
