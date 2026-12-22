"use client";

import { useCallback, useEffect, useState } from "react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";

// Configuración > Mensajes > Conectar canales: chat del sitio web de la clínica. Lo que escriben los
// visitantes llega a la bandeja como canal «Sitio web».

type Settings = {
  enabled: boolean;
  publicKey: string;
  title: string;
  greeting: string;
  color: string;
  allowedOrigins: string[];
  aiAssistant: boolean;
};

async function call(method: "GET" | "PUT" | "POST", body?: unknown) {
  const res = await fetch("/api/chat-meta/web-chat", {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; settings?: Settings };
  if (!data.ok || !data.settings) throw new Error(data.error ?? "No se pudo completar la acción.");
  return data.settings;
}

export default function WebChatCard({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [form, setForm] = useState({ title: "", greeting: "", color: "#0f8f9c", origins: "" });
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((s: Settings) => {
    setSettings(s);
    setForm({ title: s.title, greeting: s.greeting, color: s.color, origins: s.allowedOrigins.join("\n") });
  }, []);

  useEffect(() => {
    call("GET").then(apply).catch((error: Error) => setLoadError(error.message));
  }, [apply]);

  const save = async (patch: Partial<Settings>, okMessage: string) => {
    setBusy(true);
    try {
      apply(await call("PUT", patch));
      toast({ message: okMessage, tone: "success" });
    } catch (error) {
      toast({ message: error instanceof Error ? error.message : "No se pudo guardar.", tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const rotate = async () => {
    const ok = await confirm({
      title: "¿Cambiar la clave del chat?",
      message: "El código que ya pegaste en el sitio dejará de funcionar y tendrás que pegar el nuevo. Úsalo si el chat apareció en un sitio que no es de la clínica.",
      confirmLabel: "Cambiar clave",
      tone: "danger",
    });
    if (!ok) return;
    setBusy(true);
    try {
      apply(await call("POST", { action: "rotate" }));
      toast({ message: "Clave cambiada. Copia el código nuevo en el sitio.", tone: "success" });
    } catch (error) {
      toast({ message: error instanceof Error ? error.message : "No se pudo cambiar la clave.", tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const snippet = settings ? `<script src="${origin}/api/public/webchat/${settings.publicKey}/script" async></script>` : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      toast({ message: "Código copiado. Pégalo antes de </body> en el sitio de la clínica.", tone: "success" });
    } catch {
      toast({ message: "No se pudo copiar. Selecciona el código y cópialo a mano.", tone: "error" });
    }
  };

  const dirty =
    settings !== null &&
    (form.title !== settings.title || form.greeting !== settings.greeting || form.color !== settings.color || form.origins.trim() !== settings.allowedOrigins.join("\n"));

  return (
    <section className="card" aria-labelledby="h-web">
      <div className="card-h">
        <span className="ch-logo" style={{ background: settings?.color ?? "#0f8f9c" }} aria-hidden="true">WEB</span>
        <div>
          <h2 id="h-web">Chat del sitio web</h2>
          <div className="card-sub">Un botón de chat en el sitio de la clínica</div>
        </div>
        <span className={settings?.enabled ? "pill st-res" : "pill neutral"}>{settings?.enabled ? "Activo" : "Apagado"}</span>
      </div>

      {loadError && <div className="alert err" role="alert"><span>{loadError}</span></div>}
      {!settings && !loadError && <p className="muted">Cargando…</p>}

      {settings && (
        <>
          <p className="muted">
            Las personas escriben desde el sitio y el mensaje llega aquí, a Mensajes, junto a WhatsApp e Instagram. Antes de escribir dejan su nombre, un correo o teléfono y aceptan el uso de sus datos.
          </p>

          {!settings.enabled ? (
            <button type="button" className="btn btn-p btn-l" disabled={!isAdmin || busy} onClick={() => void save({ enabled: true }, "Chat del sitio activado")}>
              Activar chat del sitio
            </button>
          ) : (
            <>
              <div className="form">
                <label className="field">
                  <span>Código para el sitio</span>
                  <textarea className="mono" readOnly value={snippet} rows={2} onFocus={(e) => e.currentTarget.select()} />
                  <span>Pégalo antes de &lt;/body&gt; en todas las páginas del sitio (o pídeselo a quien lo administra).</span>
                </label>
                <div className="actions start">
                  <button type="button" className="btn btn-p" onClick={() => void copy()}>Copiar código</button>
                  <a className="btn" href={`/chat-sitio/${settings.publicKey}`} target="_blank" rel="noreferrer">Probar el chat</a>
                </div>

                <label className="field">
                  <span>Título del botón</span>
                  <input value={form.title} maxLength={40} disabled={!isAdmin} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                </label>
                <label className="field">
                  <span>Saludo</span>
                  <textarea value={form.greeting} maxLength={240} rows={2} disabled={!isAdmin} onChange={(e) => setForm({ ...form, greeting: e.target.value })} />
                </label>
                <label className="field">
                  <span>Color</span>
                  <input type="color" value={form.color} disabled={!isAdmin} onChange={(e) => setForm({ ...form, color: e.target.value })} style={{ width: 64, height: 40, padding: 2 }} />
                </label>
                <label className="field">
                  <span>Sitios donde puede aparecer (opcional)</span>
                  <textarea
                    value={form.origins}
                    rows={2}
                    disabled={!isAdmin}
                    placeholder={"clinica.cl\nreservas.clinica.cl"}
                    onChange={(e) => setForm({ ...form, origins: e.target.value })}
                  />
                  <span>Uno por línea. Si lo dejas vacío, el botón funciona en cualquier sitio donde se pegue el código.</span>
                </label>
              </div>

              <div className="mt-4 flex flex-col items-start gap-3 rounded-xl border border-line p-4">
                <div className="min-w-0">
                  <p className="font-medium text-ink">Asistente IA</p>
                  <p className="text-sm text-ink-2">
                    Contesta preguntas de precios, horarios y ubicación y muestra horas libres con el enlace para reservar. Solo usa datos
                    públicos de la sede (los ves en Configuración › Asistente que sugiere respuestas) y se calla en cuanto alguien del equipo responde.
                    Sus mensajes quedan en la bandeja como «Asistente virtual».
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.aiAssistant}
                  aria-label="Asistente IA en el chat del sitio"
                  disabled={!isAdmin || busy}
                  onClick={() => void save({ aiAssistant: !settings.aiAssistant }, settings.aiAssistant ? "Asistente IA apagado" : "Asistente IA encendido")}
                  className="inline-flex min-h-11 items-center gap-3 rounded-full border border-line px-4 text-sm text-ink transition hover:border-accent disabled:opacity-60"
                >
                  <span className={`relative h-6 w-10 rounded-full transition-colors ${settings.aiAssistant ? "bg-accent" : "bg-line"}`}>
                    <span className={`absolute top-1 h-4 w-4 rounded-full bg-surface shadow transition-transform duration-200 ${settings.aiAssistant ? "translate-x-5" : "translate-x-1"}`} />
                  </span>
                  {settings.aiAssistant ? "Encendido" : "Apagado"}
                </button>
              </div>

              {isAdmin && (
                <div className="actions start">
                  <button
                    type="button"
                    className="btn btn-p"
                    disabled={!dirty || busy}
                    onClick={() =>
                      void save(
                        { title: form.title, greeting: form.greeting, color: form.color, allowedOrigins: form.origins.split(/[\n,]/).map((s) => s.trim()).filter(Boolean) },
                        "Cambios guardados"
                      )
                    }
                  >
                    Guardar cambios
                  </button>
                  <button type="button" className="btn" disabled={busy} onClick={() => void rotate()}>Cambiar clave</button>
                  <button type="button" className="btn btn-d" disabled={busy} onClick={() => void save({ enabled: false }, "Chat del sitio apagado")}>Apagar</button>
                </div>
              )}
            </>
          )}
          {!isAdmin && <p className="hint">Solo el Administrador puede cambiar el chat del sitio.</p>}
        </>
      )}
    </section>
  );
}
