import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { PageHead, StatusPill, View, zs } from "@/presentation/ui/zs";
import { StorageService } from "@/server/storage/StorageService";
import { StorageUsageBar } from "@/presentation/storage/StorageUsageBar";

export const metadata = { title: "Plan y facturación · Zensya" };
export const dynamic = "force-dynamic";

const STATUS = {
  TRIAL: { label: "En prueba", tone: "info" as const },
  ACTIVE: { label: "Activo", tone: "ok" as const },
  PAST_DUE: { label: "Pago pendiente", tone: "warn" as const },
  CANCELED: { label: "Cancelado", tone: "err" as const },
};

/** Plan de la sede (solo lectura). Los cambios de plan los hace el equipo de Zensya. Solo administración. */
export default async function PlanPage() {
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  const clinic = await prisma.clinic.findUnique({
    where: { id: session.clinicId },
    select: { name: true, planName: true, billingStatus: true, monthlyPrice: true, trialEndsAt: true },
  });
  const usage = await StorageService.usage(session.clinicId);
  const status = STATUS[clinic?.billingStatus ?? "TRIAL"];
  const price = clinic?.monthlyPrice ? new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(Number(clinic.monthlyPrice)) : null;
  const trialEnd = clinic?.trialEndsAt ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "long" }).format(clinic.trialEndsAt) : null;

  return (
    <View label="Plan y facturación">
      <Link href="/configuracion" className="text-[13px] font-semibold text-slate-500 hover:text-slate-900">
        ← Configuración
      </Link>
      <PageHead tag="Facturación y plan" title="Tu" accent="plan" lead="El plan de esta sede y su estado. Para cambiarlo, escríbenos y lo ajustamos." />
      <div className={`${zs.card} grid gap-5 sm:grid-cols-3`}>
        <div>
          <p className={zs.label}>Plan</p>
          <p className="mt-1 font-display text-[22px] font-bold text-slate-900">{clinic?.planName || "Sin plan asignado"}</p>
        </div>
        <div>
          <p className={zs.label}>Estado</p>
          <div className="mt-2">
            <StatusPill tone={status.tone}>{status.label}</StatusPill>
          </div>
          {clinic?.billingStatus === "TRIAL" && trialEnd ? <p className={`${zs.small} mt-2`}>La prueba termina el {trialEnd}.</p> : null}
        </div>
        <div>
          <p className={zs.label}>Valor mensual</p>
          <p className="mt-1 font-display text-[22px] font-bold text-slate-900">{price ?? "Por definir"}</p>
        </div>
      </div>
      <section className={zs.card} aria-labelledby="espacio">
        <h2 id="espacio" className="font-display text-[17px] font-bold text-slate-900">
          Espacio de almacenamiento
        </h2>
        <p className={`${zs.small} mb-4 mt-1`}>Imágenes, documentos, adjuntos y firmas guardados por esta sede. Avisamos a administración al 80 % y al 95 %.</p>
        <StorageUsageBar usage={usage} />
      </section>
      <p className={zs.small}>
        ¿Dudas con tu plan o una boleta? Escríbenos a <a className="font-semibold text-accent-strong" href="mailto:hola@zensya.cl">hola@zensya.cl</a>.
      </p>
    </View>
  );
}
