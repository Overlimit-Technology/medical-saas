"use client";

/**
 * Configuración del CRM: lo que se conecta y se decide una vez (integraciones, canales, etapas, campos,
 * plantillas, asignación). Las pantallas de trabajo del CRM (interesados, conversaciones…) no van aquí.
 * Cada sección tiene su estado real; lo que todavía no tiene backend sale como "Próximamente" con lo que falta.
 */
import Link from "next/link";
import WhatsAppUsageCard from "@/presentation/messaging/WhatsAppUsageCard";
import { useEffect, useState, type ReactNode } from "react";
import { EyeOff, Facebook, FlaskConical, GitBranch, Globe, Megaphone, MessageSquareText, Moon, Plug, Radio, RotateCcw, Send, Sparkles, Tags, UserCheck, type LucideIcon } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { CHANNEL_LABELS } from "@/domain/leads/entities/Lead";
import ChannelsSettings from "@/presentation/messaging/settings/ChannelsSettings";
import { usePrivateMode } from "../PrivateMode";
import { Field, Switch, crmInput } from "../ui";
import SettingsHub, { type SettingItem } from "@/presentation/settings/SettingsHub";
import { PageHead, View } from "@/presentation/ui/zs";
import { CRM_SETTINGS_SECTIONS, type CrmSettingsSection } from "./secciones";

type Quiet = { quietStart: string | null; quietEnd: string | null; dailyDigest: boolean };
type SectionId = CrmSettingsSection;
type Conn = { id: string; channel: "WHATSAPP" | "INSTAGRAM" | "MESSENGER"; status: string; displayPhoneNumber: string | null; verifiedName: string | null; pageName: string | null; instagramUsername: string | null; label?: string | null; isDefault?: boolean };

const SECTIONS: Array<{ id: SectionId; label: string; hint: string; icon: LucideIcon }> = [
  { id: "integraciones", label: "Integraciones", hint: "Meta, WhatsApp, Google y correo", icon: Plug },
  { id: "anuncios", label: "Campañas de anuncios", hint: "Meta Ads y Google Ads", icon: Megaphone },
  { id: "canales", label: "Canales y números", hint: "Números y páginas que traen leads", icon: Radio },
  { id: "etapas", label: "Pipelines y etapas", hint: "Embudos, etapas y orden", icon: GitBranch },
  { id: "campos", label: "Campos y etiquetas", hint: "Datos propios, etiquetas y orígenes", icon: Tags },
  { id: "plantillas", label: "Plantillas y respuestas", hint: "Mensajes de WhatsApp, correo y rápidas", icon: MessageSquareText },
  { id: "ia", label: "Asistente IA", hint: "Lo que sabe la IA de tu sede y tu sitio web", icon: Sparkles },
  { id: "asignacion", label: "Asignación y avisos", hint: "Horas de silencio y a quién llega cada lead", icon: UserCheck },
  { id: "general", label: "General", hint: "Modo privado y horarios", icon: EyeOff },
];

function SectionHead({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="font-display text-[20px] font-bold text-slate-900">{title}</h2>
      <p className="max-w-2xl text-[13px] leading-relaxed text-slate-500">{text}</p>
    </div>
  );
}

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-[18px] border border-slate-200/70 bg-white p-5 ${className}`}>{children}</div>;
}

/** Algo que todavía no tiene backend: se deja visible con lo que falta, sin botones que no hacen nada. */
function ComingSoon({ title, text, need }: { title: string; text: string; need: string[] }) {
  return (
    <div className="flex flex-col gap-3 rounded-[18px] border border-dashed border-slate-300 bg-slate-50/60 p-5">
      <div className="flex items-center gap-2">
        <span className="font-display text-[15px] font-bold text-slate-900">{title}</span>
        <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">Próximamente</span>
      </div>
      <p className="text-[13px] leading-relaxed text-slate-500">{text}</p>
      <div>
        <p className="text-[12px] font-semibold text-slate-600">Para conectarla falta:</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[12.5px] text-slate-500">
          {need.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function LinkRow({ title, text, href }: { title: string; text: string; href: string }) {
  return (
    <Link href={href} className="group flex items-center gap-3 rounded-[16px] border border-slate-200/70 bg-white px-4 py-3 transition hover:border-slate-300 hover:shadow-[0_14px_28px_-20px_rgba(13,27,42,.45)]">
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-semibold text-slate-900">{title}</span>
        <span className="block text-[12px] text-slate-500">{text}</span>
      </span>
      <span className="text-[12.5px] font-semibold text-slate-500 group-hover:text-slate-900">Abrir →</span>
    </Link>
  );
}

function IntegracionesSection() {
  return (
    <div className="flex flex-col gap-5">
      <SectionHead title="Integraciones" text="Conecta las cuentas de Meta y Google. Cada una muestra su estado y tiene botones para conectar, reconectar o desconectar." />
      <ChannelsSettings />
      <div className="grid gap-4 md:grid-cols-2">
        <ComingSoon
          title="Google Calendar y Google Ads"
          text="Sincronizar citas con Google Calendar y medir anuncios de Google Ads desde el CRM."
          need={["Registrar la app en Google Cloud (OAuth) y revisar la pantalla de consentimiento", "Variables GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en Vercel", "Para Ads: token de desarrollador de Google Ads y la cuenta vinculada"]}
        />
        <ComingSoon
          title="Correo de envío"
          text="Elegir el dominio y la cuenta desde la que salen los correos de campañas y flujos, sin tocar variables."
          need={["Guardar la clave de Resend por sede (hoy va por variables de entorno)", "Verificar el dominio de envío en Resend", "El webhook de rebotes en /api/webhooks/resend"]}
        />
      </div>
    </div>
  );
}

function CanalesSection() {
  const [rows, setRows] = useState<Conn[] | null>(null);
  useEffect(() => {
    fetch("/api/meta/connection", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; connections?: Conn[] }) => setRows(j.ok && j.connections ? j.connections : []))
      .catch(() => setRows([]));
  }, []);
  const label = (c: Conn) => (c.channel === "WHATSAPP" ? [c.label, c.displayPhoneNumber ?? "Sin número"].filter(Boolean).join(" · ") + (c.isDefault ? " (por defecto)" : "") : c.channel === "INSTAGRAM" ? `@${c.instagramUsername ?? "cuenta"}` : c.pageName ?? "Página");
  return (
    <div className="flex flex-col gap-5">
      <SectionHead title="Canales y números" text="Los números de WhatsApp y las páginas o cuentas por donde entran los leads." />
      <Panel className="!p-4">
        <WhatsAppUsageCard />
      </Panel>
      {rows === null ? (
        <p className="text-[13px] text-slate-400">Cargando…</p>
      ) : rows.filter((c) => c.status === "CONNECTED").length === 0 ? (
        <Panel className="flex flex-col items-start gap-2">
          <p className="font-display text-[15px] font-bold text-slate-900">Conecta tu WhatsApp para empezar a recibir mensajes</p>
          <p className="text-[13px] text-slate-500">Cuando un número o una página esté conectada, aparecerá aquí con su estado.</p>
          <Link href="/crm/ajustes/integraciones" className="text-[13px] font-semibold text-accent-strong">Ir a Integraciones</Link>
        </Panel>
      ) : (
        <ul className="flex flex-col gap-2">
          {rows
            .filter((c) => c.status === "CONNECTED")
            .map((c) => (
              <li key={c.id}>
                <Panel className="flex items-center gap-3 !p-4">
                  <span className="grid h-9 w-9 place-items-center rounded-[12px] bg-slate-100 text-slate-500">{c.channel === "WHATSAPP" ? <Radio className="h-4 w-4" /> : <Facebook className="h-4 w-4" />}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-semibold text-slate-900">{label(c)}</span>
                    <span className="block text-[12px] text-slate-500">{c.verifiedName ?? CHANNEL_LABELS_BY_CHANNEL[c.channel]}</span>
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11.5px] font-semibold text-emerald-700">Conectado</span>
                </Panel>
              </li>
            ))}
        </ul>
      )}
      <LinkRow
        title="Números de WhatsApp de la sede"
        text="Cada sede puede tener varios números con nombre (Recepción, Kine). Los avisos salen del número por defecto y la bandeja responde por el número que recibió el mensaje."
        href="/crm/ajustes/canales"
      />
      <LinkRow
        title="Formularios de Lead Ads (Meta)"
        text="Lo que llena la gente en los anuncios de Facebook e Instagram llega a Interesados: elige embudo, etapa, responsable y dónde se guarda cada respuesta."
        href="/crm/ajustes/lead-ads"
      />
    </div>
  );
}

const CHANNEL_LABELS_BY_CHANNEL: Record<Conn["channel"], string> = { WHATSAPP: "WhatsApp Business", INSTAGRAM: "Instagram", MESSENGER: "Messenger" };

function EtapasSection() {
  return (
    <div className="flex flex-col gap-5">
      <SectionHead title="Pipelines y etapas" text="Los embudos y sus etapas: qué se llama cada una, en qué orden van y qué probabilidad tienen de cerrar." />
      <LinkRow title="Editor de embudos y etapas" text="Crear, renombrar, ordenar y eliminar etapas. Está junto al tablero de Interesados." href="/crm/interesados" />
      <Panel>
        <p className="text-[13px] text-slate-500">Cada etapa puede tener su probabilidad (para el pronóstico) y su color. Un embudo con interesados no se puede borrar.</p>
      </Panel>
    </div>
  );
}

function CamposSection() {
  return (
    <div className="flex flex-col gap-5">
      <SectionHead title="Campos y etiquetas" text="Datos propios de cada contacto, etiquetas y de dónde llega cada persona." />
      <div className="grid gap-3 md:grid-cols-2">
        <LinkRow title="Campos personalizados" text="Datos propios para cada contacto (Contactos › Campos)" href="/crm/contactos" />
        <LinkRow title="Etiquetas" text="Etiquetas para segmentar y para las automatizaciones" href="/crm/contactos" />
      </div>
      <Panel>
        <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-slate-500">Orígenes del lead</p>
        <ul className="flex flex-wrap gap-2">
          {Object.entries(CHANNEL_LABELS).map(([k, v]) => (
            <li key={k} className="rounded-full border border-slate-200 px-3 py-1 text-[12.5px] text-slate-700">{v}</li>
          ))}
        </ul>
        <p className="mt-3 text-[12px] text-slate-400">Los orígenes son fijos por ahora; agregar uno nuevo necesita una regla del sistema.</p>
      </Panel>
    </div>
  );
}

function PlantillasSection() {
  return (
    <div className="flex flex-col gap-5">
      <SectionHead title="Plantillas y respuestas" text="Los mensajes que se repiten: correos, plantillas de WhatsApp, respuestas rápidas y respuestas automáticas." />
      <div className="grid gap-3 md:grid-cols-2">
        <LinkRow title="Plantillas de correo" text="Campañas › Plantillas" href="/crm/campanas?tab=plantillas" />
        <LinkRow title="Respuestas rápidas" text="Se usan con «/» en el compositor de Conversaciones" href="/crm/conversaciones" />
        <LinkRow title="Respuestas automáticas" text="Palabras clave y horario fuera de atención en la bandeja" href="/crm/ajustes/respuestas" />
      </div>
      <Panel>
        <p className="text-[13px] text-slate-500">Las plantillas de WhatsApp se aprueban en Meta; el estado de cada una aparece en Integraciones, dentro de WhatsApp Business.</p>
      </Panel>
    </div>
  );
}

type WebsiteStatus = { websiteUrl: string | null; readUrl: string | null; readAt: string | null; chars: number; preview: string };

/** IA08 e IA12 (F-070, F-074): lo que la IA usa para sugerir respuestas y en el asistente de reserva. */
function IaSection() {
  const toast = useToast();
  const [data, setData] = useState<{ context: string; website: WebsiteStatus } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await fetch("/api/ai/clinic-knowledge", { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; context?: string; website?: WebsiteStatus } | null;
      if (!res.ok || !j?.ok || !j.website) throw new Error(j?.error || "No se pudo cargar.");
      setData({ context: j.context ?? "", website: j.website });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo cargar.");
    }
  }
  useEffect(() => {
    void load();
  }, []);

  async function run(method: "POST" | "DELETE") {
    setBusy(true);
    try {
      const res = await fetch("/api/ai/clinic-knowledge", { method });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; pages?: number } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo completar.");
      toast({ tone: "success", message: method === "POST" ? `Sitio leído: ${j.pages ?? 1} ${j.pages === 1 ? "página" : "páginas"}.` : "La IA ya no usa el texto del sitio." });
      await load();
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo completar." });
    } finally {
      setBusy(false);
    }
  }

  const w = data?.website;
  const readAt = w?.readAt ? new Date(w.readAt).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago" }) : null;
  return (
    <div className="flex flex-col gap-5">
      <SectionHead
        title="Asistente IA"
        text="La IA usa estos datos para sugerir respuestas en Conversaciones, en la reserva en línea y, si lo enciendes, en el chat del sitio. Son datos públicos de la sede: nunca recibe la ficha ni los datos de pacientes. En Conversaciones, recepción revisa cada sugerencia antes de enviarla."
      />
      {error ? <Panel><p className="text-[13px] text-rose-600">{error}</p></Panel> : null}
      <Panel className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-accent-mist text-accent-strong"><Globe className="h-5 w-5" strokeWidth={1.9} /></span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-[15px] font-bold text-slate-900">Tu sitio web</p>
            <p className="text-[13px] leading-relaxed text-slate-500">
              {!w ? "Cargando…" : !w.websiteUrl ? "Todavía no hay un sitio web en los datos de la sede." : readAt ? `Leído el ${readAt} (${w.chars.toLocaleString("es-CL")} caracteres de ${w.readUrl?.replace(/^https?:\/\//, "")}).` : `${w.websiteUrl.replace(/^https?:\/\//, "")} todavía no se ha leído.`}
            </p>
            <p className="mt-1 text-[12px] text-slate-400">Se lee la portada y hasta 4 páginas del mismo sitio (servicios, precios, contacto…). Vuelve a leerlo cuando cambies tu web.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {w?.websiteUrl ? (
            <button type="button" disabled={busy} onClick={() => void run("POST")} className="inline-flex h-9 items-center rounded-full bg-accent px-4 text-[13px] font-bold text-ink transition hover:brightness-95 disabled:opacity-60">
              {busy ? "Leyendo…" : readAt ? "Volver a leer" : "Leer mi sitio web"}
            </button>
          ) : null}
          {w?.chars ? (
            <button type="button" disabled={busy} onClick={() => void run("DELETE")} className="inline-flex h-9 items-center rounded-full border border-slate-200 px-4 text-[13px] font-semibold text-slate-600 transition hover:border-slate-300 disabled:opacity-60">
              Dejar de usarlo
            </button>
          ) : null}
          <Link href="/configuracion/personalizacion" className="inline-flex h-9 items-center rounded-full px-3 text-[13px] font-semibold text-slate-500 hover:text-slate-900">
            {w?.websiteUrl ? "Cambiar la dirección →" : "Agregar el sitio web →"}
          </Link>
        </div>
      </Panel>
      <div className="grid gap-3 md:grid-cols-2">
        <LinkRow title="Respuestas rápidas" text="La IA también se basa en ellas" href="/crm/conversaciones" />
        <LinkRow title="Tratamientos y precios" text="Configuración › Tratamientos y servicios" href="/configuracion/tratamientos" />
      </div>
      <AssistantLab />
      {data ? (
        <details className="rounded-[18px] border border-slate-200/70 bg-white p-5">
          <summary className="cursor-pointer text-[13.5px] font-semibold text-slate-900">Ver exactamente lo que recibe la IA</summary>
          <pre className="mt-3 max-h-[420px] overflow-auto whitespace-pre-wrap rounded-[12px] bg-slate-50 p-4 font-mono text-[12px] leading-relaxed text-slate-700">{data.context}</pre>
        </details>
      ) : null}
    </div>
  );
}

type LabTurn = { role: "user" | "assistant"; text: string };

/** F-073 · Probar el asistente como si fueras un paciente: no guarda mensajes ni escribe a nadie. */
function AssistantLab() {
  const [turns, setTurns] = useState<LabTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function send() {
    const text = draft.trim();
    if (!text || busy) return;
    const next = [...turns, { role: "user" as const, text }].slice(-12);
    setTurns(next);
    setDraft("");
    setBusy(true);
    try {
      const res = await fetch("/api/ai/assistant-lab", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: next }) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; text?: string; simulated?: boolean; bookingOnline?: boolean } | null;
      if (!res.ok || !j?.ok || !j.text) throw new Error(j?.error || "El asistente no pudo responder.");
      setTurns([...next, { role: "assistant", text: j.text }]);
      setNote(
        j.simulated
          ? "Respuesta simulada: falta la clave de IA en el servidor, así que el asistente no lee lo que escribes."
          : j.bookingOnline
            ? null
            : "La reserva en línea no está activa: el asistente responde, pero no ofrece horas ni enlace."
      );
    } catch (err) {
      setTurns(next);
      setNote(err instanceof Error ? err.message : "El asistente no pudo responder.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel className="flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-accent-mist text-accent-strong"><FlaskConical className="h-5 w-5" strokeWidth={1.9} /></span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[15px] font-bold text-slate-900">Probar el asistente</p>
          <p className="text-[13px] leading-relaxed text-slate-500">
            Escribe como lo haría un paciente («¿cuánto cuesta una limpieza?», «¿tienen hora el jueves en la tarde?») y mira qué respondería en el chat del sitio. Es una prueba: no se guarda ni le llega a nadie.
          </p>
        </div>
        {turns.length ? (
          <button type="button" onClick={() => { setTurns([]); setNote(null); }} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-slate-500 hover:text-slate-900">
            <RotateCcw className="h-4 w-4" aria-hidden /> Empezar de nuevo
          </button>
        ) : null}
      </div>
      {turns.length ? (
        <ol className="flex max-h-[360px] flex-col gap-2 overflow-auto rounded-[14px] bg-slate-50 p-3" aria-live="polite">
          {turns.map((t, i) => (
            <li key={i} className={t.role === "user" ? "self-end max-w-[85%] rounded-[14px] bg-white px-3 py-2 text-[13px] text-slate-800 shadow-sm" : "self-start max-w-[85%] whitespace-pre-wrap rounded-[14px] bg-accent-mist px-3 py-2 text-[13px] text-slate-800"}>
              {t.role === "assistant" ? <span className="mb-0.5 block text-[11px] font-semibold text-accent-strong">Asistente virtual</span> : null}
              {t.text}
            </li>
          ))}
          {busy ? <li className="self-start text-[12px] text-slate-400">El asistente está escribiendo…</li> : null}
        </ol>
      ) : null}
      {note ? <p className="text-[12.5px] text-amber-700">{note}</p> : null}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="sr-only" htmlFor="assistant-lab-input">Mensaje de prueba</label>
        <input id="assistant-lab-input" value={draft} maxLength={300} onChange={(e) => setDraft(e.target.value)} placeholder="Escribe como si fueras un paciente" className={crmInput} />
        <button type="submit" disabled={busy || !draft.trim()} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-accent px-4 text-[13px] font-bold text-ink transition hover:brightness-95 disabled:opacity-60">
          <Send className="h-4 w-4" aria-hidden /> Probar
        </button>
      </form>
    </Panel>
  );
}

function AnunciosSection() {
  return (
    <div className="flex flex-col gap-5">
      <SectionHead title="Campañas de anuncios" text="Medir y revisar los anuncios de Meta y Google: cuánto se gasta y qué leads trae cada campaña." />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-slate-200/70 bg-white p-5">
        <p className="max-w-xl text-[13.5px] leading-relaxed text-slate-600">
          Ya puedes registrar tus campañas de Meta Ads y Google Ads a mano: presupuesto, gasto, impresiones, clics, leads y citas generadas, junto a tus campañas de WhatsApp y correo.
        </p>
        <Link href="/crm/campanas?tab=todas" className="inline-flex h-9 items-center rounded-full bg-accent px-4 text-[13px] font-bold text-ink transition hover:brightness-95">
          Ir a Campañas
        </Link>
      </div>
      <p className="text-[12.5px] text-slate-500">Conexión automática (para no copiar las cifras a mano):</p>
      <div className="grid gap-4 md:grid-cols-2">
        <ComingSoon title="Meta Ads (Facebook e Instagram)" text="Ver campañas, gasto y leads que genera cada anuncio, junto al embudo de Interesados." need={["Permiso de lectura de anuncios en la app de Meta", "Cuenta publicitaria vinculada a la sede", "Sincronizar campañas y gasto en el servidor"]} />
        <ComingSoon title="Google Ads" text="Ver campañas, gasto y clics, y cruzarlos con los interesados que llegan desde Google." need={["Token de desarrollador de Google Ads", "Cuenta de Google Ads vinculada a la sede", "Sincronizar campañas y gasto en el servidor"]} />
      </div>
    </div>
  );
}

function AsignacionSection({ s, busy, save }: { s: Quiet | null; busy: boolean; save: (patch: Partial<Quiet>, msg: string) => Promise<void> }) {
  const quietOn = Boolean(s?.quietStart && s?.quietEnd);
  return (
    <div className="flex flex-col gap-5">
      <SectionHead title="Asignación y avisos" text="Quién recibe los avisos del CRM y en qué horario no molestan." />
      <div className="grid gap-4 md:grid-cols-2">
        <Panel className="flex flex-col gap-4">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-accent-mist text-accent-strong"><Moon className="h-5 w-5" strokeWidth={1.9} /></span>
            <div>
              <p className="font-display text-[15px] font-bold text-slate-900">Horas de silencio</p>
              <p className="text-[12.5px] leading-relaxed text-slate-500">Los correos de las automatizaciones no salen en este horario: esperan a que termine.</p>
            </div>
          </div>
          {s ? (
            <>
              <label className="flex items-center gap-2.5 text-[13px] text-slate-700">
                <Switch checked={quietOn} disabled={busy} onChange={(v) => void save(v ? { quietStart: "21:00", quietEnd: "08:00" } : { quietStart: null, quietEnd: null }, v ? "Horas de silencio activas." : "Horas de silencio desactivadas.")} label="Horas de silencio" />
                {quietOn ? "Activas" : "Desactivadas"}
              </label>
              {quietOn ? (
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Desde">
                    <input className={crmInput} type="time" value={s.quietStart ?? ""} onChange={(e) => e.target.value && void save({ quietStart: e.target.value }, "Horario guardado.")} />
                  </Field>
                  <Field label="Hasta">
                    <input className={crmInput} type="time" value={s.quietEnd ?? ""} onChange={(e) => e.target.value && void save({ quietEnd: e.target.value }, "Horario guardado.")} />
                  </Field>
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-[13px] text-slate-400">Cargando…</p>
          )}
        </Panel>
      </div>
      <ComingSoon
        title="¿A quién llega cada lead nuevo?"
        text="Asignar cada interesado nuevo a una persona, por turno, por etapa o por carga de trabajo."
        need={["Reglas de asignación guardadas por sede", "Un campo de responsable en el interesado que el sistema llene solo", "Avisos en la campana a la persona asignada"]}
      />
    </div>
  );
}

function GeneralSection() {
  const [privateOn, setPrivate] = usePrivateMode();
  return (
    <div className="flex flex-col gap-5">
      <SectionHead title="General" text="Ajustes de este navegador y de la sede." />
      <Panel className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-accent-mist text-accent-strong"><EyeOff className="h-5 w-5" strokeWidth={1.9} /></span>
          <div>
            <p className="font-display text-[15px] font-bold text-slate-900">Modo privado</p>
            <p className="text-[12.5px] leading-relaxed text-slate-500">Difumina nombres, teléfonos, correos y mensajes para compartir pantalla. Pasa el cursor para ver uno. Atajo: Ctrl+Alt+P.</p>
          </div>
        </div>
        <label className="flex items-center gap-2.5 text-[13px] text-slate-700">
          <Switch checked={privateOn} onChange={setPrivate} label="Modo privado" />
          {privateOn ? "Activado en este navegador" : "Desactivado"}
        </label>
        <p data-pii className="rounded-xl bg-slate-50 px-3 py-2 text-[13px] text-slate-700">Ejemplo: María José Pérez · +56 9 1234 5678</p>
      </Panel>
      <LinkRow title="Configuración de la sede" text="Datos de la clínica, horarios, equipo y perfiles" href="/configuracion" />
    </div>
  );
}

export default function AjustesCrm({ seccion, storageKey }: { seccion?: SectionId; storageKey: string }) {
  const toast = useToast();
  const [s, setS] = useState<Quiet | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (seccion !== "asignacion") return;
    fetch("/api/crm/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; item?: Quiet }) => setS(j.ok && j.item ? j.item : { quietStart: null, quietEnd: null, dailyDigest: false }))
      .catch(() => setS({ quietStart: null, quietEnd: null, dailyDigest: false }));
  }, [seccion]);

  async function save(patch: Partial<Quiet>, msg: string) {
    if (!s) return;
    setS({ ...s, ...patch });
    setBusy(true);
    try {
      const res = await fetch("/api/crm/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !j?.ok) throw new Error(j?.error || "No se pudo guardar.");
      toast({ tone: "success", message: msg });
    } catch (err) {
      toast({ tone: "error", message: err instanceof Error ? err.message : "No se pudo guardar." });
    } finally {
      setBusy(false);
    }
  }

  // Inicio: los mismos widgets que Configuración de la clínica (accesos fijados, editables, buscador).
  if (!seccion) {
    const items: SettingItem[] = SECTIONS.map((x) => ({
      id: x.id,
      group: "CRM",
      title: x.label,
      description: x.hint,
      href: "/crm/ajustes/" + x.id,
      icon: x.icon,
    }));
    return (
      <View label="Configuración del CRM">
        <PageHead
          tag="Configuración del CRM"
          title="¿Qué quieres"
          accent="configurar?"
          lead="Lo que se conecta y se decide una vez. Lo que se trabaja día a día está en Interesados, Conversaciones y Campañas."
        />
        <SettingsHub items={items} defaults={CRM_SETTINGS_SECTIONS.slice()} storageKey={storageKey} placeholder="Buscar en la configuración del CRM…" />
        <p className="text-[12px] text-slate-400">
          Para producción: un cron externo cada 5 minutos a <span className="font-mono">/api/cron/crm-flows</span> (flujos, campañas y resumen diario).
        </p>
      </View>
    );
  }

  const current = SECTIONS.find((x) => x.id === seccion);
  return (
    <View label={current?.label ?? "Ajustes del CRM"}>
      <Link href="/crm/ajustes" className="text-[13px] font-semibold text-slate-500 hover:text-slate-900">
        ← Configuración del CRM
      </Link>
      <PageHead tag="Configuración del CRM" title={current?.label ?? "Ajustes"} lead={current?.hint ?? ""} />
      <div id={seccion} className="min-w-0">
        {seccion === "integraciones" ? <IntegracionesSection /> : null}
        {seccion === "anuncios" ? <AnunciosSection /> : null}
        {seccion === "canales" ? <CanalesSection /> : null}
        {seccion === "etapas" ? <EtapasSection /> : null}
        {seccion === "campos" ? <CamposSection /> : null}
        {seccion === "plantillas" ? <PlantillasSection /> : null}
        {seccion === "ia" ? <IaSection /> : null}
        {seccion === "asignacion" ? <AsignacionSection s={s} busy={busy} save={save} /> : null}
        {seccion === "general" ? <GeneralSection /> : null}
      </div>
    </View>
  );
}
