"use client";

import { chileDateString, readableDay } from "@/lib/chileTime";
import { useCallback, useEffect, useState } from "react";
import { Handshake, Plus, X } from "lucide-react";
import { Badge, Button, Card, CardHeader, ErrorState, Field, Input, Select, SidePanel, SkeletonRows, useConfirm, useToast } from "@/presentation/ui";
import { AGREEMENT_KIND_LABEL, type AgreementKind } from "@/lib/agreements/coverage";

type Item = {
  id: string;
  agreementId: string;
  memberNumber: string | null;
  holderName: string | null;
  validTo: string | null;
  agreement: { id: string; name: string; kind: AgreementKind };
};
type Option = { id: string; name: string; kind: AgreementKind };

/**
 * GC05 · Convenios del paciente con su número de afiliado. Al cobrar, la caja ofrece estos convenios y aplica
 * el precio y la cobertura. Lo ven y editan recepción (caja) y quien edita pacientes.
 */
export default function PatientAgreementsCard({ patientId, canEdit }: { patientId: string; canEdit: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [state, setState] = useState<{ status: "loading" | "ready" | "error"; items: Item[]; options: Option[] }>({
    status: "loading",
    items: [],
    options: [],
  });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ agreementId: "", memberNumber: "", holderName: "", validTo: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/patients/${patientId}/agreements`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error();
      setState({ status: "ready", items: json.items, options: json.options });
    } catch {
      setState((s) => ({ ...s, status: "error" }));
    }
  }, [patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Sin convenios en la sede no se muestra nada (la sede no los usa).
  if (state.status === "ready" && state.items.length === 0 && state.options.length === 0) return null;

  const openForm = (item?: Item) => {
    setError(null);
    setForm(
      item
        ? { agreementId: item.agreementId, memberNumber: item.memberNumber ?? "", holderName: item.holderName ?? "", validTo: item.validTo ?? "" }
        : { agreementId: "", memberNumber: "", holderName: "", validTo: "" },
    );
    setOpen(true);
  };

  const save = async () => {
    if (!form.agreementId) return setError("Elige el convenio.");
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/patients/${patientId}/agreements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agreementId: form.agreementId,
          memberNumber: form.memberNumber || null,
          holderName: form.holderName || null,
          validTo: form.validTo || null,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) return setError(json?.error ?? "No se pudo guardar.");
      toast({ message: "Convenio guardado.", tone: "success" });
      setOpen(false);
      void load();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (item: Item) => {
    if (!(await confirm({ title: `¿Quitar ${item.agreement.name}?`, message: "Los cobros anteriores no cambian.", confirmLabel: "Quitar", tone: "danger" })))
      return;
    const res = await fetch(`/api/patients/${patientId}/agreements/${item.id}`, { method: "DELETE" });
    if (!res.ok) return toast({ message: "No se pudo quitar el convenio.", tone: "error" });
    toast({ message: "Convenio quitado.", tone: "success" });
    void load();
  };

  return (
    <Card>
      <CardHeader
        title="Convenios"
        description="Isapre, empresa o seguro con el que se atiende."
        action={
          canEdit && state.options.length ? (
            <Button size="sm" variant="ghost" icon={Plus} onClick={() => openForm()}>
              Agregar
            </Button>
          ) : undefined
        }
      />
      {state.status === "loading" ? (
        <SkeletonRows rows={1} label="Cargando convenios" />
      ) : state.status === "error" ? (
        <ErrorState compact onRetry={() => void load()} />
      ) : state.items.length === 0 ? (
        <p className="text-sm text-ink-2">Sin convenios. Se cobra a precio de lista.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {state.items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
              <button
                type="button"
                className="flex min-w-0 items-center gap-3 text-left"
                onClick={() => (canEdit ? openForm(i) : undefined)}
                disabled={!canEdit}
              >
                <Handshake className="h-4 w-4 shrink-0 text-accent-strong" />
                <span className="min-w-0">
                  <span className="block truncate font-medium text-ink">{i.agreement.name}</span>
                  <span className="block text-[12.5px] text-ink-2">
                    {AGREEMENT_KIND_LABEL[i.agreement.kind]}
                    {i.memberNumber ? ` · N.º ${i.memberNumber}` : " · sin N.º de afiliado"}
                    {i.validTo ? ` · hasta el ${readableDay(i.validTo)}` : ""}
                  </span>
                </span>
              </button>
              <span className="flex items-center gap-2">
                {i.validTo && i.validTo < chileDateString(new Date()) ? <Badge tone="warning">Vencido</Badge> : null}
                {canEdit ? (
                  <button
                    type="button"
                    onClick={() => void remove(i)}
                    className="grid h-8 w-8 place-items-center rounded-full text-ink-3 hover:text-danger"
                    aria-label={`Quitar ${i.agreement.name}`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      )}

      <SidePanel
        open={open}
        onClose={() => setOpen(false)}
        title="Convenio del paciente"
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={() => void save()} loading={saving}>
              Guardar
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Convenio" required>
            <Select
              value={form.agreementId}
              onChange={(v) => setForm({ ...form, agreementId: v })}
              options={state.options.map((o) => ({ value: o.id, label: o.name, hint: AGREEMENT_KIND_LABEL[o.kind] }))}
              placeholder="Elige el convenio"
              ariaLabel="Convenio"
            />
          </Field>
          <Field label="N.º de afiliado" optional>
            <Input value={form.memberNumber} onChange={(e) => setForm({ ...form, memberNumber: e.target.value })} maxLength={40} />
          </Field>
          <Field label="Titular" optional hint="Si el paciente es carga de otra persona.">
            <Input value={form.holderName} onChange={(e) => setForm({ ...form, holderName: e.target.value })} maxLength={120} />
          </Field>
          <Field label="Vigente hasta" optional>
            <Input type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} />
          </Field>
          {error ? (
            <p role="alert" className="rounded-xl bg-[var(--err-bg)] px-4 py-3 text-sm text-[var(--err-text)]">
              {error}
            </p>
          ) : null}
        </div>
      </SidePanel>
    </Card>
  );
}
