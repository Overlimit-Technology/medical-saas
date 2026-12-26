"use client";

/**
 * Traer contactos desde un Excel o un CSV: se elige el archivo, cada columna se une con un dato de Zensya
 * (adivinado por su título, y se puede cambiar) y en pantallas anchas una línea dibuja cada unión. Entran
 * como interesados en la primera etapa, con la etiqueta "Importado"; los que ya existen (mismo teléfono o
 * correo) se saltan.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { FileUp, Loader2 } from "lucide-react";
import { cn } from "@/presentation/ui/cn";
import { SidePanel } from "@/presentation/ui/SidePanel";
import { btnClass } from "@/presentation/ui/zs";
import { guessChannel, guessField, IMPORT_FIELDS, parseCsv, type ImportField } from "./csv";

type Row = { name: string; phone?: string; email?: string; channel?: string; tags?: string[] };
type Result = { ok: boolean; error?: string; created?: number; skipped?: Array<{ row: number; reason: string }> };

type Props = {
  onImport: (rows: Row[]) => Promise<Result>;
  onClose: () => void;
};

type Wire = { d: string; key: string };

/** Excel guarda los teléfonos largos como 5,69E+10: aquí vuelven a ser un número completo. */
const cellText = (v: string) => (/^\d+(\.\d+)?E\+?\d+$/i.test(v) ? String(Math.round(Number(v))) : v);

async function parseFile(f: File): Promise<{ headers: string[]; rows: string[][] }> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const { readXlsx } = await import("@/lib/reconciliation/statement");
    const [headers = [], ...rows] = readXlsx(bytes);
    return { headers: headers.map((h) => h.trim()), rows: rows.map((r) => headers.map((_, i) => cellText(r[i] ?? ""))) };
  }
  let text = new TextDecoder("utf-8").decode(bytes);
  // Un CSV guardado por Excel en Windows no viene en UTF-8: sin esto, «Muñoz» sale con símbolos raros.
  if (text.includes("\uFFFD")) text = new TextDecoder("windows-1252").decode(bytes);
  return parseCsv(text);
}

export default function ImportContacts({ onImport, onClose }: Props) {
  const [file, setFile] = useState<{ name: string; headers: string[]; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<ImportField[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const read = async (f: File) => {
    setReadError(null);
    if (f.size > 3 * 1024 * 1024) return setReadError("El archivo pesa más de 3 MB. Divídelo en partes.");
    if (/\.xls$/i.test(f.name)) return setReadError("Ese Excel es de una versión antigua. Ábrelo, usa «Guardar como» y elige «Libro de Excel (.xlsx)».");
    try {
      const parsed = await parseFile(f);
      if (!parsed.headers.length || !parsed.rows.length) return setReadError("El archivo no tiene personas. Revisa que la primera fila sean los títulos y que haya datos debajo.");
      setFile({ name: f.name, ...parsed });
      setMapping(parsed.headers.map(guessField));
    } catch {
      setReadError("No pudimos leer ese archivo. Prueba con un Excel (.xlsx) o un CSV.");
    }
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

  const missing = !hasName || !hasContact ? "Falta decir en qué columna está el nombre, y en cuál el teléfono o el correo." : !valid ? "Ninguna fila tiene nombre y además teléfono o correo." : null;

  return (
    <SidePanel
      open
      onClose={() => !busy && onClose()}
      width={680}
      title="Traer contactos desde un archivo"
      description="Quedan en Interesados, en la primera etapa y con la etiqueta «Importado»."
      notice={file && !result?.ok && (result?.error || missing) ? <p role="alert" className={cn("text-sm", result?.error ? "text-danger" : "text-warning")}>{result?.error ?? missing}</p> : undefined}
      footer={
        result?.ok ? (
          <button type="button" onClick={onClose} className={btnClass("primary", "sm")}>Listo</button>
        ) : file ? (
          <>
            <button type="button" onClick={() => (setFile(null), setResult(null))} disabled={busy} className={btnClass("quiet", "sm")}>Elegir otro archivo</button>
            <button type="button" onClick={() => void submit()} disabled={busy || Boolean(missing)} className={btnClass("primary", "sm")}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {valid === 1 ? "Traer 1 contacto" : `Traer ${valid.toLocaleString("es-CL")} contactos`}
            </button>
          </>
        ) : undefined
      }
    >
      {result?.ok ? (
        <div className="zs-in flex flex-col items-center gap-3 py-4 text-center">
          <svg viewBox="0 0 52 52" className="h-14 w-14" aria-hidden="true">
            <circle cx="26" cy="26" r="24" fill="none" stroke="rgb(var(--rd-accent) / .25)" strokeWidth="3" />
            <path d="M15 27l7 7 15-16" fill="none" stroke="rgb(var(--rd-accent-strong))" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="zs-check-draw" />
          </svg>
          <p className="font-display text-[20px] font-bold text-ink">
            {result.created} {result.created === 1 ? "contacto nuevo" : "contactos nuevos"}
          </p>
          {result.skipped?.length ? (
            <div className="w-full text-left">
              <p className="mb-1.5 text-sm text-ink-2">
                {result.skipped.length} {result.skipped.length === 1 ? "fila no se trajo" : "filas no se trajeron"}:
              </p>
              <ul className="max-h-60 space-y-1 overflow-y-auto rounded-xl bg-surface-2 px-3.5 py-3 text-[13px] text-ink-2">
                {result.skipped.slice(0, 50).map((s) => (
                  <li key={`${s.row}-${s.reason}`}>
                    {/* La fila 1 del archivo son los títulos. */}
                    Fila {s.row + 1}: {s.reason}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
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
            if (f) void read(f);
          }}
          className={cn(
            "flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-6 py-14 text-center transition-colors duration-200 focus-within:border-accent",
            dragOver ? "border-accent bg-accent-soft" : "border-field hover:border-accent hover:bg-surface",
          )}
        >
          <FileUp className={cn("h-8 w-8 transition-transform duration-300", dragOver ? "-translate-y-1 text-accent-strong" : "text-ink-3")} strokeWidth={1.8} />
          <span className="text-[17px] font-semibold text-ink">Elige tu archivo de Excel</span>
          <span className="max-w-sm text-sm text-ink-2">O arrástralo hasta aquí. La primera fila debe tener los títulos, por ejemplo Nombre, Teléfono y Correo. Hasta 1.000 personas por archivo.</span>
          <input type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="sr-only" onChange={(e: ChangeEvent<HTMLInputElement>) => e.target.files?.[0] && void read(e.target.files[0])} />
          {readError ? (
            <span role="alert" className="text-sm text-danger">
              {readError}
            </span>
          ) : null}
        </label>
      ) : (
        <>
          <p className="mb-4 text-sm text-ink-2">
            <b className="font-semibold text-ink">{file.name}</b> tiene {file.rows.length.toLocaleString("es-CL")} {file.rows.length === 1 ? "fila" : "filas"}. Revisa que cada columna quede donde corresponde.
            {file.rows.length > 1000 ? " Se traen las primeras 1.000." : ""}
          </p>
          <Mapper headers={file.headers} sample={file.rows[0] ?? []} mapping={mapping} onChange={setMapping} />
        </>
      )}
    </SidePanel>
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
    <div ref={boxRef} className="relative grid items-start sm:grid-cols-[1fr_72px_180px]">
      <svg className="pointer-events-none absolute inset-0 max-sm:hidden" width={size.w} height={size.h} aria-hidden="true">
        {wires.map((w) => (
          <path key={w.key} d={w.d} className="zs-wire" fill="none" stroke="rgb(var(--rd-accent))" strokeWidth={hover !== null && w.key.startsWith(`${hover}-`) ? 2.5 : 1.6} strokeLinecap="round" />
        ))}
      </svg>

      <div className="flex flex-col gap-1.5">
        <p className="mb-1 text-[15px] font-semibold text-ink">En tu archivo</p>
        {headers.map((h, i) => (
          <div
            key={`${h}-${i}`}
            data-col={i}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            className={cn("flex min-h-[52px] items-center gap-2 rounded-xl border px-3 py-1.5 transition-colors", mapping[i] ? "border-accent bg-accent-soft" : "border-line bg-surface")}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">{h || `Columna ${i + 1}`}</span>
              <span className="block truncate text-[13px] text-ink-2">{sample[i] || "vacío"}</span>
            </span>
            <select
              value={mapping[i] ?? ""}
              onChange={(e) => {
                const field = e.target.value as ImportField;
                // Un campo va con una sola columna: si ya estaba unido a otra, esa se suelta.
                onChange(mapping.map((m, j) => (j === i ? field : field && m === field ? "" : m)));
              }}
              aria-label={`Qué es la columna ${h}`}
              className="h-9 w-[172px] rounded-lg border border-field bg-surface px-2 text-sm text-ink outline-none focus:border-accent focus:ring-[3px] focus:ring-accent/30"
            >
              <option value="">No traer</option>
              {IMPORT_FIELDS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>

      <span aria-hidden="true" className="max-sm:hidden" />

      <div className="flex flex-col gap-1.5 max-sm:hidden">
        <p className="mb-1 text-[15px] font-semibold text-ink">En Zensya</p>
        {IMPORT_FIELDS.map((f) => {
          const used = usedBy(f.key) >= 0;
          return (
            <div
              key={f.key}
              data-field={f.key}
              className={cn(
                "flex h-[52px] items-center rounded-xl border px-3 text-sm transition-[border-color,background-color,color] duration-300",
                used ? "border-accent bg-surface font-semibold text-ink" : "border-dashed border-field text-ink-2",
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
