"use client";

/**
 * Comentarios de Instagram -> DM privado (adaptado de OpenReply).
 * Vive dentro de CRM > Ajustes > Respuestas automáticas, con su propio Guardar.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ImageIcon, Instagram, MessageCircle, Plus, Trash2, X } from "lucide-react";
import { cleanForMatch, MAX_KEYWORDS, matchKeyword, parseKeywordInput, type CommentCampaign } from "@/lib/chat/commentReplies";
import { useToast } from "@/presentation/common/dialogs";
import { btnClass } from "@/presentation/ui/zs";
import { Field, Section, Switch, crmArea, crmInput } from "../ui";

type Campaign = CommentCampaign & { keywordDraft?: string };
type Config = { enabled: boolean; hourlyLimit: number; campaigns: Campaign[] };
type Status = "PROCESSING" | "SENT" | "PARTIAL" | "FAILED" | "SKIPPED_LIMIT";
type LogRow = {
  id: string;
  campaignId: string;
  commenterUsername: string | null;
  matchedKeyword: string;
  status: Status;
  error: string | null;
  createdAt: string;
};
type Media = { id: string; caption: string; thumbnail: string | null; permalink: string | null };
type Payload = {
  config: Config;
  instagram: { connected: boolean; username: string | null };
  recent: LogRow[];
  sentByCampaign: Record<string, number>;
  last24h: Partial<Record<Status, number>>;
};

const STATUS_LABEL: Record<Status, { text: string; cls: string }> = {
  PROCESSING: { text: "Enviando", cls: "bg-surface-2 text-ink-2" },
  SENT: { text: "Enviado", cls: "bg-success-soft text-success" },
  PARTIAL: { text: "Parcial", cls: "bg-warning-soft text-warning" },
  FAILED: { text: "Falló", cls: "bg-danger-soft text-danger" },
  SKIPPED_LIMIT: { text: "En pausa por tope", cls: "bg-warning-soft text-warning" },
};

function newCampaign(n: number): Campaign {
  return {
    id: `c${Date.now().toString(36)}`,
    name: `Campaña ${n}`,
    enabled: true,
    mediaIds: [],
    keywords: [],
    wholeWord: true,
    dmText: "¡Hola {usuario}! Gracias por comentar. Aquí tienes el enlace para agendar: ",
    publicReplies: [],
  };
}

function mergedKeywords(campaign: Campaign, draft = campaign.keywordDraft ?? "") {
  const keywords = [...campaign.keywords];
  const seen = new Set(keywords.map(cleanForMatch));
  for (const term of parseKeywordInput(draft)) {
    const key = cleanForMatch(term);
    if (key && !seen.has(key)) {
      keywords.push(term);
      seen.add(key);
    }
  }
  return keywords;
}

function commitKeywords(campaign: Campaign): CommentCampaign {
  const { keywordDraft, ...saved } = campaign;
  return keywordDraft ? { ...saved, keywords: mergedKeywords(campaign, keywordDraft) } : saved;
}

function LabeledSwitch({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex w-fit cursor-pointer items-center gap-2.5 rounded-lg py-1.5 text-[13px] font-medium text-ink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent">
      <Switch label={label} checked={checked} onChange={onChange} />
      {label}
    </label>
  );
}

function KeywordRules({ campaign, enabled, update }: { campaign: Campaign; enabled: boolean; update: (p: Partial<Campaign>) => void }) {
  const [sample, setSample] = useState("");
  const draft = campaign.keywordDraft ?? "";
  const keywords = mergedKeywords(campaign);
  const match = sample.trim() ? matchKeyword(sample, keywords, campaign.wholeWord) : null;

  function add(text: string) {
    update({ keywords: mergedKeywords(campaign, text), keywordDraft: "" });
  }

  return (
    <div className="grid min-w-0 gap-3">
      <div>
        <label htmlFor={`palabras-${campaign.id}`} className="text-[13px] font-semibold text-ink">Palabras clave</label>
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface p-2 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/20">
          {campaign.keywords.map((keyword, index) => (
            <button key={`${index}-${keyword}`} type="button" aria-label={`Quitar «${keyword}»`}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[12px] font-medium text-accent-strong focus-visible:outline-accent"
              onClick={() => update({ keywords: campaign.keywords.filter((_, i) => i !== index) })}>
              <span className="break-words [overflow-wrap:anywhere]">{keyword}</span><X aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            </button>
          ))}
          <textarea id={`palabras-${campaign.id}`} rows={1} value={draft} placeholder="Añadir palabra o frase"
            aria-describedby={`ayuda-palabras-${campaign.id}`}
            className="min-w-[9rem] flex-1 resize-none rounded-lg bg-transparent px-2 py-1 text-[13px] leading-6 text-ink outline-none placeholder:text-ink-3"
            onChange={(e) => {
              const value = e.target.value;
              if (/[,;\n]/.test(value)) add(value);
              else update({ keywordDraft: value });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                add(draft);
              }
            }}
          />
          {draft.trim() ? <button type="button" className={btnClass("quiet", "sm", "!h-8")} onClick={() => add(draft)}>Añadir</button> : null}
        </div>
        <p id={`ayuda-palabras-${campaign.id}`} className="mt-1.5 text-[12px] text-ink-2">Puedes escribir «hora agendar» sin comas. Pulsa Enter para añadir una frase como «primera visita» o pega una lista.</p>
      </div>
      <LabeledSwitch label="Solo palabras completas" checked={campaign.wholeWord} onChange={(wholeWord) => update({ wholeWord })} />
      <div className="rounded-xl border border-line bg-surface-2 p-3">
        <Field label="Probar un comentario">
          <input className={crmInput} placeholder="¿Tienen hora esta semana?" maxLength={2200} value={sample} onChange={(e) => setSample(e.target.value)} />
        </Field>
        <p role="status" className={`mt-2 text-[12px] ${match ? "font-medium text-accent-strong" : "text-ink-2"}`}>
          {sample.trim() ? match ? `Coincide con «${match}».` : "Sin coincidencias." : "Prueba cómo se reconocen variantes como «kiero una ora»."}
          {sample.trim() && (!enabled || !campaign.enabled) ? " Las respuestas automáticas están pausadas." : ""}
        </p>
      </div>
    </div>
  );
}
const timeCl = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export default function ComentariosInstagram() {
  const toast = useToast();
  const [data, setData] = useState<Payload | null>(null);
  const [cfg, setCfg] = useState<Config | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [media, setMedia] = useState<Media[] | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [picking, setPicking] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoadError(false);
    fetch("/api/crm/instagram-comments")
      .then((r) => r.json())
      .then((d: Payload & { ok?: boolean }) => {
        if (!d.ok) throw new Error();
        setData(d);
        setCfg(d.config);
      })
      .catch(() => setLoadError(true));
  }, []);
  useEffect(load, [load]);

  const loadMedia = useCallback(() => {
    if (media) return;
    setMediaError(null);
    fetch("/api/crm/instagram-comments/media")
      .then((r) => r.json())
      .then((d: { ok?: boolean; media?: Media[]; error?: string }) => {
        if (!d.ok) throw new Error(d.error || "No se pudieron cargar las publicaciones.");
        setMedia(d.media ?? []);
      })
      .catch((e: Error) => setMediaError(e.message));
  }, [media]);

  const mediaById = useMemo(() => new Map((media ?? []).map((m) => [m.id, m])), [media]);

  function patch(id: string, p: Partial<Campaign>) {
    setCfg((c) => (c ? { ...c, campaigns: c.campaigns.map((x) => (x.id === id ? { ...x, ...p } : x)) } : c));
  }

  function selectCampaign(id: string | null) {
    setCfg((current) => current ? {
      ...current,
      campaigns: current.campaigns.map((campaign) => campaign.keywordDraft ? commitKeywords(campaign) : campaign),
    } : current);
    setOpen(id);
    setPicking(null);
  }

  async function save() {
    if (!cfg) return;
    const config: Config = {
      ...cfg,
      campaigns: cfg.campaigns.map((campaign) => ({
        ...commitKeywords(campaign),
        publicReplies: campaign.publicReplies.map((reply) => reply.trim()).filter(Boolean),
      })),
    };
    for (const campaign of config.campaigns) {
      if (campaign.keywords.length > MAX_KEYWORDS || campaign.keywords.some((word) => word.length > 60)) {
        toast({ tone: "error", message: `«${campaign.name}» admite hasta ${MAX_KEYWORDS} palabras o frases de 60 caracteres cada una.` });
        return;
      }
    }
    setCfg(config);
    setSaving(true);
    try {
      const res = await fetch("/api/crm/instagram-comments", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(config) });
      const d = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !d?.ok) throw new Error(d?.error || "No se pudo guardar.");
      toast({ tone: "success", message: "Respuestas a comentarios guardadas." });
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setSaving(false);
    }
  }

  if (loadError) {
    return (
      <Section title="Comentarios de Instagram">
        <p className="text-[13px] text-ink-2">No se pudo cargar esta sección. Tus datos están a salvo.</p>
        <button type="button" className={btnClass("quiet", "sm", "mt-2 !h-9")} onClick={load}>Reintentar</button>
      </Section>
    );
  }
  if (!data || !cfg) {
    return (
      <Section title="Comentarios de Instagram">
        <div className="zs-skeleton h-24 rounded-[14px]" />
      </Section>
    );
  }

  const sent24 = data.last24h.SENT ?? 0;
  const failed24 = (data.last24h.FAILED ?? 0) + (data.last24h.PARTIAL ?? 0);

  return (
    <section aria-labelledby="comentarios-instagram-titulo" className="mb-6 min-w-0 rounded-[20px] border border-line bg-surface p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-strong"><Instagram aria-hidden="true" className="h-5 w-5" /></span>
          <h2 id="comentarios-instagram-titulo" className="font-display text-xl font-bold leading-tight tracking-tight text-ink">Comentarios de Instagram</h2>
        </div>
        <button type="button" disabled={saving} onClick={save} className={btnClass("primary", "sm", "!h-9")}>
          {saving ? "Guardando…" : "Guardar"}
        </button>
      </header>
      <p className="mt-3 text-[13px] leading-relaxed text-ink-2">
        Envía un mensaje privado cuando alguien comente una palabra clave en una publicación. Las respuestas llegan a Mensajes.
      </p>

      {!data.instagram.connected ? (
        <div className="mt-3 rounded-[14px] border border-line bg-surface-2 p-3 text-[13px] text-ink-2">
          Instagram no está conectado en esta sede. Conéctalo en <b className="text-ink">Configuración &gt; Contactabilidad &amp; CRM &gt; CRM</b> para que esto funcione.
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[13px]">
          <span className="rounded-full bg-accent-soft px-3 py-1 text-accent-strong">@{data.instagram.username ?? "cuenta conectada"}</span>
          <span className="rounded-full bg-surface-2 px-3 py-1 text-ink-2 tabular-nums">{sent24} enviados en 24 h</span>
          {failed24 > 0 ? <span className="rounded-full bg-danger-soft px-3 py-1 text-danger tabular-nums">{failed24} con problemas</span> : null}
        </div>
      )}

      <div className="mt-3 grid items-center gap-3 rounded-xl border border-line p-3 sm:grid-cols-[1fr_200px]">
        <LabeledSwitch label="Responder comentarios automáticamente" checked={cfg.enabled} onChange={(v) => setCfg({ ...cfg, enabled: v })} />
        <Field label="Máximo de mensajes por hora">
          <input
            type="number"
            min={1}
            max={750}
            className={crmInput}
            value={cfg.hourlyLimit}
            onChange={(e) => setCfg({ ...cfg, hourlyLimit: Math.max(1, Math.min(750, Number(e.target.value) || 1)) })}
          />
        </Field>
      </div>

      <div className="mt-5 flex items-center justify-between">
        <h4 className="font-display text-[17px] font-bold text-ink">Campañas</h4>
        <button
          type="button"
          className={btnClass("quiet", "sm", "!h-9")}
          onClick={() => {
            const c = newCampaign(cfg.campaigns.length + 1);
            selectCampaign(c.id);
            setCfg((cur) => cur ? { ...cur, campaigns: [...cur.campaigns, c] } : cur);
          }}
        >
          <Plus className="h-4 w-4" /> Agregar campaña
        </button>
      </div>

      {cfg.campaigns.length === 0 ? (
        <div className="mt-2 rounded-[14px] border border-dashed border-line p-4 text-center text-[13px] text-ink-3">
          Aún no hay campañas. Ejemplo: quien comente <b className="text-ink-2">HORA</b> en tu reel recibe el enlace para agendar.
        </div>
      ) : null}

      <ul className="zs-stagger mt-2 flex flex-col gap-2">
        {cfg.campaigns.map((c, i) => {
          const expanded = open === c.id;
          const replies = c.publicReplies.length ? c.publicReplies : [""];
          return (
            <li key={c.id} style={{ ["--i" as string]: i }} className={`min-w-0 overflow-hidden rounded-2xl border bg-surface ${expanded ? "border-accent/50" : "border-line"}`}>
              <button type="button" className="flex w-full flex-wrap items-center gap-2 p-3 text-left hover:bg-surface-2 focus-visible:outline-accent sm:gap-3" onClick={() => selectCampaign(expanded ? null : c.id)} aria-controls={expanded ? `campana-${c.id}` : undefined} aria-expanded={expanded}>
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent-strong"><MessageCircle aria-hidden="true" className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-ink">{c.name}</span>
                  <span className="block truncate text-[12px] text-ink-3">
                    {c.keywords.length ? c.keywords.join(", ") : "Sin palabras clave"} · {c.mediaIds.length ? `${c.mediaIds.length} publicación(es)` : "Todas las publicaciones"}
                  </span>
                </span>
                <span className="hidden text-[12px] tabular-nums text-ink-3 sm:inline">{data.sentByCampaign[c.id] ?? 0} enviados</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] ${c.enabled ? "bg-success-soft text-success" : "bg-surface-2 text-ink-3"}`}>{c.enabled ? "Activa" : "Pausada"}</span>
                <ChevronDown className={`h-4 w-4 text-ink-3 transition-transform duration-base ${expanded ? "rotate-180" : ""}`} />
              </button>

              {expanded ? (
                <div id={`campana-${c.id}`} className="grid min-w-0 gap-5 border-t border-line p-3 sm:p-4">
                  <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <Field label="Nombre">
                      <input className={crmInput} maxLength={80} value={c.name} onChange={(e) => patch(c.id, { name: e.target.value })} />
                    </Field>
                    <div className="flex items-end">
                      <LabeledSwitch label="Campaña activa" checked={c.enabled} onChange={(v) => patch(c.id, { enabled: v })} />
                    </div>
                  </div>

                  <KeywordRules campaign={c} enabled={cfg.enabled} update={(p) => patch(c.id, p)} />

                  <div className="min-w-0 rounded-xl border border-line p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-[13px] font-semibold text-ink">Publicaciones</h3>
                        <p className="mt-1 text-[12px] text-ink-2">
                          {c.mediaIds.length === 0 ? "Todas las publicaciones de la cuenta" : `${c.mediaIds.length} ${c.mediaIds.length === 1 ? "publicación seleccionada" : "publicaciones seleccionadas"}`}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {c.mediaIds.length > 0 ? (
                          <button type="button" className="rounded-full px-2 py-1 text-[12px] font-medium text-accent-strong underline" onClick={() => patch(c.id, { mediaIds: [] })}>Usar todas</button>
                        ) : null}
                        <button type="button" disabled={!data.instagram.connected} aria-expanded={picking === c.id}
                          className={btnClass("quiet", "sm", "!h-9")}
                          onClick={() => {
                            if (picking === c.id) setPicking(null);
                            else { setPicking(c.id); loadMedia(); }
                          }}>
                          <ImageIcon aria-hidden="true" className="h-4 w-4" /> {picking === c.id ? "Listo" : "Elegir publicaciones"}
                        </button>
                      </div>
                    </div>
                    {!data.instagram.connected ? <p className="mt-2 text-[12px] text-ink-2">Conecta Instagram para elegir publicaciones específicas.</p> : null}
                    {picking === c.id ? (
                      mediaError ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-danger" role="alert">{mediaError}<button type="button" className={btnClass("quiet", "sm", "!h-8")} onClick={loadMedia}>Reintentar</button></div>
                      ) : !media ? (
                        <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                          {Array.from({ length: 6 }).map((_, k) => <div key={k} className="zs-skeleton aspect-square rounded-md" />)}
                        </div>
                      ) : media.length === 0 ? (
                        <p className="mt-2 text-[12px] text-ink-2">No hay publicaciones disponibles en esta cuenta.</p>
                      ) : (
                        <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
                          {media.map((m) => {
                            const on = c.mediaIds.includes(m.id);
                            return (
                              <button
                                key={m.id}
                                type="button"
                                title={m.caption || `Publicación ${m.id}`}
                                aria-label={m.caption || `Publicación ${m.id}`}
                                aria-pressed={on}
                                onClick={() => patch(c.id, { mediaIds: on ? c.mediaIds.filter((x) => x !== m.id) : [...c.mediaIds, m.id] })}
                                className={`relative aspect-square overflow-hidden rounded-lg border-2 transition focus-visible:outline-accent ${on ? "border-accent shadow-ring" : "border-transparent opacity-80 hover:opacity-100"}`}
                              >
                                {m.thumbnail ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={m.thumbnail} alt="" className="h-full w-full object-cover" loading="lazy" />
                                ) : (
                                  <span className="flex h-full w-full items-center justify-center bg-surface-2 text-[11px] text-ink-3">Sin vista</span>
                                )}
                                {on ? <span className="absolute right-1 top-1 grid h-5 w-5 place-items-center rounded-full bg-accent text-ink"><Check aria-hidden="true" className="h-3.5 w-3.5" /></span> : null}
                              </button>
                            );
                          })}
                        </div>
                      )
                    ) : c.mediaIds.length > 0 && media ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {c.mediaIds.map((id) => {
                          const m = mediaById.get(id);
                          return m?.thumbnail ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img key={id} src={m.thumbnail} alt="" className="h-10 w-10 rounded-md object-cover" />
                          ) : null;
                        })}
                      </div>
                    ) : null}
                  </div>

                  <div className="grid min-w-0 gap-3 border-t border-line pt-4">
                    <Field label="Mensaje privado" hint="Usa {usuario} para saludar a la persona por su nombre.">
                      <textarea className={crmArea} rows={3} maxLength={1000} value={c.dmText} onChange={(e) => patch(c.id, { dmText: e.target.value })} />
                    </Field>
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-[13px] font-semibold text-ink">Respuesta pública <span className="font-normal text-ink-2">(opcional)</span></h3>
                        {replies.length < 5 && replies.every((reply) => reply.trim()) ? (
                          <button type="button" className={btnClass("quiet", "sm", "!h-8")}
                            onClick={() => patch(c.id, { publicReplies: [...replies, ""] })}><Plus aria-hidden="true" className="h-3.5 w-3.5" /> Agregar variante</button>
                        ) : null}
                      </div>
                      <div className="mt-1.5 grid gap-2">
                        {replies.map((reply, index) => (
                          <div key={index} className="flex items-start gap-1">
                            <textarea className={crmArea} rows={1} maxLength={300} value={reply}
                              aria-label={`Respuesta pública ${index + 1}`} placeholder="¡Te escribimos por privado!"
                              onChange={(e) => patch(c.id, { publicReplies: replies.map((current, i) => i === index ? e.target.value : current) })} />
                            {replies.length > 1 ? <button type="button" aria-label={`Quitar respuesta pública ${index + 1}`} className={btnClass("quiet", "sm", "shrink-0 !px-2")}
                              onClick={() => patch(c.id, { publicReplies: replies.filter((_, i) => i !== index) })}><X aria-hidden="true" className="h-4 w-4" /></button> : null}
                          </div>
                        ))}
                      </div>
                      <p className="mt-1.5 text-[12px] text-ink-2">Si agregas varias respuestas, se publica una por comentario.</p>
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-line pt-3">
                    <button
                      type="button"
                      className={btnClass("quiet", "sm", "!h-9 text-danger")}
                      onClick={() => {
                        const removed = c;
                        const index = cfg.campaigns.findIndex((x) => x.id === c.id);
                        setCfg({ ...cfg, campaigns: cfg.campaigns.filter((x) => x.id !== c.id) });
                        toast({
                          message: "Campaña quitada. Guarda para confirmar.",
                          action: {
                            label: "Deshacer",
                            onClick: () =>
                              setCfg((cur) => {
                                if (!cur) return cur;
                                const list = [...cur.campaigns];
                                list.splice(index, 0, removed);
                                return { ...cur, campaigns: list };
                              }),
                          },
                        });
                      }}
                    >
                      <Trash2 className="h-4 w-4" /> Quitar campaña
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>

      <h4 className="mt-6 text-[14px] font-semibold text-ink">Actividad reciente</h4>
      {data.recent.length === 0 ? (
        <p className="mt-1 text-[13px] text-ink-3">Todavía no se ha respondido ningún comentario.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line rounded-[14px] border border-line bg-surface">
          {data.recent.map((r) => {
            const s = STATUS_LABEL[r.status] ?? STATUS_LABEL.PROCESSING;
            const campaign = cfg.campaigns.find((c) => c.id === r.campaignId);
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px]">
                <span className="font-medium text-ink">{r.commenterUsername ? `@${r.commenterUsername}` : "Usuario de Instagram"}</span>
                <span className="text-ink-3">Coincidió con «{r.matchedKeyword}» · {campaign?.name ?? "Campaña eliminada"}</span>
                <span className="ml-auto text-[12px] tabular-nums text-ink-3">{timeCl(r.createdAt)}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] ${s.cls}`}>{s.text}</span>
                {r.error ? <span className="w-full text-[12px] text-danger">{r.error}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
