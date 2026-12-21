"use client";

/**
 * Reputación del CRM con el diseño de Interesados: título con la meta del mes en una línea, una
 * tarjeta con el avance (barra que se llena al aparecer) y el historial de meses, y al lado el
 * enlace de reseñas de Google con la invitación lista para copiar o mandar por WhatsApp.
 * La invitación pasa por la puerta de reseñas (D-186): el paciente califica primero; de 4 a 5 va a Google y de 1 a 3 queda en privado.
 * Las acciones de servidor son las mismas de la página (saveReviewUrl, saveGoal, syncReviews).
 */
import { useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Link2, MessageCircle, RefreshCw, Star, Target } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import { Odometer } from "@/presentation/ui/Odometer";
import { btnClass } from "@/presentation/ui/zs";

type Entry = { goal: number; received: number };

const INPUT = "h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-800 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-60";
const LABEL = "text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500";
const CARD = "rounded-[18px] border border-slate-200/80 bg-white/80 p-5";

const monthName = (month: string, withYear = true) =>
  new Intl.DateTimeFormat("es-CL", { month: "long", ...(withYear ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${month}-01T12:00:00Z`));

export type PrivateFeedback = { id: string; score: number; comment: string; createdAt: string };

export default function Reputacion({ month, history, initialUrl, gateKey, feedback, canEdit, saveUrl, saveGoal, syncReviews, google }: {
  month: string;
  history: Record<string, Entry>;
  initialUrl: string | null;
  gateKey: string;
  feedback: PrivateFeedback[];
  canEdit: boolean;
  saveUrl: (value: string) => Promise<{ url?: string | null; error?: string }>;
  saveGoal: (month: string, goal: number, received: number) => Promise<void>;
  syncReviews?: (month: string) => Promise<number>;
  /** XC07 · Tarjeta de Google (nota, total y últimas reseñas). */
  google?: ReactNode;
}) {
  const current = history[month];
  const pct = current ? Math.min(100, Math.round((current.received / current.goal) * 100)) : 0;

  return (
    <div className="flex flex-col gap-4">
      <header className="zs-in flex flex-wrap items-end justify-between gap-x-8 gap-y-3 border-b border-slate-200/80 pb-3">
        <div className="min-w-0">
          <h1 className="font-display text-[24px] font-bold leading-tight tracking-[-0.5px] text-slate-900">Reputación</h1>
          <p className="mt-1 text-[13px] text-slate-500">
            {current ? (
              <>
                <b className="font-semibold text-slate-800">
                  <Odometer value={current.received} />
                </b>{" "}
                de <b className="font-semibold text-slate-800">{current.goal}</b> reseñas nuevas en {monthName(month, false)} · {pct}% de la meta
              </>
            ) : (
              <>Sin meta para {monthName(month, false)} · invita a tus pacientes a contar su experiencia en Google</>
            )}
          </p>
        </div>
      </header>

      {google}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <GoalCard month={month} history={history} canEdit={canEdit} saveGoal={saveGoal} syncReviews={syncReviews} />
        <InviteCard initialUrl={initialUrl} gateKey={gateKey} canEdit={canEdit} saveUrl={saveUrl} />
      </div>

      {canEdit ? <PrivateFeedbackCard items={feedback} /> : null}
    </div>
  );
}

function GoalCard({ month, history, canEdit, saveGoal, syncReviews }: {
  month: string;
  history: Record<string, Entry>;
  canEdit: boolean;
  saveGoal: (month: string, goal: number, received: number) => Promise<void>;
  syncReviews?: (month: string) => Promise<number>;
}) {
  const router = useRouter();
  const toast = useToast();
  const current = history[month];
  const [editing, setEditing] = useState(!current && canEdit);
  const [goal, setGoal] = useState(String(current?.goal ?? ""));
  const [received, setReceived] = useState(String(current?.received ?? 0));
  const [busy, setBusy] = useState<"save" | "sync" | null>(null);
  const pct = current ? Math.min(100, (current.received / current.goal) * 100) : 0;
  const past = Object.entries(history).filter(([key]) => key < month).sort(([a], [b]) => b.localeCompare(a)).slice(0, 6);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy("save");
    try {
      await saveGoal(month, Number(goal), Number(received));
      toast({ tone: "success", message: "Meta del mes guardada." });
      setEditing(false);
      router.refresh();
    } catch {
      toast({ tone: "error", message: "No se pudo guardar. Recarga la página e inténtalo de nuevo." });
    } finally {
      setBusy(null);
    }
  }

  async function sync() {
    if (!syncReviews) return;
    setBusy("sync");
    try {
      setReceived(String(await syncReviews(month)));
      setEditing(true);
      toast({ tone: "success", message: "Conteo leído de Google. Guarda para dejarlo en el historial." });
    } catch {
      toast({ tone: "error", message: "No pudimos consultar Google Business Profile." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={cn(CARD, "zs-row-in flex flex-col gap-5")} style={{ "--k": 0 } as CSSProperties}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className={LABEL}>Meta de {monthName(month)}</p>
          {current ? (
            <p className="mt-2 font-display text-[34px] font-bold leading-none tracking-[-1px] text-slate-900">
              <Odometer value={current.received} />
              <span className="ml-1.5 text-[16px] font-semibold tracking-normal text-slate-400">/ {current.goal}</span>
            </p>
          ) : (
            <p className="mt-2 text-[13.5px] text-slate-500">Define cuántas reseñas nuevas quieres este mes.</p>
          )}
        </div>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent-mist text-accent-strong">
          <Target className="h-5 w-5" strokeWidth={1.9} />
        </span>
      </div>

      {current ? (
        <div>
          <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
            <div className={cn("zs-bar-grow h-full rounded-full", pct >= 100 ? "bg-success" : "bg-accent")} style={{ width: `${Math.max(pct, 2)}%` }} />
          </div>
          <p className="mt-2 text-[12.5px] text-slate-500">
            {pct >= 100 ? "Meta cumplida este mes." : `Faltan ${current.goal - current.received} para cumplir la meta.`}
          </p>
        </div>
      ) : null}

      {canEdit ? (
        editing ? (
          <form onSubmit={submit} className="zs-in grid grid-cols-2 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>Meta</span>
              <input className={INPUT} type="number" min={1} max={10000} required value={goal} onChange={(e) => setGoal(e.target.value)} disabled={!!busy} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className={LABEL}>Reseñas nuevas</span>
              <input className={INPUT} type="number" min={0} max={10000} required value={received} onChange={(e) => setReceived(e.target.value)} disabled={!!busy} />
            </label>
            <div className="col-span-2 flex gap-1.5 sm:col-span-1">
              <button className={btnClass("primary", "sm", "!h-9")} disabled={!!busy}>
                <Check className="h-4 w-4" strokeWidth={2.2} /> {busy === "save" ? "Guardando…" : "Guardar"}
              </button>
              {current ? (
                <button type="button" className={btnClass("ghost", "sm", "!h-9")} onClick={() => setEditing(false)} disabled={!!busy}>
                  Cancelar
                </button>
              ) : null}
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={btnClass("quiet", "sm", "!h-9")} onClick={() => setEditing(true)}>
              Actualizar conteo
            </button>
            {syncReviews ? (
              <button type="button" className={btnClass("ghost", "sm", "!h-9")} onClick={sync} disabled={!!busy}>
                <RefreshCw className={cn("h-4 w-4", busy === "sync" && "animate-spin")} strokeWidth={1.9} /> Leer de Google
              </button>
            ) : null}
          </div>
        )
      ) : null}

      {past.length ? (
        <div className="border-t border-slate-100 pt-4">
          <p className={LABEL}>Meses anteriores</p>
          <ul className="mt-3 flex flex-col gap-2.5">
            {past.map(([key, item], i) => {
              const p = Math.min(100, (item.received / item.goal) * 100);
              return (
                <li key={key} className="grid grid-cols-[92px_1fr_64px] items-center gap-3 text-[12.5px]">
                  <span className="capitalize text-slate-600">{monthName(key, false)}</span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <span className={cn("zs-bar-grow block h-full rounded-full", p >= 100 ? "bg-success" : "bg-accent/70")} style={{ width: `${Math.max(p, 2)}%`, animationDelay: `${120 + i * 70}ms` }} />
                  </span>
                  <span className="text-right tabular-nums text-slate-500">
                    {item.received} / {item.goal}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function PrivateFeedbackCard({ items }: { items: PrivateFeedback[] }) {
  return (
    <section className="zs-in rounded-[18px] border border-slate-200/70 bg-white p-5">
      <p className="font-display text-[15px] font-bold text-slate-900">Opiniones privadas</p>
      <p className="mb-3 text-[12.5px] text-slate-500">Calificaciones de 1 a 3 que no se publican en Google. Solo las ve la administración.</p>
      {items.length === 0 ? (
        <p className="text-[13px] text-slate-400">Aún no hay opiniones privadas.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((f) => (
            <li key={f.id} className="rounded-[14px] bg-slate-50 px-4 py-3">
              <p className="text-[12.5px] font-semibold text-slate-700">{"★".repeat(f.score)}<span className="text-slate-300">{"★".repeat(5 - f.score)}</span> · {new Date(f.createdAt).toLocaleDateString("es-CL")}</p>
              {f.comment ? <p className="mt-1 text-[13.5px] text-slate-700 [overflow-wrap:anywhere]">{f.comment}</p> : <p className="mt-1 text-[13px] text-slate-400">Sin comentario</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function InviteCard({ initialUrl, gateKey, canEdit, saveUrl }: { initialUrl: string | null; gateKey: string; canEdit: boolean; saveUrl: (value: string) => Promise<{ url?: string | null; error?: string }> }) {
  const toast = useToast();
  const [url, setUrl] = useState(initialUrl);
  const [draft, setDraft] = useState(initialUrl ?? "");
  const [editing, setEditing] = useState(!initialUrl && canEdit);
  const [saving, setSaving] = useState(false);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const gateLink = `${origin}/opinion/${gateKey}`;
  const invitation = url ? `Hola, gracias por visitarnos. Cuéntanos cómo fue tu experiencia aquí: ${gateLink}` : "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await saveUrl(draft);
      if (r.error) toast({ tone: "error", message: r.error });
      else {
        setUrl(r.url ?? null);
        setEditing(false);
        toast({ tone: "success", message: r.url ? "Enlace guardado." : "Enlace quitado." });
      }
    } catch {
      toast({ tone: "error", message: "No pudimos guardar el enlace. Inténtalo de nuevo." });
    } finally {
      setSaving(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(invitation);
      toast({ tone: "success", message: "Invitación copiada." });
    } catch {
      toast({ tone: "error", message: "No se pudo copiar. Selecciona el texto y cópialo." });
    }
  }

  return (
    <section className={cn(CARD, "zs-row-in flex flex-col gap-5")} style={{ "--k": 1 } as CSSProperties}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={LABEL}>Enlace de reseñas de Google</p>
          {url && !editing ? (
            <p className="mt-2 flex min-w-0 items-center gap-2 text-[13px] text-slate-700">
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[11.5px] font-semibold text-success">
                <Check className="h-3 w-3" strokeWidth={2.6} /> Listo
              </span>
              <span className="truncate">{url}</span>
            </p>
          ) : !editing ? (
            <p className="mt-2 text-[13.5px] text-slate-500">La sede aún no tiene un enlace de reseñas.</p>
          ) : null}
        </div>
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent-mist text-accent-strong">
          <Star className="h-5 w-5" strokeWidth={1.9} />
        </span>
      </div>

      {canEdit && editing ? (
        <form onSubmit={submit} className="zs-in flex flex-col gap-2">
          <div className="flex gap-1.5">
            <div className="relative min-w-0 flex-1">
              <Link2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" strokeWidth={1.9} />
              <input type="url" className={INPUT.replace("px-3", "pl-9 pr-3")} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={2048} disabled={saving} placeholder="https://g.page/r/…/review" aria-label="Enlace de reseñas de Google" />
            </div>
            <button className={btnClass("primary", "sm", "!h-9")} disabled={saving}>
              {saving ? "Guardando…" : "Guardar"}
            </button>
            {url ? (
              <button type="button" className={btnClass("ghost", "sm", "!h-9")} onClick={() => { setDraft(url); setEditing(false); }} disabled={saving}>
                Cancelar
              </button>
            ) : null}
          </div>
          <p className="text-[12px] text-slate-500">En tu Perfil de Empresa de Google, usa «Pedir reseñas» y pega aquí el enlace.</p>
        </form>
      ) : null}

      {invitation ? (
        <div className="flex flex-col gap-3">
          <p className={LABEL}>Invitación</p>
          <div className="rounded-[14px] rounded-tl-[4px] bg-slate-100/80 px-4 py-3 text-[13.5px] leading-relaxed text-slate-700 [overflow-wrap:anywhere]">{invitation}</div>
          <div className="flex flex-wrap gap-1.5">
            <button type="button" className={btnClass("primary", "sm", "!h-9")} onClick={copy}>
              <Copy className="h-4 w-4" strokeWidth={1.9} /> Copiar
            </button>
            <a className={btnClass("quiet", "sm", "!h-9")} href={`https://wa.me/?text=${encodeURIComponent(invitation)}`} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="h-4 w-4" strokeWidth={1.9} /> Enviar por WhatsApp
            </a>
            <a className={btnClass("ghost", "sm", "!h-9")} href={url!} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" strokeWidth={1.9} /> Probar enlace
            </a>
            {canEdit && !editing ? (
              <button type="button" className={btnClass("ghost", "sm", "!h-9")} onClick={() => setEditing(true)}>
                Cambiar enlace
              </button>
            ) : null}
          </div>
          <p className="text-[12px] leading-relaxed text-slate-500">
            Invita a todos tus pacientes por igual. Google no permite pedir reseñas solo a quienes quedaron contentos.
          </p>
        </div>
      ) : null}
    </section>
  );
}
