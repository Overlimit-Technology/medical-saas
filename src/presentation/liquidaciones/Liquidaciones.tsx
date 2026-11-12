"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, Download, Mail, RefreshCw, Save } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Field,
  Input,
  KpiCard,
  Select,
  Skeleton,
  Stepper,
  SuccessCheck,
  cn,
  formatCLP,
  useConfirm,
  useToast,
  type Step,
} from "@/presentation/ui";
import InvoiceBoard from "./InvoiceBoard";
import { useLiquidacionesViewModel } from "./LiquidacionesViewModel";

const STEPS: Step[] = [
  { key: "horas", label: "Horas", description: "Sesiones del mes" },
  { key: "ajustes", label: "Ajustes", description: "Porcentajes" },
  { key: "revisar", label: "Revisar", description: "Montos finales" },
  { key: "aprobar", label: "Aprobar", description: "Cerrar y avisar" },
];

/** Últimos 12 meses (el actual primero) para elegir el período. */
function monthOptions() {
  const out: { value: string; label: string }[] = [];
  const d = new Date();
  for (let i = 0; i < 12; i++) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    const value = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}`;
    const label = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(x);
    out.push({ value, label: label.charAt(0).toUpperCase() + label.slice(1) });
  }
  return out;
}

const pct = (n: number) => `${Number(n.toFixed(2))}%`;

/**
 * Liquidaciones (rediseño, sesión 6, hallazgo M-11): un flujo en pasos con un solo botón
 * "Siguiente": Horas → Ajustes → Revisar → Aprobar. Misma lógica y API que antes.
 */
export default function Liquidaciones() {
  const { state, actions } = useLiquidacionesViewModel();
  const toast = useToast();
  const confirm = useConfirm();
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const months = useMemo(monthOptions, []);
  const monthLabel = months.find((m) => m.value === state.month)?.label ?? state.currentMonthLabel;

  if (state.roleLoading) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-4">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  }
  if (!state.hasAccess) {
    return (
      <Card className="mx-auto max-w-3xl">
        <EmptyState title="Solo el Administrador ve las liquidaciones" />
      </Card>
    );
  }

  const next = async () => {
    // Al salir de Ajustes con cambios, se guardan primero (si hay error, no se avanza).
    if (step === 1 && state.hasUnsavedChanges) {
      if (state.clinicPercentageError || state.siiPercentageError) return;
      await actions.saveSettings();
      toast({ tone: "success", message: "Porcentajes guardados." });
    }
    if (step === 3) return;
    setStep((s) => Math.min(3, s + 1));
  };

  const closeMonth = async () => {
    const ok = await confirm({
      title: `¿Cerrar ${monthLabel} y avisar a los profesionales?`,
      message: `Se envía a cada profesional el detalle de su liquidación por correo (${state.summary.activeProfessionals} profesionales, ${formatCLP(state.summary.netAmount)} en total). Puedes volver a enviarlo si cambias algo.`,
      confirmLabel: "Cerrar mes y avisar",
    });
    if (!ok) return;
    await actions.sendEmails();
    setSent(true);
  };

  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold text-ink">Liquidaciones</h1>
          <p className="mt-1 text-sm text-ink-2">Calcula y aprueba el pago a cada profesional{state.clinicLabel ? ` de ${state.clinicLabel}` : ""}.</p>
        </div>
        <div className="flex items-center gap-2">
          <Select
            size="sm"
            wrapperClassName="w-48"
            ariaLabel="Mes"
            value={state.month}
            onChange={(v) => {
              actions.setMonth(v);
              setStep(0);
              setSent(false);
            }}
            options={months}
          />
          <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => void actions.refresh()} aria-label="Actualizar">Actualizar</Button>
        </div>
      </header>

      <Card>
        <Stepper steps={STEPS} current={step} onStepClick={(i) => setStep(i)} />
      </Card>

      {state.error ? (
        <Card><ErrorState title="No pudimos calcular las liquidaciones" description={state.error} onRetry={() => void actions.refresh()} /></Card>
      ) : state.loading ? (
        <Skeleton className="h-80 rounded-2xl" />
      ) : (
        <div key={step} className="animate-rise">
          {step === 0 ? (
            <Card padded={false} className="overflow-hidden">
              <div className="px-5 pt-5">
                <CardHeader title={`Sesiones de ${monthLabel}`} description="Atenciones cerradas de cada profesional y lo que se cobró por ellas. Toca uno para ver el detalle por tratamiento." />
              </div>
              {state.isEmptyMonth ? (
                <EmptyState compact title="Este mes no hay sesiones atendidas" description="Elige otro mes arriba o vuelve cuando haya atenciones cerradas." />
              ) : (
                <ul className="mt-3 divide-y divide-line border-t border-line">
                  {state.rows.map((r) => {
                    const isOpen = open.includes(r.doctorId);
                    return (
                      <li key={r.doctorId}>
                        <button type="button" onClick={() => toggle(r.doctorId)} aria-expanded={isOpen} className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-ink">{r.name}</p>
                            <p className="truncate text-sm text-ink-2">{r.specialty || "Profesional"}</p>
                          </div>
                          <span className="text-sm tabular-nums text-ink-2">{r.sessionCount} sesiones</span>
                          <span className="w-28 text-right font-semibold tabular-nums text-ink">{formatCLP(r.grossAmount)}</span>
                          <ChevronDown className={cn("h-4 w-4 text-ink-3 transition-transform", isOpen && "rotate-180")} aria-hidden />
                        </button>
                        {isOpen ? (
                          <div className="bg-surface-2/60 px-5 py-3">
                            {r.treatments.length === 0 ? (
                              <p className="text-sm text-ink-3">Sin detalle.</p>
                            ) : (
                              <dl className="grid gap-1.5 text-sm">
                                {r.treatments.map((t) => (
                                  <div key={t.treatmentId} className="flex justify-between gap-3">
                                    <dt className="text-ink-2">{t.name} · {t.sessionCount}</dt>
                                    <dd className="tabular-nums text-ink">{formatCLP(t.grossAmount)}</dd>
                                  </div>
                                ))}
                              </dl>
                            )}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </Card>
          ) : null}

          {step === 1 ? (
            <Card>
              <CardHeader title="Porcentajes" description="Se aplican a todos los profesionales de la sede. Los montos de Revisar se recalculan al tiro." />
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label="Retención de la clínica (%)" hint="Lo que se queda la clínica de lo cobrado." error={state.clinicPercentageError}>
                  <Input inputMode="decimal" value={state.draftClinicPercentage} onChange={(e) => actions.setDraftClinicPercentage(e.target.value)} trailing="%" />
                </Field>
                <Field label="Retención de boleta SII (%)" hint="Retención de honorarios del año." error={state.siiPercentageError}>
                  <Input inputMode="decimal" value={state.draftSiiPercentage} onChange={(e) => actions.setDraftSiiPercentage(e.target.value)} trailing="%" />
                </Field>
              </div>
              {state.saveError ? <p role="alert" className="mt-3 text-sm text-danger">{state.saveError}</p> : null}
              {state.hasUnsavedChanges ? (
                <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-ink-2">
                  <Badge tone="warning" dot>Sin guardar</Badge> Se guardan al tocar “Siguiente”.
                  <Button size="sm" variant="ghost" onClick={actions.resetSettings}>Volver a los guardados</Button>
                  <Button size="sm" variant="secondary" icon={Save} loading={state.saving} disabled={state.saveDisabled} onClick={() => void actions.saveSettings()}>Guardar ahora</Button>
                </div>
              ) : null}
            </Card>
          ) : null}

          {step === 2 ? (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiCard label="Profesionales" value={state.summary.activeProfessionals} />
                <KpiCard label="Sesiones" value={state.summary.sessions} />
                <KpiCard label="Cobrado" value={state.summary.grossAmount} format={formatCLP} />
                <KpiCard highlight label="A pagar" value={state.summary.netAmount} format={formatCLP} />
              </div>
              <Card padded={false} className="overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
                  <CardHeader title="Montos por profesional" description={`Clínica ${formatCLP(state.summary.clinicRetentionAmount)} · SII ${formatCLP(state.summary.siiRetentionAmount)}`} />
                  <Button size="sm" variant="secondary" icon={Download} onClick={actions.exportToExcel} disabled={state.isEmptyMonth}>Exportar a Excel</Button>
                </div>
                {state.isEmptyMonth ? (
                  <EmptyState compact title="No hay nada que liquidar este mes" />
                ) : (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[560px] text-sm">
                      <caption className="sr-only">Montos por profesional</caption>
                      <thead className="bg-surface-2/80 text-left text-xs uppercase tracking-wide text-ink-3">
                        <tr>
                          <th className="px-5 py-2.5 font-semibold">Profesional</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Cobrado</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Clínica</th>
                          <th className="px-3 py-2.5 text-right font-semibold">SII</th>
                          <th className="px-5 py-2.5 text-right font-semibold">A pagar</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {state.rows.map((r) => (
                          <tr key={r.doctorId}>
                            <td className="px-5 py-3"><span className="font-medium text-ink">{r.name}</span><span className="block text-xs text-ink-3">{r.sessionCount} sesiones · {pct(r.netPercentage)} neto</span></td>
                            <td className="px-3 py-3 text-right tabular-nums text-ink-2">{formatCLP(r.grossAmount)}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-ink-2">−{formatCLP(r.clinicRetentionAmount)}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-ink-2">−{formatCLP(r.siiRetentionAmount)}</td>
                            <td className="px-5 py-3 text-right font-semibold tabular-nums text-ink">{formatCLP(r.netAmount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </div>
          ) : null}

          {step === 3 ? (
            <div className="flex flex-col gap-4">
              <Card className="flex flex-col items-center gap-3 py-8 text-center">
                {sent && state.emailFeedback?.kind === "success" ? (
                  <>
                    <SuccessCheck play size={64} />
                    <h2 className="font-display text-xl font-bold text-ink">{monthLabel} cerrado</h2>
                    <p className="max-w-md text-sm text-ink-2">{state.emailFeedback.message}</p>
                  </>
                ) : (
                  <>
                    <h2 className="font-display text-xl font-bold text-ink">Cerrar {monthLabel}</h2>
                    <p className="max-w-md text-sm text-ink-2">
                      {state.summary.activeProfessionals} profesionales · {formatCLP(state.summary.netAmount)} a pagar. Cada uno recibe por correo el detalle y debe emitir su boleta.
                    </p>
                    {state.emailFeedback ? (
                      <p role="status" className={cn("max-w-md rounded-xl px-3.5 py-2.5 text-sm", state.emailFeedback.kind === "error" ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning")}>{state.emailFeedback.message}</p>
                    ) : null}
                    <Button size="lg" icon={Mail} loading={state.sendingEmails} disabled={state.isEmptyMonth} onClick={() => void closeMonth()}>Cerrar mes y avisar</Button>
                  </>
                )}
              </Card>
              <InvoiceBoard month={state.month} refreshToken={state.sendingEmails ? 1 : 0} />
            </div>
          ) : null}
        </div>
      )}

      {/* Un solo botón principal para avanzar */}
      <div className="sticky bottom-20 z-10 flex items-center justify-between gap-3 rounded-2xl border border-line bg-surface/95 px-4 py-3 shadow-card backdrop-blur md:bottom-4">
        <Button variant="ghost" icon={ArrowLeft} disabled={step === 0} onClick={() => setStep((s) => Math.max(0, s - 1))}>Atrás</Button>
        <span className="hidden text-sm text-ink-3 sm:block">Paso {step + 1} de {STEPS.length}</span>
        {step < 3 ? (
          <Button iconRight={ArrowRight} loading={state.saving} disabled={step === 1 && Boolean(state.clinicPercentageError || state.siiPercentageError)} onClick={() => void next()}>
            Siguiente
          </Button>
        ) : (
          <span className="text-sm text-ink-2">Último paso</span>
        )}
      </div>
    </div>
  );
}
