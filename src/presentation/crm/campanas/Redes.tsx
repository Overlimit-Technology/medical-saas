"use client";

/**
 * F-047 · Redes sociales: qué se publica, dónde y cuándo. Zensya no publica solo: avisa en Tareas el día que toca y
 * deja el texto y la imagen listos para copiar. En computador, un mes a la vista; en celular, una lista por día.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarHeart, Check, ChevronLeft, ChevronRight, Copy, Download, ExternalLink, Loader2, Plus, Repeat, Trash2 } from "lucide-react";
import { addDaysToDateString, chileDateString, formatChileTime, readableDateTime, readableDay, weekdayOf } from "@/lib/chileTime";
import { NETWORK, NETWORKS, networkNames, postState, postTitle, textLimit, type Network, type PostState, type SocialPostDto } from "@/lib/crm/social";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { PlanGate } from "@/presentation/plans/PlanGate";
import { cn } from "@/presentation/ui/cn";
import { DateField } from "@/presentation/ui/DateField";
import { SidePanel } from "@/presentation/ui/SidePanel";
import { btnClass } from "@/presentation/ui/zs";
import { crmArea, EmptyState, Field } from "../ui";
import { ImageLibrary } from "./email/ImageLibrary";

type Draft = { id: string | null; text: string; networks: Network[]; imageUrl: string; when: string };
const URL = "/api/crm/redes";
const TONE: Record<PostState, string> = {
  idea: "bg-slate-100 text-slate-700",
  planned: "bg-accent-mist text-accent-deep",
  late: "bg-amber-50 text-amber-800",
  published: "bg-success-soft text-success",
};
const STATE: Record<PostState, string> = { idea: "Idea", planned: "Programada", late: "Falta publicarla", published: "Publicada" };
const WEEKDAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

const localWhen = (iso: string | null) => (iso ? `${chileDateString(new Date(iso))}T${formatChileTime(new Date(iso))}` : "");
const dayOf = (p: SocialPostDto) => {
  const iso = p.publishedAt ?? p.scheduledAt;
  return iso ? chileDateString(new Date(iso)) : null;
};
const draftOf = (p: SocialPostDto): Draft => ({ id: p.id, text: p.text, networks: p.networks, imageUrl: p.imageUrl ?? "", when: localWhen(p.scheduledAt) });

async function call<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, cache: "no-store", headers: body === undefined ? undefined : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }).catch(() => null);
  if (!res) throw new Error("Sin conexión. Revisa tu internet e intenta otra vez.");
  const j = (await res.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
  if (!res.ok || !j?.ok) throw new Error(j?.error ?? "No se pudo completar. Intenta otra vez.");
  return j;
}
const messageOf = (e: unknown) => (e instanceof Error ? e.message : "No se pudo completar. Intenta otra vez.");

export default function Redes(props: { canManage: boolean; bookingUrl: string | null }) {
  return (
    <PlanGate feature="social_networks">
      <Calendar {...props} />
    </PlanGate>
  );
}

function Calendar({ canManage, bookingUrl }: { canManage: boolean; bookingUrl: string | null }) {
  const [now] = useState(() => new Date());
  const today = chileDateString(now);
  const [posts, setPosts] = useState<SocialPostDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [month, setMonth] = useState(today.slice(0, 7));
  const [draft, setDraft] = useState<Draft | null>(null);

  const load = useCallback(async () => {
    try {
      setPosts((await call<{ items: SocialPostDto[] }>(URL, "GET")).items);
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde el servidor
    void load();
  }, [load]);

  const byDay = useMemo(() => {
    const map = new Map<string, SocialPostDto[]>();
    const at = (p: SocialPostDto) => p.publishedAt ?? p.scheduledAt ?? "";
    for (const p of [...(posts ?? [])].sort((a, b) => at(a).localeCompare(at(b)))) {
      const day = dayOf(p);
      if (day) map.set(day, [...(map.get(day) ?? []), p]);
    }
    return map;
  }, [posts]);
  const days = useMemo(() => {
    const first = `${month}-01`;
    const start = addDaysToDateString(first, -((weekdayOf(first) + 6) % 7));
    const all = Array.from({ length: 42 }, (_, i) => addDaysToDateString(start, i));
    return all[35].startsWith(month) ? all : all.slice(0, 35);
  }, [month]);
  const move = (n: number) => {
    const [y, m] = month.split("-").map(Number);
    setMonth(new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7));
  };
  const monthName = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));

  const create = (day?: string) => setDraft({ id: null, text: "", networks: ["instagram"], imageUrl: "", when: day ? `${day}T10:00` : "" });
  const open = (p: SocialPostDto) => setDraft(draftOf(p));
  const current = posts?.find((p) => p.id === draft?.id) ?? null;

  if (error && !posts)
    return (
      <EmptyState icon={<CalendarHeart className="h-5 w-5" />} title="No pudimos cargar las publicaciones" text={error} action={<button type="button" className={btnClass("primary", "sm")} onClick={() => void load()}>Intentar otra vez</button>} />
    );
  if (!posts) return <div className="h-72 animate-pulse rounded-[18px] bg-slate-100" aria-label="Cargando" />;

  const ideas = posts.filter((p) => postState(p, now) === "idea");
  const late = posts.filter((p) => postState(p, now) === "late");
  // En la lista del celular, lo que falta publicar ya está arriba: no se repite en su día.
  const listed = days
    .filter((d) => d.startsWith(month))
    .map((d) => ({ d, items: (byDay.get(d) ?? []).filter((p) => postState(p, now) !== "late") }))
    .filter((x) => x.items.length);
  const newButton = canManage ? (
    <button type="button" className={btnClass("primary", "sm", "!h-9")} onClick={() => create()}>
      <Plus className="h-4 w-4" strokeWidth={2.2} /> Nueva publicación
    </button>
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      {!posts.length ? (
        <EmptyState icon={<CalendarHeart className="h-5 w-5" />} title="Planifica lo que vas a publicar" text="Escribe el texto, elige la imagen y el día. Ese día te avisamos en Tareas y tienes todo listo para copiar y subir." action={newButton} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <button type="button" aria-label="Mes anterior" className="grid h-9 w-9 place-items-center rounded-full text-slate-600 hover:bg-slate-100" onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" /></button>
              <h2 className="min-w-[150px] text-center font-display text-[16px] font-bold text-slate-900 first-letter:uppercase">{monthName}</h2>
              <button type="button" aria-label="Mes siguiente" className="grid h-9 w-9 place-items-center rounded-full text-slate-600 hover:bg-slate-100" onClick={() => move(1)}><ChevronRight className="h-4 w-4" /></button>
              {month !== today.slice(0, 7) ? <button type="button" className="ml-1 text-sm font-semibold text-accent-strong hover:underline" onClick={() => setMonth(today.slice(0, 7))}>Este mes</button> : null}
            </div>
            {newButton}
          </div>

          {late.length ? <Group title={late.length === 1 ? "Falta publicar 1" : `Faltan publicar ${late.length}`} posts={late} now={now} onOpen={open} withDay /> : null}

          <div className="hidden overflow-hidden rounded-[18px] border border-slate-200/70 bg-slate-200/70 lg:block">
            <div className="grid grid-cols-7 gap-px">
              {WEEKDAYS.map((d) => <p key={d} className="bg-slate-50 px-2.5 py-2 text-[13px] font-medium text-slate-600">{d}</p>)}
              {days.map((d) => {
                const outside = !d.startsWith(month);
                const label = readableDay(d, today);
                return (
                  <div key={d} className={cn("group/day flex min-h-[104px] min-w-0 flex-col gap-1 p-1.5", outside ? "bg-slate-50" : "bg-white")}>
                    <div className="flex h-6 items-center justify-between">
                      <span className={cn("grid h-6 min-w-6 place-items-center rounded-full px-1 text-[13px] tabular-nums", d === today ? "bg-accent-strong font-bold text-white" : outside ? "text-slate-400" : "text-slate-700")}>{Number(d.slice(8))}</span>
                      {canManage && d >= today ? (
                        <button type="button" aria-label={`Preparar una publicación para ${label}`} className="grid h-6 w-6 place-items-center rounded-full text-accent-strong opacity-0 hover:bg-accent-mist focus-visible:opacity-100 group-hover/day:opacity-100" onClick={() => create(d)}><Plus className="h-4 w-4" /></button>
                      ) : null}
                    </div>
                    {(byDay.get(d) ?? []).map((p) => <Chip key={p.id} p={p} now={now} onOpen={open} />)}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-4 lg:hidden">
            {listed.length ? listed.map(({ d, items }) => <Group key={d} title={d === today ? "Hoy" : readableDay(d, today)} posts={items} now={now} onOpen={open} />) : <p className="rounded-[18px] border border-dashed border-slate-300/70 px-4 py-8 text-center text-sm text-slate-600">No hay nada más en {monthName}.</p>}
          </div>

          {ideas.length ? <Group title="Ideas sin fecha" posts={ideas} now={now} onOpen={open} /> : null}
        </>
      )}
      {draft ? <PostPanel key={draft.id ?? "nueva"} initial={draft} post={current} canManage={canManage} bookingUrl={bookingUrl} now={now} onClose={() => setDraft(null)} onChanged={load} onDated={(day) => setMonth(day.slice(0, 7))} onRepeat={(d) => setDraft(d)} /> : null}
    </div>
  );
}

function Chip({ p, now, onOpen }: { p: SocialPostDto; now: Date; onOpen: (p: SocialPostDto) => void }) {
  const state = postState(p, now);
  const time = p.publishedAt ?? p.scheduledAt;
  return (
    <button type="button" onClick={() => onOpen(p)} title={p.text || undefined} aria-label={`${STATE[state]}: ${postTitle(p.text)}, ${networkNames(p.networks)}`} className={cn("w-full rounded-lg px-2 py-1 text-left text-xs leading-snug transition hover:brightness-95", TONE[state])}>
      <span className="flex items-center gap-1 font-semibold">{state === "published" ? <Check className="h-3 w-3 shrink-0" aria-hidden /> : null}{time ? formatChileTime(new Date(time)) : ""} <span className="truncate font-normal">{networkNames(p.networks)}</span></span>
      <span className="line-clamp-2">{postTitle(p.text)}</span>
    </button>
  );
}

function Group({ title, posts, now, onOpen, withDay }: { title: string; posts: SocialPostDto[]; now: Date; onOpen: (p: SocialPostDto) => void; withDay?: boolean }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 text-sm font-semibold text-slate-800 first-letter:uppercase">{title}</h3>
      <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
        {posts.map((p) => {
          const state = postState(p, now);
          const at = p.publishedAt ?? p.scheduledAt;
          return (
            <li key={p.id}>
              <button type="button" onClick={() => onOpen(p)} className="flex w-full items-start gap-3 rounded-2xl border border-slate-200/70 bg-white p-3 text-left transition hover:border-slate-300 hover:shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element -- imagen de la biblioteca de la sede */}
                {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" /> : null}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-sm font-medium text-slate-900">{postTitle(p.text, 90)}</span>
                  <span className="mt-1 block text-[13px] text-slate-600">{networkNames(p.networks)}{at ? ` · ${withDay ? readableDateTime(at) : formatChileTime(new Date(at))}` : ""}</span>
                </span>
                {state === "idea" || withDay ? null : <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold", TONE[state])}>{STATE[state]}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PostPanel({ initial, post, canManage, bookingUrl, now, onClose, onChanged, onDated, onRepeat }: { initial: Draft; post: SocialPostDto | null; canManage: boolean; bookingUrl: string | null; now: Date; onClose: () => void; onChanged: () => Promise<void>; /** Muestra el mes en que quedó. */ onDated: (day: string) => void; onRepeat: (d: Draft) => void }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  const locked = !canManage || Boolean(post?.publishedAt);
  const limit = textLimit(f.networks);
  const over = limit ? f.text.length > limit.max : false;
  const link = bookingUrl ? `${window.location.origin}${bookingUrl}?c=Redes&utm_source=${f.networks.length === 1 ? f.networks[0] : "redes"}` : null;

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  async function run(name: string, work: () => Promise<void>) {
    setBusy(name);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }
  const close = async () => {
    if (!dirty || (await confirm({ title: "¿Salir sin guardar?", message: "Lo que cambiaste en esta publicación se perderá.", confirmLabel: "Salir sin guardar", tone: "danger" }))) onClose();
  };
  const body = () => ({ text: f.text, networks: f.networks, imageUrl: f.imageUrl || null, when: f.when || null });
  const save = () =>
    run("save", async () => {
      await call(f.id ? `${URL}/${f.id}` : URL, f.id ? "PUT" : "POST", body());
      await onChanged();
      if (f.when) onDated(f.when.slice(0, 10));
      toast({ tone: "success", message: f.when ? "Guardada. Ese día te avisamos en Tareas." : "Guardada como idea. Ponle fecha cuando quieras." });
      onClose();
    });
  const mark = (published: boolean) =>
    run("mark", async () => {
      if (published && dirty) await call(`${URL}/${f.id}`, "PUT", body());
      await call(`${URL}/${f.id}`, "PATCH", { published });
      await onChanged();
      toast({ tone: "success", message: published ? "Anotada como publicada." : "Quedó pendiente otra vez." });
      onClose();
    });
  const remove = () =>
    run("remove", async () => {
      if (!(await confirm({ title: "¿Borrar esta publicación?", message: "Se borra del calendario de Zensya. Lo que ya subiste a tus redes no cambia.", confirmLabel: "Borrar", tone: "danger" }))) return;
      await call(`${URL}/${f.id}`, "DELETE");
      await onChanged();
      onClose();
    });
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(f.text);
      toast({ tone: "success", message: "Texto copiado. Pégalo en la red." });
    } catch {
      setError("No se pudo copiar. Selecciona el texto y cópialo a mano.");
    }
  };

  const state = post ? postState(post, now) : null;
  return (
    <SidePanel
      open
      width={540}
      onClose={() => void close()}
      title={f.id ? "Publicación" : "Nueva publicación"}
      description={post?.publishedAt ? `Publicada ${readableDateTime(post.publishedAt)}` : post?.createdBy ? `La preparó ${post.createdBy}` : undefined}
      notice={error ? <p role="alert" className="text-sm text-danger">{error}</p> : undefined}
      footer={
        locked ? (
          canManage && post ? (
            <>
              <button type="button" className={btnClass("quiet", "sm")} disabled={busy !== null} onClick={() => void mark(false)}>No está publicada</button>
              <button type="button" className={btnClass("primary", "sm")} onClick={() => onRepeat({ ...draftOf(post), id: null, when: "" })}><Repeat className="h-4 w-4" /> Repetir otro día</button>
            </>
          ) : undefined
        ) : (
          <>
            {f.id ? <button type="button" className={btnClass("quiet", "sm", "!text-danger")} disabled={busy !== null} onClick={() => void remove()}><Trash2 className="h-4 w-4" /> Borrar</button> : null}
            <button type="button" className={btnClass(f.id && !dirty ? "quiet" : "primary", "sm")} disabled={busy !== null || (Boolean(f.id) && !dirty)} onClick={() => void save()}>
              {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Guardar
            </button>
            {f.id ? (
              <button type="button" className={btnClass(dirty ? "quiet" : "primary", "sm")} disabled={busy !== null} onClick={() => void mark(true)}>
                {busy === "mark" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Ya la publiqué
              </button>
            ) : null}
          </>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {state === "late" ? <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800">Tocaba {readableDateTime(post!.scheduledAt!)}. Súbela y toca «Ya la publiqué».</p> : null}
        <fieldset disabled={locked}>
          <legend className="mb-1.5 text-[13px] font-medium text-slate-600">¿En qué redes?</legend>
          <div className="flex flex-wrap gap-2">
            {NETWORKS.map((n) => {
              const on = f.networks.includes(n);
              return (
                <button key={n} type="button" aria-pressed={on} onClick={() => setF({ ...f, networks: on ? f.networks.filter((x) => x !== n) : NETWORKS.filter((x) => x === n || f.networks.includes(x)) })} className={cn("inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium transition disabled:opacity-70", on ? "border-accent bg-accent-mist text-accent-deep" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300")}>
                  {on ? <Check className="h-3.5 w-3.5" aria-hidden /> : null}{NETWORK[n].label}
                </button>
              );
            })}
          </div>
        </fieldset>

        <div className="flex flex-col gap-1.5">
          <Field label="Texto">
            <textarea className={cn(crmArea, "min-h-[160px]")} value={f.text} readOnly={locked} maxLength={5000} placeholder="Lo que va a decir la publicación" onChange={(e) => setF({ ...f, text: e.target.value })} />
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span className={over ? "font-semibold text-danger" : "text-slate-500"}>{limit ? `${f.text.length.toLocaleString("es-CL")} de ${limit.max.toLocaleString("es-CL")} letras${f.networks.length > 1 ? ` (${NETWORK[limit.network].label})` : ""}` : "Elige una red"}</span>
            {link && !locked && !f.text.includes(link) ? <button type="button" className="font-semibold text-accent-strong hover:underline" onClick={() => setF({ ...f, text: `${f.text.trimEnd()}${f.text.trim() ? "\n\n" : ""}Reserva tu hora: ${link}` })}>Agregar enlace para reservar</button> : null}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-[13px] font-medium text-slate-600">Imagen (opcional)</p>
          {f.imageUrl ? (
            <div className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- imagen de la biblioteca de la sede */}
              <img src={f.imageUrl} alt="Imagen de la publicación" className="max-h-64 w-full rounded-xl border border-slate-200 object-contain" />
              {locked ? null : <button type="button" className="absolute right-2 top-2 rounded-full bg-white px-3 py-1 text-[13px] font-semibold text-slate-700 shadow" onClick={() => setF({ ...f, imageUrl: "" })}>Quitar</button>}
            </div>
          ) : null}
          {locked ? null : <ImageLibrary value={f.imageUrl} onPick={(imageUrl) => setF({ ...f, imageUrl })} />}
          {locked ? null : <p className="text-[13px] text-slate-500">Si se reconoce a un paciente, pídele permiso por escrito antes de publicarla.</p>}
        </div>

        {locked ? null : (
          <div className="flex flex-col gap-1.5">
            <p className="text-[13px] font-medium text-slate-600">¿Cuándo? (opcional)</p>
            <DateField withTime value={f.when} min={chileDateString(now)} placeholder="Sin fecha: queda como idea" onChange={(when) => setF({ ...f, when: when.length === 10 ? `${when}T10:00` : when })} aria-label="Día y hora de la publicación" />
          </div>
        )}

        {f.id ? (
          <section aria-label="Para subirla" className="flex flex-col gap-2.5 rounded-2xl bg-slate-50 p-4">
            <p className="text-sm font-semibold text-slate-800">Para subirla</p>
            <div className="flex flex-wrap gap-2">
              {f.text ? <button type="button" className={btnClass("quiet", "sm")} onClick={() => void copy()}><Copy className="h-4 w-4" /> Copiar texto</button> : null}
              {f.imageUrl ? <a className={btnClass("quiet", "sm")} href={f.imageUrl} target="_blank" rel="noopener noreferrer"><Download className="h-4 w-4" /> Ver imagen para guardarla</a> : null}
              {f.networks.map((n) => <a key={n} className={btnClass("quiet", "sm")} href={NETWORK[n].url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /> Abrir {NETWORK[n].label}</a>)}
            </div>
          </section>
        ) : null}
      </div>
    </SidePanel>
  );
}
