"use client";

/**
 * Piezas de todas las páginas de Configuración, para que cada una se lea y se guarde igual:
 * - `SettingPage`: volver (`back={null}` si la página está en el menú), el mismo nombre que en la lista y una frase.
 * - `SettingCard`: un tema por tarjeta, con título en forma de pregunta o de acción.
 * - `ToggleCard` / `ToggleRow`: encender o apagar; lo que depende de eso aparece solo si está encendido.
 * - `Choice` / `Multi`: elegir una o varias tocando, en vez de escribir números.
 * - `Banner`: un aviso arriba de la página.
 * - `PickMany`: elegir varias de una lista larga, buscando.
 * - `AutoInput`: un campo corto (nombre, precio) que se guarda solo al salir.
 * - `useSetting`: lo que se toca se guarda solo y avisa; si falla, vuelve atrás.
 * - `SaveBar`: para textos largos, aparece solo cuando hay cambios.
 */
import Link from "next/link";
import { Children, useCallback, useEffect, useId, useRef, useState, type HTMLAttributes, type InputHTMLAttributes, type ReactNode } from "react";
import { AlertTriangle, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Copy, ExternalLink, Loader2, MessageCircle, X, type LucideIcon } from "lucide-react";
import { SETTINGS } from "@/lib/settings/catalog";
import { useToast } from "@/presentation/common/dialogs";
import { useUnsavedChanges } from "@/presentation/common/useUnsavedChanges";
import { Button, ErrorState, Input, Select, cn } from "@/presentation/ui";
import { Switch } from "@/presentation/ui/Switch";
import { Loading, type LoadingShape } from "@/presentation/ui/zs";

export type SaveState = "idle" | "saving" | "saved" | "error";

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

/** Toda página de Configuración se llama igual que en la lista: el nombre y la frase salen del catálogo. */
export function SettingPage({ id, title, lead, state, actions, wide, back, children }: { id?: string; title?: string; lead?: ReactNode; state?: SaveState; actions?: ReactNode; wide?: boolean; back?: { label: string; onClick: () => void } | null; children: ReactNode }) {
  const def = SETTINGS.find((s) => s.id === id);
  const name = title ?? def?.title ?? "Configuración";
  const backCls = "-ml-2 inline-flex h-9 items-center gap-1 rounded-full pl-1 pr-3 text-[14px] font-medium text-ink-2 transition hover:bg-white/70 hover:text-ink";
  return (
    <section aria-label={name} className="zs-settings zs-stagger mx-auto flex w-full max-w-[1400px] flex-col gap-6 max-sm:gap-[18px]">
      <header className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-3", !wide && "max-w-[860px]")}>
        <div className="min-w-0">
          {back ? (
            <button type="button" onClick={back.onClick} className={backCls}>
              <ChevronLeft className="h-[18px] w-[18px]" aria-hidden /> {back.label}
            </button>
          ) : back === null ? null : (
            <Link href="/configuracion" className={backCls}>
              <ChevronLeft className="h-[18px] w-[18px]" aria-hidden /> Configuración
            </Link>
          )}
          <h1 className="mt-1 font-display text-[32px] font-bold leading-[1.15] tracking-[-1px] text-ink max-sm:text-[26px]">{name}</h1>
          <p className="mt-1.5 max-w-[640px] text-[15.5px] leading-relaxed text-ink-2">{lead ?? def?.description}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <SaveMark state={state} />
          {actions}
        </div>
      </header>
      <div className={cn("flex w-full flex-col gap-5", !wide && "max-w-[860px]")}>{children}</div>
    </section>
  );
}

/** «Guardando…» y «Guardado», en el mismo lugar en todas las páginas. */
export function SaveMark({ state }: { state?: SaveState }) {
  if (!state || state === "idle" || state === "error") return null;
  return (
    <span role="status" className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/70 px-3 text-[13px] font-medium text-ink-2">
      {state === "saving" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4 text-success" aria-hidden />}
      {state === "saving" ? "Guardando…" : "Guardado"}
    </span>
  );
}

/** Mientras carga o si falló: siempre se ve igual. Con datos, no dibuja nada. */
export function SettingWait({ error, onRetry, shape = "form" }: { error?: string | null; onRetry: () => void; shape?: LoadingShape }) {
  return error ? <ErrorState description={error} onRetry={onRetry} /> : <Loading shape={shape} />;
}

/** Un aviso arriba de la página: algo salió bien, falta algo o hay un problema. */
export function Banner({ tone, children, action }: { tone: "success" | "warning" | "danger"; children: ReactNode; action?: ReactNode }) {
  const Icon = tone === "success" ? CheckCircle2 : AlertTriangle;
  return (
    <div role={tone === "success" ? "status" : "alert"} className={cn("flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[20px] border px-5 py-4 text-[15px] leading-relaxed", tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : tone === "warning" ? "border-amber-300 bg-amber-50 text-amber-950" : "border-rose-200 bg-rose-50 text-rose-900")}>
      <Icon className="h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 basis-[240px]">{children}</div>
      {action}
    </div>
  );
}

/** Un enlace con forma de botón. */
export const linkButton = (primary = false) => cn("inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[14.5px] font-semibold transition", primary ? "bg-accent text-on-accent hover:brightness-105" : "border border-slate-200 bg-white text-ink hover:border-accent");

// ---------------------------------------------------------------------------
// Tarjetas
// ---------------------------------------------------------------------------

export function SettingCard({ title, hint, icon: Icon, action, tone, children, className, id }: { title?: ReactNode; hint?: ReactNode; icon?: LucideIcon; action?: ReactNode; tone?: "warning"; children?: ReactNode; className?: string; id?: string }) {
  const filled = Children.toArray(children).length > 0;
  return (
    <section id={id} className={cn("zs-glass relative min-w-0 scroll-mt-24 rounded-[var(--radius-card)] p-6 max-sm:rounded-[20px] max-sm:p-[18px]", tone === "warning" && "!border-amber-300 !bg-amber-50", className)}>
      {title || action ? (
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3.5">
          <div className={cn("grid min-w-0 flex-1 basis-[240px] items-start gap-x-3", Icon && "grid-cols-[auto_minmax(0,1fr)]")}>
            {Icon ? <CardIcon icon={Icon} /> : null}
            {title ? <h2 className={cn(HEADING, Icon && "max-sm:self-center")}>{title}</h2> : null}
            {hint ? <p className={cn(HINT, Icon && "max-sm:col-span-2 max-sm:mt-2.5 sm:col-start-2")}>{hint}</p> : null}
          </div>
          {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
        </div>
      ) : null}
      {filled ? <div className={cn(title || action ? "mt-5" : "", "flex flex-col gap-5")}>{children}</div> : null}
    </section>
  );
}

// En celular, la explicación ocupa todo el ancho debajo del título; el ícono y el interruptor quedan arriba.
const HEADING = "min-w-0 font-display text-[18px] font-bold leading-snug tracking-[-0.3px] text-ink";
const HINT = "mt-1 max-w-[60ch] text-[14.5px] leading-relaxed text-ink-2";

function CardIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="grid h-10 w-10 shrink-0 place-items-center sm:row-span-2 rounded-xl bg-accent-soft text-accent-strong">
      <Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden />
    </span>
  );
}

type ToggleProps = { title: ReactNode; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; busy?: boolean; label?: string };

/** Un ajuste de sí o no. Lo que depende de él (`children`) se ve solo cuando está encendido. */
export function ToggleCard({ icon: Icon, title, hint, checked, onChange, disabled, busy, label, children, off }: ToggleProps & { icon?: LucideIcon; children?: ReactNode; off?: ReactNode }) {
  return (
    <SettingCard>
      <ToggleRow icon={Icon} title={title} hint={hint} checked={checked} onChange={onChange} disabled={disabled} busy={busy} label={label} heading />
      {checked ? children : off}
    </SettingCard>
  );
}

export function ToggleRow({ icon: Icon, title, hint, checked, onChange, disabled, busy, label, heading }: ToggleProps & { icon?: LucideIcon; heading?: boolean }) {
  const name = label ?? (typeof title === "string" ? title : "Encender o apagar");
  return (
    <div className={cn("grid min-w-0 items-start gap-x-3", Icon ? "grid-cols-[auto_minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_auto]", !disabled && "cursor-pointer")} onClick={() => !disabled && onChange(!checked)}>
      {Icon ? <CardIcon icon={Icon} /> : null}
      {heading ? <h2 className={cn(HEADING, Icon && "max-sm:self-center")}>{title}</h2> : <p className="min-w-0 text-[15.5px] font-semibold text-ink">{title}</p>}
      <span className={cn("flex shrink-0 items-center gap-2.5 pl-1 pt-0.5 sm:row-span-2", Icon && "max-sm:self-center")}>
        <span className={cn("text-[13px] font-semibold max-sm:sr-only", checked ? "text-accent-strong" : "text-ink-3")} aria-hidden>
          {checked ? "Encendido" : "Apagado"}
        </span>
        <Switch checked={checked} onChange={onChange} disabled={disabled} busy={busy} label={name} />
      </span>
      {hint ? <p className={cn(HINT, "max-sm:col-span-full", Icon && "max-sm:mt-2.5 sm:col-start-2")}>{hint}</p> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Elegir sin escribir
// ---------------------------------------------------------------------------

export type ChoiceOption<T extends string | number> = { value: T; label: ReactNode; hint?: ReactNode };

function OptionButton({ role, on, label, hint, cards, disabled, onClick }: { role: "radio" | "checkbox"; on: boolean; label: ReactNode; hint?: ReactNode; cards?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={on}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "border outline-none transition duration-200 focus-visible:ring-[3px] focus-visible:ring-accent/40 disabled:opacity-60",
        cards ? "flex flex-col items-stretch justify-start rounded-2xl px-4 py-3 text-left" : "inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-[14.5px] font-medium",
        on ? "border-accent bg-accent-soft text-accent-strong shadow-[inset_0_0_0_1px_rgb(var(--rd-accent))]" : "border-slate-200 bg-white text-ink hover:border-accent",
      )}
    >
      {cards ? (
        <>
          <span className="flex items-center gap-2 text-[15px] font-semibold">
            {label}
            {on ? <Check className="ml-auto h-4 w-4 shrink-0" aria-hidden /> : null}
          </span>
          {hint ? <span className={cn("mt-0.5 block text-[13.5px] leading-relaxed", on ? "text-accent-strong/85" : "text-ink-2")}>{hint}</span> : null}
        </>
      ) : (
        <>
          {role === "checkbox" && on ? <Check className="h-4 w-4 shrink-0" aria-hidden /> : null}
          {label}
        </>
      )}
    </button>
  );
}

type OptionsProps<T extends string | number> = { label: ReactNode; hint?: ReactNode; options: ChoiceOption<T>[]; disabled?: boolean; cards?: boolean };

function OptionGroup({ role, label, hint, cards, children }: { role: "radiogroup" | "group"; label: ReactNode; hint?: ReactNode; cards?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <div>
      <p id={id} className="text-[15.5px] font-semibold text-ink">{label}</p>
      {hint ? <p className="mt-0.5 max-w-[60ch] text-[14px] leading-relaxed text-ink-2">{hint}</p> : null}
      <div role={role} aria-labelledby={id} className={cn("mt-2.5", cards ? "grid gap-2.5 sm:grid-cols-2" : "flex flex-wrap gap-2")}>{children}</div>
    </div>
  );
}

/** Opciones a la vista: se elige una tocando. `cards` agrega una explicación a cada opción. */
export function Choice<T extends string | number>({ value, options, onChange, disabled, cards, ...head }: OptionsProps<T> & { value: T | null; onChange: (v: T) => void }) {
  return (
    <OptionGroup role="radiogroup" cards={cards} {...head}>
      {options.map((o) => (
        <OptionButton key={String(o.value)} role="radio" on={o.value === value} label={o.label} hint={o.hint} cards={cards} disabled={disabled} onClick={() => (o.value === value ? undefined : onChange(o.value))} />
      ))}
    </OptionGroup>
  );
}

/** Lo mismo, pero se pueden marcar varias. */
export function Multi<T extends string | number>({ values, options, onChange, disabled, cards, ...head }: OptionsProps<T> & { values: T[]; onChange: (v: T[]) => void }) {
  return (
    <OptionGroup role="group" cards={cards} {...head}>
      {options.map((o) => {
        const on = values.includes(o.value);
        return <OptionButton key={String(o.value)} role="checkbox" on={on} label={o.label} hint={o.hint} cards={cards} disabled={disabled} onClick={() => onChange(on ? values.filter((v) => v !== o.value) : [...values, o.value])} />;
      })}
    </OptionGroup>
  );
}

/** Agrega a las opciones el valor guardado si no es uno de los sugeridos (por ejemplo, 7 minutos). */
export function withCurrent<T extends number>(options: ChoiceOption<T>[], value: T, label: (v: T) => ReactNode): ChoiceOption<T>[] {
  return options.some((o) => o.value === value) ? options : [...options, { value, label: label(value) }].sort((a, b) => a.value - b.value);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Hora de la lista, cada media hora. Si la guardada es otra (08:15), también aparece. */
export function TimeSelect({ value, onChange, label, from = "05:00", to = "23:30", disabled }: { value: string; onChange: (v: string) => void; label: string; from?: string; to?: string; disabled?: boolean }) {
  const min = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
  const times: string[] = [];
  for (let m = min(from); m <= min(to); m += 30) times.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
  if (value && !times.includes(value)) times.push(value);
  return <Select value={value} onChange={onChange} options={times.sort().map((t) => ({ value: t, label: t }))} searchable={false} ariaLabel={label} disabled={disabled} wrapperClassName="w-[112px] max-sm:w-[104px]" />;
}

const dots = (v: string) => v.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Un campo corto que se guarda solo al salir o con Enter. `onSave` devuelve false si no se guardó: vuelve lo de antes. */
export function AutoInput({ value, onSave, money, emptyOk, className, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur"> & { value: string; onSave: (v: string) => Promise<boolean>; /** Pesos: se ve con puntos y solo acepta números. */ money?: boolean; emptyOk?: boolean }) {
  const [text, setText] = useState(value);
  const [state, setState] = useState<SaveState>("idle");
  useEffect(() => setText(value), [value]);
  async function done() {
    const next = text.trim();
    if (next === value || (!next && !emptyOk)) return setText(value);
    setState("saving");
    const ok = await onSave(next);
    if (!ok) setText(value);
    setState(ok ? "saved" : "idle");
    if (ok) window.setTimeout(() => setState("idle"), 1800);
  }
  return (
    <span className={cn("relative block", className)}>
      {money ? <span className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-[15px] text-ink-2">$</span> : null}
      <Input
        {...rest}
        inputMode={money ? "numeric" : rest.inputMode}
        value={money ? dots(text) : text}
        onChange={(e) => setText(money ? e.target.value.replace(/\D/g, "").slice(0, 9) : e.target.value)}
        onBlur={() => void done()}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
        className={cn("w-full pr-9", money && "pl-7 tabular-nums")}
      />
      <span role="status" className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2">
        {state === "saving" ? <Loader2 className="h-4 w-4 animate-spin text-ink-3" aria-label="Guardando" /> : state === "saved" ? <Check className="h-4 w-4 text-success" aria-label="Guardado" /> : null}
      </span>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Listas
// ---------------------------------------------------------------------------

/**
 * Una cosa de una lista (un texto, un box, un formulario): se lee en una línea y se abre ahí mismo para cambiarla.
 * `lead` va antes del nombre (una foto) y `trailing` antes de la flecha (un interruptor, un precio).
 */
export function ItemRow({ lead, title, detail, open, onToggle, badge, trailing, children, muted, row }: { lead?: ReactNode; title: ReactNode; detail?: ReactNode; open: boolean; onToggle: () => void; /** Una etiqueta. En celular va debajo del texto, para no cortar el nombre. */ badge?: ReactNode; trailing?: ReactNode; children?: ReactNode; muted?: boolean; /** Para arrastrarla. */ row?: HTMLAttributes<HTMLLIElement> }) {
  return (
    <li {...row} className={cn("rounded-2xl border transition-colors", row?.className, open ? "border-accent/50 bg-white" : "border-slate-200 bg-white/70 hover:border-accent/60")}>
      <div className="flex min-h-[60px] items-center gap-3 pr-3">
        <button type="button" aria-expanded={open} onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-2.5 pl-4 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-accent/40">
          {lead}
          <span className={cn("min-w-0 flex-1", muted && "opacity-55")}>
            <span className="block truncate text-[15.5px] font-semibold text-ink max-sm:line-clamp-3 max-sm:whitespace-normal max-sm:break-words max-sm:hyphens-auto">{title}</span>
            {detail ? <span className="block truncate text-[14px] text-ink-2 max-sm:line-clamp-2 max-sm:whitespace-normal">{detail}</span> : null}
            {badge ? <span className="mt-1.5 block sm:hidden">{badge}</span> : null}
          </span>
        </button>
        {badge ? <span className="shrink-0 max-sm:hidden">{badge}</span> : null}
        {trailing}
        <button type="button" tabIndex={-1} aria-hidden onClick={onToggle} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink-3 hover:bg-slate-100 hover:text-ink">
          <ChevronDown className={cn("h-[18px] w-[18px] transition-transform", open && "rotate-180")} />
        </button>
      </div>
      {open ? <div className="flex flex-col gap-4 border-t border-slate-200/80 px-4 py-4">{children}</div> : null}
    </li>
  );
}

/** Una fila que lleva a otra parte, para lo que es largo de editar y no cabe ahí mismo. */
export function OpenRow({ lead, title, detail, badge, onClick }: { lead?: ReactNode; title: ReactNode; detail?: ReactNode; badge?: ReactNode; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="group flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white/70 py-2.5 pl-4 pr-3 text-left outline-none transition-colors hover:border-accent/60 focus-visible:ring-[3px] focus-visible:ring-accent/40">
        {lead}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15.5px] font-semibold text-ink max-sm:line-clamp-3 max-sm:whitespace-normal max-sm:break-words max-sm:hyphens-auto">{title}</span>
          {detail ? <span className="block truncate text-[14px] text-ink-2 max-sm:line-clamp-2 max-sm:whitespace-normal">{detail}</span> : null}
          {badge ? <span className="mt-1.5 block sm:hidden">{badge}</span> : null}
        </span>
        {badge ? <span className="shrink-0 max-sm:hidden">{badge}</span> : null}
        <ChevronRight className="h-[18px] w-[18px] shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" aria-hidden />
      </button>
    </li>
  );
}

/** Elegir varias cosas de una lista larga: lo elegido queda a la vista y el resto se busca. */
export function PickMany({ label, hint, placeholder, options, values, onChange, disabled }: { label: string; hint?: ReactNode; placeholder: string; options: Array<{ value: string; label: string; hint?: string }>; values: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const chosen = values.map((v) => options.find((o) => o.value === v)).filter((o): o is (typeof options)[number] => Boolean(o));
  const rest = options.filter((o) => !values.includes(o.value));
  return (
    <div>
      <p className="text-[15.5px] font-semibold text-ink">{label}</p>
      {hint ? <p className="mt-0.5 max-w-[60ch] text-[14px] leading-relaxed text-ink-2">{hint}</p> : null}
      {chosen.length ? (
        <ul className="mt-2.5 flex flex-wrap gap-2">
          {chosen.map((o) => (
            <li key={o.value} className="inline-flex min-h-10 items-center gap-1 rounded-full border border-accent/50 bg-accent-soft pl-4 pr-1.5 text-[14.5px] font-medium text-accent-strong">
              {o.label}
              {disabled ? <span className="w-2" /> : (
                <button type="button" aria-label={`Quitar ${o.label}`} onClick={() => onChange(values.filter((v) => v !== o.value))} className="grid h-8 w-8 place-items-center rounded-full outline-none hover:bg-white/70 focus-visible:ring-[3px] focus-visible:ring-accent/40">
                  <X className="h-4 w-4" aria-hidden />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {!disabled && rest.length ? <Select wrapperClassName="mt-2.5 max-w-[380px]" value="" searchable ariaLabel={placeholder} placeholder={placeholder} options={rest} onChange={(v) => v && onChange([...values, v])} /> : null}
    </div>
  );
}

/** Lo que casi nadie necesita: queda plegado, con un nombre que dice qué hay adentro. */
export function Fold({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className="zs-glass rounded-[var(--radius-card)] px-6 py-4 max-sm:rounded-[20px] max-sm:px-[18px]">
      <summary className="cursor-pointer text-[15px] font-semibold text-accent-strong">{title}</summary>
      <div className="mt-5 flex flex-col gap-6 pb-2">{children}</div>
    </details>
  );
}

export const ItemList = ({ children, label }: { children: ReactNode; label?: string }) => <ul aria-label={label} className="flex flex-col gap-2">{children}</ul>;

/** Un enlace para compartir: copiarlo, mandarlo por WhatsApp o abrirlo. */
export function CopyLink({ url, message }: { url: string; message?: string }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast({ message: "No se pudo copiar. Selecciona el enlace y cópialo a mano.", tone: "error" });
    }
  }
  const link = "inline-flex h-11 items-center gap-2 rounded-full border border-slate-200 bg-white px-4 text-[14.5px] font-semibold text-ink transition hover:border-accent";
  return (
    <div className="zs-inset flex flex-col gap-3 rounded-2xl p-4">
      <p className="select-all break-all text-[15px] font-medium text-ink">{url.replace(/^https?:\/\//, "")}</p>
      <div className="flex flex-wrap gap-2">
        <Button icon={copied ? Check : Copy} onClick={() => void copy()}>{copied ? "Copiado" : "Copiar enlace"}</Button>
        <a href={`https://wa.me/?text=${encodeURIComponent(message ? `${message} ${url}` : url)}`} target="_blank" rel="noreferrer" className={link}>
          <MessageCircle className="h-[18px] w-[18px]" aria-hidden /> Enviar por WhatsApp
        </a>
        <a href={url} target="_blank" rel="noreferrer" className={link}>
          <ExternalLink className="h-[18px] w-[18px]" aria-hidden /> Ver cómo se ve
        </a>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Guardar
// ---------------------------------------------------------------------------

type Json = Record<string, unknown> & { ok?: boolean; error?: string };

/** Una llamada al servidor, con su error en palabras simples. */
export async function request<T = Json>(url: string, method = "GET", body?: unknown): Promise<{ ok: true; data: T } | { ok: false; error: string; code?: string }> {
  const res = await fetch(url, { method, cache: "no-store", headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as Json | null;
  if (!res) return { ok: false, error: "Sin conexión. Revisa tu internet e intenta otra vez." };
  if (!res.ok || !json || json.ok === false) return { ok: false, error: json?.error ?? "No se pudo completar. Intenta otra vez.", code: typeof json?.code === "string" ? json.code : undefined };
  return { ok: true, data: json as T };
}

/** Lee y guarda un ajuste. `save` aplica el cambio al tiro y lo deshace si el servidor dice que no. */
export function useSetting<T extends object>(url: string | null, pick: (json: Json) => T, opts: { method?: "PATCH" | "PUT" | "POST"; /** El servidor devuelve el estado completo: manda ese. */ reply?: boolean } = {}) {
  const toast = useToast();
  const [value, setValue] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<SaveState>("idle");
  const pickRef = useRef(pick);
  pickRef.current = pick;
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const current = useRef<T | null>(null);
  current.current = value;

  const load = useCallback(async () => {
    if (!url) return;
    setError(null);
    const res = await fetch(url, { cache: "no-store" }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as Json | null;
    if (!res?.ok || !json || json.ok === false) return setError(json?.error ?? "No se pudo cargar. Revisa tu conexión e intenta otra vez.");
    setValue(pickRef.current(json));
  }, [url]);
  useEffect(() => void load(), [load]);

  const save = useCallback(
    async (patch: Partial<T>, body: unknown = patch): Promise<Json | null> => {
      if (!url) return null;
      const before = current.current;
      setValue((v) => (v ? { ...v, ...patch } : v));
      setState("saving");
      const res = await fetch(url, { method: opts.method ?? "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      const json = (await res?.json().catch(() => null)) as Json | null;
      if (!res?.ok || !json || json.ok === false) {
        setValue(before);
        setState("error");
        toastRef.current({ message: json?.error ?? "No se guardó. Revisa tu conexión e intenta otra vez.", tone: "error" });
        return null;
      }
      if (opts.reply) setValue(pickRef.current(json));
      setState("saved");
      return json;
    },
    [url, opts.method, opts.reply],
  );

  return { value, setValue, error, state, setState, load, save };
}

/** Barra que aparece abajo solo cuando hay textos sin guardar. `show`: también en algo nuevo que nadie ha cambiado. */
export function SaveBar({ dirty, show = dirty, note = "Tienes cambios sin guardar", saving, onSave, onDiscard, label = "Guardar", disabled }: { dirty: boolean; show?: boolean; note?: string; saving?: boolean; onSave: () => void; onDiscard: () => void; label?: string; disabled?: boolean }) {
  useUnsavedChanges(dirty && !saving);
  if (!show) return null;
  return (
    <div className="sticky bottom-4 z-30 flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-slate-200 bg-white px-5 py-3 shadow-[0_18px_40px_-18px_rgba(13,27,42,.45)] zs-in">
      <p className="text-[14.5px] font-medium text-ink">{note}</p>
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={onDiscard} disabled={saving}>Descartar</Button>
        <Button onClick={onSave} loading={saving} disabled={disabled}>{label}</Button>
      </div>
    </div>
  );
}
