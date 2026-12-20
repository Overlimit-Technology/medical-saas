"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { cn } from "@/presentation/ui/cn";

type Field = { key: string; label: string; type: "text" | "phone" | "email" | "textarea" | "select"; required: boolean; options?: string[] };
export type PublicFormData = { title: string; intro: string; fields: Field[]; submitLabel: string; thanks: string; clinicName: string; clinicLogo: string | null };

/** 1.1 · Identificador anónimo del navegador para contar vistas únicas (no guarda nada personal). */
function visitorId(): string {
  const key = "zensya:visitor";
  const make = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`);
  for (const storage of [() => window.localStorage, () => window.sessionStorage]) {
    try {
      const s = storage();
      const v = s.getItem(key) || make();
      s.setItem(key, v);
      return v;
    } catch {
      // Navegador sin almacenamiento (iframe con bloqueo): se prueba el siguiente.
    }
  }
  return make();
}

const inputClass =
  "h-11 w-full rounded-xl border border-line bg-surface px-3.5 text-[15px] text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/30";

/** Formulario de captación que ve el público (D-173). Solo datos de contacto; nunca datos clínicos. */
export default function PublicForm({ slug, form, source, embed }: { slug: string; form: PublicFormData; source: string | null; embed: boolean }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [privacy, setPrivacy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [website, setWebsite] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const visitor = useRef("");

  useEffect(() => {
    visitor.current = visitorId();
    void fetch(`/api/public/forms/${encodeURIComponent(slug)}/view`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visitorId: visitor.current }),
      keepalive: true,
    }).catch(() => null);
  }, [slug]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!privacy) {
      setError("Para enviar, acepta que la clínica use tus datos para contactarte.");
      return;
    }
    setSending(true);
    try {
      const res = await fetch(`/api/public/forms/${encodeURIComponent(slug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ values, privacy, consent, source, website, visitorId: visitor.current }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) throw new Error(data?.error || "No se pudo enviar. Inténtalo de nuevo.");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar. Inténtalo de nuevo.");
    } finally {
      setSending(false);
    }
  }

  return (
    <main className={cn("mx-auto w-full max-w-lg px-4", embed ? "py-5" : "py-10 sm:py-14")}>
      {!embed ? (
        <div className="mb-5 flex items-center gap-2.5">
          {form.clinicLogo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={form.clinicLogo} alt="" className="h-9 w-9 rounded-full bg-surface object-contain p-1 shadow-sm" />
          ) : (
            <span className="grid h-9 w-9 place-items-center rounded-full bg-accent text-[13px] font-bold text-on-accent">{form.clinicName.slice(0, 1)}</span>
          )}
          <span className="text-[14px] font-semibold text-ink">{form.clinicName}</span>
        </div>
      ) : null}

      {done ? (
        <section className="zs-in rounded-3xl border border-success/30 bg-surface p-7 text-center shadow-sm">
          <CheckCircle2 className="mx-auto h-10 w-10 text-success" strokeWidth={1.8} />
          <h1 className="mt-3 font-display text-[22px] font-bold text-ink">¡Listo!</h1>
          <p className="mt-2 text-[15px] text-ink-2">{form.thanks || `Recibimos tus datos. ${form.clinicName} te contactará pronto.`}</p>
        </section>
      ) : (
        <form onSubmit={submit} className={cn("relative rounded-3xl border border-line bg-surface p-6 max-sm:p-5", !embed && "shadow-sm")}>
          <h1 className="font-display text-[22px] font-bold leading-tight text-ink">{form.title}</h1>
          {form.intro ? <p className="mt-2 whitespace-pre-line text-[14.5px] text-ink-2">{form.intro}</p> : null}

          <div className="mt-5 flex flex-col gap-4">
            {form.fields.map((f) => {
              const id = `f-${f.key}`;
              const set = (v: string) => setValues((cur) => ({ ...cur, [f.key]: v }));
              return (
                <label key={f.key} htmlFor={id} className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-semibold text-ink-2">
                    {f.label}
                    {f.required ? null : <span className="font-normal text-ink-3"> (opcional)</span>}
                  </span>
                  {f.type === "textarea" ? (
                    <textarea id={id} required={f.required} maxLength={2000} rows={4} value={values[f.key] ?? ""} onChange={(e) => set(e.target.value)} className={cn(inputClass, "h-auto py-2.5")} />
                  ) : f.type === "select" ? (
                    <select id={id} required={f.required} value={values[f.key] ?? ""} onChange={(e) => set(e.target.value)} className={inputClass}>
                      <option value="">Elige una opción</option>
                      {f.options?.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id={id}
                      required={f.required}
                      maxLength={200}
                      type={f.type === "email" ? "email" : f.type === "phone" ? "tel" : "text"}
                      autoComplete={f.key === "nombre" ? "name" : f.type === "phone" ? "tel" : f.type === "email" ? "email" : "off"}
                      placeholder={f.type === "phone" ? "+56 9 1234 5678" : undefined}
                      value={values[f.key] ?? ""}
                      onChange={(e) => set(e.target.value)}
                      className={inputClass}
                    />
                  )}
                </label>
              );
            })}
          </div>

          {/* Campo trampa para bots: invisible para personas. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label htmlFor="f-website">No completar</label>
            <input id="f-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </div>

          <label htmlFor="f-privacy" className="mt-5 flex cursor-pointer items-start gap-2.5 text-[13px] text-ink-2">
            <input id="f-privacy" type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[rgb(var(--rd-accent-strong))]" />
            Acepto que {form.clinicName} use estos datos para contactarme por lo que consulté.
          </label>
          <label htmlFor="f-consent" className="mt-3 flex cursor-pointer items-start gap-2.5 text-[13px] text-ink-2">
            <input id="f-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[rgb(var(--rd-accent-strong))]" />
            <span>
              Quiero recibir novedades de {form.clinicName} por correo o WhatsApp. <span className="text-ink-3">(Opcional, puedes cambiarlo cuando quieras.)</span>
            </span>
          </label>

          {error ? (
            <p className="mt-3 rounded-xl bg-danger-soft px-4 py-2.5 text-[13px] text-danger" role="alert">
              {error}
            </p>
          ) : null}

          <button type="submit" disabled={sending} className="mt-5 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-semibold text-on-accent transition hover:brightness-95 disabled:opacity-60">
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {form.submitLabel}
          </button>
          <p className="mt-3 text-center text-[12px] text-ink-3">No compartas aquí información médica: la conversaremos en persona.</p>
        </form>
      )}
    </main>
  );
}
