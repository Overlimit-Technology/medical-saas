"use client";

/**
 * Historial de actividades de la sede (Configuración → Historial): quién hizo qué, cuándo y desde dónde.
 * Incluye inicios de sesión, fichas, pipeline del CRM, campañas, configuración, usuarios y exportaciones.
 * Filtros por persona, módulo, tipo y fecha, búsqueda y exportación a CSV. Solo lectura.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, KeyRound, Search, ShieldAlert } from "lucide-react";
import { ACTION_LABEL, AUDIT_MODULES, MODULE_LABEL, type AuditRow } from "@/lib/audit/catalog";
import { EmptyState, Loading, Notice, PageHead, StatusPill, View, btnClass, zs } from "@/presentation/ui/zs";

type Actor = { id: string; name: string };
type Filters = { usuario: string; modulo: string; accion: string; desde: string; hasta: string; q: string; seguridad: boolean };
const EMPTY: Filters = { usuario: "", modulo: "", accion: "", desde: "", hasta: "", q: "", seguridad: false };

const fmtDay = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", weekday: "long", day: "numeric", month: "long", year: "numeric" });
const fmtTime = new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function query(f: Filters, extra: Record<string, string> = {}) {
  const qs = new URLSearchParams();
  if (f.usuario) qs.set("usuario", f.usuario);
  if (f.modulo) qs.set("modulo", f.modulo);
  if (f.accion) qs.set("accion", f.accion);
  if (f.desde) qs.set("desde", f.desde);
  if (f.hasta) qs.set("hasta", f.hasta);
  if (f.q.trim()) qs.set("q", f.q.trim());
  if (f.seguridad) qs.set("seguridad", "1");
  for (const [k, v] of Object.entries(extra)) qs.set(k, v);
  return qs.toString();
}

const select = "min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13.5px] text-slate-800 outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/25";

/** PS09: estado del cifrado de la ficha (ver /api/health/clinical-crypto). */
type KeyStatus = "ok" | "rotating" | "mismatch" | "missing" | "invalid";

export default function Historial() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [actors, setActors] = useState<Actor[]>([]);
  const [keyStatus, setKeyStatus] = useState<KeyStatus | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La búsqueda espera a que se deje de escribir.
  useEffect(() => {
    const t = setTimeout(() => setFilters((f) => (f.q === search ? f : { ...f, q: search })), 350);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async (f: Filters, offset: number) => {
    const res = await fetch(`/api/configuracion/historial?${query(f, { offset: String(offset) })}`, { cache: "no-store" });
    const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; rows?: AuditRow[]; hasMore?: boolean; actors?: Actor[] | null; keyStatus?: KeyStatus } | null;
    if (!res.ok || !json?.ok) throw new Error(json?.error || "No se pudo cargar el historial.");
    return json;
  }, []);

  useEffect(() => {
    let alive = true;
    setRows(null);
    setError(null);
    load(filters, 0)
      .then((json) => {
        if (!alive) return;
        setRows(json.rows ?? []);
        setHasMore(Boolean(json.hasMore));
        if (json.actors) setActors(json.actors);
        if (json.keyStatus) setKeyStatus(json.keyStatus);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [filters, load]);

  async function more() {
    if (!rows) return;
    setLoadingMore(true);
    try {
      const json = await load(filters, rows.length);
      setRows([...rows, ...(json.rows ?? [])]);
      setHasMore(Boolean(json.hasMore));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar más.");
    } finally {
      setLoadingMore(false);
    }
  }

  // Filas agrupadas por día, en orden.
  const days = useMemo(() => {
    const out: Array<{ day: string; items: AuditRow[] }> = [];
    for (const r of rows ?? []) {
      const day = fmtDay.format(new Date(r.at));
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(r);
      else out.push({ day, items: [r] });
    }
    return out;
  }, [rows]);

  const set = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));
  const active = Object.entries(filters).some(([k, v]) => k !== "q" && Boolean(v)) || Boolean(filters.q);

  return (
    <View label="Historial de actividades" wide>
      <Link href="/configuracion" className="text-[13px] font-semibold text-slate-500 hover:text-slate-900">
        ← Configuración
      </Link>
      <PageHead
        tag="Seguridad"
        title="Historial de"
        accent="actividades"
        lead="Quién hizo qué, cuándo y desde dónde. Se registra solo y no se puede editar ni borrar."
        actions={
          <a href={`/api/configuracion/historial?${query(filters, { formato: "csv" })}`} className={btnClass("quiet", "sm")}>
            <Download className="h-4 w-4" strokeWidth={1.8} />
            Exportar CSV
          </a>
        }
      />

      {keyStatus && keyStatus !== "ok" && keyStatus !== "rotating" ? (
        <Notice tone="err" icon={KeyRound}>
          {keyStatus === "missing"
            ? "Falta la clave de cifrado de la ficha (CLINICAL_DATA_KEY). Mientras falte, la ficha clínica no guarda datos: configúrala en las variables de entorno del servidor."
            : keyStatus === "mismatch"
              ? "La clave de cifrado de la ficha (CLINICAL_DATA_KEY) no coincide con la de los datos ya guardados. La ficha clínica no guarda datos hasta corregirla: avísale al administrador de Zensya."
              : "La clave de cifrado de la ficha (CLINICAL_DATA_KEY) no es válida: debe ser de 32 bytes en base64. La ficha clínica no guarda datos hasta corregirla."}
        </Notice>
      ) : null}

      <div className={`${zs.card} flex flex-col gap-3`}>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" strokeWidth={1.8} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por persona, interesado, IP o detalle…"
            className={`${zs.input} pl-10`}
            aria-label="Buscar en el historial"
          />
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <select className={select} value={filters.usuario} onChange={(e) => set({ usuario: e.target.value })} aria-label="Persona">
            <option value="">Todas las personas</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
          <select className={select} value={filters.modulo} onChange={(e) => set({ modulo: e.target.value, accion: "" })} aria-label="Módulo">
            <option value="">Todos los módulos</option>
            {AUDIT_MODULES.map((m) => (
              <option key={m} value={m}>
                {MODULE_LABEL[m]}
              </option>
            ))}
          </select>
          <select className={select} value={filters.accion} onChange={(e) => set({ accion: e.target.value })} aria-label="Tipo de acción">
            <option value="">Todos los tipos</option>
            {Object.entries(ACTION_LABEL).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <input type="date" className={select} value={filters.desde} max={filters.hasta || undefined} onChange={(e) => set({ desde: e.target.value })} aria-label="Desde" />
          <input type="date" className={select} value={filters.hasta} min={filters.desde || undefined} onChange={(e) => set({ hasta: e.target.value })} aria-label="Hasta" />
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[13px]">
          <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600">
            <input type="checkbox" checked={filters.seguridad} onChange={(e) => set({ seguridad: e.target.checked })} className="h-4 w-4 accent-[rgb(var(--rd-accent))]" />
            Solo eventos de seguridad
          </label>
          {active ? (
            <button
              type="button"
              className="font-semibold text-accent-strong hover:underline"
              onClick={() => {
                setSearch("");
                setFilters(EMPTY);
              }}
            >
              Limpiar filtros
            </button>
          ) : null}
        </div>
      </div>

      {error ? <Notice tone="err">{error}</Notice> : null}
      {!rows && !error ? <Loading label="Cargando historial…" /> : null}
      {rows && rows.length === 0 ? <EmptyState title="Sin actividad">No hay eventos con estos filtros.</EmptyState> : null}

      {days.map((d) => (
        <section key={d.day} className="flex flex-col gap-2">
          <h2 className={`${zs.label} first-letter:uppercase`}>{d.day}</h2>
          <ul className={`${zs.card} !p-0 divide-y divide-slate-200/70 overflow-hidden`}>
            {d.items.map((r) => (
              <li key={r.id} className="grid grid-cols-[56px_1fr] gap-x-3 gap-y-1 px-4 py-3 sm:grid-cols-[64px_minmax(0,1fr)_auto] sm:px-5">
                <span className="pt-0.5 font-mono text-[12.5px] tabular-nums text-slate-500">{fmtTime.format(new Date(r.at))}</span>
                <div className="min-w-0">
                  <p className="text-[14px] text-slate-800">
                    <b className="font-semibold text-slate-900">{r.actorName}</b> · {r.summary}
                  </p>
                  <p className="mt-0.5 flex flex-wrap gap-x-2 text-[12.5px] text-slate-500">
                    <span>{r.module ? MODULE_LABEL[r.module] : "General"}</span>
                    {r.ip ? <span>· IP {r.ip}</span> : null}
                    {r.device ? <span>· {r.device}</span> : null}
                  </p>
                </div>
                <div className="col-start-2 sm:col-start-auto sm:self-center">
                  {r.security ? (
                    <StatusPill tone={r.action === "login_failed" || r.action === "new_device" ? "err" : "warn"}>
                      <ShieldAlert className="h-3.5 w-3.5" strokeWidth={2} />
                      {r.actionLabel}
                    </StatusPill>
                  ) : (
                    <StatusPill tone="off">{r.actionLabel}</StatusPill>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {hasMore ? (
        <div className="flex justify-center">
          <button type="button" onClick={() => void more()} disabled={loadingMore} className={btnClass("quiet", "sm")}>
            {loadingMore ? "Cargando…" : "Ver más"}
          </button>
        </div>
      ) : null}
    </View>
  );
}
