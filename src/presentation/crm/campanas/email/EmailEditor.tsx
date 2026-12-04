"use client";

/**
 * Editor de correo a pantalla completa (D-178), como el de un CRM de marketing, con el diseño de Zensya.
 * Lienzo con el correo real (el mismo HTML que se envía), bloques que se eligen, se arrastran desde
 * «Elementos» o se reordenan; panel derecho con Elementos, Estilos y Ajustes (asunto, audiencia);
 * deshacer/rehacer, zoom, vista de escritorio o celular, vista previa con prueba, programar y enviar.
 * Los borradores se guardan solos. Una campaña ya programada o enviada se ve sin editar.
 */
import { DateField } from "@/presentation/ui/DateField";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CalendarClock,
  Check,
  Code2,
  Columns2,
  Copy,
  Eye,
  Heading,
  Image as ImageIcon,
  Loader2,
  Minus,
  MonitorSmartphone,
  MoveVertical,
  Plus,
  Redo2,
  Save,
  Send,
  Share2,
  Smartphone,
  Square,
  Star,
  Trash2,
  Type,
  Undo2,
  Video,
  X,
  type LucideIcon,
} from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";
import { BLOCK_LABEL, EMAIL_VARIABLES, newBlock, renderBlock, renderEmail, renderText, safeUrl, type BlockType, type EmailBlock, type EmailDesign, type RenderContext } from "@/lib/crm/emailDesign";
import type { EmailCampaignDto } from "@/server/crm/EmailCampaignsService";
import { crmInput, Field, PanelTabs, Section } from "../../ui";
import { BlockFields, StyleFields } from "./fields";

const BLOCK_ICON: Record<BlockType, LucideIcon> = {
  heading: Heading,
  text: Type,
  button: Square,
  image: ImageIcon,
  divider: Minus,
  spacer: MoveVertical,
  columns: Columns2,
  social: Share2,
  logo: Star,
  review: Star,
  video: Video,
};
const CONTENT: BlockType[] = ["heading", "text", "button", "image", "video", "social", "logo", "review"];
const LAYOUT: BlockType[] = ["columns", "divider", "spacer"];
const MIME = "application/x-zensya-email-block";
const STATUS: Record<EmailCampaignDto["status"], [string, string]> = {
  draft: ["Borrador", "bg-slate-100 text-slate-600"],
  scheduled: ["Programada", "bg-accent-mist text-accent-strong"],
  sending: ["Enviando", "bg-amber-50 text-amber-700"],
  sent: ["Enviada", "bg-success-soft text-success"],
  cancelled: ["Cancelada", "bg-slate-100 text-slate-500"],
};

type Draft = { name: string; subject: string; preheader: string; design: EmailDesign; audience: EmailCampaignDto["audience"] };
type Ctx = { clinicName: string; logoUrl: string | null; reviewUrl: string | null };

export default function EmailEditor({ campaign, ctx, readOnly = false }: { campaign: EmailCampaignDto; ctx: Ctx; readOnly?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const editable = campaign.status === "draft" && !readOnly;
  const [d, setD] = useState<Draft>({ name: campaign.name, subject: campaign.subject, preheader: campaign.preheader, design: campaign.design, audience: campaign.audience });
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<"elements" | "styles" | "settings">("elements");
  const [device, setDevice] = useState<"desktop" | "mobile">("desktop");
  const [zoom, setZoom] = useState(90);
  const [save, setSave] = useState<"saved" | "dirty" | "saving" | "error">("saved");
  const [saveError, setSaveError] = useState("");
  const [preview, setPreview] = useState(false);
  const [schedule, setSchedule] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const past = useRef<Draft[]>([]);
  const future = useRef<Draft[]>([]);
  const lastKey = useRef<{ k: string; at: number } | null>(null);
  const [, bump] = useState(0);
  const renderCtx: RenderContext = useMemo(() => ({ ...ctx, name: "María José" }), [ctx]);

  const commit = useCallback(
    (next: Partial<Draft>, key?: string) => {
      if (!editable) return;
      const now = Date.now();
      if (!(key && lastKey.current?.k === key && now - lastKey.current.at < 900)) {
        past.current = [...past.current.slice(-49), d];
        future.current = [];
      }
      lastKey.current = key ? { k: key, at: now } : null;
      setD((cur) => ({ ...cur, ...next }));
      setSave("dirty");
      bump((x) => x + 1);
    },
    [d, editable],
  );
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(d);
    setD(prev);
    setSave("dirty");
    bump((x) => x + 1);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(d);
    setD(next);
    setSave("dirty");
    bump((x) => x + 1);
  };

  const persist = useCallback(async () => {
    setSave("saving");
    try {
      const res = await fetch(`/api/crm/email/${campaign.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...d, name: d.name.trim() || "Campaña sin nombre" }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo guardar.");
      setSave("saved");
      setSaveError("");
      return true;
    } catch (err) {
      setSave("error");
      setSaveError(err instanceof Error ? err.message : "No se pudo guardar.");
      return false;
    }
  }, [campaign.id, d]);

  useEffect(() => {
    if (save !== "dirty" || !editable) return;
    const t = window.setTimeout(() => void persist(), 1200);
    return () => window.clearTimeout(t);
  }, [save, editable, persist]);

  // ─── Bloques ─────────────────────────────────────────────────────────────
  const blocks = d.design.blocks;
  const setBlocks = (next: EmailBlock[], key?: string) => commit({ design: { ...d.design, blocks: next } }, key);
  const insertAt = (type: BlockType, index: number) => {
    const b = newBlock(type);
    setBlocks([...blocks.slice(0, index), b, ...blocks.slice(index)]);
    setSelected(b.id);
  };
  const addBlock = (type: BlockType) => {
    const i = selected ? blocks.findIndex((b) => b.id === selected) + 1 : blocks.length;
    insertAt(type, i || blocks.length);
  };
  const moveBlock = (id: string, dir: -1 | 1) => {
    const i = blocks.findIndex((b) => b.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= blocks.length) return;
    const next = [...blocks];
    [next[i], next[j]] = [next[j], next[i]];
    setBlocks(next);
  };
  const onDropAt = (e: DragEvent, index: number) => {
    e.preventDefault();
    setOver(null);
    const raw = e.dataTransfer.getData(MIME);
    if (!raw) return;
    const data = JSON.parse(raw) as { type?: BlockType; move?: string };
    if (data.type) return insertAt(data.type, index);
    if (data.move) {
      const from = blocks.findIndex((b) => b.id === data.move);
      if (from < 0) return;
      const next = [...blocks];
      const [b] = next.splice(from, 1);
      next.splice(index > from ? index - 1 : index, 0, b);
      setBlocks(next);
    }
  };
  const sel = blocks.find((b) => b.id === selected) ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selected && editable) {
        setBlocks(blocks.filter((b) => b.id !== selected));
        setSelected(null);
      }
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ─── Acciones ────────────────────────────────────────────────────────────
  async function post(path: string, body?: unknown) {
    const res = await fetch(`/api/crm/email/${campaign.id}/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; item?: Record<string, unknown> } | null;
    if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo completar.");
    return j.item ?? {};
  }

  async function sendNow(count: number | null) {
    if (save !== "saved" && !(await persist())) return toast({ tone: "error", message: saveError || "Guarda los cambios antes de enviar." });
    if (!(await confirm({ title: "¿Enviar ahora?", message: `Se enviará «${d.subject || "sin asunto"}» a ${count ?? "las"} ${count === 1 ? "persona" : "personas"} con correo y consentimiento. No se puede deshacer.`, confirmLabel: "Enviar ahora" }))) return;
    setBusy("send");
    try {
      const r = await post("send");
      toast({ tone: "success", message: `Enviando a ${String(r.recipients ?? "")} personas. Los que falten salen en los próximos minutos.` });
      router.push("/crm/campanas?tab=correos");
      router.refresh();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo enviar." });
    } finally {
      setBusy(null);
    }
  }

  async function scheduleAt(at: string) {
    if (save !== "saved" && !(await persist())) return;
    setBusy("schedule");
    try {
      await post("send", { at: new Date(at).toISOString() });
      toast({ tone: "success", message: "Campaña programada." });
      router.push("/crm/campanas?tab=correos");
      router.refresh();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo programar." });
    } finally {
      setBusy(null);
      setSchedule(false);
    }
  }

  async function saveTemplate() {
    setBusy("template");
    try {
      const res = await fetch("/api/crm/email/templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: d.name, subject: d.subject, design: d.design }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo guardar.");
      toast({ tone: "success", message: "Guardado en Plantillas." });
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  }

  const width = device === "mobile" ? 375 : d.design.styles.width + 64;
  const [status, tone] = STATUS[campaign.status];

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[#f5f8fa]">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-200/80 bg-white px-3 sm:px-4">
        <Link href="/crm/campanas?tab=correos" className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[13px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900">
          <ArrowLeft className="h-4 w-4" /> Campañas
        </Link>
        <span className="h-6 w-px bg-slate-200" />
        <input
          value={d.name}
          disabled={!editable}
          onChange={(e) => commit({ name: e.target.value }, "name")}
          maxLength={100}
          aria-label="Nombre de la campaña"
          className="min-w-0 max-w-[280px] flex-1 truncate rounded-lg bg-transparent px-2 py-1 font-display text-[16px] font-bold text-slate-900 outline-none hover:bg-slate-50 focus:bg-slate-50 focus:ring-2 focus:ring-accent/20 disabled:hover:bg-transparent"
        />
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">Difusión</span>
        <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", tone)}>{status}</span>
        {editable ? (
          <span className="hidden items-center gap-1 text-[12px] text-slate-500 md:inline-flex" role="status">
            {save === "saving" ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Guardando…
              </>
            ) : save === "saved" ? (
              <>
                <Check className="h-3.5 w-3.5 text-success" /> Guardado
              </>
            ) : save === "error" ? (
              <span className="max-w-[240px] truncate text-red-600">No se guardó: {saveError}</span>
            ) : (
              "Sin guardar"
            )}
          </span>
        ) : null}
        <div className="ml-auto flex items-center gap-1.5">
          <button type="button" className={btnClass("quiet", "sm", "!h-9")} onClick={() => setPreview(true)}>
            <Eye className="h-4 w-4" strokeWidth={1.9} /> Vista previa y prueba
          </button>
          {editable ? (
            <>
              <button type="button" className={btnClass("ghost", "sm", "!h-9")} disabled={busy === "template"} onClick={() => void saveTemplate()} title="Guardar el diseño como plantilla">
                <Save className="h-4 w-4" strokeWidth={1.9} /> Plantilla
              </button>
              <div className="relative">
                <button type="button" className={btnClass("quiet", "sm", "!h-9")} onClick={() => setSchedule((v) => !v)} aria-expanded={schedule}>
                  <CalendarClock className="h-4 w-4" strokeWidth={1.9} /> Programar
                </button>
                {schedule ? <SchedulePopover busy={busy === "schedule"} onPick={(at) => void scheduleAt(at)} onClose={() => setSchedule(false)} /> : null}
              </div>
              <SendButton audience={d.audience} busy={busy === "send"} onSend={(n) => void sendNow(n)} />
            </>
          ) : null}
        </div>
      </header>

      {!editable && campaign.status !== "draft" ? <ReadOnlyBar campaign={campaign} /> : null}

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Barra del lienzo */}
          <div className="flex h-11 shrink-0 items-center justify-center gap-1 border-b border-slate-200/70 bg-white/70 px-3 backdrop-blur">
            <button type="button" aria-label="Deshacer" disabled={!past.current.length || !editable} onClick={undo} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30">
              <Undo2 className="h-4 w-4" />
            </button>
            <button type="button" aria-label="Rehacer" disabled={!future.current.length || !editable} onClick={redo} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30">
              <Redo2 className="h-4 w-4" />
            </button>
            <span className="mx-1.5 h-5 w-px bg-slate-200" />
            <button type="button" aria-label="Alejar" onClick={() => setZoom((z) => Math.max(50, z - 10))} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-11 text-center text-[12.5px] tabular-nums text-slate-600">{zoom}%</span>
            <button type="button" aria-label="Acercar" onClick={() => setZoom((z) => Math.min(130, z + 10))} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
              <Plus className="h-4 w-4" />
            </button>
            <span className="mx-1.5 h-5 w-px bg-slate-200" />
            <div className="flex rounded-lg bg-slate-100 p-0.5">
              {(
                [
                  ["desktop", MonitorSmartphone, "Escritorio"],
                  ["mobile", Smartphone, "Celular"],
                ] as const
              ).map(([v, Icon, label]) => (
                <button key={v} type="button" aria-pressed={device === v} aria-label={label} onClick={() => setDevice(v)} className={cn("grid h-7 w-8 place-items-center rounded-md transition", device === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}>
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
            <span className="mx-1.5 h-5 w-px bg-slate-200" />
            <VariablesMenu />
          </div>

          {/* Lienzo */}
          <div className="min-h-0 flex-1 overflow-auto" style={{ background: d.design.styles.pageBg }} onClick={() => setSelected(null)}>
            <div className="mx-auto origin-top py-8 transition-[width] duration-300" style={{ width, transform: `scale(${zoom / 100})` }}>
              <div className="rounded-[18px] px-8 py-7 shadow-[0_20px_50px_-30px_rgba(13,27,42,.45)]" style={{ background: d.design.styles.bodyBg }} onClick={(e) => e.stopPropagation()}>
                {blocks.length ? null : (
                  <DropZone index={0} over={over} setOver={setOver} onDrop={onDropAt} big editable={editable} />
                )}
                {blocks.map((b, i) => (
                  <div key={b.id}>
                    <DropZone index={i} over={over} setOver={setOver} onDrop={onDropAt} editable={editable} />
                    <div
                      draggable={editable}
                      onDragStart={(e) => e.dataTransfer.setData(MIME, JSON.stringify({ move: b.id }))}
                      onClick={() => editable && setSelected(b.id)}
                      className={cn(
                        "zs-in group/blk relative rounded-lg outline-2 outline-offset-4 transition-[outline-color]",
                        editable && "cursor-pointer hover:outline hover:outline-dashed hover:outline-accent/50",
                        selected === b.id && "outline outline-accent",
                      )}
                    >
                      {/* HTML del mismo renderizador del envío: todo el texto viene escapado. */}
                      <div className="pointer-events-none" dangerouslySetInnerHTML={{ __html: renderBlock(b, renderCtx, d.design.styles) }} />
                      {editable && selected === b.id ? (
                        <div className="absolute -right-2 -top-3 flex items-center gap-0.5 rounded-lg border border-slate-200 bg-white p-0.5 shadow-sm" onClick={(e) => e.stopPropagation()}>
                          <span className="px-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-accent-strong">{BLOCK_LABEL[b.type]}</span>
                          <IconBtn label="Subir" onClick={() => moveBlock(b.id, -1)} icon={ArrowUp} />
                          <IconBtn label="Bajar" onClick={() => moveBlock(b.id, 1)} icon={ArrowDown} />
                          <IconBtn label="Duplicar" onClick={() => setBlocks([...blocks.slice(0, i + 1), { ...structuredClone(b), id: newBlock(b.type).id }, ...blocks.slice(i + 1)])} icon={Copy} />
                          <IconBtn label="Eliminar" danger onClick={() => (setBlocks(blocks.filter((x) => x.id !== b.id)), setSelected(null))} icon={Trash2} />
                        </div>
                      ) : null}
                    </div>
                  </div>
                ))}
                {blocks.length ? <DropZone index={blocks.length} over={over} setOver={setOver} onDrop={onDropAt} editable={editable} /> : null}
              </div>
              <p className="mt-4 text-center text-[12px] text-slate-500">Al pie va siempre el enlace para dejar de recibir correos.</p>
            </div>
          </div>
        </div>

        {/* Panel derecho */}
        <aside className="flex h-full w-[340px] shrink-0 flex-col border-l border-slate-200/80 bg-white">
          {sel && editable ? (
            <>
              <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5">
                <span className="grid h-10 w-10 place-items-center rounded-[12px] bg-accent-mist text-accent-strong">
                  {(() => {
                    const Icon = BLOCK_ICON[sel.type];
                    return <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />;
                  })()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-400">Bloque</p>
                  <p className="font-display text-[15px] font-bold text-slate-900">{BLOCK_LABEL[sel.type]}</p>
                </div>
                <button type="button" aria-label="Cerrar" onClick={() => setSelected(null)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div key={sel.id} className="zs-in min-h-0 flex-1 overflow-y-auto px-4 py-4">
                <BlockFields block={sel} styles={d.design.styles} onChange={(nb) => setBlocks(blocks.map((x) => (x.id === nb.id ? nb : x)), `blk:${nb.id}`)} />
              </div>
            </>
          ) : (
            <>
              <div className="px-4 pt-4">
                <p className="mb-3 font-display text-[15px] font-bold text-slate-900">Editor del correo</p>
                <PanelTabs label="Panel del editor" value={tab} onChange={setTab} tabs={[{ id: "elements", label: "Elementos" }, { id: "styles", label: "Estilos" }, { id: "settings", label: "Ajustes" }]} />
              </div>
              <div key={tab} className="zs-in min-h-0 flex-1 overflow-y-auto px-4 pb-6">
                {tab === "elements" ? (
                  <>
                    <p className="mb-3 text-[11.5px] text-slate-400">Haz clic o arrastra un elemento al correo.</p>
                    <Section title="Contenido">
                      <ElementGrid types={CONTENT} disabled={!editable} onAdd={addBlock} />
                    </Section>
                    <Section title="Diseño">
                      <ElementGrid types={LAYOUT} disabled={!editable} onAdd={addBlock} />
                    </Section>
                  </>
                ) : null}
                {tab === "styles" ? <fieldset disabled={!editable}><StyleFields styles={d.design.styles} onChange={(styles) => commit({ design: { ...d.design, styles } }, "styles")} /></fieldset> : null}
                {tab === "settings" ? <SettingsTab d={d} editable={editable} onChange={(p, k) => commit(p, k)} /> : null}
              </div>
            </>
          )}
        </aside>
      </div>

      {preview ? <Preview design={d.design} ctx={renderCtx} preheader={d.preheader} subject={d.subject} campaignId={campaign.id} onClose={() => setPreview(false)} /> : null}
    </div>
  );
}

function IconBtn({ label, onClick, icon: Icon, danger }: { label: string; onClick: () => void; icon: LucideIcon; danger?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={cn("grid h-6 w-6 place-items-center rounded-md text-slate-500 hover:bg-slate-100", danger ? "hover:text-red-600" : "hover:text-slate-900")}>
      <Icon className="h-3.5 w-3.5" />
    </button>
  );
}

function DropZone({ index, over, setOver, onDrop, big, editable }: { index: number; over: number | null; setOver: (i: number | null) => void; onDrop: (e: DragEvent, i: number) => void; big?: boolean; editable: boolean }) {
  if (!editable) return null;
  const active = over === index;
  return (
    <div
      onDragOver={(e) => (e.preventDefault(), setOver(index))}
      onDragLeave={() => setOver(null)}
      onDrop={(e) => onDrop(e, index)}
      className={cn("transition-all duration-150", big ? "grid h-40 place-items-center rounded-xl border-2 border-dashed text-[13px] text-slate-400" : "h-2", active ? (big ? "border-accent bg-accent-mist/40" : "my-1 h-10 rounded-lg border-2 border-dashed border-accent bg-accent-mist/40") : big ? "border-slate-200" : "")}
    >
      {big ? "Arrastra un elemento aquí o haz clic en uno del panel" : null}
    </div>
  );
}

function ElementGrid({ types, onAdd, disabled }: { types: BlockType[]; onAdd: (t: BlockType) => void; disabled: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-1.5">
      {types.map((t, i) => {
        const Icon = BLOCK_ICON[t];
        return (
          <button
            key={t}
            type="button"
            disabled={disabled}
            draggable={!disabled}
            onDragStart={(e) => e.dataTransfer.setData(MIME, JSON.stringify({ type: t }))}
            onClick={() => onAdd(t)}
            className="zs-row-in flex cursor-grab items-center gap-2 rounded-[12px] border border-slate-200/80 bg-white px-2.5 py-2.5 text-left text-[12.5px] font-semibold text-slate-700 transition hover:-translate-y-px hover:border-accent/60 hover:shadow-[0_8px_18px_-14px_rgba(13,27,42,.5)] active:cursor-grabbing disabled:opacity-50"
            style={{ "--k": i } as CSSProperties}
          >
            <Icon className="h-4 w-4 shrink-0 text-accent-strong" strokeWidth={1.9} /> {BLOCK_LABEL[t]}
          </button>
        );
      })}
    </div>
  );
}

function VariablesMenu() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button type="button" aria-label="Variables" title="Variables" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">
        <Code2 className="h-4 w-4" />
      </button>
      {open ? (
        <div className="zs-in absolute left-1/2 top-10 z-10 w-60 -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
          {EMAIL_VARIABLES.map(({ token: v, hint }) => (
            <button
              key={v}
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(v).catch(() => null);
                toast({ tone: "success", message: `${v} copiado. Pégalo en un texto.` });
                setOpen(false);
              }}
              className="flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-50"
            >
              <span className="font-mono text-[12.5px] text-slate-900">{v}</span>
              <span className="text-[11.5px] text-slate-500">{hint}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function useAudienceCount(audience: Draft["audience"]) {
  const [state, setState] = useState<{ count: number | null; lists: Array<{ id: string; name: string }>; loading: boolean }>({ count: null, lists: [], loading: true });
  const key = JSON.stringify(audience);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    const t = window.setTimeout(() => {
      fetch("/api/crm/email/audience", { method: "POST", headers: { "Content-Type": "application/json" }, body: key })
        .then((r) => r.json())
        .then((j: { ok?: boolean; item?: { count: number; lists: Array<{ id: string; name: string }> } }) => alive && j.ok && j.item && setState({ count: j.item.count, lists: j.item.lists, loading: false }))
        .catch(() => alive && setState((s) => ({ ...s, loading: false })));
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [key]);
  return state;
}

function SettingsTab({ d, editable, onChange }: { d: Draft; editable: boolean; onChange: (p: Partial<Draft>, key?: string) => void }) {
  const { count, lists, loading } = useAudienceCount(d.audience);
  const [tag, setTag] = useState("");
  return (
    <fieldset disabled={!editable} className="flex flex-col gap-1">
      <Section title="Correo">
        <div className="flex flex-col gap-3">
          <Field label={`Asunto (${d.subject.length}/150)`}>
            <input className={crmInput} maxLength={150} value={d.subject} placeholder="Ej.: {{nombre}}, tenemos horas esta semana" onChange={(e) => onChange({ subject: e.target.value }, "subject")} />
          </Field>
          <Field label={`Texto de vista previa (${d.preheader.length}/150)`} hint="Lo que se lee junto al asunto en la bandeja de entrada">
            <input className={crmInput} maxLength={150} value={d.preheader} onChange={(e) => onChange({ preheader: e.target.value }, "preheader")} />
          </Field>
        </div>
      </Section>
      <Section title="Audiencia">
        <div className="flex flex-col gap-3">
          <Field label="Lista de Contactos">
            <select className={crmInput} value={d.audience.list} onChange={(e) => onChange({ audience: { ...d.audience, list: e.target.value } })}>
              {lists.length ? null : <option value={d.audience.list}>Cargando listas…</option>}
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Solo con estas etiquetas (opcional)">
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5">
              {d.audience.tags.map((t) => (
                <span key={t} className="inline-flex items-center gap-1 rounded-full bg-accent-mist px-2 py-0.5 text-[12px] font-medium text-accent-strong">
                  {t}
                  <button type="button" aria-label={`Quitar ${t}`} onClick={() => onChange({ audience: { ...d.audience, tags: d.audience.tags.filter((x) => x !== t) } })}>
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <input
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && tag.trim()) {
                    e.preventDefault();
                    if (!d.audience.tags.includes(tag.trim())) onChange({ audience: { ...d.audience, tags: [...d.audience.tags, tag.trim().slice(0, 40)].slice(0, 10) } });
                    setTag("");
                  }
                }}
                placeholder="Escribe y presiona Enter"
                className="min-w-[120px] flex-1 bg-transparent px-1 text-[13px] outline-none"
              />
            </div>
          </Field>
          <div className="rounded-[14px] bg-slate-50 px-3.5 py-3">
            <p className="font-display text-[24px] font-bold leading-none text-slate-900">{loading ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : count ?? "—"}</p>
            <p className="mt-1 text-[12px] text-slate-500">personas recibirán este correo: tienen correo y aceptaron comunicaciones (sin repetir).</p>
          </div>
        </div>
      </Section>
      <Section title="Envío">
        <ul className="flex flex-col gap-1.5 text-[12.5px] text-slate-600">
          <li>· Sale por lotes de 25 con una pausa entre correos.</li>
          <li>· Cada correo lleva su enlace de baja; quien se da de baja no vuelve a recibir.</li>
          <li>· Se cuentan aperturas y clics (las aperturas son aproximadas: algunos correos bloquean imágenes).</li>
        </ul>
      </Section>
    </fieldset>
  );
}

function SendButton({ audience, busy, onSend }: { audience: Draft["audience"]; busy: boolean; onSend: (n: number | null) => void }) {
  const { count } = useAudienceCount(audience);
  return (
    <button type="button" className={btnClass("primary", "sm", "!h-9")} disabled={busy} onClick={() => onSend(count)}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" strokeWidth={2} />} Enviar ahora
    </button>
  );
}

function SchedulePopover({ busy, onPick, onClose }: { busy: boolean; onPick: (at: string) => void; onClose: () => void }) {
  const [at, setAt] = useState("");
  return (
    <div className="zs-in absolute right-0 top-11 z-10 w-72 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xl">
      <p className="mb-2 text-[13px] font-semibold text-slate-900">Programar envío</p>
      <DateField withTime value={at} onChange={setAt} allowClear={false} aria-label="Fecha y hora del envío" />
      <p className="mt-2 text-[11.5px] text-slate-500">La lista de destinatarios se calcula al momento de enviar.</p>
      <div className="mt-3 flex justify-end gap-1.5">
        <button type="button" className={btnClass("ghost", "sm", "!h-8")} onClick={onClose}>
          Cancelar
        </button>
        <button type="button" className={btnClass("primary", "sm", "!h-8")} disabled={!at || busy} onClick={() => onPick(at)}>
          {busy ? "Programando…" : "Programar"}
        </button>
      </div>
    </div>
  );
}

function ReadOnlyBar({ campaign: c }: { campaign: EmailCampaignDto }) {
  const s = c.stats;
  const pct = (n: number) => (s.delivered ? `${Math.round((n / s.delivered) * 100)}%` : "—");
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b border-slate-200/70 bg-white px-4 py-2.5 text-[12.5px] text-slate-600">
      <span>
        {c.status === "scheduled" && c.scheduledAt ? `Programada para el ${new Date(c.scheduledAt).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" })}. Cancélala en la lista para editarla.` : "Esta campaña ya salió: para cambiarla, duplícala desde la lista."}
      </span>
      {c.status !== "scheduled" ? (
        <span className="flex gap-4 tabular-nums">
          <span>
            <b className="text-slate-900">{s.delivered}</b>/{s.recipients} entregados
          </span>
          <span>
            <b className="text-slate-900">{pct(s.opened)}</b> aperturas
          </span>
          <span>
            <b className="text-slate-900">{pct(s.clicked)}</b> clics
          </span>
          <span>
            <b className="text-slate-900">{s.unsubscribed}</b> bajas
          </span>
        </span>
      ) : null}
    </div>
  );
}

function Preview({ design, ctx, preheader, subject, campaignId, onClose }: { design: EmailDesign; ctx: RenderContext; preheader: string; subject: string; campaignId: string; onClose: () => void }) {
  const toast = useToast();
  const [device, setDevice] = useState<"desktop" | "mobile" | "whatsapp">("desktop");
  const [sending, setSending] = useState(false);
  // Vista por canal: el mismo contenido como mensaje de WhatsApp (imagen principal + texto, sin diseño).
  const whatsapp = useMemo(() => {
    const img = design.blocks.find((b) => b.type === "image" && safeUrl(b.url));
    return { image: img && img.type === "image" ? safeUrl(img.url) : null, text: renderText(design, { ...ctx, unsubscribeUrl: undefined }) };
  }, [design, ctx]);
  const html = useMemo(() => renderEmail(design, { ...ctx, preheader, unsubscribeUrl: "#" }), [design, ctx, preheader]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  async function test() {
    setSending(true);
    try {
      const res = await fetch(`/api/crm/email/${campaignId}/test`, { method: "POST" });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; item?: { to?: string } } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo enviar la prueba.");
      toast({ tone: "success", message: `Prueba enviada a ${j.item?.to ?? "tu correo"}.` });
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo enviar la prueba." });
    } finally {
      setSending(false);
    }
  }
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="zs-in flex h-[min(860px,92vh)] w-[min(980px,96vw)] flex-col overflow-hidden rounded-[22px] bg-white shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Vista previa del correo">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-semibold text-slate-900">{subject || "Sin asunto"}</p>
            <p className="truncate text-[12px] text-slate-500">{preheader || "Sin texto de vista previa"} · así lo verá «María José»</p>
          </div>
          <div className="flex rounded-lg bg-slate-100 p-0.5">
            {(["desktop", "mobile", "whatsapp"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={device === v} onClick={() => setDevice(v)} className={cn("rounded-md px-2.5 py-1 text-[12px] font-medium", device === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500")}>
                {v === "desktop" ? "Correo · escritorio" : v === "mobile" ? "Correo · celular" : "WhatsApp"}
              </button>
            ))}
          </div>
          <button type="button" className={btnClass("primary", "sm", "!h-9")} disabled={sending} onClick={() => void test()}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviarme una prueba
          </button>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-xl text-slate-400 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex min-h-0 flex-1 justify-center overflow-auto bg-slate-100 p-5">
          {device === "whatsapp" ? (
            <div className="flex h-fit w-[390px] max-w-full flex-col gap-2 rounded-xl bg-[#e5ddd5] p-4 shadow-sm">
              <p className="self-center rounded-md bg-white/80 px-2 py-0.5 text-[11px] text-slate-500">Así se vería por WhatsApp: sin colores ni botones del diseño</p>
              <div className="max-w-[85%] self-start overflow-hidden rounded-lg rounded-tl-none bg-white text-[13.5px] leading-relaxed text-slate-800 shadow-sm">
                {whatsapp.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={whatsapp.image} alt="" className="block max-h-72 w-full object-cover" />
                ) : null}
                <p className="whitespace-pre-wrap px-2.5 py-2">{whatsapp.text || "Sin texto"}</p>
              </div>
            </div>
          ) : (
            <iframe title="Vista previa" sandbox="" srcDoc={html} className="h-full rounded-xl border border-slate-200 bg-white shadow-sm transition-[width] duration-300" style={{ width: device === "mobile" ? 390 : "100%" }} />
          )}
        </div>
      </div>
    </div>
  );
}
