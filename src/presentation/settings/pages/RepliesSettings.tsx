"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { Clock3, Instagram, MessageSquareText, Plus, Trash2, Zap } from "lucide-react";
import { MAX_KEYWORDS, parseKeywordInput, type CommentCampaign, type CommentRepliesConfig } from "@/lib/chat/commentReplies";
import type { AutoReplyConfig, KeywordReply } from "@/lib/chat/autoReplies";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Button, Field, Input, Textarea, cn } from "@/presentation/ui";
import { Switch } from "@/presentation/ui/Switch";
import FirstMessages from "./FirstMessages";
import { Choice, ItemList, ItemRow, SettingCard, SettingPage, SettingWait, ToggleCard, useSetting, type SaveState } from "../kit";

type Saved = { title: string; text: string };
const NO_AUTO: AutoReplyConfig = { keywords: [], afterHours: { enabled: false, from: "09:00", to: "19:00", reply: "" } };
const CLOSED_TEXT = "¡Hola! Ahora estamos cerrados. Te respondemos apenas abramos.";

/** Mensajes y avisos › Respuestas guardadas: lo que eliges tú y lo que sale solo. */
export default function RepliesSettings() {
  const saved = useSetting("/api/chat-meta/quick-replies", (j) => ({ items: (j.items as Saved[]) ?? [] }), { method: "PUT", reply: true });
  const auto = useSetting<AutoReplyConfig>("/api/crm/auto-replies", (j) => fill(j.config as AutoReplyConfig | null), { method: "PUT", reply: true });
  const insta = useSetting(
    "/api/crm/instagram-comments",
    (j) => ({ config: j.config as CommentRepliesConfig, connected: Boolean((j.instagram as { connected?: boolean } | undefined)?.connected), sent: (j.sentByCampaign as Record<string, number>) ?? {} }),
    { method: "PUT" },
  );
  const s = saved.value;
  const a = auto.value;
  const i = insta.value;
  const states: SaveState[] = [saved.state, auto.state, insta.state];

  if (!s || !a || !i) {
    return (
      <SettingPage id="replies">
        <SettingWait error={saved.error ?? auto.error ?? insta.error} onRetry={() => { void saved.load(); void auto.load(); void insta.load(); }} shape="list" />
      </SettingPage>
    );
  }
  const saveAuto = async (patch: Partial<AutoReplyConfig>) => Boolean(await auto.save(patch, { ...a, ...patch }));
  const saveInsta = async (campaigns: CommentCampaign[]) => {
    // Con al menos una encendida, todo queda encendido: no hay un segundo interruptor que recordar.
    const config = { ...i.config, campaigns, enabled: campaigns.some((c) => c.enabled) };
    return Boolean(await insta.save({ config }, config));
  };

  return (
    <SettingPage id="replies" state={states.includes("saving") ? "saving" : states.includes("saved") ? "saved" : "idle"}>
      <Editable
        icon={MessageSquareText}
        title="Textos listos para usar"
        hint="En Conversaciones escribe «/» y elige uno. Lo revisas antes de enviarlo."
        empty="Todavía no tienes. Parte con uno que repitas mucho: la dirección y cómo llegar, o los datos para transferir."
        add="Agregar texto"
        max={40}
        items={s.items}
        blank={{ title: "", text: "" }}
        name={(x) => x.title}
        detail={(x) => x.text}
        problem={(x) => (!x.title.trim() ? "Ponle un nombre corto." : !x.text.trim() ? "Escribe el texto." : null)}
        onSave={async (items) => Boolean(await saved.save({ items }))}
        form={(x, set) => (
          <>
            <Field label="Nombre corto"><Input value={x.title} maxLength={40} placeholder="Dirección" onChange={(e) => set({ title: e.target.value })} /></Field>
            <Field label="Texto"><Textarea rows={4} value={x.text} maxLength={1000} placeholder="Estamos en… Metro más cercano…" onChange={(e) => set({ text: e.target.value })} /></Field>
          </>
        )}
      />

      <FirstMessages />

      <Editable
        icon={Zap}
        title="Si preguntan por…"
        hint="Cuando un mensaje trae esa palabra, la respuesta sale sola al tiro."
        empty="Por ejemplo: si alguien escribe «precio», le llega tu lista de precios."
        add="Agregar respuesta"
        max={50}
        items={a.keywords}
        blank={{ keyword: "", reply: "" } as KeywordReply}
        name={(x) => (x.keyword ? `«${x.keyword}»` : "")}
        detail={(x) => x.reply}
        problem={(x) => (!x.keyword.trim() ? "Escribe la palabra." : !x.reply.trim() ? "Escribe la respuesta." : null)}
        onSave={(keywords) => saveAuto({ keywords })}
        form={(x, set) => (
          <>
            <Field label="Si el mensaje dice"><Input value={x.keyword} maxLength={60} placeholder="precio" onChange={(e) => set({ keyword: e.target.value })} /></Field>
            <Field label="Responder"><Textarea rows={4} value={x.reply} maxLength={1000} onChange={(e) => set({ reply: e.target.value })} /></Field>
          </>
        )}
      />

      <ToggleCard
        icon={Clock3}
        title="Cuando escriben y está cerrado"
        hint={<>Se responde solo fuera de tus <Link href="/configuracion/horario" onClick={(e) => e.stopPropagation()} className="font-semibold text-accent-strong hover:underline">días y horario</Link>, y también en feriados.</>}
        label="Responder cuando está cerrado"
        checked={a.afterHours.enabled}
        onChange={(enabled) => void saveAuto({ afterHours: { ...a.afterHours, enabled, reply: a.afterHours.reply || CLOSED_TEXT } })}
      >
        <OneText value={a.afterHours.reply} onSave={(reply) => saveAuto({ afterHours: { ...a.afterHours, reply } })} label="Mensaje" />
      </ToggleCard>

      {i.connected ? (
        <Editable
          icon={Instagram}
          title="Si comentan en tu Instagram"
          hint="Alguien comenta «precio» en una publicación y le llega un mensaje privado solo."
          empty="Escribe la palabra que la gente comenta y el mensaje que quieres mandarle."
          add="Agregar respuesta"
          max={30}
          items={i.config.campaigns}
          blank={() => ({ id: `c${Date.now().toString(36)}`, name: "", enabled: true, mediaIds: [], keywords: [], wholeWord: true, dmText: "", publicReplies: [] })}
          name={(x) => (x.keywords.length ? x.keywords.map((k) => `«${k}»`).join(" o ") : "")}
          detail={(x) => `${x.dmText}${i.sent[x.id] ? ` · ${i.sent[x.id]} enviados` : ""}`}
          muted={(x) => !x.enabled}
          trailing={(x, update) => <Switch checked={x.enabled} onChange={(enabled) => update({ enabled })} label={`Responder a ${x.keywords.join(", ")}`} />}
          problem={(x) => (!x.keywords.length ? "Escribe al menos una palabra." : !x.dmText.trim() ? "Escribe el mensaje privado." : null)}
          onSave={(campaigns) => saveInsta(campaigns.map((c) => ({ ...c, name: c.name || c.keywords[0] || "Comentarios" })))}
          form={(x, set) => <CommentForm value={x} set={set} />}
        />
      ) : (
        <SettingCard icon={Instagram} title="Responder comentarios de Instagram" hint="Alguien comenta «precio» y le llega un mensaje privado solo. Para usarlo, conecta tu Instagram." action={<Link href="/configuracion/conexiones" className="inline-flex h-11 items-center rounded-full border border-slate-200 bg-white px-5 text-[14.5px] font-semibold text-ink transition hover:border-accent">Conectar Instagram</Link>} />
      )}
    </SettingPage>
  );
}

function fill(c: AutoReplyConfig | null): AutoReplyConfig {
  if (!c) return NO_AUTO;
  return { keywords: c.keywords, afterHours: { ...c.afterHours, from: c.afterHours.from || NO_AUTO.afterHours.from, to: c.afterHours.to || NO_AUTO.afterHours.to } };
}

type EditableProps<T extends object> = {
  icon: typeof Zap;
  title: string;
  hint: ReactNode;
  empty: string;
  add: string;
  max: number;
  items: T[];
  blank: T | (() => T);
  name: (x: T) => string;
  detail: (x: T) => string;
  problem: (x: T) => string | null;
  form: (x: T, set: (patch: Partial<T>) => void) => ReactNode;
  onSave: (items: T[]) => Promise<boolean>;
  trailing?: (x: T, update: (patch: Partial<T>) => void) => ReactNode;
  muted?: (x: T) => boolean;
};

/** Lista que se edita en el mismo lugar: una fila abierta a la vez, con su propio Guardar. */
function Editable<T extends object>({ icon, title, hint, empty, add, max, items, blank, name, detail, problem, form, onSave, trailing, muted }: EditableProps<T>) {
  const confirm = useConfirm();
  const toast = useToast();
  const [open, setOpen] = useState<number | "new" | null>(null);
  const [draft, setDraft] = useState<T | null>(null);
  const [start, setStart] = useState<T | null>(null);
  const [busy, setBusy] = useState(false);
  const dirty = Boolean(draft) && JSON.stringify(draft) !== JSON.stringify(start);

  async function show(at: number | "new" | null) {
    if (dirty && !(await confirm({ title: "¿Cerrar sin guardar?", message: "Lo que escribiste se pierde.", confirmLabel: "Cerrar sin guardar", tone: "danger" }))) return;
    const first = at === null ? null : at === "new" ? (typeof blank === "function" ? blank() : { ...blank }) : { ...items[at] };
    setOpen(at);
    setStart(first);
    setDraft(first);
  }
  async function store(next: T[], message: string) {
    setBusy(true);
    const ok = await onSave(next);
    setBusy(false);
    if (!ok) return;
    setOpen(null);
    setDraft(null);
    toast({ message, tone: "success" });
  }
  async function save() {
    if (!draft) return;
    const bad = problem(draft);
    if (bad) return toast({ message: bad, tone: "error" });
    await store(open === "new" ? [...items, draft] : items.map((x, at) => (at === open ? draft : x)), "Guardado.");
  }
  async function remove(at: number) {
    if (await confirm({ title: `¿Eliminar ${name(items[at]) || "este texto"}?`, message: "No se puede deshacer.", confirmLabel: "Eliminar", tone: "danger" })) await store(items.filter((_, x) => x !== at), "Eliminado.");
  }

  const editor = draft ? (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      {form(draft, (patch) => setDraft((d) => (d ? { ...d, ...patch } : d)))}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" loading={busy}>Guardar</Button>
        <Button variant="ghost" onClick={() => void show(null)} disabled={busy}>Cancelar</Button>
        {typeof open === "number" ? <Button variant="ghost" icon={Trash2} className="ml-auto !text-danger" onClick={() => void remove(open)} disabled={busy}>Eliminar</Button> : null}
      </div>
    </form>
  ) : null;

  return (
    <SettingCard icon={icon} title={title} hint={hint} action={items.length < max && open !== "new" ? <Button variant="secondary" icon={Plus} onClick={() => void show("new")}>{add}</Button> : null}>
      {open === "new" ? <div className="rounded-2xl border border-accent/50 bg-white p-4">{editor}</div> : null}
      {items.length ? (
        <ItemList label={title}>
          {items.map((x, at) => (
            <ItemRow key={at} title={name(x)} detail={detail(x)} open={open === at} onToggle={() => void show(open === at ? null : at)} muted={muted?.(x)} trailing={trailing?.(x, (patch) => void onSave(items.map((y, k) => (k === at ? { ...y, ...patch } : y))))}>
              {editor}
            </ItemRow>
          ))}
        </ItemList>
      ) : open === "new" ? null : (
        <p className="zs-inset rounded-2xl px-4 py-3.5 text-[14.5px] leading-relaxed text-ink-2">{empty}</p>
      )}
    </SettingCard>
  );
}

function OneText({ value, label, onSave }: { value: string; label: string; onSave: (v: string) => Promise<boolean> }) {
  const toast = useToast();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  async function save() {
    if (!text.trim()) return toast({ message: "El mensaje no puede quedar vacío.", tone: "error" });
    if (await onSave(text.trim())) toast({ message: "Guardado.", tone: "success" });
  }
  return (
    <div className="flex flex-col gap-3">
      <Field label={label}><Textarea rows={3} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} /></Field>
      {text !== value ? <div className="flex gap-2"><Button onClick={() => void save()}>Guardar</Button><Button variant="ghost" onClick={() => setText(value)}>Descartar</Button></div> : null}
    </div>
  );
}

type Post = { id: string; caption: string; thumbnail: string | null };

function CommentForm({ value, set }: { value: CommentCampaign; set: (patch: Partial<CommentCampaign>) => void }) {
  const [words, setWords] = useState(value.keywords.join(", "));
  const [some, setSome] = useState(value.mediaIds.length > 0);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!some || posts) return;
    fetch("/api/crm/instagram-comments/media", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; media?: Post[]; error?: string }) => (j.ok ? setPosts(j.media ?? []) : setError(j.error ?? "No se pudieron cargar tus publicaciones.")))
      .catch(() => setError("No se pudieron cargar tus publicaciones."));
  }, [some, posts]);

  return (
    <>
      <Field label="Si comentan" hint="Puedes poner varias, separadas por comas."><Input value={words} placeholder="precio, info" onChange={(e) => { setWords(e.target.value); set({ keywords: parseKeywordInput(e.target.value).slice(0, MAX_KEYWORDS) }); }} /></Field>
      <Field label="Le llega este mensaje privado" hint="Escribe {usuario} donde quieras que vaya su nombre."><Textarea rows={4} value={value.dmText} maxLength={1000} placeholder="¡Hola {usuario}! Te cuento los precios…" onChange={(e) => set({ dmText: e.target.value })} /></Field>
      <Field label="Y responderle en el comentario (opcional)" hint="Si escribes varias líneas, se usa una distinta cada vez."><Textarea rows={2} value={value.publicReplies.join("\n")} placeholder="¡Te escribimos por interno!" onChange={(e) => set({ publicReplies: e.target.value.split("\n").slice(0, 5) })} onBlur={() => set({ publicReplies: value.publicReplies.map((x) => x.trim()).filter(Boolean) })} /></Field>
      <Choice label="¿En qué publicaciones?" value={some ? "some" : "all"} options={[{ value: "all", label: "En todas" }, { value: "some", label: "Elegir publicaciones" }]} onChange={(v) => { setSome(v === "some"); if (v === "all") set({ mediaIds: [] }); }} />
      {some ? (
        error ? <p role="alert" className="text-[14px] text-danger">{error}</p> : !posts ? <p className="text-[14px] text-ink-2">Cargando tus publicaciones…</p> : (
          <div className="grid max-h-[300px] grid-cols-3 gap-2 overflow-auto sm:grid-cols-5">
            {posts.map((p) => {
              const on = value.mediaIds.includes(p.id);
              return (
                <button key={p.id} type="button" aria-pressed={on} title={p.caption} onClick={() => set({ mediaIds: on ? value.mediaIds.filter((x) => x !== p.id) : [...value.mediaIds, p.id] })} className={cn("aspect-square overflow-hidden rounded-xl border-2 bg-slate-100 text-left text-[12px] text-ink-2 transition", on ? "border-accent" : "border-transparent hover:border-slate-300")}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.thumbnail ? <img src={p.thumbnail} alt={p.caption || "Publicación"} className="h-full w-full object-cover" /> : <span className="line-clamp-4 p-2">{p.caption || "Publicación"}</span>}
                </button>
              );
            })}
          </div>
        )
      ) : null}
    </>
  );
}
