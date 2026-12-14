/** F-062 · Eventos de webhook (sin dependencias de servidor: lo usa también la pantalla). */
export const WEBHOOK_EVENTS = [
  { key: "appointment.created", label: "Cita creada" },
  { key: "appointment.updated", label: "Cita modificada (hora, estado, pago)" },
  { key: "appointment.cancelled", label: "Cita anulada" },
  { key: "patient.created", label: "Paciente nuevo" },
  { key: "patient.updated", label: "Paciente modificado" },
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number]["key"];
export const isWebhookEvent = (s: string): s is WebhookEvent => WEBHOOK_EVENTS.some((e) => e.key === s);
