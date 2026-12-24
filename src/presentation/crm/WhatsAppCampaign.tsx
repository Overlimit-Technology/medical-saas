"use client";

import { CheckCircle2, Loader2, MessageCircle, Search } from "lucide-react";
import { useEffect, useState } from "react";
import type { WhatsAppTemplate } from "@/domain/messaging/entities";
import { firstMessageData, firstMessageTitle } from "@/lib/chat/firstMessages";
import { cn } from "@/presentation/ui/cn";
import { btnClass } from "@/presentation/ui/zs";

type Recipient = { id: string; name: string };
type Options = { recipients: Recipient[]; templates: WhatsAppTemplate[] };

const input = "h-9 w-full rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-900 outline-none transition focus:border-accent focus:ring-[3px] focus:ring-accent/20";

/**
 * Difusión por WhatsApp de una campaña (D-157): plantilla de marketing aprobada, sus variables, vista
 * previa y hasta 10 pacientes por envío, solo con consentimiento y conversación vinculada.
 * `embedded`: dentro del detalle de la campaña (sin desplegable, se carga solo).
 */
export default function WhatsAppCampaign({ campaignId, embedded = false }: { campaignId: string; embedded?: boolean }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [search, setSearch] = useState("");
  const [delivery, setDelivery] = useState<Record<string, boolean>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [templateKey, setTemplateKey] = useState("");
  const [params, setParams] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const path = `/api/campaigns/${encodeURIComponent(campaignId)}/whatsapp`;
  const template = options?.templates.find((item) => `${item.name}|${item.language}` === templateKey);
  const ready = !!template && selected.length > 0 && params.every((value) => !!value.trim());

  const visibleRecipients = options?.recipients.filter((person) =>
    person.name.toLocaleLowerCase("es-CL").includes(search.trim().toLocaleLowerCase("es-CL"))
  ) ?? [];
  const preview = template?.body.replace(/\{\{(\d+)\}\}/g, (raw, index) => params[Number(index) - 1]?.trim() || raw);

  async function load() {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(path, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setOptions(data as Options);
    } catch (error) {
      setNotice(error instanceof Error && error.message ? error.message : "No pudimos cargar WhatsApp.");
    } finally {
      setBusy(false);
    }
  }

  // Dentro del detalle de la campaña se carga al abrir la pestaña.
  useEffect(() => {
    if (embedded) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedded, campaignId]);

  async function send() {
    if (!template || !ready || busy) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ templateName: template.name, language: template.language, params, recipients: selected }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      const results = data.results as { id: string; sent: boolean }[];
      setDelivery((previous) => ({ ...previous, ...Object.fromEntries(results.map((item) => [item.id, item.sent])) }));
      const sent = new Set(results.filter((item) => item.sent).map((item) => item.id));
      setSelected((current) => current.filter((id) => !sent.has(id)));
      setNotice(`${sent.size} enviados de ${results.length}. ${results.length - sent.size} sin confirmación.`);
    } catch (error) {
      setNotice(error instanceof Error && error.message ? error.message : "No pudimos confirmar el envío.");
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <>
      <p className="text-[12.5px] text-slate-500">Hasta 10 pacientes por envío, con conversación de WhatsApp vinculada y consentimiento vigente.</p>
      {!options ? (
        embedded ? (
          <p className="mt-3 flex items-center gap-2 text-[13px] text-slate-500">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {busy ? "Cargando textos y pacientes…" : null}
          </p>
        ) : (
          <button type="button" className={btnClass("quiet", "sm", "mt-3 !h-8")} disabled={busy} onClick={() => void load()}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
            Elegir texto y pacientes
          </button>
        )
      ) : (
        <form
          className="mt-3 flex flex-col gap-3 text-[13px]"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <fieldset disabled={busy} className="flex flex-col gap-3">
            <label className="flex flex-col gap-1 font-medium text-slate-600">
              Texto aprobado
              <select
                value={templateKey}
                className={input}
                onChange={(event) => {
                  const key = event.target.value;
                  setTemplateKey(key);
                  const item = options.templates.find((row) => `${row.name}|${row.language}` === key);
                  setParams(Array.from({ length: item?.variableCount ?? 0 }, () => ""));
                }}
              >
                <option value="">Elige un texto</option>
                {options.templates.map((item) => (
                  <option key={`${item.name}|${item.language}`} value={`${item.name}|${item.language}`}>
                    {firstMessageTitle(item.name)}
                  </option>
                ))}
              </select>
            </label>
            {options.templates.length === 0 ? <p className="text-slate-500">Todavía no tienes promociones aprobadas. Se agregan en Configuración › Respuestas guardadas.</p> : null}
            {template ? (
              <figure className="rounded-2xl bg-accent-mist/50 p-3">
                <figcaption className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Vista previa del mensaje</figcaption>
                <p className="max-w-prose whitespace-pre-wrap break-words rounded-2xl rounded-bl-md border border-accent/20 bg-white p-3 text-slate-800">{preview}</p>
              </figure>
            ) : null}
            {params.map((value, index) => (
              <label key={index} className="flex flex-col gap-1 font-medium text-slate-600">
                {template ? firstMessageData(template.name, template.body, params.length)[index] : null}
                <input
                  required
                  value={value}
                  maxLength={1000}
                  className={input}
                  onChange={(event) => setParams((old) => old.map((entry, i) => (i === index ? event.target.value : entry)))}
                />
              </label>
            ))}
            <label className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 transition focus-within:border-accent focus-within:ring-[3px] focus-within:ring-accent/15">
              <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
              <input
                aria-label="Buscar destinatarios"
                type="search"
                placeholder="Buscar destinatario"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-slate-400"
              />
              <span className={cn("text-[12px] tabular-nums", selected.length >= 10 ? "font-semibold text-[#a14806]" : "text-slate-400")}>{selected.length}/10</span>
            </label>
            <div className="max-h-48 overflow-auto rounded-xl border border-slate-100">
              {visibleRecipients.map((recipient) => {
                const checked = selected.includes(recipient.id);
                return (
                  <label key={recipient.id} className="flex items-center gap-2.5 border-b border-slate-100 px-3 py-2 last:border-b-0 hover:bg-slate-50 motion-safe:transition-colors">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded accent-[rgb(var(--rd-accent-strong))]"
                      checked={checked}
                      disabled={delivery[recipient.id] === true || (!checked && selected.length >= 10)}
                      onChange={(event) => setSelected((current) => (event.target.checked ? [...current, recipient.id] : current.filter((id) => id !== recipient.id)))}
                    />
                    <span className="min-w-0 flex-1 truncate text-slate-800">{recipient.name}</span>
                    {delivery[recipient.id] === true ? (
                      <span className="zs-pop-item flex items-center gap-1 text-[12px] text-success">
                        <CheckCircle2 className="h-4 w-4" />
                        Enviado
                      </span>
                    ) : null}
                    {delivery[recipient.id] === false ? <span className="text-[12px] text-[#a14806]">Sin confirmación</span> : null}
                  </label>
                );
              })}
              {options.recipients.length > 0 && !visibleRecipients.length ? <p className="px-3 py-3 text-slate-500">Ningún destinatario coincide con la búsqueda.</p> : null}
              {options.recipients.length === 0 ? <p className="px-3 py-3 text-slate-500">No hay destinatarios con consentimiento y WhatsApp vinculado.</p> : null}
            </div>
            <button className={btnClass("primary", "sm", "self-start !h-9")} disabled={!ready || busy}>
              {busy ? <Loader2 aria-hidden className="h-4 w-4 motion-safe:animate-spin" /> : <MessageCircle className="h-4 w-4" aria-hidden />}
              {busy ? "Enviando…" : `Enviar a ${selected.length} ${selected.length === 1 ? "paciente" : "pacientes"}`}
            </button>
          </fieldset>
        </form>
      )}
      {notice ? (
        <p className="zs-pop-item mt-2 text-[12.5px] text-slate-600" role="status">
          {notice}
        </p>
      ) : null}
    </>
  );

  if (embedded) return <section aria-label="Difundir por WhatsApp">{body}</section>;

  return (
    <details className="rounded-2xl border border-slate-200/70 bg-white p-4">
      <summary className="cursor-pointer text-[13.5px] font-medium text-slate-900">
        <MessageCircle aria-hidden className="mr-2 inline h-4 w-4 text-accent-strong" />
        Difundir por WhatsApp
      </summary>
      <div className="mt-2">{body}</div>
    </details>
  );
}
