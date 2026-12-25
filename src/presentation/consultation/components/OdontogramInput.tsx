"use client";

import { useMemo, useState } from "react";
import { Eraser, History, Trash2 } from "lucide-react";
import {
  DENTITIONS,
  ODONTOGRAM_MAX_CHARS,
  SURFACE_MARKS,
  TOOTH_STATUSES,
  clearTooth,
  describeTooth,
  isPatientRight,
  isUpper,
  markOf,
  odontogramCounts,
  parseOdontogram,
  rowsFor,
  serializeOdontogram,
  setToothNote,
  sortedTeeth,
  statusOf,
  toggleStatus,
  toggleSurface,
  type Dentition,
  type Odontogram,
  type Surface,
  type SurfaceMark,
  type Tooth,
  type ToothStatus,
} from "@/lib/clinical/odontogram";
import { ui } from "../consultation.ui";

/**
 * F-103 · Odontograma gráfico (FDI). Cada pieza tiene cinco caras: se elige una herramienta (caries, restauración,
 * ausente, corona…) y se toca la cara o la pieza. Rojo = por tratar, azul = lo que ya existe.
 */

const S = 24; // lado de la pieza
const A = 7; // ancho del borde (caras V, L, M, D)
const GAP = 4;
const MID = 12; // separación en la línea media
const ROOT = 7; // franja de la raíz (endodoncia, implante)
const LABEL = 10;
const ROW_H = LABEL + ROOT + S + 6;
const WIDTH = 16 * S + 15 * GAP + MID + 8;

type Tool = { kind: "mark"; key: SurfaceMark } | { kind: "status"; key: ToothStatus } | { kind: "erase" };

const POLY: Record<"top" | "bottom" | "left" | "right", string> = {
  top: `0,0 ${S},0 ${S - A},${A} ${A},${A}`,
  bottom: `0,${S} ${S},${S} ${S - A},${S - A} ${A},${S - A}`,
  left: `0,0 ${A},${A} ${A},${S - A} 0,${S}`,
  right: `${S},0 ${S - A},${A} ${S - A},${S - A} ${S},${S}`,
};

/** Qué cara queda en cada lado del dibujo para esa pieza. */
function sideSurfaces(n: number): Record<keyof typeof POLY, Surface> {
  const up = isUpper(n);
  const right = isPatientRight(n);
  return { top: up ? "v" : "l", bottom: up ? "l" : "v", left: right ? "d" : "m", right: right ? "m" : "d" };
}

function rowX(row: number[], index: number) {
  const offset = ((16 - row.length) / 2) * (S + GAP);
  const half = row.length / 2;
  return 4 + offset + index * (S + GAP) + (index >= half ? MID : 0);
}

function ToothShape({ n, tooth, upper, onSurface, onTooth, selected }: { n: number; tooth?: Tooth; upper: boolean; onSurface?: (s: Surface) => void; onTooth?: () => void; selected?: boolean }) {
  const sides = sideSurfaces(n);
  const fill = (s: Surface) => (tooth?.f?.[s] ? markOf(tooth.f[s]!).color : "#ffffff");
  const missing = tooth?.s === "ausente";
  const implant = tooth?.s === "implante";
  const crownY = upper ? LABEL + ROOT : 0;
  const rootY = upper ? LABEL : S;
  const labelY = upper ? 8 : S + ROOT + 9;
  const click = (s: Surface) => (e: React.MouseEvent) => {
    e.stopPropagation();
    onSurface?.(s);
  };
  const interactive = Boolean(onSurface);
  return (
    <g onClick={onTooth} className={interactive ? "cursor-pointer" : undefined}>
      <text x={S / 2} y={labelY} fontSize={8} textAnchor="middle" fill={selected ? "#0e7490" : "#64748b"} fontWeight={selected ? 700 : 500}>
        {n}
      </text>
      <g transform={`translate(0 ${crownY})`} opacity={missing ? 0.35 : 1}>
        {(Object.keys(POLY) as (keyof typeof POLY)[]).map((side) => (
          <polygon key={side} points={POLY[side]} fill={implant ? "#dbeafe" : fill(sides[side])} stroke="#94a3b8" strokeWidth={0.8} onClick={interactive ? click(sides[side]) : undefined}>
            <title>{`Pieza ${n}`}</title>
          </polygon>
        ))}
        <rect x={A} y={A} width={S - 2 * A} height={S - 2 * A} fill={implant ? "#dbeafe" : fill("o")} stroke="#94a3b8" strokeWidth={0.8} onClick={interactive ? click("o") : undefined}>
          <title>{`Pieza ${n}`}</title>
        </rect>
        {selected ? <rect x={-1.5} y={-1.5} width={S + 3} height={S + 3} rx={3} fill="none" stroke="#0e7490" strokeWidth={1.4} pointerEvents="none" /> : null}
      </g>
      {/* Estado de la pieza */}
      {tooth?.s === "ausente" || tooth?.s === "extraer" ? (
        <g stroke={statusOf(tooth.s).color} strokeWidth={2.2} strokeLinecap="round" pointerEvents="none">
          <line x1={2} y1={crownY + 2} x2={S - 2} y2={crownY + S - 2} />
          <line x1={S - 2} y1={crownY + 2} x2={2} y2={crownY + S - 2} />
        </g>
      ) : null}
      {tooth?.s === "corona" ? <circle cx={S / 2} cy={crownY + S / 2} r={S / 2 + 1.5} fill="none" stroke={statusOf("corona").color} strokeWidth={2} pointerEvents="none" /> : null}
      {tooth?.s === "endo" ? <line x1={S / 2} y1={rootY + 0.5} x2={S / 2} y2={rootY + ROOT - 0.5} stroke={statusOf("endo").color} strokeWidth={3} strokeLinecap="round" pointerEvents="none" /> : null}
      {implant ? (
        <g stroke={statusOf("implante").color} strokeWidth={1.4} pointerEvents="none">
          <line x1={S / 2} y1={rootY} x2={S / 2} y2={rootY + ROOT} strokeWidth={2.4} />
          <line x1={S / 2 - 3.5} y1={rootY + 2} x2={S / 2 + 3.5} y2={rootY + 2} />
          <line x1={S / 2 - 3.5} y1={rootY + 5} x2={S / 2 + 3.5} y2={rootY + 5} />
        </g>
      ) : null}
    </g>
  );
}

function Chart({ map, onSurface, onTooth, selected, className, label }: { map: Odontogram; onSurface?: (n: number, s: Surface) => void; onTooth?: (n: number) => void; selected?: number | null; className?: string; label: string }) {
  const rows = rowsFor(map.den);
  const height = rows.length * ROW_H + 14;
  return (
    <svg viewBox={`0 0 ${WIDTH} ${height}`} className={className} role="img" aria-label={label}>
      <line x1={WIDTH / 2} y1={2} x2={WIDTH / 2} y2={height - 14} stroke="#cbd5e1" strokeDasharray="2 3" />
      {rows.map((row, r) => {
        const upper = isUpper(row[0]);
        const y = r * ROW_H + (r >= rows.length / 2 ? 6 : 0);
        return (
          <g key={r} transform={`translate(0 ${y})`}>
            {row.map((n, i) => (
              <g key={n} transform={`translate(${rowX(row, i)} 0)`}>
                <ToothShape
                  n={n}
                  tooth={map.t[String(n)]}
                  upper={upper}
                  selected={selected === n}
                  onSurface={onSurface ? (s) => onSurface(n, s) : undefined}
                  onTooth={onTooth ? () => onTooth(n) : undefined}
                />
              </g>
            ))}
          </g>
        );
      })}
      <text x={4} y={height - 3} fontSize={8} fill="#94a3b8">
        Derecha del paciente
      </text>
      <text x={WIDTH - 4} y={height - 3} fontSize={8} fill="#94a3b8" textAnchor="end">
        Izquierda
      </text>
    </svg>
  );
}

/** Diagrama solo lectura (documento impreso, historial). */
export function OdontogramDiagram({ value, className = "w-full max-w-md" }: { value: string; className?: string }) {
  const map = parseOdontogram(value);
  if (!Object.keys(map.t).length) return null;
  return <Chart map={map} className={className} label="Odontograma con los hallazgos por pieza" />;
}

type Props = { id: string; value: string; previousValue?: string; readOnly: boolean; onChange: (value: string) => void };

const TOOL_BUTTONS: { tool: Tool; label: string; color: string }[] = [
  ...SURFACE_MARKS.map((m) => ({ tool: { kind: "mark", key: m.key } as Tool, label: m.label, color: m.color })),
  ...TOOTH_STATUSES.map((s) => ({ tool: { kind: "status", key: s.key } as Tool, label: s.label, color: s.color })),
];

const sameTool = (a: Tool, b: Tool) => a.kind === b.kind && (a.kind === "erase" || (b.kind !== "erase" && a.key === b.key));

export default function OdontogramInput({ id, value, previousValue, readOnly, onChange }: Props) {
  const map = useMemo(() => parseOdontogram(value), [value]);
  const previous = useMemo(() => (previousValue ? parseOdontogram(previousValue) : null), [previousValue]);
  const [tool, setTool] = useState<Tool>({ kind: "mark", key: "caries" });
  const [selected, setSelected] = useState<number | null>(null);
  const [tooBig, setTooBig] = useState(false);
  const teeth = sortedTeeth(map);
  const counts = odontogramCounts(map);

  const save = (next: Odontogram) => {
    const text = serializeOdontogram(next);
    if (text.length > ODONTOGRAM_MAX_CHARS) {
      setTooBig(true);
      return;
    }
    setTooBig(false);
    onChange(text);
  };

  const apply = (n: number, s?: Surface) => {
    setSelected(n);
    if (readOnly) return;
    if (tool.kind === "erase") return save(clearTooth(map, n));
    if (tool.kind === "status") return save(toggleStatus(map, n, tool.key));
    if (s) save(toggleSurface(map, n, s, tool.key));
  };

  const setDentition = (den: Dentition) => {
    if (den === map.den) return;
    // Cambiar la dentición no borra lo registrado: solo cambia qué filas se dibujan.
    onChange(Object.keys(map.t).length ? serializeOdontogram({ ...map, den }) : JSON.stringify({ v: 1, den, t: {} }));
  };

  return (
    <div className="space-y-3">
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-line bg-white p-0.5" role="radiogroup" aria-label="Dentición">
            {DENTITIONS.map((d) => (
              <button
                key={d.key}
                type="button"
                role="radio"
                aria-checked={map.den === d.key}
                onClick={() => setDentition(d.key)}
                className={`rounded-full px-3 py-1 text-[12.5px] font-medium ${map.den === d.key ? "bg-accent-soft text-accent-deep" : "text-ink-2 hover:text-ink"}`}
              >
                {d.label}
              </button>
            ))}
          </div>
          {previous && Object.keys(previous.t).length && !teeth.length ? (
            <button type="button" onClick={() => save(previous)} className={ui.soft}>
              <History size={13} /> Partir del odontograma anterior
            </button>
          ) : null}
        </div>
      )}

      {!readOnly && (
        <div className="flex flex-wrap gap-1.5" role="toolbar" aria-label="Herramienta del odontograma">
          {TOOL_BUTTONS.map((b) => {
            const active = sameTool(tool, b.tool);
            return (
              <button
                key={b.label}
                type="button"
                aria-pressed={active}
                onClick={() => setTool(b.tool)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-medium transition-colors ${active ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:border-ink-2"}`}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color }} aria-hidden />
                {b.label}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={tool.kind === "erase"}
            onClick={() => setTool({ kind: "erase" })}
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12.5px] font-medium ${tool.kind === "erase" ? "border-ink bg-ink text-white" : "border-line bg-white text-ink hover:border-ink-2"}`}
          >
            <Eraser size={12} /> Limpiar pieza
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-[#c3ced6] bg-[#ffffff] p-2">
        <div id={id} className="min-w-[520px]">
          <Chart
            map={map}
            selected={selected}
            onSurface={readOnly ? undefined : (n, s) => apply(n, s)}
            onTooth={(n) => apply(n)}
            className="w-full"
            label={`Odontograma, ${teeth.length} pieza${teeth.length === 1 ? "" : "s"} con registro.${readOnly ? "" : " Elige una herramienta y toca la cara o la pieza."}`}
          />
        </div>
      </div>
      {!readOnly && <p className="text-xs text-ink-2">Caries y restauración se marcan por cara; los demás estados, en toda la pieza. Tocar de nuevo con la misma herramienta lo quita.</p>}
      {tooBig ? <p className="text-xs text-danger">El odontograma llegó al tamaño máximo. Acorta alguna nota para seguir.</p> : null}

      {teeth.length ? (
        <>
          <p className="text-[13px] text-ink-2">
            Piezas con caries: <b className="text-ink">{counts.caries}</b> · Restauradas: <b className="text-ink">{counts.restored}</b> · Ausentes: <b className="text-ink">{counts.missing}</b> · Extracción indicada:{" "}
            <b className="text-ink">{counts.extract}</b>
          </p>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {teeth.map((n) => {
              const tooth = map.t[String(n)];
              return (
                <li key={n} className={`flex flex-wrap items-center gap-2 px-3 py-2 ${selected === n ? "bg-accent/[0.05]" : ""}`} onClick={() => setSelected(n)}>
                  <span className="min-w-0 flex-1 text-sm text-ink">{describeTooth(n, { ...tooth, n: undefined })}</span>
                  {readOnly ? (
                    tooth.n ? <span className="text-xs text-ink-2">{tooth.n}</span> : null
                  ) : (
                    <>
                      <input
                        aria-label={`Nota de la pieza ${n}`}
                        value={tooth.n ?? ""}
                        maxLength={80}
                        placeholder="Nota (opcional)"
                        onChange={(e) => save(setToothNote(map, n, e.target.value))}
                        className={`${ui.input} h-8 w-56 max-w-full py-0.5 text-sm`}
                      />
                      <button type="button" aria-label={`Limpiar la pieza ${n}`} onClick={() => save(clearTooth(map, n))} className="rounded-lg p-1.5 text-ink-2 hover:bg-danger-soft hover:text-danger">
                        <Trash2 size={14} />
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="rounded-xl border border-dashed border-line px-3 py-4 text-center text-sm text-ink-2">{readOnly ? "Sin hallazgos registrados." : "Sin hallazgos todavía. Elige una herramienta y toca una pieza."}</p>
      )}
    </div>
  );
}
