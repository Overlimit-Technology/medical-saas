import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { AI_MODULE_KEYS, FEATURES, PLANS, PLAN_KEYS } from "@/lib/plans/catalog";
import { AuditService } from "@/server/audit/AuditService";
import { getEntitlements, invalidateEntitlements, loadSubscription, planUsage } from "@/server/plans/EntitlementsService";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";

export const dynamic = "force-dynamic";

const limitValue = z.number().int().min(0).max(100_000).nullable();
const schema = z
  .object({
    planKey: z.enum(PLAN_KEYS as [string, ...string[]]),
    grandfathered: z.boolean(),
    extraProfessionals: z.number().int().min(0).max(500),
    extraSites: z.number().int().min(0).max(100),
    aiModules: z.record(z.enum(AI_MODULE_KEYS as [string, ...string[]]), z.number().int().min(0).max(500)).default({}),
    overrides: z
      .object({
        limits: z.record(z.enum(["professionalsMax", "supportUsers", "sites", "boxes", "receiptsPerMonth"]), limitValue).optional(),
        features: z.record(z.string().max(40), z.boolean()).optional(),
      })
      .strict()
      .default({}),
    notes: z.string().trim().max(500).nullable().optional(),
  })
  .strict();

async function view(clinicId: string) {
  const [sub, entitlements, usage] = await Promise.all([
    prisma.clinicSubscription.findUnique({ where: { clinicId } }),
    getEntitlements(clinicId),
    planUsage(clinicId),
  ]);
  return { subscription: sub ? { ...sub, createdAt: sub.createdAt.toISOString(), updatedAt: sub.updatedAt.toISOString() } : null, entitlements, usage };
}

// GET /api/super-admin/clinics/:id/subscription -> PS03: plan de la sede, lo permitido y su uso.
export async function GET(_req: Request, props: { params: Promise<{ clinicId: string }> }) {
  const params = await props.params;
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const clinic = await prisma.clinic.findUnique({ where: { id: params.clinicId }, select: { id: true } });
  if (!clinic) return jsonError("Sede no encontrada.", 404);
  return NextResponse.json({ ok: true, item: await view(params.clinicId) });
}

// PUT /api/super-admin/clinics/:id/subscription -> cambia plan, adicionales, módulos de IA y excepciones.
export async function PUT(req: Request, props: { params: Promise<{ clinicId: string }> }) {
  const params = await props.params;
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError("Datos inválidos.", 400);
  const d = parsed.data;
  const unknownFeature = Object.keys(d.overrides.features ?? {}).find((k) => !FEATURES.some((f) => f.key === k));
  if (unknownFeature) return jsonError(`Funcionalidad desconocida: ${unknownFeature}.`, 400);
  const clinic = await prisma.clinic.findUnique({ where: { id: params.clinicId }, select: { id: true, name: true } });
  if (!clinic) return jsonError("Sede no encontrada.", 404);

  const before = await loadSubscription(params.clinicId);
  const planName = PLANS[d.planKey as keyof typeof PLANS].name;
  const data = {
    planKey: d.planKey,
    grandfathered: d.grandfathered,
    extraProfessionals: d.extraProfessionals,
    extraSites: d.extraSites,
    aiModules: d.aiModules,
    overrides: d.overrides,
    notes: d.notes ?? null,
    updatedById: g.actor.userId,
  };
  await prisma.$transaction([
    prisma.clinicSubscription.upsert({ where: { clinicId: params.clinicId }, update: data, create: { clinicId: params.clinicId, ...data } }),
    // El nombre del plan sigue a la suscripción (lo usan PS04 y el panel de facturación).
    prisma.clinic.update({ where: { id: params.clinicId }, data: { planName } }),
  ]);
  invalidateEntitlements(params.clinicId);

  await AuditService.log(
    "SUPERADMIN_CLINIC_PLAN_UPDATE",
    g.actor.email,
    JSON.stringify({
      clinicId: clinic.id,
      clinicName: clinic.name,
      from: { planKey: before.planKey, grandfathered: before.grandfathered },
      to: {
        planKey: d.planKey,
        grandfathered: d.grandfathered,
        extraProfessionals: d.extraProfessionals,
        extraSites: d.extraSites,
        aiModules: d.aiModules,
        overrides: d.overrides,
      },
    }),
  );
  return NextResponse.json({ ok: true, item: await view(params.clinicId) });
}
