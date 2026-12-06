"use client";

/**
 * Comentarios de Instagram -> DM privado (adaptado de OpenReply).
 * Vive dentro de CRM > Ajustes > Respuestas automáticas, con su propio Guardar.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ImageIcon, MessageCircle, Plus, Trash2 } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { btnClass } from "@/presentation/ui/zs";
import { Field, Section, Switch, crmArea, crmInput } from "../ui";

type Campaign = {
  id: string;
  name: string;
  enabled: boolean;
  mediaIds: string[];
  keywords: string[];
  wholeWord: boolean;
  dmText: string;
  publicReplies: string[];
};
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

const splitList = (value: string) => value.split(",").map((v) => v.trim()).filter(Boolean);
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

  async function save() {
    if (!cfg) return;
    setSaving(true);
    try {
      const res = await fetch("/api/crm/instagram-comments", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cfg) });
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
    <Section
      title="Comentarios de Instagram"
      aside={
        <button type="button" disabled={saving} onClick={save} className={btnClass("primary", "sm", "!h-9")}>
          {saving ? "Guardando…" : "Guardar"}
        </button>
      }
    >
      <p className="text-[13px] text-ink-2">
        Cuando alguien comenta una palabra clave en una publicación, le llega un mensaje privado. Lo que responda cae en Mensajes como cualquier conversación de Instagram.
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

      <div className="mt-4 grid gap-3 md:grid-cols-[1fr_220px]">
        <Switch label="Responder comentarios automáticamente" checked={cfg.enabled} onChange={(v) => setCfg({ ...cfg, enabled: v })} />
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
        <h4 className="text-[14px] font-semibold text-ink">Campañas</h4>
        <button
          type="button"
          className={btnClass("quiet", "sm", "!h-9")}
          onClick={() => {
            const c = newCampaign(cfg.campaigns.length + 1);
            setCfg({ ...cfg, campaigns: [...cfg.campaigns, c] });
            setOpen(c.id);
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
          return (
            <li key={c.id} style={{ ["--i" as string]: i }} className="rounded-[14px] border border-line bg-surface">
              <button type="button" className="flex w-full items-center gap-3 p-3 text-left" onClick={() => setOpen(expanded ? null : c.id)} aria-expanded={expanded}>
                <MessageCircle className="h-4 w-4 shrink-0 text-accent-strong" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-ink">{c.name}</span>
                  <span className="block truncate text-[12px] text-ink-3">
                    {c.keywords.length ? c.keywords.join(", ") : "Sin palabras clave"} · {c.mediaIds.length ? `${c.mediaIds.length} publicación(es)` : "Todas las publicaciones"}
                  </span>
                </span>
                <span className="text-[12px] tabular-nums text-ink-3">{data.sentByCampaign[c.id] ?? 0} enviados</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] ${c.enabled ? "bg-success-soft text-success" : "bg-surface-2 text-ink-3"}`}>{c.enabled ? "Activa" : "Pausada"}</span>
                <ChevronDown className={`h-4 w-4 text-ink-3 transition-transform duration-base ${expanded ? "rotate-180" : ""}`} />
              </button>

              {expanded ? (
                <div className="animate-rise grid gap-3 border-t border-line p-3">
                  <div className="grid gap-2 md:grid-cols-[2fr_1fr]">
                    <Field label="Nombre">
                      <input className={crmInput} maxLength={80} value={c.name} onChange={(e) => patch(c.id, { name: e.target.value })} />
                    </Field>
                    <div className="flex items-end">
                      <Switch label="Activa" checked={c.enabled} onChange={(v) => patch(c.id, { enabled: v })} />
                    </div>
                  </div>

                  <Field label="Si el comentario dice (separa con comas)">
                    <input
                      className={crmInput}
                      placeholder="hora, agendar, precio"
                      defaultValue={c.keywords.join(", ")}
                      onBlur={(e) => patch(c.id, { keywords: splitList(e.target.value).slice(0, 20) })}
                    />
                  </Field>
                  <Switch
                    label="Solo palabra completa (si se apaga, «info» también responde a «información»)"
                    checked={c.wholeWord}
                    onChange={(v) => patch(c.id, { wholeWord: v })}
                  />

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[13px] font-medium text-ink-2">Publicaciones</span>
                      {data.instagram.connected ? (
                        <button
                          type="button"
                          className={btnClass("quiet", "sm", "!h-8")}
                          onClick={() => {
                            setPicking(picking === c.id ? null : c.id);
                            loadMedia();
                          }}
                        >
                          <ImageIcon className="h-4 w-4" /> {picking === c.id ? "Listo" : "Elegir publicaciones"}
                        </button>
                      ) : null}
                    </div>
                    {c.mediaIds.length === 0 ? (
                      <p className="text-[12px] text-ink-3">Aplica a todas las publicaciones. Una campaña con publicaciones elegidas gana a esta.</p>
                    ) : (
                      <p className="text-[12px] text-ink-3">
                        {c.mediaIds.length} elegida(s).{" "}
                        <button type="button" className="text-accent-strong underline" onClick={() => patch(c.id, { mediaIds: [] })}>Usar todas</button>
                      </p>
                    )}
                    {picking === c.id ? (
                      mediaError ? (
                        <p className="mt-2 text-[12px] text-danger">{mediaError}</p>
                      ) : !media ? (
                        <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                          {Array.from({ length: 6 }).map((_, k) => <div key={k} className="zs-skeleton aspect-square rounded-md" />)}
                        </div>
                      ) : (
                        <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
                          {media.map((m) => {
                            const on = c.mediaIds.includes(m.id);
                            return (
                              <button
                                key={m.id}
                                type="button"
                                title={m.caption || "Publicación"}
                                aria-pressed={on}
                                onClick={() => patch(c.id, { mediaIds: on ? c.mediaIds.filter((x) => x !== m.id) : [...c.mediaIds, m.id] })}
                                className={`relative aspect-square overflow-hidden rounded-md border-2 transition duration-fast ${on ? "border-accent shadow-ring" : "border-transparent opacity-80 hover:opacity-100"}`}
                              >
                                {m.thumbnail ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={m.thumbnail} alt="" className="h-full w-full object-cover" loading="lazy" />
                                ) : (
                                  <span className="flex h-full w-full items-center justify-center bg-surface-2 text-[11px] text-ink-3">Sin vista</span>
                                )}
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

                  <Field label="Mensaje privado (usa {usuario} para saludar por su nombre)">
                    <textarea className={crmArea} rows={3} maxLength={1000} value={c.dmText} onChange={(e) => patch(c.id, { dmText: e.target.value })} />
                  </Field>

                  <Field label="Respuesta pública bajo el comentario (opcional; varias separadas por comas, se elige una)">
                    <input
                      className={crmInput}
                      placeholder="¡Te escribimos por DM! 💬, Revisa tus mensajes 🙌"
                      defaultValue={c.publicReplies.join(", ")}
                      onBlur={(e) => patch(c.id, { publicReplies: splitList(e.target.value).slice(0, 5) })}
                    />
                  </Field>

                  <div className="flex justify-end">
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
                <span className="text-ink-3">dijo «{r.matchedKeyword}» · {campaign?.name ?? "Campaña eliminada"}</span>
                <span className="ml-auto text-[12px] tabular-nums text-ink-3">{timeCl(r.createdAt)}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] ${s.cls}`}>{s.text}</span>
                {r.error ? <span className="w-full text-[12px] text-danger">{r.error}</span> : null}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
