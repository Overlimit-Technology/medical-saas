"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Copy } from "lucide-react";
import type { EmailDeliveryStatus, PaymentMethod, PlanDto } from "@/server/super-admin/gestion/dto";
import Select from "@/presentation/common/Select";
import { api, clp } from "../dashboard/format";
import { Field, Modal, btnGhost, btnPrimary } from "../dashboard/ui";
import { CheckRow, ErrorNote } from "./dialogs/DialogParts";
import { ErrorBox, pageInputClass } from "./GestionUi";
import { EMAIL_STATUS_TEXT, PAYMENT_METHOD_OPTIONS, chileDate, formatTokens } from "./labels";

type Created = {
  clinic: { id: string; name: string };
  admin: { id: string; email: string };
  temporaryPassword: string;
  welcomeEmail: EmailDeliveryStatus | null;
};

const DAY_MS = 86_400_000;
const MANUAL = "__manual__";

function Block({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <fieldset className="rounded-xl border border-line bg-surface p-5 shadow-sm">
      <legend className="flex items-center gap-2 px-1 text-base font-semibold text-ink">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-accent-soft text-xs font-bold text-accent-strong" aria-hidden="true">
          {n}
        </span>
        {title}
      </legend>
      <div className="mt-2 space-y-4">{children}</div>
    </fieldset>
  );
}

function SelectField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="block text-sm">
      <span className="mb-1 block font-medium text-slate-700">{label}</span>
      {children}
    </div>
  );
}

// Crear cliente (artboard Crear cliente): clinica + administrador inicial + plan + prueba, en un solo paso.
export default function NewClientForm() {
  const router = useRouter();
  const [plans, setPlans] = useState<PlanDto[] | null>(null);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: "",
    taxId: "",
    city: "",
    phone: "",
    email: "",
    planId: "",
    planName: "",
    monthlyPrice: "",
    billingStatus: "TRIAL" as "TRIAL" | "ACTIVE",
    trialDays: "14",
    billingMethod: "TRANSFER" as PaymentMethod,
    firstName: "",
    lastName: "",
    adminEmail: "",
    sendWelcomeEmail: true,
    clinicalAiEnabled: false,
    aiQuota: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Created | null>(null);
  const [copied, setCopied] = useState(false);

  const loadPlans = () => {
    setPlansError(null);
    setPlans(null);
    api<{ plans: PlanDto[] }>("/api/super-admin/plans")
      .then((res) => {
        const active = res.plans.filter((p) => p.isActive);
        setPlans(active);
        setForm((f) => {
          if (f.planId) return f;
          const first = active[0];
          return first
            ? { ...f, planId: first.id, aiQuota: first.aiMonthlyTokenQuota === null ? "" : String(first.aiMonthlyTokenQuota) }
            : { ...f, planId: MANUAL };
        });
      })
      .catch((err) => setPlansError(err instanceof Error ? err.message : "No se pudieron cargar los planes."));
  };

  useEffect(loadPlans, []);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((f) => ({ ...f, [key]: value }));
  const text = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value as never);

  const plan = plans?.find((p) => p.id === form.planId) ?? null;
  const manual = form.planId === MANUAL;

  const pickPlan = (id: string) => {
    const p = plans?.find((x) => x.id === id);
    setForm((f) => ({
      ...f,
      planId: id,
      aiQuota: p ? (p.aiMonthlyTokenQuota === null ? "" : String(p.aiMonthlyTokenQuota)) : f.aiQuota,
    }));
  };

  const trialDays = Number(form.trialDays);
  const firstCharge = useMemo(() => {
    if (form.billingStatus === "ACTIVE") return new Date().toISOString();
    if (!Number.isInteger(trialDays) || trialDays < 1) return null;
    return new Date(Date.now() + trialDays * DAY_MS).toISOString();
  }, [form.billingStatus, trialDays]);

  const price = manual ? (form.monthlyPrice.trim() === "" ? null : Number(form.monthlyPrice.replace(/[.\s$]/g, ""))) : plan?.monthlyPrice ?? null;
  const quotaRaw = form.aiQuota.replace(/[.\s]/g, "");
  const quotaValue = quotaRaw === "" ? null : Number(quotaRaw);
  const planQuota = plan?.aiMonthlyTokenQuota ?? null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!form.planId) return setError("Elige un plan o la opción de precio manual.");
    if (manual && price !== null && (!Number.isInteger(price) || price < 0)) return setError("El precio debe ser un número entero en CLP.");
    if (form.billingStatus === "ACTIVE" && !(price && price > 0)) return setError("Un cliente activo desde hoy necesita precio mensual.");
    if (form.billingStatus === "TRIAL" && (!Number.isInteger(trialDays) || trialDays < 1 || trialDays > 90)) {
      return setError("Los días de prueba deben estar entre 1 y 90.");
    }
    if (quotaValue !== null && (!Number.isInteger(quotaValue) || quotaValue < 0)) {
      return setError("La cuota de IA debe ser un número entero de tokens (o quedar vacía).");
    }
    setBusy(true);
    try {
      const res = await api<Created>("/api/super-admin/clinics", {
        method: "POST",
        json: {
          name: form.name.trim(),
          city: form.city.trim(),
          taxId: form.taxId.trim() || null,
          phone: form.phone.trim() || null,
          email: form.email.trim() || null,
          billingStatus: form.billingStatus,
          trialDays: form.billingStatus === "TRIAL" ? trialDays : 14,
          billingMethod: form.billingMethod,
          ...(manual
            ? { planId: null, planName: form.planName.trim() || null, monthlyPrice: price }
            : { planId: form.planId }),
          // Solo se guarda una cuota propia si difiere de la del plan.
          ...(quotaValue !== (manual ? null : planQuota) ? { aiTokenQuotaOverride: quotaValue } : {}),
          ...(form.clinicalAiEnabled ? { clinicalAiEnabled: true } : {}),
          sendWelcomeEmail: form.sendWelcomeEmail,
          admin: { email: form.adminEmail.trim(), firstName: form.firstName.trim(), lastName: form.lastName.trim() },
        },
      });
      setCreated(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear el cliente.");
    } finally {
      setBusy(false);
    }
  };

  const goToProfile = () => {
    if (created) router.push(`/super-admin/clientes/${encodeURIComponent(created.clinic.id)}`);
  };

  const adminName = `${form.firstName} ${form.lastName}`.trim();

  return (
    <div className="space-y-5">
      <nav aria-label="Ruta" className="flex items-center gap-1 text-sm text-ink-2">
        <Link href="/super-admin/clientes" className="font-medium text-accent-strong hover:underline">
          Clientes
        </Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        <span aria-current="page" className="text-ink">
          Nuevo cliente
        </span>
      </nav>
      <header>
        <h1 className="text-3xl font-semibold text-ink">Crear cliente</h1>
        <p className="mt-2 max-w-2xl text-sm text-ink-2">
          En un solo paso queda creada la clínica, su administrador y su plan. El administrador recibe una clave temporal que
          debe cambiar al entrar.
        </p>
      </header>

      <form onSubmit={submit} aria-label="Formulario de nuevo cliente" className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <Block n={1} title="Datos de la clínica">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nombre de la clínica">
                <input className={pageInputClass} value={form.name} onChange={text("name")} required minLength={2} maxLength={120} autoComplete="organization" />
              </Field>
              <Field label="RUT de la empresa" hint="Opcional. Ej.: 76.123.456-7">
                <input className={pageInputClass} value={form.taxId} onChange={text("taxId")} maxLength={20} />
              </Field>
              <Field label="Ciudad">
                <input className={pageInputClass} value={form.city} onChange={text("city")} required maxLength={80} />
              </Field>
              <Field label="Teléfono de contacto" hint="Opcional.">
                <input className={pageInputClass} type="tel" value={form.phone} onChange={text("phone")} maxLength={30} />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Correo de contacto de la clínica" hint="Opcional. Se usa si la clínica no tiene administrador activo.">
                  <input className={pageInputClass} type="email" value={form.email} onChange={text("email")} maxLength={160} />
                </Field>
              </div>
            </div>
          </Block>

          <Block n={2} title="Plan y cobro">
            {plansError ? (
              <ErrorBox message={plansError} onRetry={loadPlans} />
            ) : plans === null ? (
              <p className="text-sm text-ink-2" role="status">
                Cargando planes...
              </p>
            ) : (
              <div role="radiogroup" aria-label="Plan" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {plans.length === 0 && (
                  <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning sm:col-span-2 xl:col-span-3">
                    Aún no hay planes activos.{" "}
                    <Link href="/super-admin/planes" className="font-semibold underline">
                      Crea los planes
                    </Link>{" "}
                    o ingresa un precio manual para este cliente.
                  </p>
                )}
                {[...plans.map((p) => ({ id: p.id, p })), { id: MANUAL, p: null as PlanDto | null }].map(({ id, p }) => {
                  const on = form.planId === id;
                  return (
                    <label
                      key={id}
                      className={`flex cursor-pointer flex-col gap-1 rounded-xl border p-3 text-sm transition focus-within:ring-2 focus-within:ring-accent/40 ${
                        on ? "border-accent-strong bg-accent-soft" : "border-line bg-white/70 hover:bg-white"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <strong className="text-ink">{p ? p.name : "Precio manual"}</strong>
                        <input
                          type="radio"
                          name="plan"
                          value={id}
                          checked={on}
                          onChange={() => pickPlan(id)}
                          className="h-4 w-4 accent-[#0e88ab]"
                        />
                      </span>
                      {p ? (
                        <>
                          <span className="whitespace-nowrap text-lg font-semibold text-ink">
                            {clp(p.monthlyPrice)}
                            <span className="text-xs font-normal text-ink-2"> / mes</span>
                          </span>
                          <span className="text-xs text-ink-2">
                            {p.maxUsers !== null ? `${p.maxUsers} usuarios` : "Usuarios sin límite"} ·{" "}
                            {p.aiMonthlyTokenQuota !== null ? `IA ${formatTokens(p.aiMonthlyTokenQuota)}` : "IA sin cuota"}
                          </span>
                        </>
                      ) : (
                        <span className="text-xs text-ink-2">Sin plan del catálogo: defines el nombre y el precio a mano.</span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}

            {manual && (
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Nombre del plan (opcional)">
                  <input className={pageInputClass} value={form.planName} onChange={text("planName")} maxLength={60} />
                </Field>
                <Field label="Precio mensual (CLP)" hint="Obligatorio si empieza activo.">
                  <input className={pageInputClass} inputMode="numeric" value={form.monthlyPrice} onChange={text("monthlyPrice")} />
                </Field>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              <SelectField label="Cómo empieza">
                <Select
                  className="!border-line !bg-white"
                  ariaLabel="Cómo empieza"
                  value={form.billingStatus}
                  onChange={(v) => set("billingStatus", v as "TRIAL" | "ACTIVE")}
                  options={[
                    { value: "TRIAL", label: "Prueba gratuita" },
                    { value: "ACTIVE", label: "Activo desde hoy" },
                  ]}
                />
              </SelectField>
              {form.billingStatus === "TRIAL" && (
                <Field label="Días de prueba" hint="Entre 1 y 90.">
                  <input className={pageInputClass} type="number" min={1} max={90} value={form.trialDays} onChange={text("trialDays")} required />
                </Field>
              )}
              <SelectField label="Forma de pago">
                <Select
                  className="!border-line !bg-white"
                  ariaLabel="Forma de pago"
                  value={form.billingMethod}
                  onChange={(v) => set("billingMethod", v as PaymentMethod)}
                  options={PAYMENT_METHOD_OPTIONS}
                />
              </SelectField>
            </div>
          </Block>

          <Block n={3} title="Administrador inicial">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nombre">
                <input className={pageInputClass} value={form.firstName} onChange={text("firstName")} required maxLength={80} autoComplete="off" />
              </Field>
              <Field label="Apellido">
                <input className={pageInputClass} value={form.lastName} onChange={text("lastName")} required maxLength={80} autoComplete="off" />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Correo" hint="Será su usuario para entrar. No puede estar usado por otra cuenta.">
                  <input className={pageInputClass} type="email" value={form.adminEmail} onChange={text("adminEmail")} required maxLength={160} autoComplete="off" />
                </Field>
              </div>
            </div>
            <CheckRow checked={form.sendWelcomeEmail} onChange={(v) => set("sendWelcomeEmail", v)}>
              Enviar correo de bienvenida con su clave temporal (deberá cambiarla al entrar)
            </CheckRow>
          </Block>

          <Block n={4} title="Módulos y cuota de IA">
            <CheckRow checked={form.clinicalAiEnabled} onChange={(v) => set("clinicalAiEnabled", v)}>
              Activar IA en fichas clínicas (borrador de evolución y dictado por voz)
            </CheckRow>
            <p className="text-xs text-ink-2">
              Los demás módulos (agenda, CRM, caja, portal, reserva online) se habilitan con los permisos de cada usuario y
              la configuración de la sede.
            </p>
            <Field
              label="Cuota mensual de IA (tokens)"
              hint={
                manual
                  ? "Vacía = sin cuota. La IA nunca se bloquea salvo que configures la regla Pausar."
                  : `Viene del plan (${planQuota === null ? "sin cuota" : formatTokens(planQuota)}); se puede cambiar por cliente.`
              }
            >
              <input className={pageInputClass} inputMode="numeric" value={form.aiQuota} onChange={text("aiQuota")} placeholder="Sin cuota" />
            </Field>
          </Block>
        </div>

        <aside className="h-fit space-y-4 rounded-xl border border-line bg-surface p-5 shadow-sm xl:sticky xl:top-4" aria-label="Resumen del nuevo cliente">
          <h2 className="text-base font-semibold text-ink">Resumen</h2>
          <dl className="divide-y divide-line text-sm">
            {[
              { label: "Clínica", value: form.name.trim() || "—" },
              { label: "Plan", value: manual ? form.planName.trim() || "Precio manual" : plan?.name ?? "—" },
              { label: "Precio mensual", value: price !== null && Number.isFinite(price) ? clp(price) : "—" },
              {
                label: "Empieza",
                value: form.billingStatus === "TRIAL" ? `Prueba de ${Number.isInteger(trialDays) ? trialDays : "—"} días` : "Activo desde hoy",
              },
              { label: "Primer cobro", value: firstCharge ? chileDate(firstCharge) : "—" },
              { label: "Administrador", value: adminName || "—" },
              { label: "Cuota de IA", value: quotaValue === null ? "Sin cuota" : `${formatTokens(quotaValue)} tokens` },
            ].map((it) => (
              <div key={it.label} className="flex items-baseline justify-between gap-3 py-2">
                <dt className="text-ink-2">{it.label}</dt>
                <dd className="min-w-0 truncate text-right font-medium text-ink">{it.value}</dd>
              </div>
            ))}
          </dl>
          <ErrorNote error={error} />
          <button type="submit" className={`${btnPrimary} w-full`} disabled={busy || !plans}>
            {busy ? "Creando..." : "Crear cliente"}
          </button>
          <Link href="/super-admin/clientes" className={`${btnGhost} w-full`}>
            Cancelar
          </Link>
          <p className="text-xs text-ink-3">Quedará registrado en el historial del cliente quién lo creó y cuándo.</p>
        </aside>
      </form>

      {created && (
        <Modal title="Cliente creado" onClose={goToProfile}>
          <div className="space-y-3 text-sm text-ink-2">
            <p>
              Se creó <b className="text-ink">{created.clinic.name}</b> con el administrador <b className="text-ink">{created.admin.email}</b>.
            </p>
            {created.welcomeEmail && (
              <p className={created.welcomeEmail === "FALLIDO" ? "text-danger" : ""}>
                Bienvenida: {EMAIL_STATUS_TEXT[created.welcomeEmail] ?? created.welcomeEmail}
              </p>
            )}
            <div className="rounded-lg border border-warning/30 bg-warning-soft p-3">
              <p className="font-medium text-warning">Clave temporal (se muestra una sola vez)</p>
              <div className="mt-2 flex items-center gap-2">
                <code className="flex-1 select-all rounded bg-surface px-3 py-2 font-mono text-base text-ink">{created.temporaryPassword}</code>
                <button
                  type="button"
                  className={btnGhost}
                  onClick={() => {
                    void navigator.clipboard?.writeText(created.temporaryPassword).then(() => setCopied(true));
                  }}
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? "Copiada" : "Copiar"}
                </button>
              </div>
              <p className="mt-2 text-xs text-warning">El usuario deberá cambiarla en su primer inicio de sesión.</p>
            </div>
          </div>
          <div className="mt-5 flex justify-end">
            <button type="button" className={btnPrimary} onClick={goToProfile}>
              Ir a la ficha del cliente
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
