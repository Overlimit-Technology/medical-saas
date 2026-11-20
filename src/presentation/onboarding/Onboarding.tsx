"use client";

/**
 * Onboarding del admin de una clínica nueva (primer acceso). Flujo tipo "quiz" con pantallas de
 * valor entre preguntas: bienvenida → especialidades → equipo → pacientes → dolores → agenda →
 * módulos → notas → "preparando tu clínica" → resumen. Guarda en /api/onboarding/complete.
 *
 * En PC: la pregunta a la izquierda y, a la derecha, una vista previa de la clínica que se arma
 * con cada respuesta (o la ilustración de la pantalla de valor). En celular queda en una columna.
 * Con preview no guarda nada (ver src/app/onboarding/page.tsx).
 */
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowLeft, Check as CheckIcon, Minus, Plus, RefreshCw, RotateCcw } from "lucide-react";
import ZensyaLogo from "@/presentation/portal/ZensyaLogo";
import { Notice, StatusPill, btnClass, zs } from "@/presentation/ui/zs";
import {
  BOOKING_METHODS,
  MODULES,
  PAINS,
  PICKER_SPECIALTIES,
  SPECIALTIES,
  TEAM_SIZES,
  estimateWeeklyMinutes,
  formatHours,
  joinLabels,
  modulesFor,
  type BookingKey,
  type ModuleKey,
  type Option,
  type PainKey,
  type SpecialtyKey,
  type TeamSize,
} from "./data";
import { AgendaMock, FichaMock, FichaShowcase, LivePreview, PainSolutions, ReminderMock, TimeChart } from "./Illustrations";

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

type StepKind =
  | "welcome"
  | "specialty"
  | "ficha"
  | "team"
  | "patients"
  | "pains"
  | "solutions"
  | "booking"
  | "time"
  | "modules"
  | "notes"
  | "building"
  | "done";

/** Pasos que cuentan para la barra de avance (las preguntas y sus pantallas de valor). */
const PROGRESS_STEPS: StepKind[] = ["specialty", "ficha", "team", "patients", "pains", "solutions", "booking", "time", "modules", "notes"];

const NOTES_MAX = 500;
const PATIENTS_MIN = 1;
const PATIENTS_MAX = 1000;
const PATIENT_PRESETS = [20, 40, 80, 150];

type Answers = {
  specialties: SpecialtyKey[];
  teamSize: TeamSize | null;
  patientsPerWeek: number;
  pains: PainKey[];
  bookingMethod: BookingKey | null;
  modules: ModuleKey[];
  notes: string;
};

const INITIAL: Answers = {
  specialties: [],
  teamSize: null,
  patientsPerWeek: 40,
  pains: [],
  bookingMethod: null,
  modules: [],
  notes: "",
};

export default function Onboarding({ preview = false }: { preview?: boolean }) {
  const [answers, setAnswers] = useState<Answers>(INITIAL);
  const [modulesTouched, setModulesTouched] = useState(false);
  const [kind, setKind] = useState<StepKind>("welcome");
  const [visited, setVisited] = useState<Set<StepKind>>(() => new Set<StepKind>(["welcome"]));
  const [redirectTo, setRedirectTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const slide = useCarousel(SLIDES.length, kind === "welcome");

  const specs = SPECIALTIES.filter((s) => answers.specialties.includes(s.key));
  const multi = specs.length > 1;
  const joined = joinLabels(answers.specialties);
  const timeRows = useMemo(
    () => estimateWeeklyMinutes(answers.patientsPerWeek, answers.pains, answers.bookingMethod),
    [answers.patientsPerWeek, answers.pains, answers.bookingMethod]
  );
  const totalMinutes = timeRows.reduce((s, r) => s + r.minutes, 0);
  const teamLabel = TEAM_SIZES.find((t) => t.key === answers.teamSize)?.label;

  // Las pantallas de valor sin contenido se saltan.
  const steps = useMemo<StepKind[]>(() => {
    const all: StepKind[] = ["welcome", ...PROGRESS_STEPS, "building", "done"];
    return all.filter((k) => !(k === "time" && timeRows.length === 0));
  }, [timeRows.length]);
  const index = steps.indexOf(kind);
  const progressSteps = steps.filter((k) => PROGRESS_STEPS.includes(k));
  const progressIndex = progressSteps.indexOf(kind);
  const progress = progressIndex >= 0 ? (progressIndex + 1) / progressSteps.length : 0;

  const set = <K extends keyof Answers>(key: K, value: Answers[K]) => setAnswers((a) => ({ ...a, [key]: value }));
  const toggle = <T extends string>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  function toggleSpecialty(key: SpecialtyKey) {
    setAnswers((a) => {
      const specialties = toggle(a.specialties, key);
      return { ...a, specialties, modules: modulesTouched ? a.modules : modulesFor(specialties) };
    });
  }

  const go = useCallback((k: StepKind) => {
    setKind(k);
    setVisited((v) => new Set(v).add(k));
  }, []);
  const next = () => go(steps[Math.min(index + 1, steps.length - 1)]);
  const back = () => go(steps[Math.max(index - 1, 0)]);

  function restart() {
    setAnswers(INITIAL);
    setModulesTouched(false);
    setRedirectTo(null);
    setError(null);
    setVisited(new Set<StepKind>(["welcome"]));
    setKind("welcome");
  }

  // Guardado: corre mientras se ve "Preparando tu clínica" y espera al menos lo que dura la animación.
  useEffect(() => {
    if (kind !== "building") return;
    let cancelled = false;
    setError(null);
    const minDelay = new Promise((r) => setTimeout(r, BUILD_STEPS.length * BUILD_STEP_MS + 400));
    const save = preview
      ? Promise.resolve({ ok: true, redirectTo: null as string | null })
      : fetch("/api/onboarding/complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...answers, notes: answers.notes.trim() || undefined }),
        })
          .then((res) => res.json() as Promise<{ ok: boolean; redirectTo?: string; error?: string }>)
          .then((data) => {
            if (!data.ok) throw new Error(data.error ?? "No se pudo guardar la configuración.");
            return { ok: true, redirectTo: data.redirectTo ?? "/clinic-dashboard" };
          });
    Promise.all([save, minDelay])
      .then(([data]) => {
        if (cancelled) return;
        setRedirectTo(data.redirectTo);
        go("done");
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Error de conexión. Intenta de nuevo.");
      });
    return () => {
      cancelled = true;
    };
    // Solo al entrar al paso; las respuestas ya no cambian aquí.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, attempt]);

  // ---------------------------------------------------------------------------
  // Contenido de cada paso: izquierda (pregunta) y derecha (vista previa o ilustración)
  // ---------------------------------------------------------------------------

  const livePreview = (
    <LivePreview
      specialties={answers.specialties}
      teamLabel={visited.has("team") ? teamLabel : undefined}
      patients={visited.has("patients") ? answers.patientsPerWeek : null}
      hours={visited.has("time") && totalMinutes > 0 ? formatHours(totalMinutes) : null}
      modules={answers.modules}
    />
  );

  let left: ReactNode = null;
  let right: ReactNode = livePreview;
  /** Las pantallas de valor muestran su ilustración también en celular. */
  let rightOnMobile = false;
  let cta: { label: string; disabled?: boolean; onClick?: () => void } | null = null;
  let secondary: ReactNode = null;
  let layout: "split" | "center" = "split";

  switch (kind) {
    case "welcome": {
      const s = SLIDES[slide.index];
      left = (
        <>
          <span className="self-start">
            <Tag>Configuración inicial</Tag>
          </span>
          <div key={slide.index} className="zs-in">
            <Heading title={s.title} accent={s.accent} lead={s.lead} size="xl" />
          </div>
          <Segments count={SLIDES.length} index={slide.index} onPick={slide.set} duration={SLIDE_MS} labels={SLIDES.map((x) => `${x.title} ${x.accent}`)} />
        </>
      );
      right = (
        <div key={slide.index} className="zs-in flex w-full justify-center">
          <s.Art />
        </div>
      );
      rightOnMobile = true;
      cta = { label: "Comenzar" };
      break;
    }

    case "specialty":
      left = (
        <>
          <Heading title="¿Qué especialidades" accent="atiende tu clínica?" lead="Puedes elegir más de una. Así armamos las fichas clínicas y te mostramos solo lo que usas." />
          <div className="grid grid-cols-2 gap-2.5 max-[340px]:grid-cols-1 xl:grid-cols-3">
            {PICKER_SPECIALTIES.map((s) => (
              <Tile key={s.key} option={s} selected={answers.specialties.includes(s.key)} onClick={() => toggleSpecialty(s.key)} />
            ))}
          </div>
          {multi ? (
            <p className="text-[13px] text-slate-500">
              <b className="font-semibold text-[#17656c]">{specs.length} especialidades:</b> configuramos una clínica multiespecialidad, con la ficha de cada área.
            </p>
          ) : null}
        </>
      );
      cta = { label: "Continuar", disabled: answers.specialties.length === 0 };
      break;

    case "ficha":
      left = multi ? (
        <Heading title="Una ficha para cada especialidad," accent="en un solo lugar" lead={`Cada profesional trabaja con la ficha de su área: ${joined}. El historial del paciente es uno solo.`} />
      ) : (
        <Heading title={`Fichas pensadas para ${specs[0]?.label ?? "tu especialidad"},`} accent="no genéricas" lead={specs[0]?.highlight} />
      );
      right = <FichaShowcase keys={answers.specialties} />;
      rightOnMobile = true;
      cta = { label: "Continuar" };
      break;

    case "team":
      left = (
        <>
          <Heading
            title="¿Cuántas personas"
            accent="trabajan contigo?"
            lead={multi ? "Contando a los profesionales de todas las especialidades y a recepción." : "Contando profesionales y recepción."}
          />
          <OptionList cols={2} options={TEAM_SIZES} selected={answers.teamSize ? [answers.teamSize] : []} onToggle={(k) => set("teamSize", k)} />
        </>
      );
      cta = { label: "Continuar", disabled: !answers.teamSize };
      break;

    case "patients":
      left = (
        <>
          <Heading title="¿Cuántos pacientes atienden" accent="a la semana?" lead="Un número aproximado basta. Lo usamos para calcular cuánto tiempo puedes recuperar." />
          <PatientsStepper value={answers.patientsPerWeek} onChange={(v) => set("patientsPerWeek", v)} />
        </>
      );
      cta = { label: "Continuar" };
      break;

    case "pains":
      left = (
        <>
          <Heading title="¿Qué te quita más tiempo" accent="hoy?" lead="Elige todas las que apliquen." />
          <OptionList multi cols={2} options={PAINS} selected={answers.pains} onToggle={(k) => set("pains", toggle(answers.pains, k))} />
        </>
      );
      cta = { label: "Continuar", disabled: answers.pains.length === 0 };
      break;

    case "solutions":
      left = <Heading title="Zensya se encarga de" accent="eso por ti" lead="Esto es lo que cambia desde el primer día, según lo que nos contaste." />;
      right = (
        <div className="w-full max-w-[520px]">
          <PainSolutions pains={answers.pains} />
        </div>
      );
      rightOnMobile = true;
      cta = { label: "Continuar" };
      break;

    case "booking":
      left = (
        <>
          <Heading title="¿Cómo agendan hoy" accent="tus pacientes?" />
          <OptionList cols={2} options={BOOKING_METHODS} selected={answers.bookingMethod ? [answers.bookingMethod] : []} onToggle={(k) => set("bookingMethod", k)} />
        </>
      );
      cta = { label: "Continuar", disabled: !answers.bookingMethod };
      break;

    case "time":
      left = (
        <Heading
          title={`Hoy se van unas ${formatHours(totalMinutes)} a la semana en tareas que`}
          accent="Zensya automatiza"
          lead="Es tiempo que tu equipo puede dedicar a atender pacientes."
        />
      );
      right = (
        <div className="w-full max-w-[520px]">
          <TimeChart rows={timeRows} patients={answers.patientsPerWeek} />
        </div>
      );
      rightOnMobile = true;
      cta = { label: "Continuar" };
      break;

    case "modules":
      left = (
        <>
          <Heading
            title="¿Qué quieres"
            accent="activar?"
            lead={joined ? `Marcamos lo recomendado para ${joined}. Puedes cambiarlo después en Mi clínica.` : "Puedes cambiarlo después en Mi clínica."}
          />
          <OptionList
            multi
            compact
            cols={2}
            options={MODULES}
            selected={answers.modules}
            onToggle={(k) => {
              setModulesTouched(true);
              set("modules", toggle(answers.modules, k));
            }}
          />
        </>
      );
      cta = { label: "Continuar", disabled: answers.modules.length === 0 };
      break;

    case "notes":
      left = (
        <>
          <Heading
            title="¿Algo más que"
            accent="debamos saber?"
            lead={
              multi
                ? "Opcional. Por ejemplo: qué especialidad comparte boxes, si atienden en varias sedes o si trabajan con convenios."
                : "Opcional. Por ejemplo: atendemos en dos sedes, trabajamos con convenios o hacemos telemedicina."
            }
          />
          <div className="flex flex-col gap-1.5">
            <textarea
              value={answers.notes}
              maxLength={NOTES_MAX}
              onChange={(e) => set("notes", e.target.value)}
              rows={6}
              placeholder="Escribe aquí…"
              aria-label="Algo más que debamos saber"
              className={cx(zs.input, "min-h-[160px] resize-none !rounded-2xl")}
            />
            <span className="self-end text-[11.5px] tabular-nums text-slate-500">
              {answers.notes.length}/{NOTES_MAX}
            </span>
          </div>
        </>
      );
      cta = { label: "Preparar mi clínica" };
      break;

    case "building":
      layout = "center";
      left = <Building label={multi ? "multiespecialidad" : specs[0]?.label} error={error} />;
      if (error) {
        cta = { label: "Reintentar", onClick: () => setAttempt((n) => n + 1) };
        secondary = (
          <button type="button" onClick={back} className={btnClass("quiet", "md")}>
            Volver
          </button>
        );
      }
      break;

    case "done":
      left = (
        <Done
          specialties={joined}
          teamSize={teamLabel}
          modules={MODULES.filter((m) => answers.modules.includes(m.key))}
          hours={totalMinutes > 0 ? formatHours(totalMinutes) : null}
          preview={preview}
        />
      );
      cta = preview
        ? { label: "Volver a ver el onboarding", onClick: restart }
        : { label: "Ir a mi panel", onClick: () => window.location.assign(redirectTo ?? "/clinic-dashboard") };
      break;
  }

  // Enter avanza (salvo escribiendo en las notas).
  const ctaAction = cta && !cta.disabled ? cta.onClick ?? next : null;
  useEffect(() => {
    if (!ctaAction) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.shiftKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || t.tagName === "BUTTON" || t.tagName === "INPUT")) return;
      e.preventDefault();
      ctaAction();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ctaAction]);

  const showProgress = progressIndex >= 0;

  return (
    <div className="relative flex min-h-[100dvh] flex-col">
      <div className="zs-scene" aria-hidden="true" />

      {preview ? (
        <div className="sticky top-0 z-50 flex items-center justify-center gap-3 bg-[var(--warn-bg)] px-4 py-2 text-[13px] font-medium text-[var(--warn-text)]">
          <span>Modo preview: no se guarda nada</span>
          {kind !== "welcome" ? (
            <button type="button" onClick={restart} className="inline-flex items-center gap-1 font-semibold underline-offset-2 hover:underline">
              <RotateCcw className="h-3.5 w-3.5" /> Reiniciar
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Cabecera: logo, volver y avance */}
      <header className="mx-auto grid h-20 w-full max-w-[1280px] grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-6 px-6 lg:px-10">
        <div className="flex items-center gap-2.5">
          <ZensyaLogo size={30} className="h-auto" />
          <span className="font-display text-[18px] font-bold tracking-[-0.3px] text-slate-900 max-sm:hidden">Zensya</span>
        </div>
        {showProgress ? (
          <div className="mx-auto flex w-full max-w-[520px] items-center gap-4">
            <button
              type="button"
              onClick={back}
              aria-label="Volver"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/80 bg-white/70 text-slate-700 shadow-[0_2px_8px_-4px_rgba(13,27,42,.18)] transition hover:border-[#50c9d5] hover:text-[#17656c]"
            >
              <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.9} />
            </button>
            <div
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200/80"
              role="progressbar"
              aria-label="Avance"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
            >
              <div
                className="h-full rounded-full bg-[#50c9d5] transition-[width] duration-500 [transition-timing-function:var(--zs-ease)]"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          </div>
        ) : (
          <span />
        )}
        <span className={cx("text-[13px] tabular-nums text-slate-500 max-sm:hidden", !showProgress && "invisible")}>
          Paso {Math.max(1, progressIndex + 1)} de {progressSteps.length}
        </span>
      </header>

      {layout === "center" ? (
        <main key={kind} className="zs-stagger mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-center gap-6 px-6 pb-12">
          {left}
          {cta ? <Actions cta={cta} next={next} secondary={secondary} center /> : null}
        </main>
      ) : (
        <main className="mx-auto grid w-full max-w-[1280px] flex-1 items-center gap-10 px-6 pb-10 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)] lg:gap-16 lg:px-10">
          <section key={kind} className="zs-stagger flex flex-col gap-6 py-4">
            {left}
            {cta ? <Actions cta={cta} next={next} secondary={secondary} /> : null}
          </section>
          <aside
            className={cx(
              "relative min-h-[560px] items-center justify-center overflow-hidden rounded-[32px] p-8 lg:sticky lg:top-6 lg:flex xl:p-12",
              "bg-[radial-gradient(120%_90%_at_100%_0%,rgba(132,217,225,.35),transparent_60%),radial-gradient(90%_80%_at_0%_100%,rgba(80,201,213,.22),transparent_60%),linear-gradient(160deg,#f2fbfc,#e3f5f7)]",
              "border border-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,.9)]",
              rightOnMobile ? "flex max-lg:min-h-0 max-lg:p-5" : "hidden"
            )}
          >
            {right}
          </aside>
        </main>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------

function Actions({
  cta,
  next,
  secondary,
  center,
}: {
  cta: { label: string; disabled?: boolean; onClick?: () => void };
  next: () => void;
  secondary?: ReactNode;
  center?: boolean;
}) {
  return (
    <div
      className={cx(
        "flex flex-wrap items-center gap-3 pt-2",
        center && "justify-center",
        // En celular el botón queda abajo, siempre a mano.
        "max-lg:sticky max-lg:bottom-0 max-lg:z-10 max-lg:-mx-6 max-lg:bg-gradient-to-t max-lg:from-white max-lg:from-60% max-lg:to-transparent max-lg:px-6 max-lg:pb-5 max-lg:pt-6"
      )}
    >
      <button type="button" disabled={cta.disabled} onClick={cta.onClick ?? next} className={btnClass("primary", "md", "min-w-[220px] max-lg:w-full")}>
        {cta.label}
      </button>
      {secondary}
      {!cta.disabled && !center ? <span className="text-[12.5px] text-slate-400 max-lg:hidden">o presiona Enter ↵</span> : null}
    </div>
  );
}

function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-gradient-to-r from-[#50c9d5]/30 to-[#50c9d5]/[0.08] px-3.5 py-1.5 font-display text-sm text-[#17656c]">
      {children}
    </span>
  );
}

function Heading({ title, accent, lead, size = "lg" }: { title: string; accent?: string; lead?: string; size?: "lg" | "xl" }) {
  return (
    <div className="flex flex-col gap-3">
      <h1
        className={cx(
          "font-display font-bold text-slate-900",
          size === "xl"
            ? "text-[48px] leading-[1.06] tracking-[-1.8px] max-lg:text-[34px] max-lg:tracking-[-1px]"
            : "text-[36px] leading-[1.1] tracking-[-1.2px] max-lg:text-[26px] max-lg:tracking-[-0.7px]"
        )}
      >
        {title}
        {accent ? <> <span className="text-[#1e737b]">{accent}</span></> : null}
      </h1>
      {lead ? <p className="max-w-[500px] text-[16px] leading-relaxed text-slate-500 max-lg:text-[14.5px]">{lead}</p> : null}
    </div>
  );
}

function Tick({ multi, on }: { multi?: boolean; on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "grid h-[22px] w-[22px] shrink-0 place-items-center border-2 transition-colors duration-200",
        multi ? "rounded-[6px]" : "rounded-full",
        on ? "border-[#50c9d5] bg-[#50c9d5] text-[#080b04]" : "border-slate-300 bg-white/60"
      )}
    >
      {on ? <CheckIcon className="h-3 w-3" strokeWidth={3.2} /> : null}
    </span>
  );
}

const optionBase =
  "zs-glass flex w-full items-center gap-3 rounded-2xl border text-left outline-none transition-[transform,box-shadow,border-color,background-color] duration-200 [transition-timing-function:var(--zs-ease)] focus-visible:ring-[3px] focus-visible:ring-[#50c9d5]/40 active:scale-[0.99]";
const optionOn = "!border-[#50c9d5] !bg-[#50c9d5]/[0.12] shadow-[0_0_0_4px_rgba(80,201,213,0.14)]";
const optionOff = "hover:-translate-y-px hover:!border-[#50c9d5]/60";

function OptionList<K extends string>({
  options,
  selected,
  onToggle,
  multi,
  compact,
  cols = 1,
}: {
  options: Option<K>[];
  selected: K[];
  onToggle: (key: K) => void;
  multi?: boolean;
  compact?: boolean;
  cols?: 1 | 2;
}) {
  return (
    <div
      role={multi ? "group" : "radiogroup"}
      className={cx("grid grid-cols-1", cols === 2 && "sm:grid-cols-2", compact ? "gap-2" : "gap-2.5")}
    >
      {options.map(({ key, label, description, Icon }) => {
        const on = selected.includes(key);
        return (
          <button
            key={key}
            type="button"
            role={multi ? "checkbox" : "radio"}
            aria-checked={on}
            onClick={() => onToggle(key)}
            className={cx(optionBase, compact ? "px-4 py-3" : "px-4 py-3.5", on ? optionOn : optionOff)}
          >
            <span
              className={cx(
                "grid h-9 w-9 shrink-0 place-items-center rounded-xl border transition-colors",
                on ? "border-white/80 bg-[#50c9d5]/25 text-[#17656c]" : "border-white/80 bg-slate-100 text-slate-500"
              )}
            >
              <Icon className="h-[17px] w-[17px]" strokeWidth={1.8} />
            </span>
            <span className="min-w-0 flex-1">
              <span className={cx("block text-[14.5px] font-medium leading-snug", on ? "text-[#17656c]" : "text-slate-900")}>{label}</span>
              {description ? <span className="mt-0.5 block text-[12.5px] leading-snug text-slate-500">{description}</span> : null}
            </span>
            <Tick multi={multi} on={on} />
          </button>
        );
      })}
    </div>
  );
}

/** Especialidad: tarjeta con casilla (se pueden marcar varias). */
function Tile<K extends string>({ option, selected, onClick }: { option: Option<K>; selected: boolean; onClick: () => void }) {
  const { label, description, Icon } = option;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={selected}
      onClick={onClick}
      className={cx(optionBase, "relative flex-col !items-start gap-2.5 p-4", selected ? optionOn : optionOff)}
    >
      <span className="absolute right-3.5 top-3.5">
        <Tick multi on={selected} />
      </span>
      <span
        className={cx(
          "grid h-9 w-9 place-items-center rounded-xl border border-white/80 transition-colors",
          selected ? "bg-[#50c9d5]/25 text-[#17656c]" : "bg-slate-100 text-slate-500"
        )}
      >
        <Icon className="h-[17px] w-[17px]" strokeWidth={1.8} />
      </span>
      <span className="pr-6">
        <span className={cx("block text-[14px] font-semibold leading-snug", selected ? "text-[#17656c]" : "text-slate-900")}>{label}</span>
        {description ? <span className="mt-0.5 block text-[11.5px] leading-snug text-slate-500">{description}</span> : null}
      </span>
    </button>
  );
}

function PatientsStepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const clamp = (v: number) => Math.min(PATIENTS_MAX, Math.max(PATIENTS_MIN, Math.round(v)));
  const step = value < 20 ? 1 : 5;
  const stepBtn =
    "grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-white/80 bg-white/70 text-slate-700 shadow-[0_2px_8px_-4px_rgba(13,27,42,.18)] transition hover:border-[#50c9d5] hover:text-[#17656c] active:scale-95 disabled:opacity-40";
  return (
    <div className={cx(zs.card, "flex flex-col items-center gap-5")}>
      <div className="flex w-full items-center gap-3">
        <button type="button" aria-label="Menos" className={stepBtn} disabled={value <= PATIENTS_MIN} onClick={() => onChange(clamp(value - step))}>
          <Minus className="h-5 w-5" strokeWidth={2} />
        </button>
        <label className={cx(zs.inner, "flex h-14 flex-1 items-center justify-center gap-1.5 px-3")}>
          <span className="sr-only">Pacientes por semana</span>
          <input
            type="number"
            inputMode="numeric"
            min={PATIENTS_MIN}
            max={PATIENTS_MAX}
            value={value}
            onChange={(e) => onChange(clamp(Number(e.target.value) || PATIENTS_MIN))}
            className="w-20 !bg-transparent text-center font-display text-[32px] font-bold tabular-nums tracking-[-1px] text-slate-900 outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          />
          <span className="text-[13px] text-slate-500">/ semana</span>
        </label>
        <button type="button" aria-label="Más" className={stepBtn} disabled={value >= PATIENTS_MAX} onClick={() => onChange(clamp(value + step))}>
          <Plus className="h-5 w-5" strokeWidth={2} />
        </button>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {PATIENT_PRESETS.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onChange(p)}
            className={cx(
              "h-[34px] rounded-full border px-4 text-[13px] font-medium transition",
              value === p ? "border-[#50c9d5] bg-[#50c9d5] text-[#080b04]" : "border-white/80 bg-white/70 text-slate-600 hover:border-[#50c9d5]"
            )}
          >
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Bienvenida: carrusel que avanza solo, con segmentos de avance
// ---------------------------------------------------------------------------

const SLIDES = [
  { title: "Tus pacientes confirman", accent: "solos", lead: "Recordatorios automáticos y menos horas perdidas.", Art: ReminderMock },
  { title: "Fichas clínicas", accent: "en segundos", lead: "Con la estructura de cada especialidad, listas para la próxima sesión.", Art: () => <FichaMock /> },
  { title: "Toda tu clínica", accent: "en un lugar", lead: "Agenda, equipo, cobros y seguimiento, sin planillas.", Art: AgendaMock },
];
const SLIDE_MS = 4500;

function useCarousel(count: number, active: boolean) {
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => setIndex((s) => (s + 1) % count), SLIDE_MS);
    return () => clearTimeout(t);
  }, [index, count, active]);
  return { index, set: setIndex };
}

function Segments({
  count,
  index,
  onPick,
  duration,
  labels,
}: {
  count: number;
  index: number;
  onPick: (i: number) => void;
  duration: number;
  labels: string[];
}) {
  return (
    <div className="flex gap-1.5" role="tablist" aria-label="Diapositivas">
      {Array.from({ length: count }, (_, i) => (
        <button
          key={i}
          type="button"
          role="tab"
          aria-selected={i === index}
          aria-label={labels[i]}
          onClick={() => onPick(i)}
          className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-200"
        >
          {i < index ? <span className="block h-full w-full bg-[#50c9d5]" /> : null}
          {i === index ? (
            <span
              key={index}
              className="block h-full w-full origin-left bg-[#50c9d5]"
              style={{ animation: `zs-grow-x ${duration}ms linear both` } as CSSProperties}
            />
          ) : null}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Preparando tu clínica
// ---------------------------------------------------------------------------

const BUILD_STEPS = ["Analizando tus respuestas", "Armando tus fichas clínicas", "Activando tus módulos"];
const BUILD_STEP_MS = 900;

function Building({ label, error }: { label?: string; error: string | null }) {
  const [done, setDone] = useState(0);
  // Al reintentar, la lista vuelve a empezar.
  useEffect(() => {
    if (!error) setDone(0);
  }, [error]);
  useEffect(() => {
    if (done >= BUILD_STEPS.length) return;
    const t = setTimeout(() => setDone((d) => d + 1), BUILD_STEP_MS);
    return () => clearTimeout(t);
  }, [done]);

  return (
    <div className="flex flex-col items-center gap-7 text-center">
      <div className="relative grid h-32 w-32 place-items-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-[#50c9d5]/20 motion-reduce:animate-none" />
        <span className="absolute inset-3 rounded-full bg-[#50c9d5]/25" />
        <span className="relative grid h-20 w-20 place-items-center rounded-full bg-white shadow-md">
          <ZensyaLogo size={40} className="h-auto" />
        </span>
      </div>
      <h1 className="font-display text-[34px] font-bold leading-tight tracking-[-1px] text-slate-900 max-lg:text-[26px]">
        Preparando tu clínica{label ? <> <span className="text-[#1e737b]">{label === "multiespecialidad" ? label : `de ${label}`}</span></> : null}…
      </h1>
      <ul className="flex flex-col gap-3 text-left">
        {BUILD_STEPS.map((step, i) => {
          const on = i < done;
          const active = i === done && !error;
          return (
            <li key={step} className={cx("flex items-center gap-3 text-[15px] transition-colors duration-300", on || active ? "text-slate-900" : "text-slate-400")}>
              <span
                className={cx(
                  "grid h-6 w-6 place-items-center rounded-full border-2 transition-colors duration-300",
                  on ? "border-[#50c9d5] bg-[#50c9d5] text-[#080b04]" : active ? "animate-spin border-[#50c9d5] border-t-transparent motion-reduce:animate-none" : "border-slate-300"
                )}
              >
                {on ? <CheckIcon className="h-3.5 w-3.5" strokeWidth={3} /> : null}
              </span>
              {step}
            </li>
          );
        })}
      </ul>
      {error ? (
        <div className="w-full text-left">
          <Notice tone="err" icon={RefreshCw}>
            {error}
          </Notice>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Resumen (a la derecha queda la vista previa terminada)
// ---------------------------------------------------------------------------

function Done({
  specialties,
  teamSize,
  modules,
  hours,
  preview,
}: {
  specialties: string;
  teamSize?: string;
  modules: Option<ModuleKey>[];
  hours: string | null;
  preview: boolean;
}) {
  return (
    <>
      <span className="zs-pop grid h-14 w-14 place-items-center rounded-full bg-[#50c9d5] text-[#080b04] shadow-[0_14px_32px_rgba(80,201,213,.32)] [--d:0ms]">
        <CheckIcon className="h-7 w-7" strokeWidth={2.6} />
      </span>
      <Heading
        title="¡Listo! Tu clínica"
        accent="está configurada"
        lead={preview ? "En producción quedaría guardado y entrarías a tu panel." : "Puedes ajustar todo esto cuando quieras en Mi clínica."}
      />
      <div className={cx(zs.card, "flex flex-col gap-4")}>
        <dl className="grid grid-cols-2 gap-3">
          <div className={cx(zs.inner, "p-3.5")}>
            <dt className={zs.label}>Especialidades</dt>
            <dd className="mt-1 text-[14.5px] font-semibold leading-snug text-slate-900">{specialties || "—"}</dd>
          </div>
          <div className={cx(zs.inner, "p-3.5")}>
            <dt className={zs.label}>Equipo</dt>
            <dd className="mt-1 text-[14.5px] font-semibold text-slate-900">{teamSize ?? "—"}</dd>
          </div>
        </dl>
        {hours ? (
          <div className="flex items-center justify-between gap-3 rounded-[var(--radius-inner)] bg-gradient-to-br from-[#50c9d5] to-[#84d9e1] px-4 py-3.5 text-[#080b04]">
            <span className="text-[13.5px] font-medium">Tiempo que puedes recuperar</span>
            <b className="font-display text-[22px] font-bold tabular-nums">{hours}/sem</b>
          </div>
        ) : null}
        <div>
          <p className={cx(zs.label, "mb-2.5")}>Módulos activos</p>
          <div className="flex flex-wrap gap-2">
            {modules.map((m) => (
              <StatusPill key={m.key} tone="ok">
                {m.label}
              </StatusPill>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
