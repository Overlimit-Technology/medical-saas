"use client";

import type { ChargeStatus } from "@/server/super-admin/gestion/dto";
import { Badge } from "../SuperAdminPrimitives";
import { CHARGE_STATUS_LABEL, CHARGE_STATUS_TONE } from "./labels";

/** Estado de un cobro de suscripcion. Con `partial`, un pendiente o vencido se muestra como "Pago parcial". */
export default function ChargeStatusBadge({
  status,
  partial,
  suffix,
}: {
  status: ChargeStatus;
  partial?: boolean;
  suffix?: string;
}) {
  const label = partial && (status === "PENDING" || status === "OVERDUE") ? "Pago parcial" : CHARGE_STATUS_LABEL[status];
  return (
    <Badge tone={CHARGE_STATUS_TONE[status]}>
      {label}
      {suffix ? ` ${suffix}` : ""}
    </Badge>
  );
}
