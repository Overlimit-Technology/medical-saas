import Link from "next/link";
import WhatsAppUsageCard from "@/presentation/messaging/WhatsAppUsageCard";
import { Suspense } from "react";
import SubscriptionBilling from "@/presentation/billing/SubscriptionBilling";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requireClinicSession } from "@/server/auth/requireSession";
import { PageHead, StatusPill, View, zs } from "@/presentation/ui/zs";
import { StorageService } from "@/server/storage/StorageService";
import { StorageUsageBar } from "@/presentation/storage/StorageUsageBar";
import { AI_MODULES, AI_MODULE_KEYS, FEATURES, PLANS, PLAN_KEYS, planPriceLabel, type PlanKey } from "@/lib/plans/catalog";
import { extraProfessionalsNeeded } from "@/lib/plans/entitlements";
import { getEntitlements, planUsage } from "@/server/plans/EntitlementsService";

export const metadata = { title: "Plan y facturación · Zensya" };
export const dynamic = "force-dynamic";

const STATUS = {
  TRIAL: { label: "En prueba", tone: "info" as const },
  ACTIVE: { label: "Activo", tone: "ok" as const },
  PAST_DUE: { label: "Pago pendiente", tone: "warn" as const },
  CANCELED: { label: "Cancelado", tone: "err" as const },
};

/** Plan de la sede, uso, cuota, tarjeta, cambio de plan e historial de cobros (3.5). Solo administración. */
export default async function PlanPage() {
  const session = await requireClinicSession();
  if (session.role !== "ADMIN" && !session.isSuperAdmin) redirect("/sin-acceso");
  const clinic = await prisma.clinic.findUnique({
    where: { id: session.clinicId },
    select: { name: true, planName: true, billingStatus: true, monthlyPrice: true, trialEndsAt: true },
  });
  const [usage, ent, used] = await Promise.all([StorageService.usage(session.clinicId), getEntitlements(session.clinicId), planUsage(session.clinicId)]);
  const extraPros = extraProfessionalsNeeded(ent, used.professionals);
  const limitRows = [
    {
      label: "Profesionales",
      used: used.professionals,
      limit: ent.limits.professionalsMax,
      note:
        ent.limits.professionalsIncluded === null
          ? null
          : `${ent.limits.professionalsIncluded} incluidos${extraPros ? ` · ${extraPros} adicional${extraPros === 1 ? "" : "es"}` : ""}`,
    },
    { label: "Usuarios de apoyo", used: used.supportUsers, limit: ent.limits.supportUsers, note: "Recepción y otros cargos; administración no cuenta." },
    { label: "Boxes", used: used.boxes, limit: ent.limits.boxes, note: null },
    { label: "Sedes", used: null, limit: ent.limits.sites, note: "Las sedes las crea el equipo de Zensya." },
    { label: "Boletas al mes", used: null, limit: ent.limits.receiptsPerMonth, note: "Se contarán cuando la emisión de boletas esté activa." },
  ];
  const cell = (v: boolean | string) => (v === false ? "—" : v === true ? "✓" : v);
  const modules = Array.from(new Set(FEATURES.map((f) => f.module)));
  const current: PlanKey = ent.grandfathered ? "total" : ent.planKey;
  const status = STATUS[clinic?.billingStatus ?? "TRIAL"];
  const price = clinic?.monthlyPrice
    ? new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(Number(clinic.monthlyPrice))
    : null;
  const trialEnd = clinic?.trialEndsAt
    ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "long" }).format(clinic.trialEndsAt)
    : null;

  return (
    <View label="Plan y facturación">
      <Link href="/configuracion" className="text-[13px] font-semibold text-slate-500 hover:text-slate-900">
        ← Configuración
      </Link>
      <PageHead tag="Facturación y plan" title="Tu" accent="plan" lead="El plan de esta sede, lo que usas, tu próxima cuota y tus cobros. Puedes cambiar de plan y registrar tu tarjeta aquí." />
      <div className={`${zs.card} grid gap-5 sm:grid-cols-3`}>
        <div>
          <p className={zs.label}>Plan</p>
          <p className="mt-1 font-display text-[22px] font-bold text-slate-900">{ent.planName}</p>
          {ent.grandfathered ? <p className={`${zs.small} mt-2`}>Tu sede conserva todas las funciones que tenía antes de los planes.</p> : null}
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
          <p className="mt-1 font-display text-[22px] font-bold text-slate-900">{ent.grandfathered ? (price ?? "Por definir") : planPriceLabel(PLANS[current])}</p>
        </div>
      </div>
      <Suspense fallback={null}>
        <SubscriptionBilling />
      </Suspense>
      <section className={zs.card} aria-labelledby="topes">
        <h2 id="topes" className="font-display text-[17px] font-bold text-slate-900">
          Uso de tu plan
        </h2>
        <p className={`${zs.small} mb-4 mt-1`}>Si llegas a un tope no se borra nada: lo que tienes sigue igual, solo no se puede agregar más.</p>
        <ul className="divide-y divide-slate-200/70">
          {limitRows.map((r) => {
            const over = r.used !== null && r.limit !== null && r.used >= r.limit;
            return (
              <li key={r.label} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="text-[14px] font-semibold text-slate-900">{r.label}</p>
                  {r.note ? <p className={zs.small}>{r.note}</p> : null}
                </div>
                <p className={`text-[14px] font-semibold ${over ? "text-amber-700" : "text-slate-700"}`}>
                  {r.used !== null ? `${r.used} de ` : ""}
                  {r.limit === null ? "ilimitado" : r.limit}
                  {over ? " · tope alcanzado" : ""}
                </p>
              </li>
            );
          })}
        </ul>
      </section>
      <section className={zs.card} aria-labelledby="whatsapp-uso">
        <h2 id="whatsapp-uso" className="font-display text-[17px] font-bold text-slate-900">
          Mensajes de WhatsApp
        </h2>
        <div className="mt-3">
          <WhatsAppUsageCard />
        </div>
      </section>

      <section className={zs.card} aria-labelledby="modulos-ia">
        <h2 id="modulos-ia" className="font-display text-[17px] font-bold text-slate-900">
          Módulos de IA
        </h2>
        <p className={`${zs.small} mb-4 mt-1`}>Se contratan aparte del plan.</p>
        <ul className="divide-y divide-slate-200/70">
          {AI_MODULE_KEYS.map((k) => {
            const m = ent.aiModules[k];
            const def = AI_MODULES[k];
            return (
              <li key={k} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="text-[14px] font-semibold text-slate-900">{def.label}</p>
                  <p className={zs.small}>
                    {def.soon ? "Todavía no está disponible." : `Se cobra por ${def.unit}; pide el precio a Zensya`}
                    {!m.available && !def.soon ? ` · desde ${PLANS[def.plans[0]].name}` : ""}
                  </p>
                </div>
                {def.soon ? (
                  <StatusPill tone="info">Próximamente</StatusPill>
                ) : m.active ? (
                  <StatusPill tone="ok">{def.unit === "centro" ? "Activo" : `Activo · ${m.quantity}`}</StatusPill>
                ) : m.trial ? (
                  <StatusPill tone="info">Prueba: {m.trial}</StatusPill>
                ) : (
                  <StatusPill tone="info">No contratado</StatusPill>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <section className={zs.card} aria-labelledby="comparar">
        <h2 id="comparar" className="font-display text-[17px] font-bold text-slate-900">
          Qué incluye cada plan
        </h2>
        <p className={`${zs.small} mb-3 mt-1`}>
          {PLAN_KEYS.map((p) => `${PLANS[p].name} ${planPriceLabel(PLANS[p])}`).join(" · ")} al mes. WhatsApp viene en todos los planes; Instagram y
          Messenger cuestan $5.000 + IVA por canal al mes en Esencial y Consulta, y vienen incluidos en Plus y Total.
        </p>
        {modules.map((mod) => (
          <details key={mod} className="border-t border-slate-200/70 py-2">
            <summary className="cursor-pointer text-[14px] font-semibold text-slate-900">{mod}</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="text-slate-500">
                    <th className="py-1.5 pr-3 font-medium">Funcionalidad</th>
                    {PLAN_KEYS.map((p) => (
                      <th key={p} className={`py-1.5 pr-3 font-medium ${p === current ? "text-accent-strong" : ""}`}>
                        {PLANS[p].name}
                        {p === current ? " (tu plan)" : ""}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {FEATURES.filter((f) => f.module === mod).map((f) => (
                    <tr key={f.key} className="border-t border-slate-100 align-top">
                      <td className="py-1.5 pr-3 text-slate-900">
                        {f.label}
                        {f.soon ? (
                          <span className="ml-2 align-middle">
                            <StatusPill tone="info">Próximamente</StatusPill>
                          </span>
                        ) : null}
                      </td>
                      {PLAN_KEYS.map((p) => (
                        <td key={p} className={`py-1.5 pr-3 ${f.soon ? "text-slate-400" : p === current ? "font-semibold text-slate-900" : "text-slate-600"}`}>
                          {cell(f[p])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        ))}
      </section>
      <section className={zs.card} aria-labelledby="espacio">
        <h2 id="espacio" className="font-display text-[17px] font-bold text-slate-900">
          Espacio de almacenamiento
        </h2>
        <p className={`${zs.small} mb-4 mt-1`}>Imágenes, documentos, adjuntos, firmas, logos y portadas guardados por esta sede. Avisamos a administración al 80 % y al 95 %.</p>
        <StorageUsageBar usage={usage} />
      </section>
      <p className={zs.small}>
        ¿Dudas con tu plan o una boleta? Escríbenos a{" "}
        <a className="font-semibold text-accent-strong" href="mailto:hola@zensya.cl">
          hola@zensya.cl
        </a>
        .
      </p>
    </View>
  );
}
