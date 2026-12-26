"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ClipboardList, ShieldAlert, ShieldCheck } from "lucide-react";
import { Card, EmptyState, Loading, Notice, PageHead, Segmented, Stat, StatusPill, View, btnClass, zs } from "@/presentation/ui/zs";
import { SidePanel } from "@/presentation/ui/SidePanel";
import { Field } from "@/presentation/ui/Field";
import { AE_CATEGORIES, AE_SEVERITIES, INCIDENTS_ABOUT, aeCategoryLabel, aeSeverityLabel, aeStatusLabel, closeProblem, isUrgentSeverity } from "@/lib/quality/adverseEvents";
import { chileDateString } from "@/lib/chileTime";

/**
 * GC06 · Registro de incidentes (ex «Eventos adversos»). Cualquiera del equipo notifica; el Administrador ve todos, analiza y cierra.
 * Los graves y centinela avisan de inmediato a Administración y exigen análisis y medidas para cerrarse.
 */

type Item = {
  id: string;
  folio: number;
  occurredAt: string;
  reportedAt: string;
  category: string;
  severity: string;
  status: "REPORTADO" | "EN_ANALISIS" | "CERRADO";
  place: string | null;
  patientInformed: boolean;
  patient: { id: string; name: string } | null;
  reportedBy: string;
  description: string;
  immediateActions: string | null;
  analysis: string | null;
  correctiveActions: string | null;
  closedAt: string | null;
};
type Summary = { total: number; open: number; bySeverity: Record<string, number> };
type Filter = "todos" | "REPORTADO" | "EN_ANALISIS" | "CERRADO";
type PatientHit = { id: string; firstName: string; lastName: string; run?: string | null };

const when = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(new Date(iso));

const severityTone = (s: string) => (s === "CENTINELA" || s === "GRAVE" ? "err" : s === "MODERADO" ? "warn" : s === "LEVE" ? "info" : "off");
const statusTone = (s: string) => (s === "CERRADO" ? "ok" : s === "EN_ANALISIS" ? "info" : "warn");

const nowTime = () =>
  new Intl.DateTimeFormat("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Santiago" }).format(new Date());

const textarea = `${zs.input} min-h-[96px] resize-y`;

function usePatientSearch() {
  const [hits, setHits] = useState<PatientHit[] | null>(null);
  const timer = useRef<number | null>(null);
  const search = (q: string) => {
    if (timer.current) window.clearTimeout(timer.current);
    if (q.trim().length < 2) return setHits(null);
    timer.current = window.setTimeout(async () => {
      const res = await fetch(`/api/patients?q=${encodeURIComponent(q.trim())}&pageSize=6`, { cache: "no-store" }).catch(() => null);
      const j = await res?.json().catch(() => null);
      setHits(res?.ok && j?.ok ? j.items : []);
    }, 200);
  };
  return { hits, search, clear: () => setHits(null) };
}

function ReportPanel({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (folio: number) => void }) {
  const [date, setDate] = useState(() => chileDateString(new Date()));
  const [time, setTime] = useState(nowTime);
  const [category, setCategory] = useState("");
  const [severity, setSeverity] = useState("");
  const [place, setPlace] = useState("");
  const [description, setDescription] = useState("");
  const [immediate, setImmediate] = useState("");
  const [patient, setPatient] = useState<PatientHit | null>(null);
  const [patientQuery, setPatientQuery] = useState("");
  const [informed, setInformed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ps = usePatientSearch();

  useEffect(() => {
    if (!open) return;
    setDate(chileDateString(new Date()));
    setTime(nowTime());
    setCategory("");
    setSeverity("");
    setPlace("");
    setDescription("");
    setImmediate("");
    setPatient(null);
    setPatientQuery("");
    setInformed(false);
    setError(null);
  }, [open]);

  const submit = async () => {
    if (!category) return setError("Elige qué pasó.");
    if (!severity) return setError("Elige la gravedad.");
    if (description.trim().length < 10) return setError("Describe qué pasó (al menos 10 letras).");
    setSaving(true);
    setError(null);
    const res = await fetch("/api/eventos-adversos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        occurredDate: date,
        occurredTime: time,
        category,
        severity,
        description,
        immediateActions: immediate || null,
        place: place || null,
        patientId: patient?.id ?? null,
        patientInformed: informed,
      }),
    }).catch(() => null);
    const j = await res?.json().catch(() => null);
    setSaving(false);
    if (!res?.ok || !j?.ok) return setError(j?.error ?? "No se pudo notificar. Revisa tu conexión e intenta de nuevo.");
    onDone(j.event.folio);
  };

  return (
    <SidePanel
      open={open}
      onClose={onClose}
      title="Anotar un incidente"
      description="Lo ve Administración. Anotar no es culpar: sirve para que no vuelva a pasar."
      width={560}
      footer={
        <>
          <button type="button" className={btnClass("quiet", "md")} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className={btnClass("primary", "md")} onClick={submit} disabled={saving}>
            {saving ? "Guardando…" : "Anotar"}
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fecha" required>
            <input type="date" className={zs.input} value={date} max={chileDateString(new Date())} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Hora" required>
            <input type="time" className={zs.input} value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
        <Field label="Qué pasó" required>
          <select className={zs.input} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Elige…</option>
            {AE_CATEGORIES.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-slate-900">Gravedad</legend>
          {AE_SEVERITIES.map((s) => (
            <label
              key={s.key}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 transition-colors ${severity === s.key ? "border-accent bg-accent/[0.06]" : "border-slate-200 hover:bg-slate-50"}`}
            >
              <input type="radio" name="severity" className="mt-1" checked={severity === s.key} onChange={() => setSeverity(s.key)} />
              <span>
                <span className="block text-sm font-medium text-slate-900">{s.label}</span>
                <span className="block text-[13px] text-slate-600">{s.hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        {isUrgentSeverity(severity) ? (
          <Notice tone="err" icon={AlertTriangle}>
            Se avisará de inmediato a Administración por la campana y por correo.
          </Notice>
        ) : null}
        <Field label="¿Qué pasó?" required hint="Hechos, sin juicios: qué, dónde y cómo se detectó.">
          <textarea className={textarea} value={description} maxLength={4000} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <Field label="¿Qué se hizo en el momento?" optional>
          <textarea className={textarea} value={immediate} maxLength={2000} onChange={(e) => setImmediate(e.target.value)} />
        </Field>
        <Field label="Lugar" optional hint="Box, sala de espera, baño…">
          <input className={zs.input} value={place} maxLength={120} onChange={(e) => setPlace(e.target.value)} />
        </Field>
        <Field label="Paciente afectado" optional>
          {patient ? (
            <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5">
              <span className="text-sm text-slate-900">
                {patient.firstName} {patient.lastName}
              </span>
              <button type="button" className="text-[13px] font-medium text-accent-strong" onClick={() => setPatient(null)}>
                Quitar
              </button>
            </div>
          ) : (
            <div className="relative">
              <input
                className={zs.input}
                placeholder="Busca por nombre o RUT"
                value={patientQuery}
                onChange={(e) => {
                  setPatientQuery(e.target.value);
                  ps.search(e.target.value);
                }}
              />
              {ps.hits ? (
                <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
                  {ps.hits.length ? (
                    ps.hits.map((h) => (
                      <li key={h.id}>
                        <button
                          type="button"
                          className="w-full px-3 py-2 text-left text-sm hover:bg-slate-50"
                          onClick={() => {
                            setPatient(h);
                            setPatientQuery("");
                            ps.clear();
                          }}
                        >
                          {h.firstName} {h.lastName}
                          {h.run ? <span className="ml-2 text-slate-500">{h.run}</span> : null}
                        </button>
                      </li>
                    ))
                  ) : (
                    <li className="px-3 py-2 text-sm text-slate-500">Sin resultados.</li>
                  )}
                </ul>
              ) : null}
            </div>
          )}
        </Field>
        {patient ? (
          <label className="flex items-center gap-2 text-sm text-slate-800">
            <input type="checkbox" checked={informed} onChange={(e) => setInformed(e.target.checked)} />
            Ya se le informó al paciente o a su familia
          </label>
        ) : null}
        {error ? <Notice tone="err">{error}</Notice> : null}
      </div>
    </SidePanel>
  );
}

function DetailPanel({ item, canManage, onClose, onSaved }: { item: Item | null; canManage: boolean; onClose: () => void; onSaved: () => void }) {
  const [analysis, setAnalysis] = useState("");
  const [corrective, setCorrective] = useState("");
  const [informed, setInformed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAnalysis(item?.analysis ?? "");
    setCorrective(item?.correctiveActions ?? "");
    setInformed(item?.patientInformed ?? false);
    setError(null);
  }, [item]);

  if (!item) return null;
  const closed = item.status === "CERRADO";

  const save = async (status?: "EN_ANALISIS" | "CERRADO") => {
    if (status === "CERRADO") {
      const problem = closeProblem({ severity: item.severity, analysis, correctiveActions: corrective });
      if (problem) return setError(problem);
    }
    setSaving(true);
    setError(null);
    const res = await fetch(`/api/eventos-adversos/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, analysis: analysis || null, correctiveActions: corrective || null, patientInformed: informed }),
    }).catch(() => null);
    const j = await res?.json().catch(() => null);
    setSaving(false);
    if (!res?.ok || !j?.ok) return setError(j?.error ?? "No se pudo guardar. Intenta de nuevo.");
    onSaved();
  };

  return (
    <SidePanel
      open
      onClose={onClose}
      title={`Incidente N° ${item.folio}`}
      description={`${aeCategoryLabel(item.category)} · ${when(item.occurredAt)}`}
      width={600}
      footer={
        canManage ? (
          <>
            {closed ? (
              <button type="button" className={btnClass("quiet", "md")} disabled={saving} onClick={() => save("EN_ANALISIS")}>
                Reabrir
              </button>
            ) : (
              <>
                <button type="button" className={btnClass("quiet", "md")} disabled={saving} onClick={() => save(item.status === "REPORTADO" ? "EN_ANALISIS" : undefined)}>
                  {item.status === "REPORTADO" ? "Guardar y pasar a análisis" : "Guardar"}
                </button>
                <button type="button" className={btnClass("primary", "md")} disabled={saving} onClick={() => save("CERRADO")}>
                  Cerrar incidente
                </button>
              </>
            )}
          </>
        ) : (
          <button type="button" className={btnClass("quiet", "md")} onClick={onClose}>
            Cerrar
          </button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <StatusPill tone={severityTone(item.severity)}>{aeSeverityLabel(item.severity)}</StatusPill>
          <StatusPill tone={statusTone(item.status)}>{aeStatusLabel(item.status)}</StatusPill>
        </div>
        <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-slate-500">Notificó</dt>
          <dd className="text-slate-900">
            {item.reportedBy} · {when(item.reportedAt)}
          </dd>
          {item.place ? (
            <>
              <dt className="text-slate-500">Lugar</dt>
              <dd className="text-slate-900">{item.place}</dd>
            </>
          ) : null}
          <dt className="text-slate-500">Paciente</dt>
          <dd className="text-slate-900">
            {item.patient ? (
              <Link className="hover:underline" href={`/pacientes/${item.patient.id}`}>
                {item.patient.name}
              </Link>
            ) : (
              "Sin paciente asociado"
            )}
          </dd>
          {item.closedAt ? (
            <>
              <dt className="text-slate-500">Cerrado</dt>
              <dd className="text-slate-900">{when(item.closedAt)}</dd>
            </>
          ) : null}
        </dl>
        <section>
          <h3 className="mb-1 text-sm font-semibold text-slate-900">Qué pasó</h3>
          <p className="whitespace-pre-wrap text-sm text-slate-700">{item.description}</p>
        </section>
        {item.immediateActions ? (
          <section>
            <h3 className="mb-1 text-sm font-semibold text-slate-900">Qué se hizo en el momento</h3>
            <p className="whitespace-pre-wrap text-sm text-slate-700">{item.immediateActions}</p>
          </section>
        ) : null}
        {canManage ? (
          <>
            <Field label="Análisis de causas" hint={isUrgentSeverity(item.severity) ? "Obligatorio para cerrar un incidente grave o centinela." : "Por qué ocurrió: personas, proceso, equipo, entorno."}>
              <textarea className={textarea} value={analysis} disabled={closed} maxLength={6000} onChange={(e) => setAnalysis(e.target.value)} />
            </Field>
            <Field label="Medidas para que no se repita" hint={isUrgentSeverity(item.severity) ? "Obligatorio para cerrar un incidente grave o centinela." : undefined}>
              <textarea className={textarea} value={corrective} disabled={closed} maxLength={6000} onChange={(e) => setCorrective(e.target.value)} />
            </Field>
            {item.patient ? (
              <label className="flex items-center gap-2 text-sm text-slate-800">
                <input type="checkbox" checked={informed} disabled={closed} onChange={(e) => setInformed(e.target.checked)} />
                Se le informó al paciente o a su familia
              </label>
            ) : null}
          </>
        ) : item.analysis || item.correctiveActions ? (
          <Notice icon={ShieldCheck}>Administración ya lo está revisando.</Notice>
        ) : null}
        {error ? <Notice tone="err">{error}</Notice> : null}
      </div>
    </SidePanel>
  );
}

export default function AdverseEventsScreen() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [canManage, setCanManage] = useState(false);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("todos");
  const [reporting, setReporting] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/eventos-adversos", { cache: "no-store" }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok || !j?.ok) {
      setError(j?.error ?? "No se pudieron cargar los incidentes.");
      setItems([]);
      return;
    }
    setError(null);
    setItems(j.items);
    setSummary(j.summary);
    setCanManage(Boolean(j.canManage));
    setOff(j.enabled === false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => (items ?? []).filter((i) => filter === "todos" || i.status === filter), [items, filter]);
  const counts = useMemo(() => {
    const c = { REPORTADO: 0, EN_ANALISIS: 0, CERRADO: 0 };
    for (const i of items ?? []) c[i.status]++;
    return c;
  }, [items]);
  const open = items?.find((i) => i.id === openId) ?? null;
  const serious = (summary?.bySeverity.GRAVE ?? 0) + (summary?.bySeverity.CENTINELA ?? 0);
  const blocked = off || Boolean(error && !items?.length);

  return (
    <View label="Registro de incidentes">
      <PageHead
        tag="Calidad"
        title="Registro"
        accent="de incidentes"
        lead={canManage ? "Lo que anotó tu equipo: revisa por qué pasó, qué harán para que no se repita y ciérralo." : "Si algo dañó o pudo dañar a un paciente, anótalo aquí."}
        actions={
          blocked ? null : (
            <button type="button" className={btnClass("primary", "md")} onClick={() => setReporting(true)}>
              <ShieldAlert className="h-4 w-4" aria-hidden />
              Anotar incidente
            </button>
          )
        }
      />

      {done ? <Notice icon={ShieldCheck}>{done}</Notice> : null}

      {items === null ? (
        <Loading />
      ) : off ? (
        <Card>
          <p className="max-w-[62ch] text-[15px] leading-relaxed text-slate-700">{INCIDENTS_ABOUT}</p>
          <p className="mt-3 text-sm text-slate-600">
            Está apagado.{" "}
            {canManage ? <Link href="/configuracion/incidentes" className="font-semibold text-accent-strong underline underline-offset-2">Encenderlo en Configuración</Link> : "Lo enciende Administración, en Configuración."}
          </p>
        </Card>
      ) : blocked ? (
        <Notice tone="err">{error}</Notice>
      ) : (
        <>
          {canManage && summary ? (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
              <Stat label="Anotados" value={summary.total} icon={ClipboardList} />
              <Stat label="Sin cerrar" value={summary.open} icon={AlertTriangle} />
              <Stat label="Graves o centinela" value={serious} icon={ShieldAlert} />
            </div>
          ) : null}

          {items.length ? (
            <Segmented
              label="Estado"
              value={filter}
              onChange={setFilter}
              items={[
                { id: "todos", label: "Todos", count: items.length },
                { id: "REPORTADO", label: "Por revisar", count: counts.REPORTADO },
                { id: "EN_ANALISIS", label: "En análisis", count: counts.EN_ANALISIS },
                { id: "CERRADO", label: "Cerrados", count: counts.CERRADO },
              ]}
            />
          ) : null}

          <Card>
            {!visible.length ? (
              <EmptyState title={items.length ? "No hay incidentes con ese estado" : canManage ? "No hay incidentes anotados" : "No has anotado incidentes"}>
                Anotar caídas, errores de medicación o fallas de equipos ayuda a que no se repitan. Es parte de la acreditación en salud.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-slate-100">
                {visible.map((i) => (
                  <li key={i.id}>
                    <button type="button" className="flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left hover:bg-accent/[0.04]" onClick={() => setOpenId(i.id)}>
                      <span className="min-w-0">
                        <span className="block font-medium text-slate-900">
                          N° {i.folio} · {aeCategoryLabel(i.category)}
                        </span>
                        <span className="block text-[13px] text-slate-600">
                          {when(i.occurredAt)}
                          {i.patient ? ` · ${i.patient.name}` : ""} · anotó {i.reportedBy}
                        </span>
                      </span>
                      <span className="flex flex-wrap gap-2">
                        <StatusPill tone={severityTone(i.severity)}>{aeSeverityLabel(i.severity)}</StatusPill>
                        <StatusPill tone={statusTone(i.status)}>{aeStatusLabel(i.status)}</StatusPill>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}

      <ReportPanel
        open={reporting}
        onClose={() => setReporting(false)}
        onDone={(folio) => {
          setReporting(false);
          setDone(`Incidente N° ${folio} anotado. Gracias: Administración lo revisará.`);
          void load();
        }}
      />
      <DetailPanel
        item={open}
        canManage={canManage}
        onClose={() => setOpenId(null)}
        onSaved={() => {
          setOpenId(null);
          void load();
        }}
      />
    </View>
  );
}
