"use client";

/**
 * Ilustraciones del onboarding: maquetas de la app (recordatorio, ficha, agenda), la vista previa
 * de la clínica que se arma con las respuestas y las pantallas de valor. Son ejemplos visuales.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { BellRing, Check, CheckCircle2, Clock } from "lucide-react";
import ZensyaLogo from "@/presentation/portal/ZensyaLogo";
import { StatusPill, zs } from "@/presentation/ui/zs";
import {
  MODULES,
  PAINS,
  SPECIALTIES,
  formatHours,
  type ModuleKey,
  type PainKey,
  type Specialty,
  type SpecialtyKey,
  type TimeRow,
} from "./data";

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

/** Marco de vidrio que envuelve cada maqueta. */
function Frame({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx(zs.card, "w-full max-w-[360px] !p-5", className)}>{children}</div>;
}

// ---------------------------------------------------------------------------
// Bienvenida
// ---------------------------------------------------------------------------

export function ReminderMock() {
  return (
    <Frame>
      <div className="mb-4 flex items-center gap-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-[#50c9d5] text-[#080b04]">
          <BellRing className="h-4 w-4" strokeWidth={1.9} />
        </span>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-slate-900">Recordatorio automático</p>
          <p className="text-[11.5px] text-slate-500">Enviado 24 h antes</p>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <p className="zs-in max-w-[85%] self-start rounded-2xl rounded-tl-md bg-white px-3.5 py-2.5 text-[13px] leading-snug text-slate-700 shadow-sm [--i:1]">
          Hola Camila, te recordamos tu hora de mañana a las 10:30. ¿Confirmas?
        </p>
        <p className="zs-in max-w-[70%] self-end rounded-2xl rounded-tr-md bg-[#50c9d5] px-3.5 py-2.5 text-[13px] font-medium text-[#080b04] [--i:3]">
          Sí, confirmo
        </p>
      </div>
      <div className="zs-in mt-4 flex items-center justify-between border-t border-slate-200/70 pt-3 [--i:5]">
        <span className="text-[12px] text-slate-500">Mañana · 10:30</span>
        <StatusPill tone="ok">Confirmada</StatusPill>
      </div>
    </Frame>
  );
}

export function FichaMock({ specialty }: { specialty?: Specialty }) {
  const rows = specialty?.personalization ?? [
    "Motivo de consulta",
    "Evolución por sesión",
    "Diagnóstico y plan",
    "Documentos y consentimientos",
  ];
  const Icon = specialty?.Icon;
  return (
    <Frame>
      <div className="mb-4 flex items-center gap-3">
        <span className="grid h-10 w-10 place-items-center rounded-full bg-gradient-to-br from-[#50c9d5] to-[#84d9e1] font-display text-sm font-bold text-[#080b04]">
          CR
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-slate-900">Camila Rojas</p>
          <p className="text-[11.5px] text-slate-500">Ficha · {specialty?.label ?? "Consulta"}</p>
        </div>
        {Icon ? (
          <span className="grid h-8 w-8 place-items-center rounded-xl border border-white/80 bg-[#50c9d5]/20 text-[#17656c]">
            <Icon className="h-4 w-4" strokeWidth={1.8} />
          </span>
        ) : null}
      </div>
      <ul className="flex flex-col gap-2">
        {rows.map((row, i) => (
          <li
            key={row}
            className={cx(zs.inner, "zs-in flex items-center gap-2.5 px-3 py-2.5 text-[13px] text-slate-700")}
            style={{ "--i": i + 1 } as CSSProperties}
          >
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--ok-bg)] text-[var(--ok-text)]">
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
            {row}
          </li>
        ))}
      </ul>
    </Frame>
  );
}

const AGENDA = [
  // día (0-4), inicio en filas de 30 min, largo, tono
  { d: 0, s: 0, l: 2, t: 0 },
  { d: 0, s: 3, l: 1, t: 1 },
  { d: 1, s: 1, l: 2, t: 2 },
  { d: 2, s: 0, l: 1, t: 1 },
  { d: 2, s: 2, l: 2, t: 0 },
  { d: 3, s: 1, l: 1, t: 2 },
  { d: 3, s: 3, l: 2, t: 0 },
  { d: 4, s: 0, l: 3, t: 1 },
];
const AGENDA_TONES = ["bg-[#50c9d5]", "bg-[#0d1b2a]", "bg-[#84d9e1]"];

export function AgendaMock() {
  return (
    <Frame>
      <div className="mb-3 flex items-center justify-between">
        <p className="font-display text-[15px] font-bold text-slate-900">Esta semana</p>
        <StatusPill tone="ok">3 profesionales</StatusPill>
      </div>
      <div className="grid grid-cols-5 gap-1.5 text-center text-[11px] font-medium text-slate-500">
        {["Lun", "Mar", "Mié", "Jue", "Vie"].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div className="relative mt-2 grid h-[150px] grid-cols-5 gap-1.5">
        {Array.from({ length: 5 }, (_, d) => (
          <div key={d} className="relative rounded-xl bg-slate-100/70">
            {AGENDA.filter((a) => a.d === d).map((a, i) => (
              <span
                key={i}
                className={cx("zs-pop absolute inset-x-1 rounded-lg", AGENDA_TONES[a.t])}
                style={
                  {
                    top: `${a.s * 25 + 2}%`,
                    height: `${a.l * 25 - 4}%`,
                    "--d": `${(d * 2 + i) * 60}ms`,
                  } as CSSProperties
                }
              />
            ))}
          </div>
        ))}
      </div>
    </Frame>
  );
}

// ---------------------------------------------------------------------------
// Pantallas de valor
// ---------------------------------------------------------------------------

/** Cada dolor elegido, con lo que Zensya hace al respecto. */
export function PainSolutions({ pains }: { pains: PainKey[] }) {
  const items = PAINS.filter((p) => pains.includes(p.key));
  return (
    <ul className="flex w-full flex-col gap-2.5">
      {items.map(({ key, label, Icon, solution }, i) => (
        <li
          key={key}
          className={cx(zs.card, "zs-in flex items-start gap-3 !p-4")}
          style={{ "--i": i + 1 } as CSSProperties}
        >
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/80 bg-gradient-to-br from-[#50c9d5]/25 to-[#84d9e1]/25 text-[#17656c]">
            <Icon className="h-4 w-4" strokeWidth={1.8} />
          </span>
          <div className="min-w-0">
            <p className="text-[12px] text-slate-500 line-through decoration-slate-300">{label}</p>
            <p className="mt-0.5 text-[14px] font-medium leading-snug text-slate-900">{solution}</p>
          </div>
          <CheckCircle2 className="ml-auto mt-0.5 h-5 w-5 shrink-0 text-[#50c9d5]" strokeWidth={2} />
        </li>
      ))}
    </ul>
  );
}

/** Barras horizontales con los minutos por semana que hoy se van en cada tarea. */
export function TimeChart({ rows, patients }: { rows: TimeRow[]; patients: number }) {
  const total = rows.reduce((s, r) => s + r.minutes, 0);
  const max = Math.max(1, ...rows.map((r) => r.minutes));
  return (
    <div className={cx(zs.card, "w-full")}>
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className={zs.label}>Tiempo por semana</p>
          <p className="mt-1 font-display text-[40px] font-bold leading-none tracking-[-1.5px] text-slate-900">
            {formatHours(total)}
          </p>
        </div>
        <span className="grid h-11 w-11 place-items-center rounded-2xl bg-[#50c9d5] text-[#080b04]">
          <Clock className="h-5 w-5" strokeWidth={1.9} />
        </span>
      </div>
      <ul className="mt-5 flex flex-col gap-3.5">
        {rows.map((row, b) => (
          <li key={row.label} className="flex flex-col gap-1.5">
            <div className="flex justify-between text-[13px]">
              <span className="text-slate-600">{row.label}</span>
              <span className="font-semibold tabular-nums text-slate-900">{formatHours(row.minutes)}</span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="zs-grow-x h-full rounded-full bg-gradient-to-r from-[#1e737b] to-[#50c9d5]"
                style={{ width: `${(row.minutes / max) * 100}%`, "--b": b } as CSSProperties}
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-5 text-[11.5px] leading-relaxed text-slate-500">
        Estimación con tus {patients} pacientes por semana: unos 2 min por confirmación, 2 min por hora coordinada a
        mano, 3 min por ficha en papel y 1,5 min por cobro.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fichas de varias especialidades: pestañas que rotan solas
// ---------------------------------------------------------------------------

export function FichaShowcase({ keys }: { keys: SpecialtyKey[] }) {
  const specs = SPECIALTIES.filter((s) => keys.includes(s.key));
  const [i, setI] = useState(0);
  const current = specs[i % Math.max(1, specs.length)];
  useEffect(() => {
    if (specs.length < 2) return;
    const t = setTimeout(() => setI((n) => (n + 1) % specs.length), 3200);
    return () => clearTimeout(t);
  }, [i, specs.length]);

  return (
    <div className="flex w-full flex-col items-center gap-4">
      {specs.length > 1 ? (
        <div className="flex flex-wrap justify-center gap-2" role="tablist" aria-label="Especialidades">
          {specs.map((s, n) => (
            <button
              key={s.key}
              type="button"
              role="tab"
              aria-selected={n === i % specs.length}
              onClick={() => setI(n)}
              className={cx(
                "inline-flex h-[34px] items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-medium transition",
                n === i % specs.length ? "border-[#50c9d5] bg-[#50c9d5] text-[#080b04]" : "border-white/80 bg-white/70 text-slate-600 hover:border-[#50c9d5]"
              )}
            >
              <s.Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
              {s.label}
            </button>
          ))}
        </div>
      ) : null}
      <div key={current?.key} className="zs-in flex w-full justify-center">
        <FichaMock specialty={current} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Vista previa en vivo: una ventana de la app que se arma con cada respuesta
// ---------------------------------------------------------------------------

export function LivePreview({
  specialties,
  teamLabel,
  patients,
  hours,
  modules,
}: {
  specialties: SpecialtyKey[];
  teamLabel?: string;
  patients: number | null;
  hours: string | null;
  modules: ModuleKey[];
}) {
  const specs = SPECIALTIES.filter((s) => specialties.includes(s.key));
  const Empty = ({ w }: { w: string }) => <span className={cx("block h-3 rounded-full bg-slate-200/80", w)} />;

  return (
    <div className="zs-glass-strong flex w-full max-w-[640px] overflow-hidden rounded-[28px]">
      {/* Menú lateral: aparecen los módulos activos */}
      <aside className="flex w-[156px] shrink-0 flex-col gap-1 border-r border-slate-200/70 bg-white/50 p-3 max-xl:w-[64px]">
        <div className="mb-3 flex items-center gap-2 px-1.5 pt-1">
          <ZensyaLogo size={22} className="h-auto" />
          <span className="font-display text-[14px] font-bold text-slate-900 max-xl:hidden">Zensya</span>
        </div>
        {MODULES.map(({ key, label, Icon }) => {
          const on = modules.includes(key);
          return (
            <div
              key={key}
              className={cx(
                "flex h-9 items-center gap-2.5 rounded-xl px-2 text-[12.5px] transition-all duration-300",
                on ? "text-slate-900" : "text-slate-300"
              )}
            >
              <span
                className={cx(
                  "grid h-6 w-6 shrink-0 place-items-center rounded-lg transition-colors duration-300",
                  on ? "bg-[#50c9d5]/25 text-[#17656c]" : "bg-slate-100 text-slate-300"
                )}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
              </span>
              <span className="truncate max-xl:hidden">{label}</span>
            </div>
          );
        })}
      </aside>

      {/* Contenido */}
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-5">
        <div>
          <p className={zs.label}>Tu clínica</p>
          <p className="mt-1 font-display text-[20px] font-bold leading-tight tracking-[-0.4px] text-slate-900">
            {specs.length === 0 ? "Elige tus especialidades" : specs.length === 1 ? specs[0].label : "Clínica multiespecialidad"}
          </p>
        </div>

        <div className="flex min-h-[30px] flex-wrap gap-1.5">
          {specs.length === 0 ? (
            <>
              <Empty w="w-24" />
              <Empty w="w-16" />
            </>
          ) : (
            specs.map((s) => (
              <span key={s.key} className="zs-pop inline-flex h-[28px] items-center gap-1.5 rounded-full bg-[var(--ok-bg)] px-2.5 text-[12px] font-medium text-[var(--ok-text)] [--d:0ms]">
                <s.Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
                {s.label}
              </span>
            ))
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className={cx(zs.inner, "p-3")}>
            <p className="text-[11px] text-slate-500">Equipo</p>
            <p className="mt-1 text-[14px] font-semibold text-slate-900">{teamLabel ?? <Empty w="w-16 mt-1.5" />}</p>
          </div>
          <div className={cx(zs.inner, "p-3")}>
            <p className="text-[11px] text-slate-500">Pacientes / semana</p>
            <p className="mt-1 text-[14px] font-semibold tabular-nums text-slate-900">{patients ?? <Empty w="w-10 mt-1.5" />}</p>
          </div>
        </div>

        <div
          className={cx(
            "flex items-center justify-between gap-3 rounded-[var(--radius-inner)] px-4 py-3 transition-all duration-500",
            hours ? "bg-gradient-to-br from-[#50c9d5] to-[#84d9e1] text-[#080b04]" : "bg-slate-100/80 text-slate-400"
          )}
        >
          <span className="flex items-center gap-2 text-[12.5px] font-medium">
            <Clock className="h-4 w-4 shrink-0" strokeWidth={1.9} /> Tiempo recuperable
          </span>
          <b className="font-display text-[18px] font-bold tabular-nums">{hours ? `${hours}/sem` : "—"}</b>
        </div>

        {/* Agenda de la semana de ejemplo, en gris hasta tener módulos */}
        <div className={cx(zs.inner, "p-3")}>
          <p className="mb-2 text-[11px] text-slate-500">Agenda de la semana</p>
          <div className="grid h-[88px] grid-cols-5 gap-1.5">
            {Array.from({ length: 5 }, (_, d) => (
              <div key={d} className="relative rounded-lg bg-white/70">
                {AGENDA.filter((a) => a.d === d).map((a, n) => (
                  <span
                    key={n}
                    className={cx(
                      "absolute inset-x-0.5 rounded-md transition-colors duration-500",
                      modules.includes("agenda") ? AGENDA_TONES[a.t] : "bg-slate-200"
                    )}
                    style={{ top: `${a.s * 25 + 3}%`, height: `${a.l * 25 - 6}%` }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
