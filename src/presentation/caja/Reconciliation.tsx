"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Download, FileUp, Loader2, Plus, Undo2 } from "lucide-react";
import { PageHead, View, btnClass, zs } from "@/presentation/ui/zs";
import { FileButton } from "@/presentation/ui";

type Machine = { id: string; name: string; active: boolean };
type Item = {
  key: string;
  source: "BANK" | "ZENSYA";
  state: "MATCHED" | "BANK_ONLY" | "ZENSYA_ONLY" | "REVIEWED";
  id: string;
  machine: string;
  day: string;
  at: string;
  hasTime: boolean;
  amount: number;
  authCode: string | null;
  last4: string | null;
  label: string;
  note: string | null;
};
type Line = { day: string; machine: string; bankTotal: number; zensyaTotal: number; matched: number; bankOnly: number; zensyaOnly: number; difference: number };
type Data = {
  from: string;
  to: string;
  tolerance: number;
  machines: Machine[];
  mappings: Array<{ id: string; name: string }>;
  imports: Array<{ id: string; machineName: string; fileName: string; rowCount: number; duplicates: number; dateFrom: string | null; dateTo: string | null; createdAt: string }>;
  items: Item[];
  report: Line[];
  summary: { matched: number; bankOnly: number; zensyaOnly: number };
  isAdmin: boolean;
};
type Preview = { headers: string[]; sample: string[][]; rowCount: number; preset: string | null };

const PRESET_LABEL: Record<string, string> = { transbank: "Transbank", getnet: "Getnet", bci: "BCI", klap: "Klap" };
const STATE_LABEL: Record<Item["state"], string> = { MATCHED: "Calza", BANK_ONLY: "Solo en el banco", ZENSYA_ONLY: "Solo en Zensya", REVIEWED: "Revisado" };
const clp = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("es-CL")}`;
const hm = (i: Item) => (i.hasTime ? new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(i.at)) : "sin hora");
const dmy = (d: string) => d.split("-").reverse().join("-");

async function post<T>(body: unknown): Promise<T> {
  const res = await fetch("/api/caja/conciliacion", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = (await res.json().catch(() => null)) as ({ ok: boolean; error?: string } & T) | null;
  if (!j?.ok) throw new Error(j?.error ?? "No se pudo completar.");
  return j;
}

const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(new Error("No se pudo leer el archivo."));
    r.readAsDataURL(file);
  });

export default function Reconciliation() {
  const [data, setData] = useState<Data | null>(null);
  const [range, setRange] = useState<{ from: string; to: string; machine: string }>({ from: "", to: "", machine: "" });
  const [tab, setTab] = useState<"BANK_ONLY" | "ZENSYA_ONLY" | "MATCHED" | "REVIEWED">("BANK_ONLY");
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Carga de la cartola
  const [file, setFile] = useState<{ name: string; base64: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [machine, setMachine] = useState("");
  const [format, setFormat] = useState("");
  const [cols, setCols] = useState({ date: "", time: "", amount: "", authCode: "", last4: "", dateOrder: "DMY" as "DMY" | "YMD" | "MDY", saveAs: "" });
  const [newMachine, setNewMachine] = useState("");
  const [tol, setTol] = useState("");

  const load = useCallback((r?: { from: string; to: string; machine: string }) => {
    const q = new URLSearchParams();
    if (r?.from) q.set("from", r.from);
    if (r?.to) q.set("to", r.to);
    if (r?.machine) q.set("machine", r.machine);
    fetch(`/api/caja/conciliacion?${q.toString()}`, { cache: "no-store" })
      .then((res) => res.json())
      .then((j: Data & { ok: boolean; error?: string }) => {
        if (!j.ok) return setMsg({ tone: "err", text: j.error ?? "No se pudo cargar." });
        setData(j);
        setRange((cur) => ({ from: j.from, to: j.to, machine: cur.machine }));
        setTol(String(j.tolerance));
      })
      .catch(() => setMsg({ tone: "err", text: "No se pudo cargar." }));
  }, []);
  useEffect(() => load(), [load]);

  const run = async (key: string, fn: () => Promise<string | void>) => {
    setBusy(key);
    setMsg(null);
    try {
      const text = await fn();
      if (text) setMsg({ tone: "ok", text });
      load(range);
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "No se pudo completar." });
    } finally {
      setBusy(null);
    }
  };

  const pickFile = async (f: File | null) => {
    setPreview(null);
    setFile(null);
    if (!f) return;
    if (f.size > 3 * 1024 * 1024) return setMsg({ tone: "err", text: "El archivo pesa más de 3 MB. Sube solo el período que quieres revisar." });
    await run("preview", async () => {
      const base64 = await toBase64(f);
      const { preview: p } = await post<{ preview: Preview }>({ action: "preview", base64 });
      setFile({ name: f.name, base64 });
      setPreview(p);
      setFormat(p.preset ? `preset:${p.preset}` : data?.mappings[0] ? `map:${data.mappings[0].id}` : "custom");
      const guess = (re: RegExp) => p.headers.find((h) => re.test(h.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase())) ?? "";
      setCols((c) => ({ ...c, date: guess(/fecha/), time: guess(/hora/), amount: guess(/monto|importe|valor/), authCode: guess(/autoriz/), last4: guess(/tarjeta|digitos|ultimos/) }));
    });
  };

  const doImport = () =>
    run("import", async () => {
      if (!file) throw new Error("Elige el archivo.");
      if (!machine) throw new Error("Elige la máquina a la que corresponde la cartola.");
      const body: Record<string, unknown> = { action: "import", base64: file.base64, fileName: file.name, machineName: machine };
      if (format.startsWith("preset:")) body.preset = format.slice(7);
      else if (format.startsWith("map:")) body.mappingId = format.slice(4);
      else {
        if (!cols.date || !cols.amount) throw new Error("Indica al menos qué columna es la fecha y cuál es el monto.");
        body.custom = { date: cols.date, time: cols.time || null, amount: cols.amount, authCode: cols.authCode || null, last4: cols.last4 || null, dateOrder: cols.dateOrder };
        if (cols.saveAs.trim()) body.saveAs = cols.saveAs.trim();
      }
      const { result } = await post<{ result: { imported: number; duplicates: number; skipped: number; from: string; to: string } }>(body);
      setFile(null);
      setPreview(null);
      const next = { from: result.from < range.from ? result.from : range.from, to: result.to > range.to ? result.to : range.to, machine: range.machine };
      setRange(next);
      load(next);
      return `Cargamos ${result.imported} ventas del ${dmy(result.from)} al ${dmy(result.to)}.${result.duplicates ? ` ${result.duplicates} ya estaban cargadas.` : ""}${result.skipped ? ` ${result.skipped} filas no eran ventas (totales o vacías).` : ""}`;
    });

  const shown = useMemo(() => (data?.items ?? []).filter((i) => i.state === tab), [data, tab]);
  const counts = useMemo(() => {
    const c = { BANK_ONLY: 0, ZENSYA_ONLY: 0, MATCHED: 0, REVIEWED: 0 };
    for (const i of data?.items ?? []) if (i.source === "BANK" || i.state !== "MATCHED") c[i.state]++;
    return c;
  }, [data]);
  const activeMachines = (data?.machines ?? []).filter((m) => m.active);
  const exportUrl = `/api/caja/conciliacion/export?from=${range.from}&to=${range.to}${range.machine ? `&machine=${encodeURIComponent(range.machine)}` : ""}`;

  const addMachine = (
    <>
      <input className={zs.input} value={newMachine} maxLength={60} onChange={(e) => setNewMachine(e.target.value)} placeholder="Ej.: BCI, Transbank, Getnet" aria-label="Nombre de la máquina" />
      <button type="button" className={btnClass("quiet")} disabled={!newMachine.trim() || busy !== null} onClick={() => void run("m-add", async () => { await post({ action: "machine-add", name: newMachine }); setNewMachine(""); return "Máquina agregada. Ya aparece en «Cobrar» como «Máquina externa»."; })}>
        <Plus className="h-4 w-4" aria-hidden /> Agregar
      </button>
    </>
  );

  return (
    <View label="Comparar con el banco">
      <PageHead
        tag="Caja"
        title="Comparar"
        accent="con el banco"
        lead="Sube el archivo que bajaste del banco y Zensya te muestra qué cobro con tarjeta no llegó o no se anotó."
        actions={
          <>
            <a className={btnClass("quiet")} href={exportUrl}>
              <Download className="h-4 w-4" aria-hidden /> Exportar a Excel
            </a>
            <a className={btnClass("quiet")} href="/caja">
              Volver a caja
            </a>
          </>
        }
      />
      {msg ? (
        <p role={msg.tone === "err" ? "alert" : "status"} className={`rounded-xl px-3.5 py-2.5 text-sm ${msg.tone === "err" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>
          {msg.text}
        </p>
      ) : null}
      {!data ? <p className="text-sm text-slate-500">Cargando…</p> : null}

      {data ? (
        <>
          {/* Carga */}
          <section className="zs-glass flex flex-col gap-3 rounded-[24px] p-5" aria-labelledby="up-h">
            <h2 id="up-h" className="flex items-center gap-2 text-base font-semibold text-slate-900">
              <FileUp size={18} aria-hidden /> {activeMachines.length ? "Sube el archivo del banco" : "Primero, ¿con qué máquina de tarjeta cobras?"}
            </h2>
            {!activeMachines.length ? (
              data.isAdmin ? (
                <div className="flex flex-wrap items-center gap-2">
                  {addMachine}
                </div>
              ) : (
                <p className="text-sm text-slate-600">La administración todavía no anota las máquinas de tarjeta de la sede.</p>
              )
            ) : (
              <div className="flex flex-wrap items-end gap-3">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-slate-900">Máquina</span>
                  <select className={zs.input} value={machine} onChange={(e) => setMachine(e.target.value)}>
                    <option value="">Elegir…</option>
                    {activeMachines.map((m) => (
                      <option key={m.id} value={m.name}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-slate-900">Archivo que bajaste del banco o de la máquina</span>
                  <FileButton label="Elegir archivo (Excel o CSV)" fileName={file?.name} accept=".csv,.txt,.xlsx" onFile={(f) => void pickFile(f)} />
                </div>
                {busy === "preview" ? <Loader2 className="h-4 w-4 animate-spin text-slate-500" aria-label="Leyendo" /> : null}
              </div>
            )}
            {preview ? (
              <div className="flex flex-col gap-3 rounded-xl bg-slate-50 p-4">
                <p className="text-sm text-slate-700">
                  {preview.rowCount} filas. {preview.preset ? `Es un archivo de ${PRESET_LABEL[preview.preset]}.` : "No conocemos este archivo: dinos qué trae cada columna."}
                </p>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-slate-900">¿De dónde es el archivo?</span>
                  <select className={zs.input} value={format} onChange={(e) => setFormat(e.target.value)}>
                    {Object.entries(PRESET_LABEL).map(([k, v]) => (
                      <option key={k} value={`preset:${k}`}>
                        {v}
                      </option>
                    ))}
                    {data.mappings.map((m) => (
                      <option key={m.id} value={`map:${m.id}`}>
                        Guardado: {m.name}
                      </option>
                    ))}
                    <option value="custom">Otro (elegir las columnas)</option>
                  </select>
                </label>
                {format === "custom" ? (
                  <div className="grid gap-2 sm:grid-cols-3">
                    {(
                      [
                        ["date", "Fecha *"],
                        ["time", "Hora"],
                        ["amount", "Monto *"],
                        ["authCode", "Código de autorización"],
                        ["last4", "Tarjeta (últimos 4)"],
                      ] as const
                    ).map(([k, label]) => (
                      <label key={k} className="flex flex-col gap-1 text-sm">
                        <span className="text-slate-700">{label}</span>
                        <select className={zs.input} value={cols[k]} onChange={(e) => setCols({ ...cols, [k]: e.target.value })}>
                          <option value="">{k === "date" || k === "amount" ? "Elegir…" : "No viene"}</option>
                          {preview.headers.map((h) => (
                            <option key={h} value={h}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="text-slate-700">Orden de la fecha</span>
                      <select className={zs.input} value={cols.dateOrder} onChange={(e) => setCols({ ...cols, dateOrder: e.target.value as "DMY" | "YMD" | "MDY" })}>
                        <option value="DMY">Día-mes-año (21-12-2026)</option>
                        <option value="YMD">Año-mes-día (2026-12-21)</option>
                        <option value="MDY">Mes-día-año (12-21-2026)</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-sm sm:col-span-2">
                      <span className="text-slate-700">Guardar estas columnas con un nombre, para la próxima vez (opcional)</span>
                      <input className={zs.input} value={cols.saveAs} maxLength={60} onChange={(e) => setCols({ ...cols, saveAs: e.target.value })} placeholder="Ej.: Archivo Santander" />
                    </label>
                  </div>
                ) : null}
                {preview.sample.length ? (
                  <div className="overflow-x-auto">
                    <table className="text-[12px] text-slate-600">
                      <thead>
                        <tr>{preview.headers.map((h) => <th key={h} className="px-2 py-1 text-left font-semibold">{h}</th>)}</tr>
                      </thead>
                      <tbody>
                        {preview.sample.map((r, i) => (
                          <tr key={i}>{r.map((v, j) => <td key={j} className="whitespace-nowrap px-2 py-1">{v}</td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}
                <div>
                  <button type="button" className={btnClass("navy")} disabled={busy !== null} onClick={() => void doImport()}>
                    {busy === "import" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Subir y comparar
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          {/* Filtros */}
          {data.machines.length ? (
          <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-slate-700">Desde</span>
              <input type="date" className={zs.input} value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-slate-700">Hasta</span>
              <input type="date" className={zs.input} value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-slate-700">Máquina</span>
              <select className={zs.input} value={range.machine} onChange={(e) => setRange({ ...range, machine: e.target.value })}>
                <option value="">Todas</option>
                {data.machines.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" className={btnClass("quiet")} onClick={() => load(range)}>
              Ver
            </button>
          </div>

          {/* Reporte */}
          {data.report.length ? (
            <div className="zs-glass overflow-x-auto rounded-[24px]">
              <table className="w-full text-left text-sm">
                <thead className="text-[12px] uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Día</th>
                    <th className="px-4 py-3">Máquina</th>
                    <th className="px-4 py-3 text-right">Banco</th>
                    <th className="px-4 py-3 text-right">Zensya</th>
                    <th className="px-4 py-3 text-right">Diferencia</th>
                    <th className="px-4 py-3 text-right">Por revisar</th>
                  </tr>
                </thead>
                <tbody>
                  {data.report.map((l) => (
                    <tr key={`${l.day}-${l.machine}`} className="border-t border-slate-100">
                      <td className="px-4 py-2 tabular-nums">{dmy(l.day)}</td>
                      <td className="px-4 py-2">{l.machine}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{clp(l.bankTotal)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{clp(l.zensyaTotal)}</td>
                      <td className={`px-4 py-2 text-right font-semibold tabular-nums ${l.difference ? "text-[#b91c1c]" : "text-emerald-700"}`}>{clp(l.difference)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{l.bankOnly + l.zensyaOnly || <CheckCircle2 className="ml-auto h-4 w-4 text-emerald-600" aria-label="Sin diferencias" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-slate-600">No hay cobros con tarjeta ni archivos del banco en estas fechas.</p>
          )}

          {/* Diferencias */}
          {data.report.length || shown.length || Object.values(counts).some(Boolean) ? (
          <section className="flex flex-col gap-3" aria-label="Detalle">
            <div className="flex flex-wrap gap-2" role="tablist">
              {(["BANK_ONLY", "ZENSYA_ONLY", "MATCHED", "REVIEWED"] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`rounded-full border px-3.5 py-1.5 text-[13px] font-medium ${tab === k ? "border-[#0d1b2a] bg-[#0d1b2a] text-white" : "border-slate-200 bg-white text-slate-700"}`}>
                  {STATE_LABEL[k]} · {counts[k]}
                </button>
              ))}
            </div>
            {shown.length ? (
              <ul className="flex flex-col gap-2">
                {shown.map((i) => (
                  <li key={i.key} className="zs-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm">
                    <span className="min-w-0">
                      <b className="tabular-nums text-slate-900">{clp(i.amount)}</b> · {dmy(i.day)} {hm(i)} · {i.machine} · {i.source === "BANK" ? "Banco" : "Zensya"}
                      <span className="block text-[12.5px] text-slate-500">
                        {i.label}
                        {i.authCode ? ` · aut. ${i.authCode}` : ""}
                        {i.last4 ? ` · •••• ${i.last4}` : ""}
                        {i.note ? ` · ${i.note}` : ""}
                      </span>
                    </span>
                    <span className="flex gap-2">
                      {i.state === "BANK_ONLY" ? (
                        <button type="button" className={btnClass("quiet", "sm")} disabled={busy !== null} onClick={() => void run(`c-${i.id}`, async () => { const { result } = await post<{ result: { number: number } }>({ action: "create", lineId: i.id }); return `Se creó el cobro N.º ${result.number} en tu caja.`; })}>
                          <Plus className="h-4 w-4" aria-hidden /> Anotar este cobro
                        </button>
                      ) : null}
                      {i.state === "BANK_ONLY" || i.state === "ZENSYA_ONLY" ? (
                        <button
                          type="button"
                          className={btnClass("quiet", "sm")}
                          disabled={busy !== null}
                          onClick={() =>
                            void run(`r-${i.id}`, async () => {
                              await post({ action: "review", source: i.source, id: i.id });
                              return "Marcado como revisado.";
                            })
                          }
                        >
                          Marcar revisado
                        </button>
                      ) : null}
                      {i.state === "REVIEWED" ? (
                        <button type="button" className={btnClass("quiet", "sm")} disabled={busy !== null} onClick={() => void run(`u-${i.id}`, async () => { await post({ action: "review", source: i.source, id: i.id, undo: true }); })}>
                          <Undo2 className="h-4 w-4" aria-hidden /> Reabrir
                        </button>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-600">{tab === "BANK_ONLY" || tab === "ZENSYA_ONLY" ? "No hay diferencias en estas fechas." : "Nada por aquí."}</p>
            )}
          </section>
          ) : null}
          </>
          ) : null}

          {/* Configuración (ADMIN) */}
          {data.isAdmin && data.machines.length ? (
            <section className="zs-glass flex flex-col gap-3 rounded-[24px] p-5" aria-labelledby="cfg-h">
              <h2 id="cfg-h" className="text-base font-semibold text-slate-900">
                Tus máquinas de tarjeta
              </h2>
              <div className="flex flex-wrap gap-2">
                {data.machines.map((m) => (
                  <span key={m.id} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm ${m.active ? "border-slate-200 bg-white" : "border-dashed border-slate-300 text-slate-400"}`}>
                    {m.name}
                    <button type="button" className="text-[12px] text-accent-strong underline" onClick={() => void run(`m-${m.id}`, async () => { await post({ action: "machine-active", id: m.id, active: !m.active }); })}>
                      {m.active ? "Desactivar" : "Activar"}
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2">{addMachine}</div>
              <div className="flex flex-wrap items-end gap-2">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="text-slate-700">¿Cuántos minutos puede haber entre el cobro y el banco?</span>
                  <input className={`${zs.input} w-28 tabular-nums`} inputMode="numeric" value={tol} onChange={(e) => setTol(e.target.value.replace(/\D/g, "").slice(0, 3))} />
                </label>
                <button type="button" className={btnClass("quiet")} disabled={!tol || busy !== null} onClick={() => void run("tol", async () => { await post({ action: "tolerance", minutes: Number(tol) }); return "Tolerancia guardada."; })}>
                  Guardar
                </button>
              </div>
              {data.mappings.length ? (
                <p className="text-sm text-slate-600">
                  Archivos que ya conoce:{" "}
                  {data.mappings.map((m) => (
                    <span key={m.id} className="mr-2">
                      {m.name}{" "}
                      <button type="button" className="text-[12px] text-accent-strong underline" onClick={() => void run(`d-${m.id}`, async () => { await post({ action: "mapping-delete", id: m.id }); })}>
                        quitar
                      </button>
                    </span>
                  ))}
                </p>
              ) : null}
            </section>
          ) : null}

          {data.imports.length ? (
            <p className="text-[12.5px] text-slate-500">
              Últimas cargas: {data.imports.map((i) => `${i.machineName} · ${i.fileName} (${i.rowCount} ventas${i.duplicates ? `, ${i.duplicates} repetidas` : ""})`).join(" · ")}
            </p>
          ) : null}
        </>
      ) : null}
    </View>
  );
}
