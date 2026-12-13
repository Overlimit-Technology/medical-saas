import { redirect } from "next/navigation";
import SuperAdminSystem from "@/presentation/superadmin/SuperAdminSystem";
import { requireAuthSession } from "@/server/auth/requireSession";
import { recentJobRuns } from "@/server/cron/JobRunner";
import { clinicalCryptoHealth } from "@/server/security/clinicalCanary";
import ClinicalCryptoCard from "@/presentation/superadmin/ClinicalCryptoCard";
import ReadinessCard from "@/presentation/superadmin/ReadinessCard";
import { loadReadiness } from "@/server/system/loadReadiness";
import ErrorEventsCard from "@/presentation/superadmin/ErrorEventsCard";
import { listErrorEvents } from "@/server/monitoring/errorMonitor";

export const dynamic = "force-dynamic";

export default async function SuperAdminSistemaPage() {
  const session = await requireAuthSession();
  if (!session.isSuperAdmin) {
    redirect("/inicio");
  }

  const [runs, crypto] = await Promise.all([recentJobRuns(60), clinicalCryptoHealth()]);
  const readiness = await loadReadiness(crypto);
  // Si la tabla todavía no existe (migración pendiente), la tarjeta sale vacía en vez de romper la página.
  const errors = await listErrorEvents().catch(() => []);
  return (
    <SuperAdminSystem
      runs={runs.map((r) => ({
        ...r,
        startedAt: r.startedAt.toISOString(),
        finishedAt: r.finishedAt?.toISOString() ?? null,
      }))}
    >
      <ReadinessCard groups={readiness} />
      <ErrorEventsCard events={errors} />
      <ClinicalCryptoCard health={crypto} />
    </SuperAdminSystem>
  );
}
