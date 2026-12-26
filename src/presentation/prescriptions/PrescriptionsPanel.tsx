"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Ban, Copy, FileText, Pill, Plus, Search, Trash2 } from "lucide-react";
import { CLINICAL_LOCKED_EVENT } from "@/data/consultations/ConsultationsRepository";
import { CLINICAL_UNLOCKED_EVENT } from "@/presentation/clinical/ClinicalLock";
import { ui } from "@/presentation/consultation/consultation.ui";
import { Badge, Button, EmptyState, Field, Input, Select, SidePanel, Textarea, usePrompt, useToast } from "@/presentation/ui";

type RxItem = { name: string; presentation: string; dose: string; route: string; frequency: string; duration: string; quantity: string; instructions: string };
type Used = { dose: string; route: string; frequency: string; duration: string; quantity: string };
type Result = { name: string; group: string; forms: string[]; control: "retenida" | "cheque" | null; used: Used[]; source: "vademecum" | "isp" | "history" };
type Rx = {
  id: string;
  number: number;
  createdAt: string;
  doctor: string;
  items: RxItem[];
  notes: string | null;
  control: "retenida" | "cheque" | null;
  documentId: string | null;
  text: string;
  appointmentId: string | null;
  voided: { at: string; by: string; reason: string | null } | null;
};
type Allergies = { text: string; status: "recorded" | "none" | "missing" | "unreadable" };
type Setup = { vademecum: boolean; routes: string[]; frequencies: string[]; durations: string[]; allergies: Allergies; canPrescribe: boolean; askProfession: boolean };
type Warning = { item: string; reason: string; kind: "allergy" | "unknown"; suggestion?: string | null };
type Review = { allergies: Allergies; warnings: Warning[]; notes: Array<{ item: string; text: string; suggestion: string | null }>; control: "retenida" | "cheque" | null };

const NO_ALLERGIES = "Sin alergias conocidas";

const EMPTY: RxItem = { name: "", presentation: "", dose: "", route: "Oral", frequency: "", duration: "", quantity: "", instructions: "" };
const CONTROL: Record<"retenida" | "cheque", string> = { retenida: "Receta retenida", cheque: "Requiere receta cheque" };

const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", dateStyle: "medium" }).format(new Date(iso));
const posology = (i: Pick<RxItem, "dose" | "route" | "frequency" | "duration">) => [i.dose, i.route.toLowerCase(), i.frequency.toLowerCase(), i.duration.toLowerCase()].filter(Boolean).join(", ");

async function call<T>(url: string, init?: { method?: string; json?: unknown }): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string; warnings?: Warning[] }> {
  try {
    const res = await fetch(url, {
      method: init?.method ?? (init?.json !== undefined ? "POST" : "GET"),
      headers: init?.json !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
      cache: "no-store",
    });
    const json = await res.json().catch(() => null);
    if (res.status === 423) window.dispatchEvent(new CustomEvent(CLINICAL_LOCKED_EVENT, { detail: { code: json?.code } }));
    if (!res.ok || !json?.ok) return { ok: false, error: json?.error ?? "No se pudo completar. Prueba de nuevo.", code: json?.code ?? undefined, warnings: json?.warnings ?? undefined };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: "Sin conexión. Revisa tu internet y prueba de nuevo." };
  }
}

/**
 * F-006 · Recetas del paciente: es el único lugar donde se receta, siempre con revisión de alergias y de receta
 * retenida o cheque. Lo que no se pudo revisar se dice en el mismo medicamento. Lo usan la ficha y la consulta: ahí
 * `onList` entrega las recetas de la cita, que son las que salen en el documento firmado.
 */
export default function PrescriptionsPanel({
  patientId,
  appointmentId,
  card = false,
  readOnly = false,
  onList,
  onAllergies,
}: {
  patientId: string;
  appointmentId?: string | null;
  /** Tarjeta de la consulta: a la vista solo lo de hoy; lo anterior se abre al lado. */
  card?: boolean;
  /** Se ve lo recetado, sin emitir ni anular. */
  readOnly?: boolean;
  onList?: (issued: Array<{ text: string; voided: boolean }>) => void;
  /** Se anotaron las alergias al recetar: la consulta muestra lo mismo que quedó en la ficha. */
  onAllergies?: (text: string) => void;
}) {
  const toast = useToast();
  const prompt = usePrompt();
  const [list, setList] = useState<Rx[] | null>(null);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ items: RxItem[]; notes: string } | null>(null);
  const [viewing, setViewing] = useState<Rx | null>(null);
  const [showAll, setShowAll] = useState(false);
  const listRef = useRef(onList);
  listRef.current = onList;

  const load = useCallback(async () => {
    const r = await call<{ items: Rx[]; setup: Setup }>(`/api/patients/${patientId}/prescriptions?setup=1`);
    if (!r.ok) return setError(r.error);
    setError(null);
    setList(r.data.items);
    setSetup(r.data.setup);
    if (appointmentId) listRef.current?.(r.data.items.filter((rx) => rx.appointmentId === appointmentId).map((rx) => ({ text: rx.text, voided: Boolean(rx.voided) })).reverse());
  }, [patientId, appointmentId]);

  useEffect(() => {
    void load();
    const onUnlock = () => void load();
    window.addEventListener(CLINICAL_UNLOCKED_EVENT, onUnlock);
    return () => window.removeEventListener(CLINICAL_UNLOCKED_EVENT, onUnlock);
  }, [load]);

  const voidRx = async (rx: Rx) => {
    const reason = await prompt({ title: `Anular receta N.º ${rx.number}`, message: "Queda en el historial como anulada y sale del portal del paciente.", label: "Motivo", confirmLabel: "Anular", validate: (v) => (v.trim().length < 3 ? "Escribe el motivo." : null) });
    if (!reason) return;
    const r = await call(`/api/patients/${patientId}/prescriptions/${rx.id}`, { method: "DELETE", json: { reason } });
    if (!r.ok) return toast({ tone: "error", message: r.error });
    toast({ tone: "success", message: `Receta N.º ${rx.number} anulada.` });
    void load();
  };

  const can = Boolean(setup?.canPrescribe) && !readOnly;
  const start = () => setDraft({ items: [{ ...EMPTY }], notes: "" });

  const rows = (items: Rx[]) => (
    <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
      {items.map((rx) => (
        <li key={rx.id} className="flex flex-col gap-1.5 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink">N.º {rx.number}</span>
            <span className="text-xs text-ink-3">{when(rx.createdAt)} · {rx.doctor}</span>
            {!card && appointmentId && rx.appointmentId === appointmentId && !rx.voided ? <Badge tone="accent">De esta cita</Badge> : null}
            {rx.voided ? <Badge tone="warning">Anulada</Badge> : null}
            {rx.control && !rx.voided ? <Badge tone="neutral">{CONTROL[rx.control]}</Badge> : null}
          </div>
          <p className={rx.voided ? "text-sm text-ink-3 line-through" : "text-sm text-ink-2"}>
            {rx.items.map((i) => [i.name, i.presentation].filter(Boolean).join(" ")).join(" · ")}
          </p>
          {rx.voided?.reason ? <p className="text-xs text-ink-3">Anulada por {rx.voided.by}: {rx.voided.reason}</p> : null}
          <div className="flex flex-wrap gap-1.5">
            {rx.documentId ? (
              <Button size="sm" variant="ghost" icon={FileText} onClick={() => setViewing(rx)}>
                Ver PDF
              </Button>
            ) : null}
            {can ? (
              <Button
                size="sm"
                variant="ghost"
                icon={Copy}
                onClick={() => {
                  setShowAll(false);
                  setDraft({ items: rx.items.map((i) => ({ ...EMPTY, ...i })), notes: rx.notes ?? "" });
                }}
              >
                Repetir
              </Button>
            ) : null}
            {!rx.voided && can ? (
              <Button size="sm" variant="ghost" icon={Ban} onClick={() => void voidRx(rx)}>
                Anular
              </Button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );

  const profession =
    can && setup?.askProfession ? (
      <p className="text-[13px] leading-snug text-ink-2">
        Falta tu profesión en <a href="/mi-cuenta" className="font-semibold text-accent-strong hover:underline">Mi cuenta</a>. Anótala: la receta la firma quien puede recetar.
      </p>
    ) : null;

  const panels = (
    <>
      {setup ? (
        <Builder
          open={Boolean(draft)}
          initial={draft}
          setup={setup}
          patientId={patientId}
          appointmentId={appointmentId ?? null}
          onClose={() => setDraft(null)}
          onNoted={(allergies) => onAllergies?.(allergies)}
          onIssued={(number) => {
            setDraft(null);
            toast({ tone: "success", message: `Receta N.º ${number} emitida. Quedó en Documentos.` });
            void load();
          }}
        />
      ) : null}

      <SidePanel open={Boolean(viewing)} onClose={() => setViewing(null)} width={760} title={viewing ? `Receta N.º ${viewing.number}` : "Receta"}>
        {viewing?.documentId ? <iframe src={`/api/patients/${patientId}/documents/${viewing.documentId}/file`} title={`Receta N.º ${viewing.number}`} className="h-[70vh] w-full rounded-xl border border-line bg-white" /> : null}
      </SidePanel>
    </>
  );

  if (card) {
    const today = (list ?? []).filter((rx) => rx.appointmentId === appointmentId);
    const earlier = (list ?? []).filter((rx) => rx.appointmentId !== appointmentId);
    // Quien no receta y no tiene nada que mirar aquí no ve la tarjeta.
    if (!error && list && !list.length && !can) return null;
    return (
      <section aria-labelledby="prescriptions" className={`${ui.card} !p-4`}>
        <div className="flex min-h-9 items-center justify-between gap-2">
          <h2 id="prescriptions" className={ui.cardTitle}>Receta</h2>
          {can ? (
            <button type="button" onClick={start} className={ui.soft}>
              <Plus size={14} aria-hidden /> {today.some((rx) => !rx.voided) ? "Otra receta" : "Recetar"}
            </button>
          ) : null}
        </div>
        {error ? <p role="alert" className="mt-2 text-[13.5px] text-danger">{error}</p> : null}
        {!list && !error ? <p className="mt-2 text-[13.5px] text-ink-3">Cargando recetas…</p> : null}
        {profession ? <div className="mt-2">{profession}</div> : null}
        {today.length ? (
          <ul className="mt-2 flex flex-col gap-2">
            {today.map((rx) => (
              <li key={rx.id} className="rounded-xl bg-surface-2 px-3 py-2.5 text-[13.5px]">
                {rx.items.map((i, k) => (
                  <p key={k} className={rx.voided ? "text-ink-3 line-through" : "text-ink"}>
                    <b className="font-semibold">{[i.name, i.presentation].filter(Boolean).join(" ")}</b> {posology(i)}
                  </p>
                ))}
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                  <span className="text-ink-3">N.º {rx.number}{rx.voided ? " · Anulada" : ""}</span>
                  {rx.documentId ? <button type="button" onClick={() => setViewing(rx)} className="min-h-8 font-semibold text-accent-strong hover:underline">Ver PDF</button> : null}
                  {!rx.voided && can ? <button type="button" onClick={() => void voidRx(rx)} className="min-h-8 font-medium text-ink-2 hover:text-ink hover:underline">Anular</button> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {earlier.length ? (
          <button type="button" onClick={() => setShowAll(true)} className="mt-2 min-h-8 text-[13px] font-semibold text-accent-strong hover:underline">
            {can ? "Ver o repetir las anteriores" : "Ver las anteriores"} ({earlier.length})
          </button>
        ) : null}
        <SidePanel open={showAll} onClose={() => setShowAll(false)} width={560} title="Recetas anteriores">
          {rows(earlier)}
        </SidePanel>
        {panels}
      </section>
    );
  }

  return (
    <section aria-labelledby="prescriptions" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="prescriptions" className="flex items-center gap-2 text-sm font-semibold text-ink">
          <Pill className="h-4 w-4 text-ink-3" aria-hidden /> Recetas
        </h3>
        {can ? (
          <Button size="sm" icon={Plus} onClick={start}>
            Nueva receta
          </Button>
        ) : null}
      </div>
      {profession}
      {error ? (
        <p role="alert" className="text-sm text-danger">{error}</p>
      ) : !list ? (
        <p className="text-sm text-ink-3">Cargando recetas…</p>
      ) : !list.length ? (
        <EmptyState compact icon={Pill} title="Sin recetas" description={can ? undefined : "Las emite el profesional que atiende."} />
      ) : (
        rows(list)
      )}
      {panels}
    </section>
  );
}

/** Sus alergias, siempre a la vista. Si nadie las ha anotado, se preguntan ahí mismo y quedan en la ficha. */
function AllergyLine({ allergies, answer, onAnswer }: { allergies: Allergies; answer: string; onAnswer: (v: string) => void }) {
  if (allergies.status === "none") return <p className="text-sm text-ink-2">Según su ficha, no tiene alergias conocidas.</p>;
  if (allergies.status === "missing") {
    return (
      <div className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning-soft px-3 py-3">
        <Field label="¿Tiene alguna alergia?" hint="Nadie lo ha anotado. Lo que escribas queda en su ficha.">
          <Input value={answer} maxLength={1000} placeholder="Ej.: penicilina" onChange={(e) => onAnswer(e.target.value)} />
        </Field>
        {answer.trim() !== NO_ALLERGIES ? (
          <Button size="sm" variant="secondary" className="self-start" onClick={() => onAnswer(NO_ALLERGIES)}>
            No tiene
          </Button>
        ) : null}
      </div>
    );
  }
  const unreadable = allergies.status === "unreadable";
  return (
    <p role={unreadable ? "alert" : undefined} className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-sm text-ink ${unreadable ? "border-danger/40 bg-danger-soft" : "border-warning/40 bg-warning-soft"}`}>
      <AlertTriangle className={`mt-0.5 h-4 w-4 shrink-0 ${unreadable ? "text-danger" : "text-warning"}`} aria-hidden />
      {unreadable ? (
        <span>No pudimos leer sus alergias. Pregúntale antes de recetar y avísale a administración.</span>
      ) : (
        <span>
          <b>Alergias:</b> {allergies.text}
        </span>
      )}
    </p>
  );
}

/** Lo que hay que mirar de un medicamento: posible alergia, o que no se pudo revisar y cómo resolverlo. */
function ItemNotice({ review, name, onRename }: { review: Review | null; name: string; onRename: (name: string) => void }) {
  const [ingredient, setIngredient] = useState("");
  const warning = review?.warnings.find((w) => w.item === name);
  const note = review?.notes.find((n) => n.item === name);
  if (!warning && !note) return null;
  if (warning?.kind === "allergy") {
    return (
      <p role="alert" className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger-soft px-3 py-2 text-sm text-ink">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />
        <span>
          <b>Posible alergia.</b> {warning.reason}
        </span>
      </p>
    );
  }
  const suggestion = warning?.suggestion ?? note?.suggestion ?? null;
  // Se conoce el grupo del medicamento, solo falta confirmar el tipo de receta: no hay nada que completar.
  const canExplain = !suggestion && Boolean(warning);
  return (
    <div role="status" className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-ink">
      {warning ? <p>{warning.reason}</p> : null}
      {note ? <p className={warning ? "text-ink-2" : undefined}>{note.text}</p> : null}
      {suggestion ? (
        <Button size="sm" variant="secondary" className="self-start" onClick={() => onRename(suggestion)}>
          Cambiar a {suggestion}
        </Button>
      ) : null}
      {canExplain ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const text = ingredient.trim();
            if (text) onRename(`${name.replace(/\s*\([^)]*\)\s*$/, "")} (${text})`);
          }}
        >
          <Field label="¿Qué principio activo tiene?" className="min-w-0 flex-1">
            <Input value={ingredient} maxLength={60} placeholder="Ej.: amoxicilina" onChange={(e) => setIngredient(e.target.value)} />
          </Field>
          <Button size="sm" variant="secondary" type="submit" disabled={!ingredient.trim()}>
            Revisar
          </Button>
        </form>
      ) : null}
    </div>
  );
}

function Builder({
  open,
  initial,
  setup,
  patientId,
  appointmentId,
  onClose,
  onNoted,
  onIssued,
}: {
  open: boolean;
  initial: { items: RxItem[]; notes: string } | null;
  setup: Setup;
  patientId: string;
  appointmentId: string | null;
  onClose: () => void;
  /** Las alergias que se respondieron aquí quedaron en la ficha, se haya emitido la receta o no. */
  onNoted: (allergies: string) => void;
  onIssued: (number: number) => void;
}) {
  const [items, setItems] = useState<RxItem[]>([]);
  const [notes, setNotes] = useState("");
  const [publish, setPublish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<Warning[] | null>(null);
  /** Lo que se responde a «¿Tiene alguna alergia?» cuando nadie lo ha anotado. */
  const [answer, setAnswer] = useState("");
  const [review, setReview] = useState<Review | "failed" | null>(null);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);
  // Presentaciones y control de cada medicamento agregado (los resultados del buscador se limpian al agregar).
  const [known, setKnown] = useState<Record<string, Pick<Result, "forms" | "control">>>({});

  useEffect(() => {
    if (warnings || err) alertRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [warnings, err]);

  useEffect(() => {
    if (!initial) return;
    setItems(initial.items.filter((i) => i.name).length ? initial.items : []);
    setNotes(initial.notes);
    setPublish(false);
    setErr(null);
    setWarnings(null);
    setAnswer("");
    setReview(null);
    setQ("");
    setResults([]);
  }, [initial]);

  // Mientras se arma, cada medicamento se cruza con sus alergias. Al emitir, el servidor lo revisa otra vez.
  const names = JSON.stringify(items.map((i) => i.name));
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = setTimeout(async () => {
      const r = await call<{ review: Review }>(`/api/patients/${patientId}/prescriptions/review`, { json: { names: JSON.parse(names), allergies: answer.trim() || null } });
      if (alive) setReview(r.ok ? r.data.review : "failed");
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [open, names, answer, patientId]);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    if (q.trim().length < 2) {
      setResults([]);
      return;
    }
    timer.current = setTimeout(async () => {
      const r = await call<{ items: Result[] }>(`/api/prescriptions/search?q=${encodeURIComponent(q.trim())}`);
      setResults(r.ok ? r.data.items : []);
    }, 220);
  }, [q]);

  /** Medicamentos con la dosis traída de otra receta de quien firma: pudo ser para una persona muy distinta. */
  const [copied, setCopied] = useState<string[]>([]);
  const add = (r: Result | null) => {
    const used = r?.used[0];
    const name = r ? r.name : q.trim();
    if (!name) return;
    if (r) setKnown((k) => ({ ...k, [r.name]: { forms: r.forms, control: r.control } }));
    setItems((list) => [...list, { ...EMPTY, name, presentation: r?.forms[0] ?? "", ...(used ?? {}) }]);
    if (used) setCopied((c) => [...c, name]);
    setQ("");
    setResults([]);
    setWarnings(null);
  };
  const patch = (i: number, p: Partial<RxItem>) => {
    setItems((list) => list.map((x, k) => (k === i ? { ...x, ...p } : x)));
    if ("dose" in p || "frequency" in p || "duration" in p) setCopied((c) => c.filter((n) => n !== items[i]?.name));
    setWarnings(null);
  };

  const issue = async (acknowledge = false) => {
    setBusy(true);
    setErr(null);
    const r = await call<{ prescription: { number: number; text: string } }>(`/api/patients/${patientId}/prescriptions`, {
      json: { items, notes: notes.trim() || null, appointmentId, publish, acknowledgeAllergies: acknowledge, allergies: answer.trim() || null },
    });
    setBusy(false);
    if (allergies.status === "missing" && answer.trim() && (r.ok || r.code === "ALLERGY")) onNoted(answer.trim());
    if (r.ok) return onIssued(r.data.prescription.number);
    if (r.code === "ALLERGY" && r.warnings?.length) return setWarnings(r.warnings);
    setErr(r.error);
  };

  const formsFor = (name: string) => known[name]?.forms ?? [];
  const live = review === "failed" ? null : review;
  const allergies = live?.allergies ?? setup.allergies;
  const control = live ? live.control : items.map((i) => known[i.name]?.control).find(Boolean) ?? null;
  const risky = (warnings ?? []).some((w) => w.kind === "allergy");
  /** Cambia el nombre sin perder la presentación ni la dosis ya escritas. */
  const rename = (i: number, name: string) => {
    setKnown((k) => ({ ...k, [name]: k[items[i].name] ?? { forms: [], control: null } }));
    patch(i, { name: name.slice(0, 120) });
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      width={640}
      title="Nueva receta"
      description={setup.vademecum ? "Busca el medicamento o escríbelo. Sale como PDF con tu firma." : "Escribe cada medicamento. El buscador de medicamentos está en los planes Plus y Total."}
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-sm text-ink-2">
            <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} className="h-4 w-4 accent-[var(--accent)]" />
            Publicar en el portal del paciente
          </label>
          <span className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button loading={busy} disabled={!items.length || Boolean(warnings)} onClick={() => void issue(false)}>
              Emitir receta
            </Button>
          </span>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <AllergyLine allergies={allergies} answer={answer} onAnswer={(v) => { setAnswer(v); setWarnings(null); }} />
        {review === "failed" ? <p role="status" className="rounded-xl border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-ink">No pudimos revisar alergias en este momento. Se revisan de nuevo al emitir.</p> : null}
        <div ref={alertRef} className="flex flex-col gap-3 empty:hidden">
        {err ? <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{err}</p> : null}
        {warnings ? (
          <div role="alert" className="flex flex-col gap-2 rounded-xl border border-danger/40 bg-danger-soft px-3 py-3 text-sm text-ink">
            <p className="font-semibold">{risky ? "Posible alergia" : "No pudimos revisar alergias"}</p>
            <ul className="list-disc pl-5">
              {warnings.map((w) => (
                <li key={`${w.item}-${w.reason}`}>
                  {w.item ? <b>{w.item}: </b> : null}
                  {w.reason}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => setWarnings(null)}>
                Volver y cambiar
              </Button>
              <Button size="sm" variant="danger" loading={busy} onClick={() => void issue(true)}>
                Emitir igual (queda registrado)
              </Button>
            </div>
          </div>
        ) : null}
        </div>

        <div className="relative">
          <Input
            icon={Search}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add(results[0] ?? null);
              }
            }}
            placeholder={setup.vademecum ? "Buscar medicamento o grupo (p. ej. amoxi, AINE)" : "Nombre del medicamento"}
            aria-label="Buscar medicamento"
          />
          {q.trim().length >= 2 ? (
            <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-auto rounded-xl border border-line bg-surface shadow-lg" role="listbox" aria-label="Resultados">
              {results.map((r) => (
                <li key={`${r.source}-${r.name}`}>
                  <button type="button" role="option" aria-selected={false} onClick={() => add(r)} className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-surface-2">
                    <span className="text-sm font-medium text-ink">
                      {r.name}
                      {r.control ? <span className="ml-2 text-xs font-normal text-ink-3">· {CONTROL[r.control]}</span> : null}
                    </span>
                    <span className="text-xs text-ink-3">
                      {r.group}
                      {r.used.length ? ` · usaste: ${posology({ ...r.used[0] }) || "—"}` : ""}
                    </span>
                  </button>
                </li>
              ))}
              <li>
                <button type="button" onClick={() => add(null)} className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-ink-2 hover:bg-surface-2">
                  <Plus className="h-4 w-4" aria-hidden /> Agregar «{q.trim()}» escrito a mano
                </button>
              </li>
            </ul>
          ) : null}
        </div>

        {!items.length ? <p className="text-sm text-ink-3">Agrega el primer medicamento desde el buscador.</p> : null}
        {items.map((it, i) => {
          const forms = formsFor(it.name);
          return (
            <div key={i} className="flex flex-col gap-3 rounded-2xl border border-line p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold text-ink">
                  {i + 1}. {it.name}
                </p>
                <Button size="sm" variant="ghost" icon={Trash2} aria-label={`Quitar ${it.name}`} onClick={() => { setItems(items.filter((_, k) => k !== i)); setWarnings(null); }} />
              </div>
              <ItemNotice review={live} name={it.name} onRename={(name) => rename(i, name)} />
              {copied.includes(it.name) ? (
                <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm text-ink">
                  Copiamos la dosis de tu última receta de este medicamento. Revisa que le sirva a esta persona.{" "}
                  <button type="button" onClick={() => patch(i, { dose: "", frequency: "", duration: "", quantity: "" })} className="font-semibold text-accent-strong underline underline-offset-2">
                    Dejar en blanco
                  </button>
                </p>
              ) : null}
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Presentación" optional>
                  {forms.length > 1 ? (
                    <Select value={it.presentation} onChange={(v) => patch(i, { presentation: v })} options={forms.map((f) => ({ value: f, label: f }))} />
                  ) : (
                    <Input value={it.presentation} maxLength={80} placeholder="Ej.: comprimido 500 mg" onChange={(e) => patch(i, { presentation: e.target.value })} />
                  )}
                </Field>
                <Field label="Dosis">
                  <Input value={it.dose} maxLength={80} placeholder="Ej.: 1 comprimido" onChange={(e) => patch(i, { dose: e.target.value })} />
                </Field>
                <Field label="Vía">
                  <Select value={it.route} onChange={(v) => patch(i, { route: v })} options={setup.routes.map((r) => ({ value: r, label: r }))} />
                </Field>
                <div>
                  <Field label="Frecuencia">
                    <Input value={it.frequency} maxLength={80} list={`rx-freq-${i}`} placeholder="Ej.: cada 8 horas" onChange={(e) => patch(i, { frequency: e.target.value })} />
                  </Field>
                  <datalist id={`rx-freq-${i}`}>{setup.frequencies.map((f) => <option key={f} value={f} />)}</datalist>
                </div>
                <div>
                  <Field label="Duración" optional>
                    <Input value={it.duration} maxLength={80} list={`rx-dur-${i}`} placeholder="Ej.: por 5 días" onChange={(e) => patch(i, { duration: e.target.value })} />
                  </Field>
                  <datalist id={`rx-dur-${i}`}>{setup.durations.map((f) => <option key={f} value={f} />)}</datalist>
                </div>
                <Field label="Cantidad a despachar" optional>
                  <Input value={it.quantity} maxLength={80} placeholder="Ej.: 15 comprimidos" onChange={(e) => patch(i, { quantity: e.target.value })} />
                </Field>
              </div>
              <Field label="Indicaciones de este medicamento" optional>
                <Input value={it.instructions} maxLength={300} placeholder="Ej.: tomar con comida" onChange={(e) => patch(i, { instructions: e.target.value })} />
              </Field>
            </div>
          );
        })}
        {control ? <p className="text-xs text-ink-3">Incluye un medicamento con {CONTROL[control].toLowerCase()}: el PDF lo indica.</p> : null}
        <Field label="Indicaciones generales" optional>
          <Textarea value={notes} maxLength={1000} rows={3} onChange={(e) => setNotes(e.target.value)} placeholder="Ej.: control en 7 días" />
        </Field>
      </div>
    </SidePanel>
  );
}
