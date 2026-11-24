# Gestión de clientes, cobranza y consumo de IA (Super Admin) — especificación técnica v1

Rama: `feat/superadmin-gestion`. Fuente de verdad visual y de flujos: los 7 artboards aprobados
(Resumen, Clientes, Ficha del cliente, Crear cliente, Cobranza, Consumo de IA, Acciones). Las cifras del diseño son
de ejemplo: en la app todo sale de la base. Los colores y componentes se adaptan al panel super admin que ya existe
(`SuperAdminSidebar`, `SuperAdminPrimitives`, `dashboard/ui.tsx`, `dashboard/charts.tsx`, tokens `ink/line/surface/accent`).

Este documento lo usan tres líneas de trabajo en paralelo: **backend**, **UI de clientes** y **UI de cobranza/IA**.
Los contratos (DTO y endpoints) de las secciones 4 y 5 son el punto de acuerdo entre ellas.

---

## 0. Lo que ya existe y se reutiliza (no duplicar)

| Pieza | Archivo | Uso en v1 |
|---|---|---|
| Guardia super admin (401/403 y revalida en BD) | `src/server/super-admin/guard.ts` (`requireSuperAdmin`, `jsonError`) | Todas las rutas nuevas |
| Guardia de páginas | `requireAuthSession()` + `session.isSuperAdmin` → `redirect("/inicio")` (patrón de `src/app/super-admin/*/page.tsx`) y `src/middleware.ts` (bloquea `/super-admin` a no super admin) | Todas las páginas nuevas |
| Campos comerciales de `Clinic` | `billingStatus` (`TRIAL/ACTIVE/PAST_DUE/CANCELED`), `planName`, `monthlyPrice`, `trialEndsAt`, `subscriptionStartedAt`, `canceledAt`, `isActive`, `taxId`, `phone` | Se mantienen como fuente del MRR y del acceso |
| Reglas puras de acciones | `src/server/super-admin/clinicActions.ts` (`clinicActionSchema`, `planClinicAction`) | Se **extienden** (motivo, nota, cambio de plan) |
| Acciones API | `POST /api/super-admin/clinics/[clinicId]/action`, `PATCH/GET /api/super-admin/clinics/[clinicId]`, `POST /api/super-admin/clinics` | Se **extienden** de forma compatible |
| Suspensión con efecto real | `requireClinicSession()` en `src/server/auth/requireSession.ts` ya rechaza sedes con `isActive=false` | Suspender = `isActive=false` |
| MRR, ARR, meses | `src/server/super-admin/billingMetricsCalc.ts` (`computeBillingMetrics`) | Resumen usa MRR y serie de 6 meses |
| Gráficas SVG | `src/presentation/superadmin/dashboard/charts.tsx` (`LineChart`, `BarChart`, `DonutChart`) | Resumen, Cobranza, Consumo de IA |
| Modal, Field, botones, RowMenu, `api()` | `src/presentation/superadmin/dashboard/ui.tsx`, `format.ts` | Diálogos y llamadas |
| Diálogos de la casa | `@/presentation/common/dialogs` (`useConfirm`, `useToast`, …), `@/presentation/common/Select` | Prohibido `alert/confirm/prompt` y `<select>` nativo |
| Correo | `sendEmail()` en `src/server/notifications/email.ts`; `MAIL_DRY_RUN=1` escribe en `.email-outbox/` y no envía | Bienvenida, recordatorio, comprobante, aviso de suspensión |
| Plantillas de correo | `resolveEmailTemplate(clinicId, "USER_WELCOME", …)`; layout `src/emails/EmailLayout.tsx`, `renderEmail()` | Bienvenida usa `USER_WELCOME`; correos de Zensya usan un componente nuevo |
| Proveedor de IA | `src/server/ai/index.ts` (`getAiProvider`), `providers/gemini.ts`, `providers/mock.ts`, funciones en `src/server/ai/features/*`, bandeja en `src/server/chat-meta/assistant/geminiAssistant.ts` | Se engancha el registro de tokens y la cuota |
| Auditoría legada | `AuditService.log(event, author, detail)` → `AuditLog` | Se sigue escribiendo (compatibilidad) además del registro nuevo |
| Hora de Chile | `src/lib/chileTime.ts` (`chileDateString`, `addDaysToDateString`) | Períodos, vencimientos y días |

Hallazgos que motivan cambios:
- `/super-admin/clinicas` y `/super-admin/trials` usan `getSuperAdminPlatformData()`, que **inventa** el plan
  (`inferPlan`: Trial/Starter/Pro por cantidad de usuarios) y una prueba de 30 días desde `createdAt`. Se reemplazan por
  Clientes (datos reales) y esas rutas redirigen.
- `POST /api/super-admin/clinics` hoy no envía correo; la clave temporal solo se muestra una vez.
- El historial de una sede se busca con `AuditLog.detail contains clinicId` (frágil). Se agrega un registro con `clinicId` indexado.
- Ninguna llamada a IA registra tokens; Gemini devuelve `usageMetadata` y hoy se descarta.

---

## 1. Modelo de datos (todo ADITIVO)

Migración única: `prisma/migrations/20261124120000_superadmin_gestion/migration.sql` (posterior a
`20261123100000_clinic_brand_color`). Solo `CREATE TYPE`, `CREATE TABLE`, `ALTER TABLE … ADD COLUMN` (nullable o con
default), índices y FKs nuevas. No se borra ni renombra nada.

### 1.1 Enums nuevos

```prisma
enum SubscriptionChargeStatus { PENDING PAID OVERDUE VOID }          // pendiente, pagado, vencido, anulado
enum SubscriptionPaymentMethod { TRANSFER CARD CASH OTHER }          // transferencia, tarjeta, efectivo, otro
enum AiQuotaRule { AVISAR PAUSAR COBRAR_EXCESO }
enum ClinicSuspensionReason { FALTA_PAGO SOLICITUD_CLIENTE USO_INDEBIDO OTRO }
```

### 1.2 Campos nuevos en `Clinic`

```prisma
  // Gestión comercial (super admin)
  planId               String?
  plan                 Plan?                      @relation(fields: [planId], references: [id], onDelete: SetNull)
  billingDay           Int?                       // 1..28, día de vencimiento de cada cobro mensual
  billingMethod        SubscriptionPaymentMethod? // forma de pago habitual (informativa)
  suspendedAt          DateTime?
  suspensionReason     ClinicSuspensionReason?
  suspensionNote       String?
  graceUntil           DateTime?                  // "activo hasta" al reactivar a mano (informativo, no suspende solo)
  // IA
  aiTokenQuotaOverride Int?                       // null = usa la cuota del plan
  aiQuotaRule          AiQuotaRule?               // null = usa la regla global (PlatformSettings)
  aiPaused             Boolean                    @default(false) // pausa manual explícita

  subscriptionCharges  SubscriptionCharge[]
  subscriptionPayments SubscriptionPayment[]
  aiUsageLogs          AiUsageLog[]
  superAdminAuditLogs  SuperAdminAuditLog[]

  @@index([planId])
```

`planName` y `monthlyPrice` **se mantienen** como fuente del MRR (las métricas existentes los leen). Al asignar un plan
se copian `plan.name` → `planName` y, si se pide, `plan.monthlyPrice` → `monthlyPrice` (foto). El precio por cliente se
sigue pudiendo ajustar con `PATCH /clinics/[id]`.

### 1.3 Modelos nuevos

```prisma
model Plan {
  id                  String   @id @default(cuid())
  name                String   @unique
  description         String?
  monthlyPrice        Decimal  @db.Decimal(12, 2)   // CLP
  maxUsers            Int?                          // null = sin límite (no se bloquea en v1, solo se informa)
  aiMonthlyTokenQuota Int?                          // null = sin cuota
  isActive            Boolean  @default(true)
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt
  clinics             Clinic[]
}

// Cobro mensual de suscripción: la clínica le paga a Zensya. NO confundir con PaymentHistory (paciente → clínica).
model SubscriptionCharge {
  id             String                   @id @default(cuid())
  clinicId       String
  clinic         Clinic                   @relation(fields: [clinicId], references: [id], onDelete: Cascade)
  period         String                   // "YYYY-MM" (hora de Chile)
  planName       String?                  // foto del plan al generar
  amount         Decimal                  @db.Decimal(12, 2)
  dueDate        DateTime                 // 12:00 hora Chile del día de vencimiento
  status         SubscriptionChargeStatus @default(PENDING)
  paidAt         DateTime?
  voidedAt       DateTime?
  voidReason     String?
  lastReminderAt DateTime?
  reminderCount  Int                      @default(0)
  createdAt      DateTime                 @default(now())
  updatedAt      DateTime                 @updatedAt
  payments       SubscriptionPayment[]

  @@unique([clinicId, period])          // idempotencia de la generación
  @@index([status, dueDate])
  @@index([dueDate])
}

model SubscriptionPayment {
  id                 String                    @id @default(cuid())
  clinicId           String
  clinic             Clinic                    @relation(fields: [clinicId], references: [id], onDelete: Cascade)
  chargeId           String?
  charge             SubscriptionCharge?       @relation(fields: [chargeId], references: [id], onDelete: SetNull)
  amount             Decimal                   @db.Decimal(12, 2)
  paidAt             DateTime
  method             SubscriptionPaymentMethod
  reference          String?                   // n° de transferencia u otro
  note               String?
  source             String                    @default("MANUAL") // futuro: "PASARELA"
  recordedByUserId   String?
  recordedByEmail    String
  receiptEmailStatus String?                   // ENVIADO | SIMULADO | FALLIDO | null (no se pidió)
  createdAt          DateTime                  @default(now())

  @@index([clinicId, paidAt])
  @@index([chargeId])
}

// Una fila por cada llamada a IA (también las bloqueadas por cuota, con tokens 0).
model AiUsageLog {
  id               String   @id @default(cuid())
  clinicId         String?
  clinic           Clinic?  @relation(fields: [clinicId], references: [id], onDelete: SetNull)
  userId           String?  // sin FK: liviano; null en el asistente público de reservas
  feature          String   // AiFeatureKey (ver 3.1). String y no enum para sumar funciones sin migración
  provider         String   // "gemini" | "mock"
  model            String
  promptTokens     Int      @default(0)
  outputTokens     Int      @default(0)  // candidatesTokenCount
  thoughtsTokens   Int      @default(0)
  totalTokens      Int      @default(0)
  estimatedCostUsd Decimal? @db.Decimal(12, 6) // foto con el precio configurado al momento; null si no hay precio
  simulated        Boolean  @default(false)    // proveedor mock: no cuenta para cuota ni costo
  success          Boolean  @default(true)
  blocked          Boolean  @default(false)    // rechazada por PAUSAR / pausa manual
  usageMissing     Boolean  @default(false)    // el proveedor no devolvió usageMetadata
  createdAt        DateTime @default(now())

  @@index([clinicId, createdAt])
  @@index([createdAt])
  @@index([feature, createdAt])
}

// Configuración global (fila única id = "default").
model PlatformSettings {
  id                    String      @id @default("default")
  aiInputUsdPerMillion  Decimal?    @db.Decimal(10, 4) // null = sin precio → costo "—"
  aiOutputUsdPerMillion Decimal?    @db.Decimal(10, 4)
  aiDefaultQuotaRule    AiQuotaRule @default(AVISAR)
  aiWarnThresholdPct    Int         @default(80)
  updatedAt             DateTime    @updatedAt
  updatedByEmail        String?
}

model SuperAdminAuditLog {
  id          String   @id @default(cuid())
  createdAt   DateTime @default(now())
  actorUserId String?  // null = "sistema" (p. ej. paso automático a pago vencido)
  actorEmail  String   // correo del super admin o "sistema"
  clinicId    String?
  clinic      Clinic?  @relation(fields: [clinicId], references: [id], onDelete: SetNull)
  action      String   // p. ej. CLINIC_SUSPEND, PAYMENT_RECORD (ver 6)
  summary     String   // texto en español listo para la pestaña Actividad
  before      Json?
  after       Json?
  note        String?

  @@index([clinicId, createdAt])
  @@index([createdAt])
}
```

Notas:
- Montos en CLP entero en la API (`Number(decimal)`), `Decimal(12,2)` en BD como `monthlyPrice`.
- Tokens en `Int` (2.100 M por fila es más que suficiente); los agregados se suman en SQL como `bigint` y se devuelven `number`.
- `prisma generate` + `prisma db push` solo contra la base local; verificar con
  `npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --script` (debe salir vacío;
  con Prisma 7 la base sombra se toma de `prisma.config.ts`/`SHADOW_DATABASE_URL` local si hace falta).

---

## 2. Estado visible del cliente

Función pura `deriveClientStatus()` en `src/server/super-admin/gestion/clientStatus.ts`:

| Orden | Condición | Estado (`ClientStatus`) | Etiqueta |
|---|---|---|---|
| 1 | `isActive = false` | `SUSPENDIDO` | "Suspendido" (o "Cancelado" si `billingStatus = CANCELED`; cae en el filtro Suspendidos) |
| 2 | `billingStatus = TRIAL` | `EN_PRUEBA` | "En prueba" (nota "Prueba: N días" o "Prueba vencida") |
| 3 | `billingStatus = PAST_DUE` | `PAGO_VENCIDO` | "Pago vencido" |
| 4 | resto | `ACTIVO` | "Activo" |

Filtros SQL equivalentes (paginación en BD): suspendido `isActive=false`; prueba `isActive AND billingStatus=TRIAL`;
vencido `isActive AND billingStatus=PAST_DUE`; activo `isActive AND billingStatus=ACTIVE`.

`PAST_DUE` queda sincronizado con los cobros (sección 3.2): cuando un cobro pasa a `OVERDUE` y la sede está `ACTIVE`, pasa a
`PAST_DUE` (auditado como "sistema"); cuando se pagan todos los vencidos vuelve a `ACTIVE`. **Nunca** se suspende solo.

---

## 3. Reglas de negocio

### 3.1 Funciones de IA (`AiFeatureKey`)

`src/server/ai/featureKeys.ts`:

| Clave | Etiqueta | Origen |
|---|---|---|
| `BOOKING_ASSISTANT` | Asistente de agenda y reservas | `features/bookingAssistant.ts` |
| `SUGGEST_REPLY` | Bandeja CRM: respuestas sugeridas | `features/suggestReply.ts` |
| `INBOX_ASSISTANT` | Bandeja CRM: asistente e insights | `chat-meta/assistant/geminiAssistant.ts` |
| `SCORE_LEAD` | Puntaje de interesados | `features/scoreLead.ts` |
| `EVOLUTION_DRAFT` | Fichas clínicas: borrador de evolución | `features/evolutionDraft.ts` |
| `VOICE_DRAFT` | Fichas clínicas: dictado por voz | `features/voiceDraft.ts` |
| `OTHER` | Otros | reserva |

### 3.2 Cobros de suscripción

Lógica pura en `src/server/super-admin/gestion/billingCalc.ts`; acceso a BD en `billingService.ts`.

- **Día de cobro** (`billingDay`, 1..28): al crear `ACTIVE` = día de hoy (Chile); al crear `TRIAL` o al convertir la
  prueba = día de `trialEndsAt`/conversión. Siempre acotado a 28.
- **Vencimiento** de un período `P`: `P-billingDay` a las 12:00 hora Chile.
- **Generación idempotente** `syncCharges(now)`: para el período actual y el siguiente, por cada sede con
  `isActive=true`, `billingStatus ∈ {ACTIVE, PAST_DUE}`, `monthlyPrice > 0` y `subscriptionStartedAt <= dueDate(P)`, crea
  `SubscriptionCharge(clinicId, P, amount = monthlyPrice, planName)` con `createMany({ skipDuplicates: true })` sobre
  `@@unique([clinicId, period])`. No genera historial hacia atrás. Llamarla dos veces no crea duplicados. Pruebas y
  canceladas no generan cobro.
- **Vencidos**: en el mismo `syncCharges`, `PENDING` con `dueDate < hoy (Chile)` → `OVERDUE`; sede `ACTIVE` con algún
  `OVERDUE` → `PAST_DUE` (auditoría actor "sistema"). Se ejecuta al cargar Resumen, Clientes y Cobranza (server
  component) y en `POST /billing/charges/generate`. Solo audita si algo cambió.
- **Pago manual** `recordPayment()` (transacción): busca o crea (upsert por `clinicId+period`) el cobro del período;
  crea `SubscriptionPayment`; si la suma pagada del cobro ≥ `amount` → `PAID` + `paidAt`; si no, queda como está y la UI
  muestra "Pago parcial". Si ya no quedan `OVERDUE`, `PAST_DUE → ACTIVE`. Si `reactivate=true` y la sede estaba
  suspendida → `isActive=true`, limpia `suspendedAt/suspensionReason/suspensionNote/graceUntil`. Si `sendReceipt=true`
  envía comprobante al administrador (fuera de la transacción) y guarda `receiptEmailStatus`. No se puede pagar un cobro
  `VOID`. Monto > 0 y ≤ 100.000.000; fecha no futura y que exista (2026-02-31 → 400).
  - **Concurrencia**: dentro de la transacción se bloquea la fila del cobro (`SELECT … FOR UPDATE`) y recién entonces se
    leen el estado y la suma pagada; dos pagos simultáneos (doble clic, reintento de red) quedan en fila y el segundo ve
    el cobro ya pagado. Si dos pagos crean a la vez el cobro de un período nuevo, el que choca con la llave única se
    reintenta una vez. `voidCharge` usa el mismo bloqueo.
  - **Sobrepago**: un cobro `PAID` o un monto mayor al saldo → 409, salvo `allowOverpayment: true` con el motivo en
    `note` (≥ 5 caracteres); queda auditado con el monto del sobrepago.
  - **Período**: si el cobro no existe solo se crea entre el mes de alta del cliente y el mes actual + 12 (400 si no).
- **Anular** un cobro: solo `PENDING/OVERDUE` sin pagos, con motivo. Recalcula `PAST_DUE`.
- **Recordatorio**: solo `PENDING/OVERDUE`; máximo 1 cada 24 h por cobro (409 si no); actualiza `lastReminderAt`,
  `reminderCount`.
- **Próximo cobro** de un cliente: el `PENDING/OVERDUE` con `dueDate` más antiguo; si no hay y paga, se proyecta con
  `billingDay` (marcado `projected: true`); en prueba se muestra `trialEndsAt`.

### 3.3 Cuota de IA

- Cuota efectiva = `aiTokenQuotaOverride ?? plan.aiMonthlyTokenQuota ?? null` (null = sin cuota, nunca bloquea).
- Regla efectiva = `aiQuotaRule ?? PlatformSettings.aiDefaultQuotaRule` (default de fábrica `AVISAR`).
- Uso del mes = suma de `totalTokens` con `simulated=false`, `clinicId` y `createdAt >= inicio del mes Chile`.
- Ciclo = mes calendario en hora de Chile; "Reinicio de cuota" = día 1 del mes siguiente.
- `evaluateQuota({ used, quota, rule, paused })` (pura, `src/server/ai/quota.ts`):
  - `paused = true` → bloquea (`reason: "PAUSA_MANUAL"`).
  - `rule = PAUSAR` y `quota != null` y `used >= quota` → bloquea (`reason: "CUOTA_AGOTADA"`).
  - `AVISAR` y `COBRAR_EXCESO` **nunca bloquean**; devuelven `level: "ok" | "aviso" | "excedida"` según
    `aiWarnThresholdPct` y 100 %. `COBRAR_EXCESO` solo agrega el indicador "exceso" (tokens sobre la cuota) en las
    pantallas; no se cobra nada.
- Bloqueo = `AiQuotaExceededError` (`code: "AI_QUOTA_PAUSED"`, status 429, mensaje: "La IA de esta clínica está pausada
  porque alcanzó su cuota mensual o fue pausada por Zensya. Escríbenos para ampliarla.").
- **Por defecto nada se bloquea**: regla global `AVISAR`, `aiPaused=false`, planes sin cuota hasta que el super admin la
  defina. Bloquear exige una acción explícita (PATCH de IA del cliente o de la regla global), que queda auditada.
- Si la consulta de cuota falla (BD caída), se **permite** la llamada (fail-open) y se registra en consola.

---

## 4. Contratos compartidos (DTO)

Archivo solo de tipos `src/server/super-admin/gestion/dto.ts` (la UI lo importa con `import type`). Lo crea el backend
en su primera tarea; la UI puede empezar con estos tipos copiados de aquí.

```ts
export type ClientStatus = "ACTIVO" | "EN_PRUEBA" | "PAGO_VENCIDO" | "SUSPENDIDO";
export type ChargeStatus = "PENDING" | "PAID" | "OVERDUE" | "VOID";
export type PaymentMethod = "TRANSFER" | "CARD" | "CASH" | "OTHER";
export type AiQuotaRule = "AVISAR" | "PAUSAR" | "COBRAR_EXCESO";
export type SuspensionReason = "FALTA_PAGO" | "SOLICITUD_CLIENTE" | "USO_INDEBIDO" | "OTRO";

export type PlanDto = { id: string; name: string; description: string | null; monthlyPrice: number;
  maxUsers: number | null; aiMonthlyTokenQuota: number | null; isActive: boolean; clinics: number };

export type AiQuotaDto = { usedTokens: number; quota: number | null; pct: number | null;
  rule: AiQuotaRule; ruleIsDefault: boolean; paused: boolean; overrideQuota: number | null;
  level: "ok" | "aviso" | "excedida"; blocking: boolean; overageTokens: number; estimatedCostUsd: number | null;
  resetsAt: string };

export type NextChargeDto = { chargeId: string | null; dueDate: string; amount: number; status: ChargeStatus | null;
  projected: boolean; daysOverdue: number | null } | null;

export type ClientRowDto = { id: string; name: string; city: string; taxId: string | null;
  status: ClientStatus; statusLabel: string; statusNote: string | null;
  plan: { id: string | null; name: string | null }; monthlyPrice: number | null;
  users: { active: number; max: number | null }; trialEndsAt: string | null;
  nextCharge: NextChargeDto; ai: { usedTokens: number; quota: number | null; pct: number | null } };

export type ClientListDto = { items: ClientRowDto[]; total: number; page: number; pageSize: number;
  counts: { todos: number; activo: number; prueba: number; vencido: number; suspendido: number } };

export type ClientProfileDto = {
  clinic: { id: string; name: string; city: string; taxId: string | null; phone: string | null; email: string | null;
    isActive: boolean; billingStatus: "TRIAL" | "ACTIVE" | "PAST_DUE" | "CANCELED"; status: ClientStatus;
    statusLabel: string; createdAt: string; trialEndsAt: string | null; subscriptionStartedAt: string | null;
    canceledAt: string | null; billingDay: number | null; billingMethod: PaymentMethod | null;
    suspension: { at: string; reason: SuspensionReason | null; note: string | null } | null; graceUntil: string | null };
  subscription: { plan: { id: string | null; name: string | null }; monthlyPrice: number | null;
    nextCharge: NextChargeDto; lastPayment: { paidAt: string; amount: number; method: PaymentMethod } | null;
    upToDate: boolean };
  usage: { activeUsers: number; maxUsers: number | null; patients: number; appointmentsThisMonth: number;
    lastAccessAt: string | null };
  ai: AiQuotaDto;
};

export type ChargeRowDto = { id: string; clinicId: string; clinicName: string; period: string; planName: string | null;
  amount: number; paidAmount: number; dueDate: string; status: ChargeStatus; daysOverdue: number | null;
  paidAt: string | null; clinicSuspended: boolean; lastReminderAt: string | null; reminderCount: number };

export type PaymentRowDto = { id: string; chargeId: string | null; period: string | null; amount: number; paidAt: string;
  method: PaymentMethod; reference: string | null; note: string | null; source: string; recordedByEmail: string;
  receiptEmailStatus: string | null };

export type BillingBoardDto = {
  kpis: { collectedThisMonth: number; expectedThisMonth: number; dueNext7Days: number; dueNext7DaysClients: number;
    overdueAmount: number; overdueClients: number; suspendedForNonPayment: number };
  counts: { todos: number; vencidos: number; proximos: number; pagados: number };
  rows: ChargeRowDto[]; total: number; page: number; pageSize: number;
  weekly: { weekStart: string; amount: number }[]; // próximas 6 semanas, saldo PENDING por semana de vencimiento (lo vencido va en kpis.overdueAmount)
};

export type AiUsageBoardDto = {
  month: string; // "YYYY-MM"
  kpis: { tokens: number; tokensPrevMonth: number; estimatedCostUsd: number | null; clientsOverWarn: number;
    clientsOver95: number; avgCostPerClientUsd: number | null; clientsWithUsage: number };
  byDay: { date: string; tokens: number; weekend: boolean }[];
  byFeature: { feature: string; label: string; tokens: number; pct: number; estimatedCostUsd: number | null }[];
  byClient: { clinicId: string; name: string; plan: string | null; tokens: number; quota: number | null;
    pct: number | null; estimatedCostUsd: number | null; mainFeature: string | null; rule: AiQuotaRule;
    paused: boolean; blocking: boolean }[];
  settings: AiSettingsDto;
};

export type AiSettingsDto = { inputUsdPerMillion: number | null; outputUsdPerMillion: number | null;
  defaultRule: AiQuotaRule; warnThresholdPct: number };

export type ClientAiUsageDto = { month: string; quota: AiQuotaDto;
  byFeature: AiUsageBoardDto["byFeature"]; byDay: AiUsageBoardDto["byDay"]; blockedCalls: number };

export type ModuleRowDto = { key: string; label: string; state: "ACTIVO" | "DESACTIVADO"; source: string };

export type ActivityRowDto = { id: string; at: string; actor: string; action: string; summary: string;
  note: string | null; source: "gestion" | "auditoria" | "acceso" };

export type ResumenDto = {
  alerts: { key: "vencidos" | "pruebas" | "ia"; count: number; text: string; href: string }[];
  kpis: { activos: number; activosDelta: number; enPrueba: number; pruebasEstaSemana: number; mrr: number;
    mrrDeltaPct: number | null; vencidoMonto: number; vencidoClientes: number };
  mrrSeries: { month: string; mrr: number }[]; // 6 meses (computeBillingMetrics)
  states: { activo: number; prueba: number; vencido: number; suspendido: number };
  requiresAction: { clinicId: string; name: string;
    reason: "PAGO_VENCIDO" | "PRUEBA_TERMINA" | "PRUEBA_VENCIDA" | "IA_CUOTA" | "SUSPENDIDO_IMPAGO" | "GRACIA_VENCIDA" | "USUARIOS_SOBRE_PLAN";
    text: string; cta: "REGISTRAR_PAGO" | "VER_CLIENTE" | "AJUSTAR_CUOTA" | "REACTIVAR"; chargeId?: string }[];
  ai: { tokens: number; estimatedCostUsd: number | null; top: { clinicId: string; name: string; tokens: number; pct: number | null }[] };
};
```

Todas las respuestas siguen el formato de la casa: `{ ok: true, ...datos }` o `{ ok: false, error }`.

---

## 5. Endpoints

Todos: `const g = await requireSuperAdmin(); if (!g.ok) return g.response;` (401 sin sesión, 403 si no es super admin
activo, incluido `mustChangePassword`). Entrada validada con zod `.strict()`; errores en español. Toda mutación escribe
auditoría (sección 6). `?format=csv` devuelve `text/csv; charset=utf-8` con BOM, separador `;`, celdas escapadas contra
inyección de fórmulas (`src/server/super-admin/gestion/csv.ts`).

### 5.1 Clientes

| Método y ruta | Entrada | Salida | Notas |
|---|---|---|---|
| `GET /api/super-admin/clinics` | — | sin cambios (`items` simple) | La usa `SuperAdminUserManagement`; no se toca |
| `GET /api/super-admin/clinics/search` | query `q`, `estado` (`todos\|activo\|prueba\|vencido\|suspendido`), `page` (1..), `pageSize` (10..100, def. 20), `format=csv` | `ClientListDto` | `q` busca en nombre, RUT (`taxId`) y ciudad, sin mayúsculas. Orden: vencidos, prueba por vencer, resto por nombre |
| `POST /api/super-admin/clinics` (extendido) | campos actuales + opcionales: `planId`, `taxId`, `phone`, `billingMethod`, `aiTokenQuotaOverride`, `clinicalAiEnabled`, `sendWelcomeEmail` (def. `false` para compatibilidad; la UI nueva envía `true`) | actual + `welcomeEmail: "ENVIADO"\|"SIMULADO"\|"FALLIDO"\|null` | Con `planId`, `planName/monthlyPrice` salen del plan (el precio enviado lo sobrescribe si viene). Fija `billingDay`. Crea `ClinicSettings` si `clinicalAiEnabled`. Bienvenida con `resolveEmailTemplate(clinicId,"USER_WELCOME",…)` (incluye clave temporal y obliga a cambiarla); la clave también se muestra una sola vez en la UI |
| `GET /api/super-admin/clinics/[clinicId]` (extendido) | — | claves actuales (`clinic`, `users`, `history`) + `profile: ClientProfileDto` | Aditivo: `ClinicPanel` sigue funcionando |
| `PATCH /api/super-admin/clinics/[clinicId]` (extendido) | actuales + `taxId`, `phone`, `email`, `billingDay` (1..28), `billingMethod` | igual | |
| `POST /api/super-admin/clinics/[clinicId]/action` (extendido) | unión discriminada: actuales + `suspend { reason: SuspensionReason (def. OTRO), note?: ≤500, notifyAdmin?: boolean }`, `reactivate { until?: "NEXT_CHARGE"\|"GRACE_7"\|"NONE", note?: ≤500 }`, `extend_trial { days, note? }`, `change_plan { planId, applyPlanPrice: boolean (def. true), note? }` | actual + `notice?: "ENVIADO"\|"SIMULADO"\|"FALLIDO"` | Reglas en `planClinicAction`. `suspend` guarda `suspendedAt/Reason/Note`; `reactivate` limpia la suspensión y fija `graceUntil` (próximo cobro, hoy+7 o null). `change_plan` rechaza planes inactivos; no modifica cobros ya generados |
| `GET /api/super-admin/clinics/[clinicId]/charges` | — | `{ charges: ChargeRowDto[], payments: PaymentRowDto[] }` | Pestaña Pagos |
| `GET /api/super-admin/clinics/[clinicId]/ai-usage` | `month=YYYY-MM` (def. actual) | `ClientAiUsageDto` | Pestaña Consumo de IA |
| `PATCH /api/super-admin/clinics/[clinicId]/ai` | `{ quotaOverride?: int ≥0 \| null, rule?: AiQuotaRule \| null, paused?: boolean, note? }` (al menos uno) | `{ ai: AiQuotaDto }` | "Ajustar/Ampliar cuota", "Pausar IA de este cliente" |
| `GET /api/super-admin/clinics/[clinicId]/modules` | — | `{ modules: ModuleRowDto[] }` | Solo lectura en v1 (ver decisión D9) |
| `GET /api/super-admin/clinics/[clinicId]/activity` | `cursor?`, `limit` (def. 30) | `{ items: ActivityRowDto[], nextCursor: string \| null }` | Une `SuperAdminAuditLog` + `AuditLog SUPERADMIN_CLINIC*` legado + últimos accesos (`lastLoginAt`) |
| `POST /api/super-admin/clinics/[clinicId]/users/[userId]/reset-password` | `{}` | `{ temporaryPassword }` (una sola vez) | Solo usuarios con membresía en esa sede y no super admin; `mustChangePassword=true` |

### 5.2 Cobranza

| Método y ruta | Entrada | Salida | Notas |
|---|---|---|---|
| `GET /api/super-admin/billing/charges` | `filtro` (`todos\|vencidos\|proximos\|pagados`), `q`, `page`, `pageSize`, `format=csv` | `BillingBoardDto` | Ejecuta `syncCharges` antes de leer. `proximos` = PENDING con vencimiento en 7 días |
| `POST /api/super-admin/billing/charges/generate` | `{ period?: "YYYY-MM" }` (def. actual + siguiente) | `{ created, overdueMarked, pastDueClinics }` | Idempotente |
| `POST /api/super-admin/billing/payments` | `{ clinicId, period: "YYYY-MM", amount: int>0, paidAt: "YYYY-MM-DD", method, reference?, note?, reactivate: boolean, sendReceipt: boolean, allowOverpayment?: boolean }` | `{ payment: PaymentRowDto, charge: ChargeRowDto, clinic: { status, isActive }, receiptEmail }` | 409 si el cobro está anulado, ya pagado o el monto supera el saldo (salvo `allowOverpayment: true` + `note`); 400 si la fecha no existe o el período sin cobro está fuera de rango |
| `POST /api/super-admin/billing/charges/[chargeId]/remind` | `{}` | `{ email: "ENVIADO"\|"SIMULADO"\|"FALLIDO", lastReminderAt }` | 409 si ya se envió en 24 h o si está pagado/anulado |
| `POST /api/super-admin/billing/charges/[chargeId]/void` | `{ reason: 3..300 }` | `{ charge }` | Solo sin pagos |

### 5.3 Consumo de IA

| Método y ruta | Entrada | Salida |
|---|---|---|
| `GET /api/super-admin/ai-usage` | `month=YYYY-MM`, `format=csv` | `AiUsageBoardDto` |
| `GET /api/super-admin/ai-usage/settings` | — | `AiSettingsDto` |
| `PATCH /api/super-admin/ai-usage/settings` | `{ inputUsdPerMillion?: number ≥0 \| null, outputUsdPerMillion?: …, defaultRule?: AiQuotaRule, warnThresholdPct?: 50..99 }` | `AiSettingsDto` |

### 5.4 Planes y Resumen

| Método y ruta | Entrada | Salida | Notas |
|---|---|---|---|
| `GET /api/super-admin/plans` | `incluirInactivos=1` | `{ plans: PlanDto[] }` | |
| `POST /api/super-admin/plans` | `{ name 2..60, description?, monthlyPrice int 0..100.000.000, maxUsers? int 1..10000 \| null, aiMonthlyTokenQuota? int ≥0 \| null, isActive? }` | `{ plan }` | 409 nombre repetido |
| `PATCH /api/super-admin/plans/[planId]` | mismos campos, parciales | `{ plan }` | Sin DELETE: se desactiva. Cambiar el precio **no** cambia el `monthlyPrice` de clientes existentes |
| `GET /api/super-admin/gestion/resumen` | — | `ResumenDto` | Ejecuta `syncCharges` |

---

## 6. Auditoría

Helper `recordSuperAdminAction(tx | prisma, { actor, clinicId, action, summary, before, after, note })` en
`src/server/super-admin/gestion/audit.ts`. Escribe `SuperAdminAuditLog` y, por compatibilidad, `AuditLog` con
`event = "SUPERADMIN_" + action` y `detail = JSON` (así el historial del `ClinicPanel` existente sigue funcionando). Se
llama dentro de la misma transacción de la acción cuando la hay.

Acciones: `CLINIC_CREATE`, `CLINIC_UPDATE`, `CLINIC_SUSPEND`, `CLINIC_REACTIVATE`, `CLINIC_CANCEL`, `CLINIC_PAST_DUE`
(manual o "sistema"), `CLINIC_PAID`, `CLINIC_EXTEND_TRIAL`, `CLINIC_END_TRIAL_CONVERT`, `CLINIC_END_TRIAL_CANCEL`,
`CLINIC_CHANGE_PLAN`, `CLINIC_AI_SETTINGS`, `USER_RESET_PASSWORD`, `CHARGES_GENERATE` (sin clinicId, solo si creó
algo), `CHARGE_OVERDUE` ("sistema"), `CHARGE_VOID`, `CHARGE_REMIND`, `PAYMENT_RECORD`, `PLAN_CREATE`, `PLAN_UPDATE`,
`AI_SETTINGS_UPDATE`. Las acciones existentes que hoy llaman `AuditService.log("SUPERADMIN_CLINIC_*")` se migran al
helper (mismo `event`, así no se pierde nada). Nunca se registran claves ni tokens.

---

## 7. Registro de tokens en el proveedor de IA (sin romper lo actual)

Archivos (backend):

1. `src/server/ai/types.ts` (aditivo):
   ```ts
   export type AiTokenUsage = { promptTokens: number; outputTokens: number; thoughtsTokens: number; totalTokens: number };
   export type AiCallContext = { clinicId: string | null; userId?: string | null; feature: AiFeatureKey };
   // AiJsonResponse gana: usage?: AiTokenUsage
   ```
2. `providers/gemini.ts`: tipar `usageMetadata { promptTokenCount, candidatesTokenCount, thoughtsTokenCount,
   totalTokenCount }` y devolver `usage` (si falta, `usage` queda `undefined`). No cambia nada más del contrato.
3. `providers/mock.ts`: devuelve `usage` estimado (`ceil(caracteres/4)`); se registra como `simulated=true`.
4. `src/server/ai/quota.ts`: `evaluateQuota` (pura) y `AiQuotaExceededError`.
5. `src/server/ai/usage.ts`: `recordAiUsage(row)` (nunca lanza: `catch` + `console.error`),
   `getClinicAiPolicy(clinicId, now)` (lee plan/override/regla/pausa/uso del mes; caché en memoria 15 s por sede y 15 s
   para `PlatformSettings`, por instancia: en Vercel con varias instancias un cambio de pausa/cuota tarda hasta 15 s en
   verse en las demás; `PATCH …/ai` y `PATCH /ai-usage/settings` devuelven `notice` con ese aviso para la UI), `invalidateClinicAiPolicy(clinicId)` (lo llaman `PATCH …/ai` y settings).
6. `src/server/ai/metering.ts`: `withAiMetering(provider, ctx, deps = defaultDeps)` devuelve un `AiProvider` que:
   a) si `ctx.clinicId`, evalúa la política; si bloquea → registra fila `blocked=true` y lanza `AiQuotaExceededError`;
   si la evaluación falla → sigue (fail-open);
   b) llama al proveedor real; c) registra la fila con `usage`, costo estimado y `success`; si el proveedor lanza,
   registra `success=false` y relanza el error original sin modificarlo. El registro se hace con `await` envuelto en
   try/catch (en serverless un fire-and-forget puede perderse) y nunca altera el resultado.
   `deps` inyectables (`getPolicy`, `record`, `now`) para las pruebas con fakes.
7. `src/server/ai/index.ts`: `getAiProvider(ctx?: AiCallContext)`; sin `ctx` devuelve el proveedor tal como hoy (no
   rompe a nadie); con `ctx` lo envuelve con `withAiMetering`.
8. Funciones: se agrega un último parámetro opcional `ctx?: AiCallContext` (o campo `ctx` en el objeto de entrada) y se
   pasa a `getAiProvider(ctx)`:
   - `generateEvolutionDraft(notes, names, ctx?)` ← `app/api/ai/evolution-draft/route.ts` (`session.clinicId`, `session.userId`).
   - `generateVoiceDraft({ …, ctx })` ← `app/api/ai/voice-draft/route.ts`.
   - `suggestReply({ turns, clinicContext, ctx })` ← `app/api/ai/suggest-reply/route.ts`.
   - `scoreLead(clinicId, leadId, ctx?)` (si no viene `ctx`, se arma con `clinicId`) ← `app/api/ai/score-lead/route.ts`.
   - `runBookingAssistant({ clinic, messages, ctx })` ← `app/api/public/booking/[key]/assistant/route.ts` (`clinic.clinicId`, sin userId).
   - Bandeja: `GeminiAssistantProvider.answer(question, context, meta?: { clinicId, userId })` envuelve su
     `GeminiProvider` con `withAiMetering(..., { feature: "INBOX_ASSISTANT" })`; `askAssistant` pasa `meta` y mapea
     `AiQuotaExceededError` a `InboxError(msg, 429, "AI_QUOTA_PAUSED")` en vez de 502. El proveedor "simulado" de la
     bandeja no pasa por Gemini: se registra igual con `simulated=true` desde `askAssistant`.
9. `src/server/http/apiError.ts`: si `error.code === "AI_QUOTA_PAUSED"` → 429 con el mensaje del error (aditivo).
   El asistente público de reservas muestra el mensaje y la reserva manual sigue disponible.
10. `rateLimit.ts` y los límites de la bandeja no cambian.

Garantías: sin `ctx` el comportamiento es idéntico al actual; con `ctx`, solo cambia algo si el super admin pausó la IA
o configuró `PAUSAR` con cuota agotada.

---

## 8. Correos

Componente nuevo `src/emails/PlatformNoticeEmail.tsx` (usa `EmailLayout`, firma "Equipo Zensya"; variantes
`recordatorio`, `comprobante`, `suspension`) + registro en `src/emails/registry.tsx` para la vista previa. Lógica en
`src/server/super-admin/gestion/billingEmails.ts`; destinatario = usuarios ADMIN activos de la sede (si no hay, se usa
`Clinic.email`; si tampoco, estado `FALLIDO` con mensaje "La sede no tiene correo de administrador"). Estado: `SIMULADO`
cuando `sendEmail` devuelve un `messageId` que empieza con `dry-run-`, `ENVIADO` si es real, `FALLIDO` si `ok=false`.
En este entorno `MAIL_DRY_RUN=1`: **no se envía ningún correo real**.

---

## 9. Mapa de pantallas → app

Shell: `src/app/super-admin/layout.tsx` sin cambios. `SuperAdminSidebar.tsx` se reorganiza:

- Inicio (`/super-admin`)
- **Gestión**: Resumen `/super-admin/gestion` · Clientes `/super-admin/clientes` · Cobranza `/super-admin/cobranza` ·
  Consumo de IA `/super-admin/consumo-ia` · Planes `/super-admin/planes`
- **Plataforma**: Métricas `/super-admin/resumen` (el Dashboard actual, solo cambia la etiqueta) · Usuarios · Roles y
  permisos · Acceso a módulos · Recursos
- **Marketing** (igual) · Configuración (igual)
- `/super-admin/clinicas` → `redirect("/super-admin/clientes")`; `/super-admin/trials` → `redirect("/super-admin/clientes?estado=prueba")`.
  Los componentes viejos (`SuperAdminClinics`, `SuperAdminTrials`) quedan sin uso pero no se borran en v1.

Componentes nuevos en `src/presentation/superadmin/gestion/` (client components con `api()` de `dashboard/format.ts`,
`PageHeader/StatTile/Badge/ProgressBar/EmptyState` de `SuperAdminPrimitives`, `Modal/Field/btn*` de `dashboard/ui.tsx`):

| Artboard | Página (server, guardia + datos iniciales) | Componente(s) |
|---|---|---|
| 1 Resumen | `src/app/super-admin/gestion/page.tsx` | `GestionResumen.tsx` (alertas, 4 KPI, `LineChart` MRR 6 meses, `DonutChart` estados, tabla "Requiere acción", tarjeta IA del mes) |
| 2 Clientes | `src/app/super-admin/clientes/page.tsx` (lee `searchParams`) | `ClientsList.tsx` (búsqueda con debounce, chips de estado con conteo, tabla, paginación, Exportar CSV, CTA por fila: Ver / Registrar pago / Convertir / Reactivar) |
| 3 Ficha | `src/app/super-admin/clientes/[clinicId]/page.tsx` (`?tab=resumen\|pagos\|ia\|usuarios\|modulos\|actividad`) | `ClientProfile.tsx` (cabecera + pestañas con `role=tablist`) y `tabs/ClientSummaryTab.tsx`, `ClientPaymentsTab.tsx`, `ClientAiTab.tsx`, `ClientUsersTab.tsx`, `ClientModulesTab.tsx`, `ClientActivityTab.tsx`. Botón "Entrar como soporte" deshabilitado con aviso "Próximamente" |
| 4 Crear cliente | `src/app/super-admin/clientes/nuevo/page.tsx` | `NewClientForm.tsx` (4 bloques + resumen lateral; planes desde `/plans`; si no hay planes, aviso con enlace a Planes y opción de precio manual). Al crear: muestra la clave temporal una vez y lleva a la ficha |
| 5 Cobranza | `src/app/super-admin/cobranza/page.tsx` | `BillingBoard.tsx` (4 KPI, chips, tabla, `BarChart` cobros por semana, recuadro "¿Pagó fuera del sistema?", Exportar CSV, botón "Generar cobros del mes", "Ver comprobante" abre detalle del pago) |
| 6 Consumo de IA | `src/app/super-admin/consumo-ia/page.tsx` (`?month=`) | `AiUsageBoard.tsx` (selector de mes con `Select`, 4 KPI, `BarChart` tokens por día con fines de semana claros, por función, tabla por cliente, regla global con radios y precios USD por millón) |
| Planes (nav del diseño "Planes y módulos") | `src/app/super-admin/planes/page.tsx` | `PlansManager.tsx` (tabla + modal crear/editar, activar/desactivar) |
| 7 Acciones | — | `dialogs/SuspendClientDialog.tsx`, `dialogs/ReactivateClientDialog.tsx`, `dialogs/RecordPaymentDialog.tsx`, `dialogs/AdjustAiQuotaDialog.tsx` (UI cobranza/IA); `dialogs/ChangePlanDialog.tsx`, `dialogs/ExtendTrialDialog.tsx`, `dialogs/ResetPasswordDialog.tsx` (UI clientes) |
| Compartidos | — | `ClientStatusBadge.tsx`, `ChargeStatusBadge.tsx`, `labels.ts` (etiquetas de estados, métodos, motivos, reglas, funciones de IA), `formatTokens()` ("2,9 M") |

Props de los diálogos (contrato entre las dos líneas de UI):

```ts
type ClinicRef = { id: string; name: string };
SuspendClientDialog({ clinic: ClinicRef; onClose(): void; onDone(r: { status: ClientStatus }): void })
ReactivateClientDialog({ clinic: ClinicRef & { nextChargeDueDate: string | null }; onClose; onDone })
RecordPaymentDialog({ clinic?: ClinicRef; defaultPeriod?: string; defaultAmount?: number; suspended?: boolean; onClose; onDone })
  // sin `clinic` muestra un Select de clientes (GET /clinics/search?pageSize=100)
AdjustAiQuotaDialog({ clinic: ClinicRef; ai: AiQuotaDto; onClose; onDone(ai: AiQuotaDto): void })
ChangePlanDialog({ clinic: ClinicRef & { planId: string | null; monthlyPrice: number | null }; onClose; onDone })
ExtendTrialDialog({ clinic: ClinicRef & { trialEndsAt: string | null }; onClose; onDone })
```

Todos usan `Modal` de `dashboard/ui.tsx`, `Select` propio, `useToast` para el resultado y muestran el error del
servidor. Textos del diseño (p. ej. "¿Suspender a {cliente}?", "Sus usuarios no podrán entrar. Los datos de pacientes se
conservan intactos y puedes reactivarlo cuando quieras.").

---

## 10. Plan de pruebas

Unitarias (`tsx --test`, sin BD):
- `tests/gestionClientStatus.test.ts`: tabla de `deriveClientStatus` (suspendido gana, cancelado, prueba vencida, vencido, activo).
- `tests/gestionBilling.test.ts`: `billingDay` acotado a 28, vencimiento en hora Chile, qué sedes generan cobro en un
  período, no duplica (plan de generación sobre cobros existentes), transición a OVERDUE, aplicar pago completo/parcial,
  `PAST_DUE ↔ ACTIVE`, anular solo sin pagos, ventana de 24 h del recordatorio.
- `tests/aiQuota.test.ts`: por defecto no bloquea; `AVISAR` y `COBRAR_EXCESO` no bloquean ni al 200 %; `PAUSAR` sin
  cuota no bloquea; `PAUSAR` con cuota agotada bloquea; pausa manual bloquea; niveles ok/aviso/excedida; exceso.
- `tests/aiMetering.test.ts`: con proveedor y almacén falsos: registra tokens y feature; error del proveedor se relanza
  intacto y queda `success=false`; si `record` lanza, la respuesta igual llega; si `getPolicy` lanza, se permite
  (fail-open); bloqueo registra `blocked=true` y lanza `AiQuotaExceededError`; sin `ctx` no se envuelve.
- `tests/geminiUsage.test.ts`: `fetch` falso → `usage` mapeado desde `usageMetadata`; sin `usageMetadata` → `undefined`.
- `tests/gestionCsv.test.ts`: escape de `=`, `+`, `-`, `@`, comillas y `;`.

API contra la base local (`node --test`, servidor en `BASE_URL`, cuentas de `docs/CUENTAS-DE-PRUEBA.md`, `AI_PROVIDER=mock`,
`MAIL_DRY_RUN=1`): `tests/gestionApi.test.mjs`
- Cada ruta nueva: 401 sin sesión, 403 con admin de sede, doctor y secretaria.
- Planes: crear, nombre repetido 409, validación, desactivar.
- Crear cliente con plan → aparece en `/clinics/search` "En prueba", fila en `SuperAdminAuditLog`, `welcomeEmail = SIMULADO`.
- Suspender con motivo → el admin de esa sede recibe 403/401 en una ruta de sede → reactivar con nota → vuelve a entrar.
- Cambiar plan, extender prueba (y 409 si no está en prueba).
- `generate` dos veces → la segunda crea 0; un cobro con vencimiento pasado queda OVERDUE y la sede PAST_DUE.
- Pago manual con `reactivate` → cobro PAID, sede activa y `ACTIVE`; pago sobre cobro anulado → 409.
- Recordatorio → `SIMULADO`; segundo en 24 h → 409.
- IA: `PATCH …/ai { paused: true }` → `POST /api/ai/evolution-draft` como doctor de esa sede → 429 `AI_QUOTA_PAUSED`;
  `paused:false` → 200 y una fila `AiUsageLog` con `simulated=true`. Regla `AVISAR` con cuota 1 y uso sembrado → 200.
- `/gestion/resumen` y `/ai-usage` coherentes (sumas por función = total).
- Limpieza: cada prueba usa nombres con prefijo `QA-GESTION-` y borra lo que creó al final (solo base local).

Scripts nuevos en `package.json`: `test:gestion` (unitarias) y `test:gestion:api`. Siempre además: `npx tsc --noEmit` y
`npx eslint "src/**/*.{ts,tsx,js,jsx}" --quiet` con 0 errores.

Datos locales: `prisma/test-seed-gestion.sql` (agregado a la lista de `scripts/seed-test-data.mjs`) con 3 planes
llamados "Ejemplo Básico/Profesional/Clínica" y descripción "Datos de ejemplo (solo entorno local)", cobros de ejemplo y
filas `AiUsageLog` con `model = 'ejemplo-seed'`. Nunca en producción.

---

## 11. Riesgos

1. **Correo con clave temporal**: la bienvenida usa `USER_WELCOME`, que incluye la clave (igual que el alta de usuarios
   de la app). Mitigado con `mustChangePassword`. En v1 no hay enlace de activación con token.
2. **Escrituras al cargar páginas** (`syncCharges` en server components): idempotente y acotada a 2 períodos; si falla, la
   página igual carga (try/catch) y lo informa.
3. **Cambio automático a `PAST_DUE`** altera "ingreso en riesgo" del Dashboard actual (es lo correcto, pero cambia cifras).
4. **Zona horaria**: períodos y vencimientos en hora de Chile; errores de borde a fin de mes. Cubierto con pruebas.
5. **Latencia de la cuota**: una consulta `SUM` por llamada de IA mitigada con caché de 15 s (puede pasarse un poco de la
   cuota; aceptable porque solo `PAUSAR` bloquea).
6. **Costo estimado**: sin precios configurados se muestra "—"; los precios se fotografían por fila (cambiarlos no
   recalcula el pasado).
7. **Doble auditoría** (`SuperAdminAuditLog` + `AuditLog`): duplica filas a cambio de no romper el historial actual.
8. **Concurrencia** en pagos/generación: `@@unique([clinicId, period])`, `skipDuplicates`, upsert y transacciones.
9. **Bandeja CRM**: hoy envuelve errores como 502; hay que mapear el bloqueo a 429 o el usuario verá un error genérico.
10. **Funciones de IA futuras** que llamen `getAiProvider()` sin `ctx` no se medirán: regla en el doc de IA y revisión.
11. **Módulos**: no existe un "contrato de módulos" por sede; la pestaña deriva el estado de permisos y flags reales.
12. **`maxUsers`** no se aplica en v1 (solo se informa y aparece en "Requiere acción").
13. **CSV**: inyección de fórmulas mitigada con escape.
14. Sin MongoDB/Gemini/Meta en este entorno: la bandeja y Gemini real no se pueden probar de punta a punta; se usan fakes.

## 12. Fuera de alcance v1

Entrar como soporte (botón deshabilitado "Próximamente"), pasarela de pago, suspensión automática por impago, cobro
real del exceso de IA, envío real de correos, enlace de activación con token, límites de usuarios por plan aplicados,
borrado de clientes o planes.

## 13. Decisiones (resumen)

D1 Se reutilizan `Clinic.billingStatus/planName/monthlyPrice/trialEndsAt/isActive`; `Plan` es catálogo y la clínica guarda
una foto del nombre y precio. D2 `SubscriptionCharge` + `SubscriptionPayment` separados (pagos parciales y varios pagos por
cobro), independientes de `PaymentHistory`. D3 Estados de cobro guardados (no solo derivados) y sincronizados por
`syncCharges`. D4 `PAST_DUE` automático, suspensión nunca automática. D5 `AiUsageLog.feature` como texto. D6 Medición por
envoltorio `withAiMetering` con `ctx` explícito; sin `ctx` nada cambia. D7 Regla global por defecto `AVISAR`; bloqueo solo
con `PAUSAR` explícito o pausa manual; fail-open. D8 `SuperAdminAuditLog` nuevo + escritura legada en `AuditLog`. D9
Módulos de solo lectura derivados. D10 Rutas nuevas bajo `/super-admin/gestion|clientes|cobranza|consumo-ia|planes`;
`clinicas` y `trials` redirigen; el Dashboard actual pasa a llamarse "Métricas". D11 Correos de Zensya con componente propio
(no personalizables por la sede); bienvenida con `USER_WELCOME`. D12 Precios de IA y de planes sin valores inventados.
