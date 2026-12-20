"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, FileText, Pill, Plus, Star, Trash2, X } from "lucide-react";
import { CLINICAL_LOCKED_EVENT } from "@/data/consultations/ConsultationsRepository";
import { DURATIONS, FREQUENCIES, ROUTES, canIssue, drugLabel, posology, type PrescriptionItem } from "@/lib/prescriptions/prescription";
import { needsOfficialForm, SALE_CONDITION_LABEL, type SaleCondition } from "@/lib/prescriptions/vademecum";
import { Button, usePrompt, useToast } from "@/presentation/ui";
import { useConfirm } from "@/presentation/common/dialogs";

type Med = { id: string; brandName: string; activeIngredient: string; form: string | null; strength: string | null; saleCondition: string; saleConditionLabel: string; ispRegistry: string };
type Issued = { id: string; number: number | null; items: PrescriptionItem[]; documentId: string | null; issuedAt: string | null };
type Favorite = { id: string; name: string; items: PrescriptionItem[] };

const emptyItem = (m?: Med | null, drug?: string): PrescriptionItem => ({
  medicationId: m?.id ?? null,
  drug: m ? m.brandName : (drug ?? ""),
  activeIngredient: m?.activeIngredient ?? null,
  form: m?.form ?? null,
  strength: m?.strength ?? null,
  saleCondition: (m?.saleCondition as SaleCondition) ?? null,
  dose: "",
  frequency: "",
  duration: "",
  route: "Oral",
  instructions: "",
});

async function call<T>(url: string, init?: { method?: string; json?: unknown }): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(url, {
      method: init?.method ?? (init?.json !== undefined ? "POST" : "GET"),
      headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
      cache: "no-store",
    });
    const json = await res.json().catch(() => null);
    if (res.status === 423) window.dispatchEvent(new CustomEvent(CLINICAL_LOCKED_EVENT, { detail: { code: json?.code } }));
    if (!res.ok || !json?.ok) return { ok: false, error: json?.error ?? "No se pudo completar. Prueba de nuevo." };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: "Sin conexión. Revisa tu internet y prueba de nuevo." };
  }
}

const inputCls = "w-full rounded-xl border border-[#dce3e8] bg-white px-3 py-2 text-[14px] text-[#0d1b2a] outline-none focus:border-[#50C9D5]";

/**
 * 4.1 · Receta estructurada en la consulta: medicamentos del vademécum (o texto libre si no está), dosis, frecuencia,
 * duración, vía e indicaciones; recetas frecuentes del profesional; «Emitir receta» genera el PDF con la plantilla de
 * la sede, lo guarda en Documentos y lo deja en el portal del paciente.
 */
export default function PrescriptionPanel({ appointmentId, patientId, readOnly }: { appointmentId: string; patientId: string; readOnly: boolean }) {
  const toast = useToast();
  const prompt = usePrompt();
  const confirm = useConfirm();
  const [items, setItems] = useState<PrescriptionItem[]>([]);
  const [indications, setIndications] = useState("");
  const [issued, setIssued] = useState<Issued[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [catalog, setCatalog] = useState<{ count: number; updatedAt: string | null } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Med[]>([]);
  const dirty = useRef(false);

  const load = useCallback(async () => {
    const [p, f, c] = await Promise.all([
      call<{ draft: { items: PrescriptionItem[]; generalIndications: string } | null; issued: Issued[] }>(`/api/consultations/${appointmentId}/prescription`),
      call<{ items: Favorite[] }>("/api/prescriptions/favorites"),
      call<{ catalog: { count: number; updatedAt: string | null } }>("/api/vademecum"),
    ]);
    if (p.ok) {
      setItems(p.data.draft?.items ?? []);
      setIndications(p.data.draft?.generalIndications ?? "");
      setIssued(p.data.issued);
    }
    if (f.ok) setFavorites(f.data.items);
    if (c.ok) setCatalog(c.data.catalog);
    setLoaded(true);
  }, [appointmentId]);
  useEffect(() => {
    void load();
  }, [load]);

  // Autoguardado del borrador (1 s después del último cambio).
  useEffect(() => {
    if (!loaded || readOnly || !dirty.current) return;
    const t = setTimeout(async () => {
      setSaving("saving");
      const r = await call(`/api/consultations/${appointmentId}/prescription`, { method: "PUT", json: { items, generalIndications: indications } });
      setSaving(r.ok ? "saved" : "error");
      if (r.ok) dirty.current = false;
    }, 1000);
    return () => clearTimeout(t);
  }, [items, indications, loaded, readOnly, appointmentId]);

  // Búsqueda en el vademécum con autocompletado.
  useEffect(() => {
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(async () => {
      const r = await call<{ items: Med[] }>(`/api/vademecum?q=${encodeURIComponent(q.trim())}`);
      if (r.ok) setResults(r.data.items);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const change = (next: PrescriptionItem[]) => {
    dirty.current = true;
    setItems(next);
  };
  const add = (m: Med | null, free?: string) => {
    if (m && needsOfficialForm(m.saleCondition)) {
      toast({ tone: "info", message: `${m.brandName} es de ${SALE_CONDITION_LABEL[m.saleCondition as SaleCondition].toLowerCase()}: requiere el formulario oficial y no se emite desde Zensya.` });
      return;
    }
    change([...items, emptyItem(m, free)]);
    setQ("");
    setResults([]);
  };
  const update = (i: number, patch: Partial<PrescriptionItem>) => change(items.map((it, n) => (n === i ? { ...it, ...patch } : it)));

  const saveFavorite = async () => {
    const name = await prompt({ title: "Guardar como receta frecuente", label: "Nombre", placeholder: "Ej.: Faringitis adulto", confirmLabel: "Guardar" });
    if (!name?.trim()) return;
    const r = await call<{ item: Favorite }>("/api/prescriptions/favorites", { json: { name, items } });
    if (!r.ok) return toast({ tone: "error", message: r.error });
    setFavorites((f) => [...f.filter((x) => x.name !== r.data.item.name), r.data.item].sort((a, b) => a.name.localeCompare(b.name, "es")));
    toast({ tone: "success", message: "Receta frecuente guardada." });
  };
  const applyFavorite = (f: Favorite) => change([...items, ...f.items]);
  const removeFavorite = async (f: Favorite) => {
    if (!(await confirm({ title: `Quitar «${f.name}»`, message: "Se quita de tus recetas frecuentes. Las recetas ya emitidas no cambian.", confirmLabel: "Quitar" }))) return;
    const r = await call(`/api/prescriptions/favorites?id=${encodeURIComponent(f.id)}`, { method: "DELETE" });
    if (r.ok) setFavorites((x) => x.filter((y) => y.id !== f.id));
  };

  const issue = async () => {
    const check = canIssue(items);
    if (!check.ok) return toast({ tone: "info", message: check.reason });
    if (!(await confirm({ title: "Emitir receta", message: `Se genera el PDF con ${items.length} medicamento${items.length === 1 ? "" : "s"}, queda en Documentos del paciente y en su portal.`, confirmLabel: "Emitir receta" }))) return;
    setBusy(true);
    // Guardar lo último antes de emitir.
    const saved = await call(`/api/consultations/${appointmentId}/prescription`, { method: "PUT", json: { items, generalIndications: indications } });
    const r = saved.ok ? await call<{ prescription: Issued; documentId: string; missing: string[] }>(`/api/consultations/${appointmentId}/prescription/issue`, { json: {} }) : saved;
    setBusy(false);
    if (!r.ok) return toast({ tone: "error", message: r.error });
    dirty.current = false;
    setItems([]);
    setIndications("");
    setIssued((x) => [...x, r.data.prescription]);
    toast({ tone: "success", message: `Receta N.º ${r.data.prescription.number} emitida. ${r.data.missing.length ? "Faltaron datos de la plantilla: revisa el PDF." : "Quedó en Documentos y en el portal del paciente."}` });
    window.open(`/api/patients/${patientId}/documents/${r.data.documentId}/file`, "_blank", "noopener");
  };

  const official = items.filter((i) => needsOfficialForm(i.saleCondition));
  const updated = catalog?.updatedAt ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium" }).format(new Date(catalog.updatedAt)) : null;

  return (
    <section className="space-y-4 rounded-[22px] border border-[#dce3e8] bg-white px-5 py-4" aria-labelledby="receta-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="receta-h" className="flex items-center gap-2 font-display text-[16px] font-bold text-[#0d1b2a]">
          <Pill className="h-4 w-4" aria-hidden /> Receta
        </h3>
        <span className="text-[12px] text-[#4a5c6d]">
          {catalog ? (catalog.count ? `Vademécum ISP · ${catalog.count.toLocaleString("es-CL")} productos${updated ? ` · actualizado al ${updated}` : ""}` : "Vademécum sin cargar: escribe el medicamento a mano.") : ""}
          {saving === "saving" ? " · Guardando…" : saving === "saved" ? " · Guardado" : saving === "error" ? " · No se pudo guardar" : ""}
        </span>
      </div>

      {!readOnly ? (
        <div className="relative">
          <input className={inputCls} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar medicamento por nombre o principio activo…" aria-label="Buscar medicamento" />
          {q.trim().length >= 2 ? (
            <ul className="absolute z-20 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border border-[#dce3e8] bg-white shadow-lg" role="listbox">
              {results.map((m) => (
                <li key={m.id}>
                  <button type="button" className="w-full px-3 py-2 text-left text-[13.5px] hover:bg-[#50C9D5]/10" onClick={() => add(m)}>
                    <b className="text-[#0d1b2a]">{m.brandName}</b>
                    <span className="block text-[12px] text-[#4a5c6d]">
                      {m.activeIngredient}
                      {m.form ? ` · ${m.form}` : ""} · {m.saleConditionLabel}
                      {needsOfficialForm(m.saleCondition) ? " · requiere formulario oficial" : ""}
                    </span>
                  </button>
                </li>
              ))}
              <li>
                <button type="button" className="w-full px-3 py-2 text-left text-[13px] text-[#0f7f8b] hover:bg-[#50C9D5]/10" onClick={() => add(null, q.trim())}>
                  <Plus className="mr-1 inline h-3.5 w-3.5" aria-hidden />
                  Agregar «{q.trim()}» escrito a mano (no está en el vademécum)
                </button>
              </li>
            </ul>
          ) : null}
        </div>
      ) : null}

      {favorites.length && !readOnly ? (
        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <span className="text-[#4a5c6d]">Frecuentes:</span>
          {favorites.map((f) => (
            <span key={f.id} className="inline-flex items-center gap-1 rounded-full border border-[#dce3e8] bg-[#f6f9fa] pl-3 pr-1">
              <button type="button" onClick={() => applyFavorite(f)} className="py-1 font-medium text-[#0d1b2a]">
                {f.name}
              </button>
              <button type="button" onClick={() => void removeFavorite(f)} aria-label={`Quitar ${f.name}`} className="rounded-full p-1 text-[#4a5c6d] hover:bg-white">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {official.length ? (
        <p role="alert" className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {official.map((i) => i.drug).join(", ")} {official.length === 1 ? "requiere" : "requieren"} receta retenida o receta cheque: se emite en el formulario oficial, no desde Zensya. Quítalo para emitir.
        </p>
      ) : null}

      {items.length ? (
        <ol className="space-y-3">
          {items.map((it, i) => (
            <li key={i} className="rounded-2xl border border-[#e6ecef] bg-[#fbfcfd] p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[14px] font-semibold text-[#0d1b2a]">
                  {i + 1}. {drugLabel(it)}
                  {it.medicationId ? null : <span className="ml-2 text-[11px] font-normal text-[#4a5c6d]">escrito a mano</span>}
                  {it.saleCondition && it.saleCondition !== "DESCONOCIDA" ? <span className="ml-2 text-[11px] font-normal text-[#4a5c6d]">{SALE_CONDITION_LABEL[it.saleCondition]}</span> : null}
                </p>
                {!readOnly ? (
                  <button type="button" onClick={() => change(items.filter((_, n) => n !== i))} aria-label={`Quitar ${it.drug}`} className="rounded-full p-1 text-[#4a5c6d] hover:bg-white">
                    <Trash2 className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-4">
                <input className={inputCls} disabled={readOnly} value={it.dose} onChange={(e) => update(i, { dose: e.target.value })} placeholder="Dosis (ej.: 1 comprimido)" aria-label="Dosis" />
                <input className={inputCls} disabled={readOnly} list="zs-freq" value={it.frequency} onChange={(e) => update(i, { frequency: e.target.value })} placeholder="Frecuencia" aria-label="Frecuencia" />
                <input className={inputCls} disabled={readOnly} list="zs-dur" value={it.duration} onChange={(e) => update(i, { duration: e.target.value })} placeholder="Duración" aria-label="Duración" />
                <select className={inputCls} disabled={readOnly} value={it.route} onChange={(e) => update(i, { route: e.target.value })} aria-label="Vía">
                  <option value="">Vía…</option>
                  {ROUTES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input className={`${inputCls} sm:col-span-4`} disabled={readOnly} value={it.instructions} onChange={(e) => update(i, { instructions: e.target.value })} placeholder="Indicaciones de este medicamento (ej.: tomar con comida)" aria-label="Indicaciones del medicamento" />
              </div>
              {it.dose || it.frequency ? <p className="mt-1.5 text-[12px] text-[#4a5c6d]">Se imprime: {posology(it)}</p> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-[13px] text-[#4a5c6d]">{readOnly ? "Sin receta en esta consulta." : "Busca un medicamento para empezar o usa una receta frecuente."}</p>
      )}
      <datalist id="zs-freq">{FREQUENCIES.map((f) => <option key={f} value={f} />)}</datalist>
      <datalist id="zs-dur">{DURATIONS.map((d) => <option key={d} value={d} />)}</datalist>

      <label className="block text-[13px] font-semibold text-[#0d1b2a]">
        Indicaciones generales
        <textarea
          className={`${inputCls} mt-1 min-h-[72px] font-normal`}
          disabled={readOnly}
          value={indications}
          onChange={(e) => {
            dirty.current = true;
            setIndications(e.target.value);
          }}
          placeholder="Reposo relativo, control en 7 días, consultar si aparece fiebre…"
        />
      </label>

      {!readOnly ? (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void issue()} disabled={busy || !items.length || official.length > 0}>
            <FileText className="h-4 w-4" aria-hidden /> {busy ? "Emitiendo…" : "Emitir receta"}
          </Button>
          <Button variant="secondary" onClick={() => void saveFavorite()} disabled={!items.length}>
            <Star className="h-4 w-4" aria-hidden /> Guardar como frecuente
          </Button>
        </div>
      ) : null}

      {issued.length ? (
        <div className="border-t border-[#e6ecef] pt-3 text-[13px]">
          <p className="font-semibold text-[#0d1b2a]">Emitidas en esta consulta</p>
          <ul className="mt-1 space-y-1">
            {issued.map((p) => (
              <li key={p.id}>
                {p.documentId ? (
                  <a className="font-medium text-[#0f7f8b] underline" href={`/api/patients/${patientId}/documents/${p.documentId}/file`} target="_blank" rel="noreferrer">
                    Receta N.º {p.number}
                  </a>
                ) : (
                  `Receta N.º ${p.number}`
                )}{" "}
                · {p.items.map((i) => i.drug).join(", ")}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
