import { Suspense } from "react";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { AI_MODULES, AI_MODULE_KEYS, PLANS, planPriceLabel, type PlanKey } from "@/lib/plans/catalog";
import { extraProfessionalsNeeded } from "@/lib/plans/entitlements";
import { formatBytes } from "@/lib/storage/storageLimits";
import PlanSettings, { type PlanInfo } from "@/presentation/settings/pages/PlanSettings";
import { requireClinicSession } from "@/server/auth/requireSession";
import { getEntitlements, planUsage } from "@/server/plans/EntitlementsService";
import { StorageService } from "@/server/storage/StorageService";

export const metadata = { title: "Mi plan de Zensya · Zensya" };
export const dynamic = "force-dynamic";

/** Plan de la sede, lo que usa y sus cobros. Solo administración. */
export default async function PlanPage() {
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  const [clinic, storage, ent, used] = await Promise.all([
    prisma.clinic.findUnique({ where: { id: session.clinicId }, select: { billingStatus: true, monthlyPrice: true, trialEndsAt: true } }),
    StorageService.usage(session.clinicId),
    getEntitlements(session.clinicId),
    planUsage(session.clinicId),
  ]);
  const extra = extraProfessionalsNeeded(ent, used.professionals);
  const current: PlanKey = ent.grandfathered ? "total" : ent.planKey;
  const status = clinic?.billingStatus ?? "TRIAL";
  const plan: PlanInfo = {
    planName: ent.planName,
    current,
    grandfathered: ent.grandfathered,
    status,
    trialEnd: status === "TRIAL" && clinic?.trialEndsAt ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "long" }).format(clinic.trialEndsAt) : null,
    price: ent.grandfathered ? (clinic?.monthlyPrice ? `$${Number(clinic.monthlyPrice).toLocaleString("es-CL")}` : "Por definir") : planPriceLabel(PLANS[current]),
    meters: [
      { label: "Profesionales", used: used.professionals, limit: ent.limits.professionalsMax, note: extra ? `${ent.limits.professionalsIncluded} vienen en el plan y ${extra} ${extra === 1 ? "es adicional" : "son adicionales"}` : undefined },
      { label: "Recepción y otros cargos", used: used.supportUsers, limit: ent.limits.supportUsers },
      { label: "Boxes", used: used.boxes, limit: ent.limits.boxes },
      { label: "Espacio para archivos", used: storage.usedBytes, limit: storage.limitBytes, text: `${formatBytes(storage.usedBytes)} de ${formatBytes(storage.limitBytes)}` },
    ],
    ai: AI_MODULE_KEYS.filter((k) => ent.aiModules[k].active && !AI_MODULES[k].soon).map((k) => AI_MODULES[k].label),
  };
  return (
    <Suspense fallback={null}>
      <PlanSettings plan={plan} />
    </Suspense>
  );
}
