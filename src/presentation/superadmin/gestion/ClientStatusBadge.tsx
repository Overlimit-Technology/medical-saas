"use client";

import type { ClientStatus } from "@/server/super-admin/gestion/dto";
import { Badge } from "../SuperAdminPrimitives";
import { CLIENT_STATUS_LABEL, CLIENT_STATUS_TONE } from "./labels";

/** Estado visible del cliente. `label` permite mostrar "Cancelado" (que cae en Suspendidos). */
export default function ClientStatusBadge({ status, label }: { status: ClientStatus; label?: string }) {
  return <Badge tone={CLIENT_STATUS_TONE[status]}>{label ?? CLIENT_STATUS_LABEL[status]}</Badge>;
}
