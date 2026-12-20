// P1 #6 · Catálogo honesto: nada se vende como disponible sin código que lo respalde.
// Cada funcionalidad o módulo de IA sin «soon» debe tener aquí al menos una ruta o servicio que exista.
// Al construir algo marcado «soon», se quita la marca y se agrega su evidencia; al marcar algo «soon», se quita de aquí.
// Ejecutar: npm run test:catalog
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { AI_MODULES, AI_MODULE_KEYS, FEATURES } from "../src/lib/plans/catalog";

const EVIDENCE: Record<string, string[]> = {
  agenda: ["src/app/(app)/agenda", "src/server/appointments"],
  online_booking: ["src/server/booking/BookingService.ts", "src/app/api/public/booking"],
  confirmations: ["src/server/appointments"],
  self_service: ["src/server/appointments/SelfService.ts", "src/app/api/enlace"],
  waiting_room: ["src/server/recepcion"],
  guided_visit: ["src/server/consultations/ConsultationsService.ts"],
  clinical_record: ["src/server/clinical/ClinicalHistoryService.ts"],
  patient_images: ["src/server/imaging"],
  prescriptions: ["src/server/documents", "src/server/prescriptions/PrescriptionsService.ts", "src/lib/prescriptions/vademecum.ts"],
  documents: ["src/server/documents"],
  consents: ["src/server/consents/ConsentRequestService.ts"],
  resources: ["src/server/resources"],
  waitlist: ["src/server/waitlist"],
  group_sessions: ["src/server/group-sessions"],
  dicom: ["src/server/imaging/DicomService.ts"],
  patient_portal: ["src/app/api/portal"],
  treatments: ["src/server/treatments", "src/server/treatment-plans"],
  payments_expenses: ["src/server/expenses"],
  payroll: ["src/server/professional-payouts"],
  fee_receipts: ["src/app/(app)/mis-boletas"],
  labs: ["src/server/exams"],
  agreements: ["src/server/agreements"],
  equipment: ["src/server/resources"],
  inventory: ["src/server/inventory/InventoryService.ts", "src/app/api/inventario", "src/app/(app)/inventario"],
  adverse_events: ["src/server/quality/AdverseEventsService.ts", "src/app/api/eventos-adversos", "src/app/(app)/eventos-adversos"],
  aesthetic_face: ["src/lib/clinical/faceMap.ts", "src/presentation/consultation/components/FaceMapInput.tsx"],
  api_webhooks: ["src/server/api/ApiKeyService.ts", "src/app/api/v1", "src/server/webhooks/WebhookService.ts", "src/app/(app)/configuracion/api"],
  cash: ["src/server/cash/CashService.ts"],
  cash_flow: ["src/server/cashflow"],
  internal_chat: ["src/server/chat"],
  internal_alerts: ["src/server/internal-alerts"],
  vacations: ["src/server/vacations"],
  reports: ["src/server/reportes"],
  appointment_tasks: ["src/server/automations"],
  email_templates: ["src/emails"],
  branches: ["src/server/sucursales"],
  performance_panel: ["src/server/dashboard"],
  custom_dashboards: ["src/presentation/dashboard/custom"],
  booking_campaigns: ["src/server/booking/BookingService.ts"],
  email_marketing: ["src/server/campaigns"],
  surveys: ["src/server/surveys"],
  landing_pages: ["src/app/api/public/forms"],
  lead_to_patient: ["src/server/leads"],
  omnichannel_inbox: ["src/server/chat-meta"],
  web_chat: ["src/server/webchat"],
  pipeline: ["src/server/crm"],
  interaction_history: ["src/server/crm"],
  crm_tasks: ["src/server/tareas"],
  treatment_followup: ["src/server/seguimiento"],
  segmentation: ["src/server/crm"],
  fhir: ["src/app/api/fhir/r4"],
  ai_booking_assistant: ["src/server/ai"],
  ai_suggested_replies: ["src/server/ai"],
  ai_lead_score: ["src/lib/crm/leadScore.ts"],
  // Módulos de IA
  "ai:notes": ["src/app/api/ai/voice-draft/route.ts"],
  "ai:crm_agent": ["src/server/ai"],
};

test("cada funcionalidad disponible tiene una ruta o servicio que existe", () => {
  const problems: string[] = [];
  for (const f of FEATURES) {
    if (f.soon) continue;
    const paths = EVIDENCE[f.key];
    if (!paths?.length) problems.push(`${f.key} (${f.label}): se vende como disponible y no tiene evidencia; márcala soon o agrega dónde está`);
    else for (const p of paths) if (!existsSync(p)) problems.push(`${f.key}: no existe ${p}`);
  }
  for (const key of AI_MODULE_KEYS) {
    const def = AI_MODULES[key];
    if (def.soon) continue;
    const paths = EVIDENCE[`ai:${key}`];
    if (!paths?.length) problems.push(`ai:${key} (${def.label}): módulo de IA sin evidencia`);
    else for (const p of paths) if (!existsSync(p)) problems.push(`ai:${key}: no existe ${p}`);
  }
  assert.deepEqual(problems, []);
});

test("la evidencia no nombra funcionalidades que ya no existen en el catálogo", () => {
  const keys = new Set([...FEATURES.map((f) => f.key), ...AI_MODULE_KEYS.map((k) => `ai:${k}`)]);
  const stale = Object.keys(EVIDENCE).filter((k) => !keys.has(k));
  assert.deepEqual(stale, []);
});

test("lo marcado «Próximamente» no aparece como disponible en la evidencia", () => {
  const contradictory = FEATURES.filter((f) => f.soon && EVIDENCE[f.key]).map((f) => f.key);
  assert.deepEqual(contradictory, [], "si ya está construida, quita soon");
});
