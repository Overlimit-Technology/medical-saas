"use client";

/**
 * Importar contactos desde un CSV (Seedly "Import"): se elige el archivo, cada columna se une con un
 * campo (adivinado por su encabezado, y se puede cambiar) y una línea dibuja cada unión (referencia
 * Moxen "Encaje"). Entran como interesados en la primera etapa del embudo principal, con la etiqueta
 * "Importado"; los que ya existen (mismo teléfono o correo) se saltan.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { FileUp, Loader2, X } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { guessChannel, guessField, IMPORT_FIELDS, parseCsv, type ImportField } from "./csv";

type Row = { name: string; phone?: string; email?: string; channel?: string; tags?: string[] };
type Result = { ok: boolean; error?: string; created?: number; skipped?: Array<{ row: number; reason: string }> };

type Props = {
  onImport: (rows: Row[]) => Promise<Result>;
  onClose: () => void;
};

type Wire = { d: string; key: string };

export default function ImportContacts({ onImport, onClose }: Props) {
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<ImportField[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const read = (f: File) => {
    setReadError(null);
    if (f.size > 3 * 1024 * 1024) return setReadError("El archivo pesa más de 3 MB. Divídelo en partes.");
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCsv(String(reader.result ?? ""));
      if (!parsed.headers.length || !parsed.rows.length) return setReadError("No encontramos filas en el archivo. ¿Es un CSV con encabezados?");
      setFile({ name: f.name, ...parsed });
      setMapping(parsed.headers.map(guessField));
    };
    reader.onerror = () => setReadError("No se pudo leer el archivo.");
    reader.readAsText(f, "utf-8");
  };

  const rows: Row[] = useMemo(() => {
    if (!file) return [];
    const col = (f: ImportField) => mapping.indexOf(f);
    const get = (r: string[], f: ImportField) => (col(f) >= 0 ? (r[col(f)] ?? "").trim() : "");
    return file.rows.map((r) => {
      const full = get(r, "name") || [get(r, "firstName"), get(r, "lastName")].filter(Boolean).join(" ");
      const tags = get(r, "tags");
      return {
        name: full,
        phone: get(r, "phone") || undefined,
        email: get(r, "email") || undefined,
        channel: guessChannel(get(r, "channel")) || undefined,
        tags: tags ? tags.split(/[,;|]/).map((t) => t.trim()).filter(Boolean) : undefined,
      };
    });
  }, [file, mapping]);

  const valid = rows.filter((r) => r.name && (r.phone || r.email)).length;
  const hasName = mapping.includes("name") || mapping.includes("firstName");
  const hasContact = mapping.includes("phone") || mapping.includes("email");

  const submit = async () => {
    setBusy(true);
    const res = await onImport(rows.slice(0, 1000));
    setBusy(false);
    setResult(res);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="zs-overlay-in absolute inset-0 bg-[#0d1b2a]/30 backdrop-blur-[2px]" onClick={busy ? undefined : onClose} />
      <div role="dialog" aria-modal="true" aria-label="Importar contactos" className="zs-modal-in relative z-10 flex max-h-[88vh] w-full max-w-[680px] flex-col overflow-hidden rounded-[22px] bg-white shadow-[0_30px_80px_-30px_rgba(13,27,42,.5)]">
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <div>
            <h2 className="font-display text-[17px] font-bold tracking-[-0.3px] text-slate-900">Importar contactos</h2>
            <p className="text-[12.5px] text-slate-500">Entran como interesados en el embudo principal, con la etiqueta «Importado».</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Cerrar" className="grid h-8 w-8 place-items-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700">
            <X className="h-4 w-4" strokeWidth={2} />
          </button>
        </header>

        <div className="overflow-y-auto px-6 py-5">
          {result?.ok ? (
            <div className="zs-in flex flex-col items-center gap-3 py-4 text-center">
              <svg viewBox="0 0 52 52" className="h-14 w-14" aria-hidden="true">
                <circle cx="26" cy="26" r="24" fill="none" stroke="rgb(var(--rd-accent) / .25)" strokeWidth="3" />
                <path d="M15 27l7 7 15-16" fill="none" stroke="rgb(var(--rd-accent-strong))" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="zs-check-draw" />
              </svg>
              <p className="font-display text-[18px] font-bold text-slate-900">
                {result.created} {result.created === 1 ? "contacto nuevo" : "contactos nuevos"}
              </p>
              {result.skipped?.length ? (
                <div className="w-full max-w-md text-left">
                  <p className="mb-1 text-[12.5px] text-slate-500">
                    {result.skipped.length} {result.skipped.length === 1 ? "fila saltada" : "filas saltadas"}:
                  </p>
                  <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-xl bg-slate-50 px-3 py-2 text-[12px] text-slate-600">
                    {result.skipped.slice(0, 50).map((s) => (
                      <li key={`${s.row}-${s.reason}`}>
                        Fila {s.row}: {s.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <button type="button" onClick={onClose} className={btnClass("primary", "sm")}>
                Listo
              </button>
            </div>
          ) : !file ? (
            <label
              onDragOver={(e: DragEvent) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e: DragEvent) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) read(f);
              }}
              className={cn(
                "flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors duration-200",
                dragOver ? "border-accent bg-accent-mist/50" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50/60",
              )}
            >
              <FileUp className={cn("h-7 w-7 transition-transform duration-300", dragOver ? "-translate-y-1 text-accent-strong" : "text-slate-400")} strokeWidth={1.8} />
              <span className="text-[14px] font-medium text-slate-800">Arrastra un archivo CSV o elígelo</span>
              <span className="max-w-sm text-[12.5px] text-slate-500">Desde Excel: «Guardar como» → CSV. Con encabezados como Nombre, Teléfono, Correo, Origen o Etiquetas. Hasta 1.000 filas.</span>
              <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e: ChangeEvent<HTMLInputElement>) => e.target.files?.[0] && read(e.target.files[0])} />
              {readError ? (
                <span role="alert" className="text-[12.5px] text-danger">
                  {readError}
                </span>
              ) : null}
            </label>
          ) : (
            <Mapper headers={file.headers} sample={file.rows[0] ?? []} mapping={mapping} onChange={setMapping} />
          )}
        </div>

        {file && !result?.ok ? (
          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-6 py-3">
            <p className="text-[12.5px] text-slate-500">
              <b className="text-slate-800">{file.name}</b> · {file.rows.length} {file.rows.length === 1 ? "fila" : "filas"} · {valid} con nombre y teléfono o correo
              {file.rows.length > 1000 ? " · se importan las primeras 1.000" : ""}
              {result && !result.ok ? <span className="block text-danger">{result.error}</span> : null}
              {!hasName || !hasContact ? <span className="block text-[#a14806]">Une al menos el nombre y el teléfono o el correo.</span> : null}
            </p>
            <div className="flex gap-2">
              <button type="button" onClick={() => setFile(null)} disabled={busy} className={btnClass("quiet", "sm")}>
                Otro archivo
              </button>
              <button type="button" onClick={() => void submit()} disabled={busy || !valid || !hasName || !hasContact} className={btnClass("primary", "sm")}>
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                Importar {valid}
              </button>
            </div>
          </footer>
        ) : null}
      </div>
    </div>
  );
}

/** Columnas del archivo a la izquierda, campos a la derecha y una línea por cada unión. */
function Mapper({ headers, sample, mapping, onChange }: { headers: string[]; sample: string[]; mapping: ImportField[]; onChange: (m: ImportField[]) => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [wires, setWires] = useState<Wire[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const measure = () => {
      const b = box.getBoundingClientRect();
      setSize({ w: b.width, h: b.height });
      const next: Wire[] = [];
      mapping.forEach((field, i) => {
        if (!field) return;
        const from = box.querySelector<HTMLElement>(`[data-col="${i}"]`)?.getBoundingClientRect();
        const to = box.querySelector<HTMLElement>(`[data-field="${field}"]`)?.getBoundingClientRect();
        if (!from || !to) return;
        const x1 = from.right - b.left;
        const y1 = from.top + from.height / 2 - b.top;
        const x2 = to.left - b.left;
        const y2 = to.top + to.height / 2 - b.top;
        const mid = (x1 + x2) / 2;
        next.push({ key: `${i}-${field}`, d: `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}` });
      });
      setWires(next);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    return () => ro.disconnect();
  }, [mapping, headers.length]);

  const usedBy = (field: ImportField) => mapping.indexOf(field);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => setHover(null), [mapping]);

  return (
    <div ref={boxRef} className="relative grid grid-cols-[1fr_72px_200px] items-start">
      <svg className="pointer-events-none absolute inset-0" width={size.w} height={size.h} aria-hidden="true">
        {wires.map((w) => (
          <path key={w.key} d={w.d} className="zs-wire" fill="none" stroke="rgb(var(--rd-accent))" strokeWidth={hover !== null && w.key.startsWith(`${hover}-`) ? 2.5 : 1.6} strokeLinecap="round" />
        ))}
      </svg>

      <div className="flex flex-col gap-1.5">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Columnas del archivo</p>
        {headers.map((h, i) => (
          <div
            key={`${h}-${i}`}
            data-col={i}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            className={cn("flex items-center gap-2 rounded-xl border px-3 py-1.5 transition-colors", mapping[i] ? "border-accent/40 bg-accent-mist/30" : "border-slate-200 bg-white")}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[12.5px] font-medium text-slate-800">{h || `Columna ${i + 1}`}</span>
              <span className="block truncate text-[11px] text-slate-400">{sample[i] || "—"}</span>
            </span>
            <select
              value={mapping[i] ?? ""}
              onChange={(e) => {
                const field = e.target.value as ImportField;
                // Un campo va con una sola columna: si ya estaba unido a otra, esa se suelta.
                onChange(mapping.map((m, j) => (j === i ? field : field && m === field ? "" : m)));
              }}
              aria-label={`Campo para la columna ${h}`}
              className="max-w-[120px] rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[11.5px] text-slate-700 outline-none focus:border-accent"
            >
              <option value="">No importar</option>
              {IMPORT_FIELDS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>

      <span aria-hidden="true" />

      <div className="flex flex-col gap-1.5">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Campos de Zensya</p>
        {IMPORT_FIELDS.map((f) => {
          const used = usedBy(f.key) >= 0;
          return (
            <div
              key={f.key}
              data-field={f.key}
              className={cn(
                "flex h-[42px] items-center rounded-xl border px-3 text-[12.5px] transition-[border-color,background-color,color] duration-300",
                used ? "border-accent/50 bg-white font-medium text-slate-900 shadow-[0_6px_16px_-12px_rgb(var(--rd-accent)/.9)]" : "border-dashed border-slate-200 text-slate-400",
              )}
            >
              {f.label}
            </div>
          );
        })}
      </div>
    </div>
  );
}
