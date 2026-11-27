"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loader2, Mail, ShieldCheck, Users } from "lucide-react";
import { dayLabel } from "@/lib/events/format";
import type { MassStatus } from "@/presentation/events/types";

type SendRow = { id: string; about: string | null; subject: string; total: number; sent: number; failed: number; status: string; createdAt: string; by: string };

/** Envíos masivos de eventos y promociones: el interruptor de la sede, cómo salen los correos y el historial. */
export default function MassMessagingTab() {
  const [status, setStatus] = useState<MassStatus | null>(null);
  const [history, setHistory] = useState<SendRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/clinic-settings/mass-messaging", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.ok ? setStatus(j as MassStatus) : setError(j.error ?? "No se pudo cargar.")))
      .catch(() => setError("No se pudo cargar."));
    fetch("/api/mass-sends", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j.ok && setHistory(j.items))
      .catch(() => undefined);
  }, []);

  const toggle = async () => {
    if (!status) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/clinic-settings/mass-messaging", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !status.enabled }),
      });
      const j = await res.json();
      if (!res.ok || !j.ok) throw new Error(j.error ?? "No se pudo guardar.");
      setStatus(j as MassStatus);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  if (!status) return <p className="text-sm text-slate-500">{error ?? "Cargando…"}</p>;

  return (
    <div className="flex flex-col gap-4">
      <section className="zs-glass rounded-[24px] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-mist text-accent-strong">
              <Mail size={18} />
            </span>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Envíos masivos de eventos y promociones</h2>
              <p className="mt-1 max-w-[64ch] text-sm text-slate-600">
                Al compartir un evento o una promoción, administración puede enviarlo por correo a los pacientes que elija. Solo a quienes
                aceptaron recibir comunicaciones, y cada correo lleva su enlace para darse de baja.
              </p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={status.enabled}
            aria-label="Envíos masivos"
            disabled={saving}
            onClick={() => void toggle()}
            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${status.enabled ? "bg-accent" : "bg-slate-200"}`}
          >
            <span className={`absolute left-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-transform ${status.enabled ? "translate-x-5" : ""}`} />
            {saving ? <Loader2 size={12} className="absolute -right-5 animate-spin text-slate-400" /> : null}
          </button>
        </div>

        <dl className="mt-5 grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl bg-white/60 p-4">
            <dt className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-slate-500"><Users className="h-3.5 w-3.5" />Pacientes</dt>
            <dd className="mt-1.5 text-[14px] text-slate-700">
              <b className="text-slate-900">{status.patients.consented}</b> de {status.patients.total} aceptan recibir comunicaciones
              {status.patients.consented !== status.patients.emailable ? ` (${status.patients.emailable} con correo)` : ""}.
            </dd>
            <dd className="mt-1 text-[12.5px] text-slate-500">Se pregunta al crear o editar la ficha, al reservar online, al inscribirse a un evento y en el portal.</dd>
          </div>
          <div className="rounded-2xl bg-white/60 p-4">
            <dt className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-slate-500"><Mail className="h-3.5 w-3.5" />Cómo salen los correos</dt>
            <dd className="mt-1.5 text-[14px] text-slate-700">
              {status.provider === "resend"
                ? "Por Resend, con el nombre de la clínica como remitente y baja en un clic."
                : `Por la cuenta de correo de Zensya, hasta ${status.maxRecipients} pacientes por envío.`}
            </dd>
            {status.provider === "gmail" ? (
              <dd className="mt-1 text-[12.5px] text-slate-500">Para enviar a más y con mejor entrega, Zensya puede activar Resend.</dd>
            ) : null}
          </div>
        </dl>

        <p className="mt-4 flex items-start gap-2 text-[12.5px] text-slate-500">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          Solo se envía a quien dio su consentimiento, y quien se da de baja deja de recibirlos al tiro (Ley 19.628, Ley 21.719 y Ley 19.496, art. 28 B).
        </p>
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
      </section>

      <section className="zs-glass rounded-[24px] p-5">
        <h3 className="text-[15px] font-semibold text-slate-900">Últimos envíos</h3>
        {history.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">
            Todavía no hay envíos. Se hacen desde{" "}
            <Link href="/eventos" className="font-semibold text-accent-strong underline underline-offset-2">Eventos</Link>, al compartir un evento o una promoción.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-900/[0.06]">
            {history.map((h) => (
              <li key={h.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 text-[13.5px]">
                <span className="min-w-0 font-medium text-slate-900">{h.about ?? h.subject}</span>
                <span className="text-slate-600">
                  {dayLabel(new Date(h.createdAt))} · {h.sent} de {h.total} enviados{h.failed ? ` · ${h.failed} fallidos` : ""}
                  {h.status === "SENDING" ? " · quedó a medias" : ""} · {h.by}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
