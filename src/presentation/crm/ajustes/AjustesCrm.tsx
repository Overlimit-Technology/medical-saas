"use client";

/**
 * Ajustes del CRM (D-185): lo propio del CRM en un solo lugar. Horas de silencio y resumen diario se
 * guardan aquí; el resto lleva a donde se configura (embudos, campos, puntuación, plazo de respuesta…).
 */
import Link from "next/link";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowUpRight, BellRing, EyeOff, Moon } from "lucide-react";
import { useToast } from "@/presentation/common/dialogs";
import { btnClass } from "@/presentation/ui/zs";
import { CrmHeader, Field, Section, Switch, crmInput } from "../ui";
import { usePrivateMode } from "../PrivateMode";

type S = { quietStart: string | null; quietEnd: string | null; dailyDigest: boolean };

function Card({ icon, title, text, children, i }: { icon: ReactNode; title: string; text: string; children: ReactNode; i: number }) {
  return (
    <section className="zs-row-in flex flex-col gap-4 rounded-[18px] border border-slate-200/70 bg-white p-5" style={{ "--k": i } as CSSProperties}>
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] bg-accent-mist text-accent-strong">{icon}</span>
        <div>
          <p className="font-display text-[15px] font-bold text-slate-900">{title}</p>
          <p className="text-[12.5px] leading-relaxed text-slate-500">{text}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

const LINKS: Array<[string, string, string]> = [
  ["Respuestas automáticas", "Palabras clave y horario fuera de atención en la bandeja", "/crm/ajustes/respuestas"],
  ["Embudos y etapas", "Etapas, probabilidad de cada una y carpetas de embudos", "/crm/interesados"],
  ["Puntuación de oportunidades", "Reglas de puntos (Interesados › ⋯ › Puntuación)", "/crm/interesados"],
  ["Campos personalizados", "Datos propios para cada contacto (Contactos › Campos)", "/crm/contactos"],
  ["Plazo de respuesta y respuestas rápidas", "Reloj de la bandeja y «/» en el compositor", "/crm/conversaciones"],
  ["Reglas automáticas y flujos", "Automatizaciones y reglas de Tareas", "/crm/automatizaciones"],
  ["Formularios y enlaces", "Captación: formularios, QR y botón para el sitio", "/crm/captacion"],
  ["Plantillas y bajas de correo", "Campañas › Plantillas y Bajas", "/crm/campanas?tab=plantillas"],
];

export default function AjustesCrm() {
  const toast = useToast();
  const [s, setS] = useState<S | null>(null);
  const [busy, setBusy] = useState(false);
  const [privateOn, setPrivate] = usePrivateMode();
  useEffect(() => {
    fetch("/api/crm/settings", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; item?: S }) => setS(j.ok && j.item ? j.item : { quietStart: null, quietEnd: null, dailyDigest: false }))
      .catch(() => setS({ quietStart: null, quietEnd: null, dailyDigest: false }));
  }, []);
  async function save(patch: Partial<S>, msg: string) {
    if (!s) return;
    const next = { ...s, ...patch };
    setS(next);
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
  const quietOn = Boolean(s?.quietStart && s?.quietEnd);
  return (
    <div className="flex flex-col gap-4">
      <CrmHeader title="Ajustes del CRM" line="Lo que se configura una vez para que el CRM trabaje solo." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card i={0} icon={<Moon className="h-5 w-5" strokeWidth={1.9} />} title="Horas de silencio" text="Los correos de las automatizaciones no salen en este horario: esperan a que termine.">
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
        </Card>
        <Card i={1} icon={<BellRing className="h-5 w-5" strokeWidth={1.9} />} title="Resumen diario por correo" text="Cada mañana, a cada persona con tareas vencidas o para hoy le llega cuántas tiene, con el enlace a Tareas. Sin nombres de pacientes.">
          {s ? (
            <label className="flex items-center gap-2.5 text-[13px] text-slate-700">
              <Switch checked={s.dailyDigest} disabled={busy} onChange={(v) => void save({ dailyDigest: v }, v ? "Resumen diario activado." : "Resumen diario desactivado.")} label="Resumen diario" />
              {s.dailyDigest ? "Activado (sale después de las 8:00)" : "Desactivado"}
            </label>
          ) : (
            <p className="text-[13px] text-slate-400">Cargando…</p>
          )}
        </Card>
        <Card i={2} icon={<EyeOff className="h-5 w-5" strokeWidth={1.9} />} title="Modo privado" text="Difumina nombres, teléfonos, correos y mensajes para compartir pantalla. Pasa el cursor para ver uno. Atajo: Ctrl+Alt+P.">
          <label className="flex items-center gap-2.5 text-[13px] text-slate-700">
            <Switch checked={privateOn} onChange={setPrivate} label="Modo privado" />
            {privateOn ? "Activado en este navegador" : "Desactivado"}
          </label>
          <p data-pii className="rounded-xl bg-slate-50 px-3 py-2 text-[13px] text-slate-700">
            Ejemplo: María José Pérez · +56 9 1234 5678
          </p>
        </Card>
      </div>
      <Section title="Más ajustes">
        <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {LINKS.map(([title, text, href], i) => (
            <li key={title} className="zs-row-in" style={{ "--k": i } as CSSProperties}>
              <Link href={href} className="group flex items-center gap-3 rounded-[16px] border border-slate-200/70 bg-white px-4 py-3 transition hover:-translate-y-px hover:border-slate-300 hover:shadow-[0_14px_28px_-20px_rgba(13,27,42,.45)]">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-semibold text-slate-900">{title}</span>
                  <span className="block truncate text-[12px] text-slate-500">{text}</span>
                </span>
                <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-slate-600" />
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <p className="text-[12px] text-slate-400">
        Para producción: un cron externo cada 5 minutos a <span className="font-mono">/api/cron/crm-flows</span> (flujos, campañas y resumen diario).{" "}
        <Link href="/configuracion" className={btnClass("ghost", "sm", "!h-7 !px-2 !text-[12px] inline-flex")}>
          Configuración de la sede
        </Link>
      </p>
    </div>
  );
}
