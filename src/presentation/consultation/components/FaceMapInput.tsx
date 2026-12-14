"use client";

import { useMemo, useRef, useState } from "react";
import { History, Trash2, Undo2 } from "lucide-react";
import {
  FACE_MAX_POINTS,
  FACE_PRODUCTS,
  FACE_VIEWBOX,
  FACE_ZONES,
  addFacePoint,
  faceTotals,
  parseFaceMap,
  productOf,
  serializeFaceMap,
  type FaceMap,
  type FaceProduct,
} from "@/lib/clinical/faceMap";
import { ui } from "../consultation.ui";
import { PlanUpsellCard, useFeature } from "@/presentation/plans/PlanGate";

/**
 * F-009 · Mapa facial: rostro de frente donde se marca cada punto de aplicación. Cada punto lleva zona (se detecta
 * sola y se puede cambiar), producto, cantidad y una nota corta. Vista de frente: la derecha del paciente queda a
 * la izquierda de la imagen.
 */

/** Rostro esquemático (dibujo propio, sin rasgos de una persona real). */
export function FaceOutline() {
  return (
    <g fill="none" stroke="#94a3b8" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
      {/* Contorno, orejas y cuello */}
      <path d="M100 30 C 52 30 34 70 36 118 C 38 162 58 206 100 222 C 142 206 162 162 164 118 C 166 70 148 30 100 30 Z" fill="#fff7f2" />
      <path d="M36 104 C 26 100 22 112 25 126 C 28 140 34 146 39 144" />
      <path d="M164 104 C 174 100 178 112 175 126 C 172 140 166 146 161 144" />
      <path d="M72 212 L 70 238 M128 212 L 130 238" />
      {/* Nacimiento del pelo */}
      <path d="M52 62 C 70 40 130 40 148 62" strokeDasharray="3 4" />
      {/* Cejas */}
      <path d="M58 86 C 68 79 82 79 90 84" />
      <path d="M110 84 C 118 79 132 79 142 86" />
      {/* Ojos */}
      <path d="M60 102 C 68 95 82 95 90 102 C 82 108 68 108 60 102 Z" />
      <path d="M110 102 C 118 95 132 95 140 102 C 132 108 118 108 110 102 Z" />
      <circle cx={75} cy={102} r={3} fill="#94a3b8" stroke="none" />
      <circle cx={125} cy={102} r={3} fill="#94a3b8" stroke="none" />
      {/* Nariz */}
      <path d="M96 106 C 95 122 90 134 88 142 C 92 147 108 147 112 142 C 110 134 105 122 104 106" />
      {/* Surcos */}
      <path d="M84 146 C 78 156 76 166 80 176" strokeDasharray="2 3" />
      <path d="M116 146 C 122 156 124 166 120 176" strokeDasharray="2 3" />
      {/* Labios */}
      <path d="M82 170 C 90 163 96 166 100 167 C 104 166 110 163 118 170 C 110 172 90 172 82 170 Z" />
      <path d="M82 170 C 90 182 110 182 118 170" />
      {/* Mentón */}
      <path d="M88 204 C 94 208 106 208 112 204" />
    </g>
  );
}

/** Diagrama solo lectura (documento impreso, historial). */
export function FaceMapDiagram({ value, className = "w-40" }: { value: string; className?: string }) {
  const map = parseFaceMap(value);
  if (!map.points.length) return null;
  return (
    <svg viewBox={`0 0 ${FACE_VIEWBOX.w} ${FACE_VIEWBOX.h}`} className={className} role="img" aria-label="Mapa facial con los puntos de aplicación">
      <FaceOutline />
      {map.points.map((p) => (
        <g key={p.n}>
          <circle cx={p.x} cy={p.y} r={4.5} fill={productOf(p.p).color} stroke="#fff" strokeWidth={1.2} />
          <text x={p.x + 6} y={p.y - 4} fontSize={7} fill="#0f172a">
            {p.n}
          </text>
        </g>
      ))}
    </svg>
  );
}

type Props = { id: string; value: string; previousValue?: string; readOnly: boolean; onChange: (value: string) => void };

export default function FaceMapInput(props: Props) {
  const feature = useFeature("aesthetic_face");
  // Fuera del plan no se edita; lo ya registrado se sigue viendo.
  if (!feature.allowed && !props.readOnly) {
    return props.value ? <FaceMapEditor {...props} readOnly /> : <PlanUpsellCard feature="aesthetic_face" isAdmin={feature.isAdmin} planName={feature.planName} />;
  }
  return <FaceMapEditor {...props} />;
}

function FaceMapEditor({ id, value, previousValue, readOnly, onChange }: Props) {
  const map = useMemo(() => parseFaceMap(value), [value]);
  const [product, setProduct] = useState<FaceProduct>("toxina");
  const [amount, setAmount] = useState<string>(FACE_PRODUCTS[0].hint);
  const [selected, setSelected] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const previous = useMemo(() => (previousValue ? parseFaceMap(previousValue) : null), [previousValue]);
  const totals = faceTotals(map);

  const save = (next: FaceMap) => onChange(serializeFaceMap(next));
  const update = (n: number, patch: Partial<FaceMap["points"][number]>) => save({ v: 1, points: map.points.map((p) => (p.n === n ? { ...p, ...patch } : p)) });

  const place = (e: React.MouseEvent<SVGSVGElement>) => {
    if (readOnly || !svgRef.current) return;
    const ctm = svgRef.current.getScreenCTM();
    if (!ctm) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const next = addFacePoint(map, pt.x, pt.y, product, amount);
    if (next === map) return;
    save(next);
    setSelected(next.points[next.points.length - 1].n);
  };

  return (
    <div className="flex flex-wrap items-start gap-4">
      <div className="w-[300px] max-w-full shrink-0">
        {!readOnly && (
          <div className="mb-2 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs text-ink-2">
              Producto del próximo punto
              <select
                value={product}
                onChange={(e) => {
                  const k = e.target.value as FaceProduct;
                  setProduct(k);
                  setAmount(productOf(k).hint);
                }}
                className={`${ui.input} h-9 py-1 text-sm`}
              >
                {FACE_PRODUCTS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex w-24 flex-col gap-1 text-xs text-ink-2">
              Cantidad
              <input value={amount} maxLength={20} onChange={(e) => setAmount(e.target.value)} className={`${ui.input} h-9 py-1 text-sm`} />
            </label>
          </div>
        )}
        <svg
          ref={svgRef}
          id={id}
          viewBox={`0 0 ${FACE_VIEWBOX.w} ${FACE_VIEWBOX.h}`}
          onClick={place}
          className={`w-full max-w-[300px] rounded-2xl border border-[#c3ced6] bg-white ${readOnly ? "" : "cursor-crosshair"}`}
          role="img"
          aria-label={`Rostro de frente con ${map.points.length} punto${map.points.length === 1 ? "" : "s"}. ${readOnly ? "" : "Haz clic para marcar un punto."}`}
        >
          <FaceOutline />
          <text x={8} y={234} fontSize={7} fill="#94a3b8">
            Derecha del paciente
          </text>
          <text x={192} y={234} fontSize={7} fill="#94a3b8" textAnchor="end">
            Izquierda
          </text>
          {map.points.map((p) => (
            <g
              key={p.n}
              onClick={(e) => {
                e.stopPropagation();
                setSelected(p.n);
              }}
              className="cursor-pointer"
            >
              <circle cx={p.x} cy={p.y} r={selected === p.n ? 6.5 : 4.5} fill={productOf(p.p).color} stroke="#fff" strokeWidth={1.4} />
              <text x={p.x + 6.5} y={p.y - 4.5} fontSize={7.5} fontWeight={600} fill="#0f172a">
                {p.n}
              </text>
            </g>
          ))}
        </svg>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-2">
          {FACE_PRODUCTS.filter((p) => p.key !== "otro").map((p) => (
            <span key={p.key} className="inline-flex items-center gap-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} aria-hidden />
              {p.label}
            </span>
          ))}
        </div>
      </div>

      <div className="min-w-[260px] flex-1">
        {!readOnly && (
          <div className="mb-2 flex flex-wrap gap-2">
            {previous?.points.length && !map.points.length ? (
              <button type="button" onClick={() => save({ v: 1, points: previous.points })} className={ui.soft}>
                <History size={13} /> Repetir los {previous.points.length} puntos de la sesión anterior
              </button>
            ) : null}
            {map.points.length ? (
              <button type="button" onClick={() => save({ v: 1, points: map.points.slice(0, -1) })} className={ui.soft}>
                <Undo2 size={13} /> Quitar el último
              </button>
            ) : null}
          </div>
        )}
        {map.points.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {map.points.map((p) => (
              <li key={p.n} className={`grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 px-3 py-2 ${selected === p.n ? "bg-accent/[0.05]" : ""}`} onClick={() => setSelected(p.n)}>
                <span className="mt-1.5 grid h-6 w-6 place-items-center rounded-full text-[11px] font-semibold text-white" style={{ background: productOf(p.p).color }}>
                  {p.n}
                </span>
                {readOnly ? (
                  <p className="text-sm text-ink">
                    <span className="font-medium">{p.z}</span> · {productOf(p.p).label}
                    {p.a ? ` · ${p.a}` : ""}
                    {p.t ? <span className="block text-xs text-ink-2">{p.t}</span> : null}
                  </p>
                ) : (
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <select aria-label={`Zona del punto ${p.n}`} value={p.z} onChange={(e) => update(p.n, { z: e.target.value })} className={`${ui.input} h-8 w-auto py-0.5 text-sm`}>
                      {(FACE_ZONES as readonly string[]).includes(p.z) ? null : <option value={p.z}>{p.z}</option>}
                      {FACE_ZONES.map((z) => (
                        <option key={z} value={z}>
                          {z}
                        </option>
                      ))}
                    </select>
                    <select aria-label={`Producto del punto ${p.n}`} value={p.p} onChange={(e) => update(p.n, { p: e.target.value as FaceProduct })} className={`${ui.input} h-8 w-auto py-0.5 text-sm`}>
                      {FACE_PRODUCTS.map((x) => (
                        <option key={x.key} value={x.key}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                    <input aria-label={`Cantidad del punto ${p.n}`} value={p.a} maxLength={20} placeholder="Cantidad" onChange={(e) => update(p.n, { a: e.target.value })} className={`${ui.input} h-8 w-20 py-0.5 text-sm`} />
                    <input aria-label={`Nota del punto ${p.n}`} value={p.t ?? ""} maxLength={60} placeholder="Nota (profundidad, técnica)" onChange={(e) => update(p.n, { t: e.target.value || undefined })} className={`${ui.input} h-8 min-w-[8rem] flex-1 py-0.5 text-sm`} />
                    <button type="button" aria-label={`Quitar el punto ${p.n}`} onClick={() => save({ v: 1, points: map.points.filter((x) => x.n !== p.n) })} className="rounded-lg p-1.5 text-ink-2 hover:bg-danger-soft hover:text-danger">
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-xl border border-dashed border-line px-3 py-6 text-center text-sm text-ink-2">{readOnly ? "Sin puntos marcados." : "Toca el rostro para marcar el primer punto."}</p>
        )}
        {totals.length ? (
          <div className="mt-3 rounded-xl bg-surface-2 px-3 py-2 text-sm text-ink">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-2">Total de la sesión</p>
            {totals.map((t) => (
              <p key={t.product}>
                <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: t.color }} aria-hidden />
                {t.label}: {t.total ? `${new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(t.total.value)} ${t.total.unit} · ` : ""}
                {t.points} punto{t.points === 1 ? "" : "s"}
              </p>
            ))}
          </div>
        ) : null}
        {!readOnly && map.points.length >= FACE_MAX_POINTS ? <p className="mt-2 text-xs text-ink-2">Llegaste al máximo de {FACE_MAX_POINTS} puntos.</p> : null}
      </div>
    </div>
  );
}
