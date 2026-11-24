-- ============================================================================
-- Datos de EJEMPLO de la gestion de clientes del super admin (planes, cobros de suscripcion y consumo de IA).
-- SOLO entorno local / de pruebas: nunca ejecutar contra produccion.
--
-- - Planes "Ejemplo Basico/Profesional/Clinica": precios y cuotas de ejemplo, NO son precios reales de Zensya
--   (los planes reales los define el super admin en /super-admin/planes).
-- - Cobros de ejemplo solo para sedes de prueba con precio mensual (ids seed_%).
-- - Filas de AiUsageLog con model = 'ejemplo-seed' (tokens inventados para ver las pantallas con datos).
-- - No se fijan precios de IA en PlatformSettings (sin valores inventados: el costo se ve como "—").
--
-- Requiere haber cargado test-seed-current-month.sql (y opcionalmente test-seed-billing.sql). Idempotente.
-- ============================================================================

BEGIN;

DELETE FROM "AiUsageLog" WHERE model = 'ejemplo-seed';
DELETE FROM "SubscriptionPayment" WHERE id LIKE 'seed_gestion_%';
DELETE FROM "SubscriptionCharge" WHERE id LIKE 'seed_gestion_%';

INSERT INTO "Plan" (id, name, description, "monthlyPrice", "maxUsers", "aiMonthlyTokenQuota", "isActive", "createdAt", "updatedAt") VALUES
  ('seed_gestion_plan_basico', 'Ejemplo Básico', 'Datos de ejemplo (solo entorno local)', 29990, 3, 500000, true, NOW(), NOW()),
  ('seed_gestion_plan_profesional', 'Ejemplo Profesional', 'Datos de ejemplo (solo entorno local)', 59990, 10, 2000000, true, NOW(), NOW()),
  ('seed_gestion_plan_clinica', 'Ejemplo Clínica', 'Datos de ejemplo (solo entorno local)', 119990, NULL, 6000000, true, NOW(), NOW())
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  "monthlyPrice" = EXCLUDED."monthlyPrice",
  "maxUsers" = EXCLUDED."maxUsers",
  "aiMonthlyTokenQuota" = EXCLUDED."aiMonthlyTokenQuota",
  "isActive" = EXCLUDED."isActive",
  "updatedAt" = NOW();

-- Plan y dia de cobro de las sedes de prueba (sin tocar su precio: lo define test-seed-billing.sql).
UPDATE "Clinic" SET "planId" = 'seed_gestion_plan_profesional', "billingDay" = 5, "billingMethod" = 'TRANSFER'
  WHERE id = 'seed_cm_clinic_centro';
UPDATE "Clinic" SET "planId" = 'seed_gestion_plan_basico', "billingDay" = 10, "billingMethod" = 'TRANSFER'
  WHERE id = 'seed_cm_clinic_norte';
UPDATE "Clinic" SET "planId" = 'seed_gestion_plan_clinica', "billingDay" = 15
  WHERE id = 'seed_billing_clinic_a';

-- Las fechas se guardan en UTC (como Prisma), sin depender de la zona horaria de la sesion.
-- Cobros de ejemplo del mes anterior (pagado) y del mes actual (pendiente o vencido segun el dia de cobro),
-- solo para sedes de prueba que pagan. Periodos y vencimientos en hora de Chile (12:00 del dia de cobro).
WITH chile AS (SELECT (NOW() AT TIME ZONE 'America/Santiago') AS local_now),
periods AS (
  SELECT 'prev' AS tag, date_trunc('month', local_now) - INTERVAL '1 month' AS month_start FROM chile
  UNION ALL
  SELECT 'curr', date_trunc('month', local_now) FROM chile
)
INSERT INTO "SubscriptionCharge" (id, "clinicId", period, "planName", amount, "dueDate", status, "paidAt", "createdAt", "updatedAt")
SELECT
  'seed_gestion_charge_' || c.id || '_' || p.tag,
  c.id,
  to_char(p.month_start, 'YYYY-MM'),
  c."planName",
  c."monthlyPrice",
  ((p.month_start + make_interval(days => COALESCE(c."billingDay", 1) - 1) + INTERVAL '12 hours') AT TIME ZONE 'America/Santiago') AT TIME ZONE 'UTC',
  CASE
    WHEN p.tag = 'prev' THEN 'PAID'::"SubscriptionChargeStatus"
    WHEN c."billingStatus" = 'PAST_DUE' THEN 'OVERDUE'::"SubscriptionChargeStatus"
    ELSE 'PENDING'::"SubscriptionChargeStatus"
  END,
  CASE WHEN p.tag = 'prev' THEN ((p.month_start + INTERVAL '2 days' + INTERVAL '12 hours') AT TIME ZONE 'America/Santiago') AT TIME ZONE 'UTC' END,
  NOW(),
  NOW()
FROM "Clinic" c CROSS JOIN periods p
WHERE c.id LIKE 'seed\_%' AND c."isActive" AND c."billingStatus" IN ('ACTIVE', 'PAST_DUE') AND c."monthlyPrice" > 0
ON CONFLICT ("clinicId", period) DO NOTHING;

INSERT INTO "SubscriptionPayment" (id, "clinicId", "chargeId", amount, "paidAt", method, reference, note, source, "recordedByEmail", "createdAt")
SELECT 'seed_gestion_pay_' || ch."clinicId", ch."clinicId", ch.id, ch.amount, ch."paidAt", 'TRANSFER', 'EJEMPLO-0001',
  'Pago de ejemplo (seed local)', 'MANUAL', 'admin.seed@medigest.test', NOW()
FROM "SubscriptionCharge" ch
WHERE ch.id LIKE 'seed_gestion_charge_%_prev' AND ch.status = 'PAID'
ON CONFLICT (id) DO NOTHING;

-- Consumo de IA de ejemplo del mes en curso (dias 1..hoy), por sede y funcion.
INSERT INTO "AiUsageLog" (id, "clinicId", "userId", feature, provider, model, "promptTokens", "outputTokens", "thoughtsTokens", "totalTokens", simulated, success, blocked, "usageMissing", "createdAt")
SELECT
  'seed_gestion_ai_' || c.id || '_' || f.feature || '_' || d.n,
  c.id,
  NULL,
  f.feature,
  'gemini',
  'ejemplo-seed',
  (f.base * c.factor * (1 + (d.n % 3)))::int,
  (f.base * c.factor * (1 + (d.n % 3)) / 4)::int,
  0,
  (f.base * c.factor * (1 + (d.n % 3)) * 5 / 4)::int,
  false,
  true,
  false,
  false,
  ((date_trunc('month', NOW() AT TIME ZONE 'America/Santiago') + make_interval(days => d.n - 1, hours => 11)) AT TIME ZONE 'America/Santiago') AT TIME ZONE 'UTC'
FROM (VALUES ('seed_cm_clinic_centro', 3), ('seed_cm_clinic_norte', 1)) AS c(id, factor)
CROSS JOIN (VALUES ('EVOLUTION_DRAFT', 4000), ('SUGGEST_REPLY', 2500), ('BOOKING_ASSISTANT', 1500), ('SCORE_LEAD', 800)) AS f(feature, base)
CROSS JOIN generate_series(1, GREATEST(1, EXTRACT(DAY FROM NOW() AT TIME ZONE 'America/Santiago')::int)) AS d(n)
WHERE EXISTS (SELECT 1 FROM "Clinic" x WHERE x.id = c.id);

COMMIT;
