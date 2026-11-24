"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ChevronRight, LogIn } from "lucide-react";
import type { AiQuotaDto, ClientProfileDto } from "@/server/super-admin/gestion/dto";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { api, clp } from "../dashboard/format";
import { btnDanger, btnGhost, btnPrimary } from "../dashboard/ui";
import ClientStatusBadge from "./ClientStatusBadge";
import AdjustAiQuotaDialog from "./dialogs/AdjustAiQuotaDialog";
import ChangePlanDialog from "./dialogs/ChangePlanDialog";
import ExtendTrialDialog from "./dialogs/ExtendTrialDialog";
import ReactivateClientDialog from "./dialogs/ReactivateClientDialog";
import RecordPaymentDialog from "./dialogs/RecordPaymentDialog";
import SuspendClientDialog from "./dialogs/SuspendClientDialog";
import { ErrorBox, LoadingRows } from "./GestionUi";
import { CLIENT_TABS, SUSPENSION_REASON_LABEL, chileDate, initialsOf, type ClientTab } from "./labels";
import ClientActivityTab from "./tabs/ClientActivityTab";
import ClientAiTab from "./tabs/ClientAiTab";
import ClientModulesTab from "./tabs/ClientModulesTab";
import ClientPaymentsTab from "./tabs/ClientPaymentsTab";
import ClientSummaryTab from "./tabs/ClientSummaryTab";
import ClientUsersTab, { type ClientUser } from "./tabs/ClientUsersTab";

type Detail = { profile: ClientProfileDto | null; users: ClientUser[] };
type Dialog = "payment" | "plan" | "suspend" | "reactivate" | "trial" | "ai" | null;

export default function ClientProfile({ clinicId, initialTab }: { clinicId: string; initialTab: ClientTab }) {
  const router = useRouter();
  const pathname = usePathname();
  const confirm = useConfirm();
  const toast = useToast();
  const [tab, setTab] = useState<ClientTab>(initialTab);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<Detail>(`/api/super-admin/clinics/${encodeURIComponent(clinicId)}`);
      if (!res.profile) throw new Error("No se pudo armar la ficha del cliente. Intenta de nuevo.");
      setDetail({ profile: res.profile, users: res.users });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar el cliente.");
    } finally {
      setLoading(false);
    }
  }, [clinicId]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectTab = (next: ClientTab, focus = false) => {
    setTab(next);
    router.replace(next === "resumen" ? pathname : `${pathname}?tab=${next}`, { scroll: false });
    if (focus) tabRefs.current[CLIENT_TABS.findIndex((t) => t.key === next)]?.focus();
  };

  const onTabKey = (e: React.KeyboardEvent, index: number) => {
    const last = CLIENT_TABS.length - 1;
    const to =
      e.key === "ArrowRight" ? (index === last ? 0 : index + 1)
      : e.key === "ArrowLeft" ? (index === 0 ? last : index - 1)
      : e.key === "Home" ? 0
      : e.key === "End" ? last
      : null;
    if (to === null) return;
    e.preventDefault();
    selectTab(CLIENT_TABS[to].key, true);
  };

  // Tras una accion: recarga la cabecera y las pestanas que dependen de ella.
  const afterAction = useCallback(() => {
    setDialog(null);
    setRefreshKey((k) => k + 1);
    void load();
  }, [load]);

  const onAiChanged = (ai: AiQuotaDto) => {
    setDetail((d) => (d?.profile ? { ...d, profile: { ...d.profile, ai } } : d));
    setRefreshKey((k) => k + 1);
  };

  const convertTrial = async (p: ClientProfileDto) => {
    const price = p.subscription.monthlyPrice;
    const ok = await confirm({
      title: `¿Convertir la prueba de ${p.clinic.name}?`,
      message:
        price && price > 0
          ? `Pasa a Activo y empieza a pagar ${clp(price)} al mes desde hoy.`
          : "Este cliente no tiene precio mensual: cámbiale el plan antes de convertir la prueba.",
      confirmLabel: "Convertir en suscripción",
    });
    if (!ok) return;
    try {
      await api(`/api/super-admin/clinics/${encodeURIComponent(p.clinic.id)}/action`, {
        method: "POST",
        json: { action: "end_trial", outcome: "convert" },
      });
      toast({ message: `${p.clinic.name} ahora es cliente activo.`, tone: "success" });
      afterAction();
    } catch (err) {
      toast({ message: err instanceof Error ? err.message : "No se pudo convertir la prueba.", tone: "error" });
    }
  };

  const breadcrumb = (name: string | null) => (
    <nav aria-label="Ruta" className="flex items-center gap-1 text-sm text-ink-2">
      <Link href="/super-admin/clientes" className="font-medium text-accent-strong hover:underline">
        Clientes
      </Link>
      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
      <span aria-current="page" className="truncate text-ink">
        {name ?? "Cliente"}
      </span>
    </nav>
  );

  if (!detail?.profile) {
    return (
      <div className="space-y-4">
        {breadcrumb(null)}
        {error ? <ErrorBox message={error} onRetry={() => void load()} /> : <LoadingRows rows={6} label="Cargando cliente" />}
      </div>
    );
  }

  const p = detail.profile;
  const c = p.clinic;
  const ref = { id: c.id, name: c.name };
  const suspended = !c.isActive;
  const next = p.subscription.nextCharge;
  const tabId = (key: ClientTab) => `client-tab-${key}`;
  const panelId = (key: ClientTab) => `client-panel-${key}`;

  return (
    <div className={`space-y-5 ${loading ? "opacity-80" : ""}`}>
      {breadcrumb(c.name)}

      <section className="rounded-xl border border-line bg-surface shadow-sm">
        <div className="flex flex-col gap-4 p-5 xl:flex-row xl:items-start xl:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-accent-soft text-base font-bold text-accent-strong"
              aria-hidden="true"
            >
              {initialsOf(c.name)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-semibold text-ink">{c.name}</h1>
                <ClientStatusBadge status={c.status} label={c.statusLabel} />
              </div>
              <p className="mt-1 text-sm text-ink-2">
                {[
                  c.city,
                  p.subscription.plan.name ? `Plan ${p.subscription.plan.name}` : "Sin plan",
                  `Cliente desde ${chileDate(c.createdAt)}`,
                  c.taxId ? `RUT ${c.taxId}` : "Sin RUT",
                ].join(" · ")}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} onClick={() => setDialog("payment")}>
              Registrar pago
            </button>
            <button type="button" className={btnGhost} onClick={() => setDialog("plan")}>
              Cambiar plan
            </button>
            {c.status === "EN_PRUEBA" && (
              <>
                <button type="button" className={btnGhost} onClick={() => setDialog("trial")}>
                  Extender prueba
                </button>
                <button type="button" className={btnGhost} onClick={() => void convertTrial(p)}>
                  Convertir
                </button>
              </>
            )}
            <span className="relative inline-flex">
              <button
                type="button"
                className={btnGhost}
                disabled
                aria-disabled="true"
                aria-describedby="soporte-pronto"
                title="Próximamente"
              >
                <LogIn className="h-4 w-4" />
                Entrar como soporte
              </button>
              <span
                id="soporte-pronto"
                className="pointer-events-none absolute -right-1 -top-2 rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-ink-2 ring-1 ring-line"
              >
                Próximamente
              </span>
            </span>
            {suspended ? (
              <button type="button" className={btnPrimary} onClick={() => setDialog("reactivate")}>
                Reactivar cliente
              </button>
            ) : (
              <button type="button" className={btnDanger} onClick={() => setDialog("suspend")}>
                Suspender cliente
              </button>
            )}
          </div>
        </div>

        {suspended && (
          <div className="mx-5 mb-4 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger" role="status">
            <b>{c.statusLabel === "Cancelado" ? "Cliente cancelado" : "Cliente suspendido"}</b>
            {c.suspension ? (
              <>
                {" "}desde el {chileDate(c.suspension.at)}
                {c.suspension.reason ? ` · ${SUSPENSION_REASON_LABEL[c.suspension.reason]}` : ""}
                {c.suspension.note ? <span className="block text-danger/90">Nota: {c.suspension.note}</span> : null}
              </>
            ) : (
              ". Sus usuarios no pueden entrar."
            )}
          </div>
        )}

        <div role="tablist" aria-label="Secciones del cliente" className="flex gap-1 overflow-x-auto border-t border-line px-3">
          {CLIENT_TABS.map((t, i) => {
            const selected = tab === t.key;
            return (
              <button
                key={t.key}
                ref={(el) => {
                  tabRefs.current[i] = el;
                }}
                id={tabId(t.key)}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={panelId(t.key)}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(t.key)}
                onKeyDown={(e) => onTabKey(e, i)}
                className={`-mb-px whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${
                  selected ? "border-[#0e88ab] text-[#0b7897]" : "border-transparent text-ink-2 hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </section>

      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} tabIndex={0} className="focus:outline-none">
        {tab === "resumen" && <ClientSummaryTab profile={p} onAdjustAi={() => setDialog("ai")} />}
        {tab === "pagos" && <ClientPaymentsTab clinicId={c.id} refreshKey={refreshKey} onRecordPayment={() => setDialog("payment")} />}
        {tab === "ia" && <ClientAiTab clinic={ref} refreshKey={refreshKey} onAdjust={() => setDialog("ai")} onAiChanged={onAiChanged} />}
        {tab === "usuarios" && <ClientUsersTab clinic={ref} users={detail.users} maxUsers={p.usage.maxUsers} />}
        {tab === "modulos" && <ClientModulesTab clinicId={c.id} />}
        {tab === "actividad" && <ClientActivityTab clinicId={c.id} refreshKey={refreshKey} />}
      </div>

      {dialog === "payment" && (
        <RecordPaymentDialog
          clinic={ref}
          defaultAmount={next?.amount ?? p.subscription.monthlyPrice ?? undefined}
          defaultPeriod={next?.dueDate ? next.dueDate.slice(0, 7) : undefined}
          suspended={suspended}
          onClose={() => setDialog(null)}
          onDone={afterAction}
        />
      )}
      {dialog === "plan" && (
        <ChangePlanDialog
          clinic={{ ...ref, planId: p.subscription.plan.id, monthlyPrice: p.subscription.monthlyPrice }}
          onClose={() => setDialog(null)}
          onDone={afterAction}
        />
      )}
      {dialog === "suspend" && (
        <SuspendClientDialog
          clinic={ref}
          defaultReason={c.status === "PAGO_VENCIDO" ? "FALTA_PAGO" : "OTRO"}
          onClose={() => setDialog(null)}
          onDone={afterAction}
        />
      )}
      {dialog === "reactivate" && (
        <ReactivateClientDialog
          clinic={{ ...ref, nextChargeDueDate: next?.dueDate ?? null }}
          onClose={() => setDialog(null)}
          onDone={afterAction}
        />
      )}
      {dialog === "trial" && (
        <ExtendTrialDialog clinic={{ ...ref, trialEndsAt: c.trialEndsAt }} onClose={() => setDialog(null)} onDone={afterAction} />
      )}
      {dialog === "ai" && (
        <AdjustAiQuotaDialog
          clinic={ref}
          ai={p.ai}
          onClose={() => setDialog(null)}
          onDone={(ai) => {
            setDialog(null);
            onAiChanged(ai);
          }}
        />
      )}
    </div>
  );
}
