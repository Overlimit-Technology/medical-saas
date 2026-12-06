"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Handshake, Plus, Trash2 } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Select,
  SidePanel,
  SkeletonRows,
  Textarea,
  formatCLP,
  useConfirm,
  useToast,
} from "@/presentation/ui";
import { PageHead, View } from "@/presentation/ui/zs";
import { PlanGate } from "@/presentation/plans/PlanGate";
import { AGREEMENT_KINDS, AGREEMENT_KIND_LABEL, type AgreementKind, type CoverageKind } from "@/lib/agreements/coverage";
import { chileDateString } from "@/lib/chileTime";

type Tariff = {
  id: string;
  treatmentId: string | null;
  treatmentName: string | null;
  listPrice: number | null;
  price: number | null;
  coverageKind: CoverageKind;
  coverageValue: number;
  copay: number | null;
  validFrom: string;
  validTo: string | null;
};
type Agreement = {
  id: string;
  name: string;
  kind: AgreementKind;
  taxId: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  paymentTermDays: number;
  notes: string | null;
  active: boolean;
  patients: number;
  owed: number;
  tariffs: Tariff[];
};
type Treatment = { id: string; name: string; price: number };

const num = (v: string) => (v.trim() === "" ? null : Number(v.replace(/\D/g, "")));
const emptyAgreement = {
  name: "",
  kind: "ISAPRE" as AgreementKind,
  taxId: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  paymentTermDays: "30",
  notes: "",
};
const emptyTariff = () => ({
  treatmentId: "",
  price: "",
  mode: "PERCENT" as "PERCENT" | "AMOUNT" | "COPAY",
  value: "",
  validFrom: chileDateString(new Date()),
  validTo: "",
});

async function send<T>(url: string, method: string, json?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method,
      headers: json ? { "Content-Type": "application/json" } : undefined,
      body: json ? JSON.stringify(json) : undefined,
      cache: "no-store",
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.ok) return { ok: false, error: body?.error ?? "No se pudo completar. Prueba de nuevo." };
    return { ok: true, data: body as T };
  } catch {
    return { ok: false, error: "Sin conexión. Revisa tu internet y prueba de nuevo." };
  }
}

/** Texto corto de la cobertura de una tarifa. */
export function coverageText(t: Pick<Tariff, "coverageKind" | "coverageValue" | "copay">) {
  if (t.copay !== null) return `Copago ${formatCLP(t.copay)}`;
  return t.coverageKind === "PERCENT" ? `Cubre ${t.coverageValue} %` : `Cubre ${formatCLP(t.coverageValue)}`;
}

/**
 * GC05 · Configuración › Convenios: entidades (isapre, empresa o seguro) con su tarifa por prestación
 * (precio, cobertura en porcentaje o monto, copago y vigencia). Solo Administración.
 */
function AgreementsSettingsInner() {
  const toast = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<Agreement[] | null>(null);
  const [treatments, setTreatments] = useState<Treatment[]>([]);
  const [error, setError] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [editing, setEditing] = useState<Agreement | "new" | null>(null);
  const [form, setForm] = useState(emptyAgreement);
  const [tariffFor, setTariffFor] = useState<{ agreement: Agreement; tariff: Tariff | null } | null>(null);
  const [tForm, setTForm] = useState(emptyTariff());
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(false);
    const [a, t] = await Promise.all([
      send<{ items: Agreement[] }>(`/api/agreements${showInactive ? "?todos=1" : ""}`, "GET"),
      fetch("/api/caja/catalogo", { cache: "no-store" })
        .then((r) => r.json())
        .catch(() => null),
    ]);
    if (!a.ok) return setError(true);
    setItems(a.data.items);
    if (t?.ok) setTreatments(t.data.treatments ?? []);
  }, [showInactive]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAgreement = (a: Agreement | "new") => {
    setFormError(null);
    setEditing(a);
    setForm(
      a === "new"
        ? emptyAgreement
        : {
            name: a.name,
            kind: a.kind,
            taxId: a.taxId ?? "",
            contactName: a.contactName ?? "",
            contactEmail: a.contactEmail ?? "",
            contactPhone: a.contactPhone ?? "",
            paymentTermDays: String(a.paymentTermDays),
            notes: a.notes ?? "",
          },
    );
  };

  const saveAgreement = async (active?: boolean) => {
    if (!editing) return;
    setSaving(true);
    setFormError(null);
    const payload = {
      name: form.name,
      kind: form.kind,
      taxId: form.taxId || null,
      contactName: form.contactName || null,
      contactEmail: form.contactEmail || null,
      contactPhone: form.contactPhone || null,
      paymentTermDays: num(form.paymentTermDays) ?? 30,
      notes: form.notes || null,
      ...(active === undefined ? {} : { active }),
    };
    const res = editing === "new" ? await send("/api/agreements", "POST", payload) : await send(`/api/agreements/${editing.id}`, "PATCH", payload);
    setSaving(false);
    if (!res.ok) return setFormError(res.error);
    toast({ message: active === false ? "Convenio desactivado." : active === true ? "Convenio reactivado." : "Convenio guardado.", tone: "success" });
    setEditing(null);
    void load();
  };

  const openTariff = (agreement: Agreement, tariff: Tariff | null) => {
    setFormError(null);
    setTariffFor({ agreement, tariff });
    setTForm(
      tariff
        ? {
            treatmentId: tariff.treatmentId ?? "",
            price: tariff.price === null ? "" : String(tariff.price),
            mode: tariff.copay !== null ? "COPAY" : tariff.coverageKind,
            value: String(tariff.copay ?? tariff.coverageValue),
            validFrom: tariff.validFrom,
            validTo: tariff.validTo ?? "",
          }
        : emptyTariff(),
    );
  };

  const saveTariff = async () => {
    if (!tariffFor) return;
    const value = num(tForm.value);
    if (value === null) return setFormError(tForm.mode === "COPAY" ? "Escribe el copago del paciente." : "Escribe la cobertura.");
    setSaving(true);
    setFormError(null);
    const payload = {
      treatmentId: tForm.treatmentId || null,
      price: num(tForm.price),
      coverageKind: tForm.mode === "AMOUNT" ? "AMOUNT" : "PERCENT",
      coverageValue: tForm.mode === "COPAY" ? 0 : value,
      copay: tForm.mode === "COPAY" ? value : null,
      validFrom: tForm.validFrom,
      validTo: tForm.validTo || null,
    };
    const base = `/api/agreements/${tariffFor.agreement.id}/tariffs`;
    const res = tariffFor.tariff ? await send(`${base}/${tariffFor.tariff.id}`, "PATCH", payload) : await send(base, "POST", payload);
    setSaving(false);
    if (!res.ok) return setFormError(res.error);
    toast({ message: "Tarifa guardada. Las ventas anteriores no cambian.", tone: "success" });
    setTariffFor(null);
    void load();
  };

  const removeTariff = async (a: Agreement, t: Tariff) => {
    const ok = await confirm({
      title: "¿Quitar esta tarifa?",
      message: "Los cobros ya hechos con ella no cambian. Desde ahora esa prestación se cobra a precio de lista.",
      confirmLabel: "Quitar",
      tone: "danger",
    });
    if (!ok) return;
    const res = await send(`/api/agreements/${a.id}/tariffs/${t.id}`, "DELETE");
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    toast({ message: "Tarifa quitada.", tone: "success" });
    void load();
  };

  const treatmentOptions = useMemo(
    () => [
      { value: "", label: "Todas las prestaciones (tarifa general)" },
      ...treatments.map((t) => ({ value: t.id, label: t.name, hint: formatCLP(t.price) })),
    ],
    [treatments],
  );
  const selectedTreatment = treatments.find((t) => t.id === tForm.treatmentId);

  return (
    <View label="Convenios">
      <Link href="/configuracion" className="text-[13px] font-semibold text-slate-500 hover:text-slate-900">
        ← Configuración
      </Link>
      <PageHead
        tag="Configuración"
        title="Convenios"
        accent="con isapres, empresas y seguros"
        lead="Cada convenio con su tarifa por prestación. Al cobrar, la caja aplica sola el precio y la cobertura: el paciente paga su parte y la de la entidad queda por cobrar."
        actions={
          <Button icon={Plus} onClick={() => openAgreement("new")}>
            Nuevo convenio
          </Button>
        }
      />

      <div className="flex items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-ink-2">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Mostrar desactivados
        </label>
        <Link href="/reportes/convenios" className="text-sm font-semibold text-accent-strong hover:underline">
          Ver cuentas por cobrar →
        </Link>
      </div>

      {error ? (
        <ErrorState onRetry={() => void load()} />
      ) : !items ? (
        <Card>
          <SkeletonRows rows={3} label="Cargando convenios" />
        </Card>
      ) : items.length === 0 ? (
        <Card>
          <EmptyState
            icon={Handshake}
            title="Aún no tienes convenios"
            description="Crea el primero con su tarifa general o por prestación; después asígnalo a tus pacientes desde su ficha."
            action={<Button onClick={() => openAgreement("new")}>Crear convenio</Button>}
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {items.map((a) => (
            <Card key={a.id}>
              <CardHeader
                title={a.name}
                description={`${AGREEMENT_KIND_LABEL[a.kind]} · ${a.patients} paciente${a.patients === 1 ? "" : "s"} · pago a ${a.paymentTermDays} días${a.owed ? ` · por cobrar ${formatCLP(a.owed)}` : ""}`}
                action={
                  <div className="flex items-center gap-2">
                    {!a.active ? <Badge tone="warning">Desactivado</Badge> : null}
                    <Button size="sm" variant="ghost" onClick={() => openAgreement(a)}>
                      Editar
                    </Button>
                  </div>
                }
              />
              {a.tariffs.length === 0 ? (
                <p className="text-sm text-ink-2">Sin tarifas: mientras no tenga, todo se cobra a precio de lista y lo paga el paciente.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-line text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">
                        <th className="px-2 py-2">Prestación</th>
                        <th className="px-2 py-2">Precio</th>
                        <th className="px-2 py-2">Cobertura</th>
                        <th className="px-2 py-2">Vigencia</th>
                        <th className="px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {a.tariffs.map((t) => (
                        <tr key={t.id} className="border-b border-line last:border-b-0">
                          <td className="px-2 py-2 font-medium text-ink">{t.treatmentName ?? "Todas (general)"}</td>
                          <td className="px-2 py-2 tabular-nums text-ink">
                            {t.price !== null ? (
                              formatCLP(t.price)
                            ) : (
                              <span className="text-ink-3">De lista{t.listPrice !== null ? ` (${formatCLP(t.listPrice)})` : ""}</span>
                            )}
                          </td>
                          <td className="px-2 py-2 text-ink">{coverageText(t)}</td>
                          <td className="px-2 py-2 text-ink-2">
                            {t.validFrom}
                            {t.validTo ? ` a ${t.validTo}` : " · sin término"}
                          </td>
                          <td className="px-2 py-2 text-right">
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="ghost" onClick={() => openTariff(a, t)}>
                                Editar
                              </Button>
                              <button
                                type="button"
                                onClick={() => void removeTariff(a, t)}
                                className="grid h-8 w-8 place-items-center rounded-full text-ink-3 hover:text-danger"
                                aria-label="Quitar tarifa"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {a.active ? (
                <div className="mt-3">
                  <Button size="sm" variant="secondary" icon={Plus} onClick={() => openTariff(a, null)}>
                    Agregar tarifa
                  </Button>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <SidePanel
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Nuevo convenio" : "Editar convenio"}
        description="Datos de la entidad. Las tarifas se agregan después en la tarjeta del convenio."
        footer={
          <>
            {editing && editing !== "new" ? (
              <Button variant="ghost" onClick={() => void saveAgreement(!editing.active)} disabled={saving}>
                {editing.active ? "Desactivar" : "Reactivar"}
              </Button>
            ) : null}
            <Button variant="ghost" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void saveAgreement()} loading={saving}>
              Guardar
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Nombre" required>
            <Input
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="Ej.: Isapre Colmena, Empresa Andes"
              maxLength={80}
            />
          </Field>
          <Field label="Tipo">
            <Select
              value={form.kind}
              onChange={(v) => setForm({ ...form, kind: v as AgreementKind })}
              options={AGREEMENT_KINDS.map((k) => ({ value: k, label: AGREEMENT_KIND_LABEL[k] }))}
              ariaLabel="Tipo de convenio"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="RUT de la entidad" optional>
              <Input value={form.taxId} onChange={(e) => setForm({ ...form, taxId: e.target.value })} maxLength={20} />
            </Field>
            <Field label="Plazo de pago (días)" hint="Para estimar cuándo llega el pago.">
              <Input
                inputMode="numeric"
                value={form.paymentTermDays}
                onChange={(e) => setForm({ ...form, paymentTermDays: e.target.value.replace(/\D/g, "") })}
              />
            </Field>
          </div>
          <Field label="Contacto" optional>
            <Input value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} maxLength={80} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Correo" optional>
              <Input type="email" value={form.contactEmail} onChange={(e) => setForm({ ...form, contactEmail: e.target.value })} maxLength={120} />
            </Field>
            <Field label="Teléfono" optional>
              <Input value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} maxLength={30} />
            </Field>
          </div>
          <Field label="Notas" optional>
            <Textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} maxLength={500} />
          </Field>
          {formError ? (
            <p role="alert" className="rounded-xl bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">
              {formError}
            </p>
          ) : null}
        </div>
      </SidePanel>

      <SidePanel
        open={tariffFor !== null}
        onClose={() => setTariffFor(null)}
        title={tariffFor?.tariff ? "Editar tarifa" : "Nueva tarifa"}
        description={tariffFor ? `Convenio ${tariffFor.agreement.name}. Cambiar una tarifa no toca las ventas ya hechas.` : undefined}
        footer={
          <>
            <Button variant="ghost" onClick={() => setTariffFor(null)}>
              Cancelar
            </Button>
            <Button onClick={() => void saveTariff()} loading={saving}>
              Guardar tarifa
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Prestación" hint="La tarifa de una prestación gana a la general.">
            <Select
              value={tForm.treatmentId}
              onChange={(v) => setTForm({ ...tForm, treatmentId: v })}
              options={treatmentOptions}
              ariaLabel="Prestación"
              searchable
            />
          </Field>
          <Field
            label="Precio en el convenio"
            optional
            hint={selectedTreatment ? `Vacío = precio de lista (${formatCLP(selectedTreatment.price)}).` : "Vacío = precio de lista de cada prestación."}
          >
            <Input
              inputMode="numeric"
              value={tForm.price}
              onChange={(e) => setTForm({ ...tForm, price: e.target.value.replace(/\D/g, "") })}
              placeholder="Precio de lista"
            />
          </Field>
          <Field label="Cómo cubre">
            <Select
              value={tForm.mode}
              onChange={(v) => setTForm({ ...tForm, mode: v as "PERCENT" | "AMOUNT" | "COPAY" })}
              options={[
                { value: "PERCENT", label: "Porcentaje del precio" },
                { value: "AMOUNT", label: "Monto fijo por atención" },
                { value: "COPAY", label: "Copago fijo del paciente (la entidad paga el resto)" },
              ]}
              ariaLabel="Tipo de cobertura"
            />
          </Field>
          <Field label={tForm.mode === "PERCENT" ? "Cobertura (%)" : tForm.mode === "AMOUNT" ? "Cobertura ($)" : "Copago del paciente ($)"}>
            <Input
              inputMode="numeric"
              value={tForm.value}
              onChange={(e) => setTForm({ ...tForm, value: e.target.value.replace(/\D/g, "") })}
              placeholder={tForm.mode === "PERCENT" ? "Ej.: 70" : "Ej.: 5000"}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Vale desde">
              <Input type="date" value={tForm.validFrom} onChange={(e) => setTForm({ ...tForm, validFrom: e.target.value })} />
            </Field>
            <Field label="Hasta" optional hint="Vacío = sin término.">
              <Input type="date" value={tForm.validTo} onChange={(e) => setTForm({ ...tForm, validTo: e.target.value })} />
            </Field>
          </div>
          {formError ? (
            <p role="alert" className="rounded-xl bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">
              {formError}
            </p>
          ) : null}
        </div>
      </SidePanel>
    </View>
  );
}

export default function AgreementsSettings() {
  return (
    <PlanGate feature="agreements">
      <AgreementsSettingsInner />
    </PlanGate>
  );
}
