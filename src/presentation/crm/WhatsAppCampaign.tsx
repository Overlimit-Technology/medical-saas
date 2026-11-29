"use client";

import { useState } from "react";
import type { WhatsAppTemplate } from "@/domain/messaging/entities";

type Recipient = { id: string; name: string };
type Options = { recipients: Recipient[]; templates: WhatsAppTemplate[] };

export default function WhatsAppCampaign({ campaignId }: { campaignId: string }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [templateKey, setTemplateKey] = useState("");
  const [params, setParams] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const path = `/api/campaigns/${encodeURIComponent(campaignId)}/whatsapp`;
  const template = options?.templates.find((item) => `${item.name}|${item.language}` === templateKey);
  const ready = !!template && selected.length > 0 && params.every((value) => !!value.trim());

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
      const sent = new Set(results.filter((item) => item.sent).map((item) => item.id));
      setSelected((current) => current.filter((id) => !sent.has(id)));
      setNotice(`${sent.size} enviados de ${results.length}. ${results.length - sent.size} sin confirmación.`);
    } catch (error) {
      setNotice(error instanceof Error && error.message ? error.message : "No pudimos confirmar el envío.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="rounded-2xl border border-current/10 p-4">
      <summary className="cursor-pointer font-medium">Difundir por WhatsApp</summary>
      <p className="mt-2 text-sm">Selecciona hasta 10 pacientes vinculados a su conversación y con consentimiento vigente.</p>
      {!options && (
        <button type="button" className="mt-2 rounded-full border px-3 py-1 text-sm" disabled={busy}
          onClick={() => void load()}>Cargar plantillas y pacientes</button>
      )}
      {options && (
        <form className="mt-3 space-y-3 text-sm" onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}>
          <fieldset disabled={busy} className="space-y-2">
            <label className="block">Plantilla aprobada
              <select value={templateKey} className="block w-full rounded-lg border bg-surface p-2"
                onChange={(event) => {
                  const key = event.target.value;
                  setTemplateKey(key);
                  const item = options.templates.find((row) => `${row.name}|${row.language}` === key);
                  setParams(Array.from({ length: item?.variableCount ?? 0 }, () => ""));
                }}>
                <option value="">Selecciona una plantilla</option>
                {options.templates.map((item) => (
                  <option key={`${item.name}|${item.language}`} value={`${item.name}|${item.language}`}>
                    {item.name} ({item.language})
                  </option>
                ))}
              </select>
            </label>
            {options.templates.length === 0 && <p>No hay plantillas de marketing aprobadas para esta sede.</p>}
            {template && <p className="whitespace-pre-wrap rounded-lg border border-current/10 p-2">{template.body}</p>}
            {params.map((value, index) => (
              <label key={index} className="block">Variable {index + 1}
                <input required value={value} maxLength={1000} className="block w-full rounded-lg border bg-transparent p-2"
                  onChange={(event) => setParams((old) => old.map((entry, i) => i === index ? event.target.value : entry))} />
              </label>
            ))}
            <div className="max-h-44 space-y-1 overflow-auto">
              {options.recipients.map((recipient) => {
                const checked = selected.includes(recipient.id);
                return (
                  <label key={recipient.id} className="flex items-center gap-2">
                    <input type="checkbox" checked={checked} disabled={!checked && selected.length >= 10}
                      onChange={(event) => setSelected((current) => event.target.checked
                        ? [...current, recipient.id] : current.filter((id) => id !== recipient.id))} />
                    {recipient.name}
                  </label>
                );
              })}
              {options.recipients.length === 0 && <p>No hay destinatarios con consentimiento y WhatsApp vinculado.</p>}
            </div>
            <button className="rounded-full border px-3 py-1" disabled={!ready || busy}>Enviar a {selected.length} pacientes</button>
          </fieldset>
        </form>
      )}
      <p className="mt-2 text-sm" role="status">{notice}</p>
    </details>
  );
}
