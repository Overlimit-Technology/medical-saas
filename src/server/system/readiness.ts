/**
 * «Producción lista» (auditoría 8-12, P0 3): un chequeo de arranque para Super-admin › Sistema.
 * La evaluación es pura (recibe el entorno, las últimas corridas y los conteos) para poder probarla sin base;
 * `loadReadiness` junta los datos reales. Nunca devuelve valores de variables: solo si están o no.
 */
import { formatChile } from "@/lib/chileTime";

export type ReadinessStatus = "ok" | "warn" | "fail";
export type ReadinessItem = { key: string; label: string; status: ReadinessStatus; detail: string };
export type ReadinessGroup = { key: string; title: string; items: ReadinessItem[] };

type EnvRule = { name: string | string[]; label: string; level: "fail" | "warn"; why: string };

/** Variables por grupo. `name` con varias opciones: basta una. */
export const ENV_RULES: { title: string; rules: EnvRule[] }[] = [
  {
    title: "Base y seguridad",
    rules: [
      { name: "DATABASE_URL", label: "Base de datos", level: "fail", why: "sin ella la app no arranca" },
      { name: "SESSION_SECRET", label: "Firma de sesiones", level: "fail", why: "nadie puede iniciar sesión" },
      { name: "CLINICAL_DATA_KEY", label: "Clave de la ficha clínica", level: "fail", why: "no se puede guardar ni leer la ficha" },
      { name: "CREDENTIALS_ENCRYPTION_KEY", label: "Clave de credenciales", level: "fail", why: "no se pueden guardar las conexiones de Meta ni activar la verificación en dos pasos" },
      { name: "UNSUBSCRIBE_SECRET", label: "Firma de los enlaces de baja", level: "warn", why: "los enlaces de baja se firman con SESSION_SECRET" },
      { name: "PATIENT_PORTAL_SECRET", label: "Firma del portal del paciente", level: "warn", why: "el portal se firma con SESSION_SECRET" },
    ],
  },
  {
    title: "Enlaces y procesos programados",
    rules: [
      { name: ["APP_PUBLIC_URL", "NEXT_PUBLIC_APP_URL"], label: "Dirección pública de la app", level: "fail", why: "los enlaces de correos y mensajes no tienen a dónde apuntar" },
      { name: "CRON_SECRET", label: "Clave de los crons", level: "fail", why: "ningún cron se puede ejecutar" },
    ],
  },
  {
    title: "Correo, archivos y mensajería",
    rules: [
      { name: ["RESEND_API_KEY", "GMAIL_USER"], label: "Correo saliente", level: "fail", why: "no salen recordatorios ni avisos" },
      { name: "RESEND_FROM_EMAIL", label: "Remitente de Resend", level: "warn", why: "las campañas usan el remitente por defecto" },
      { name: "RESEND_WEBHOOK_SECRET", label: "Webhook de Resend", level: "warn", why: "no se registran rebotes ni quejas" },
      { name: "CLOUDINARY_API_SECRET", label: "Almacenamiento privado (Cloudinary)", level: "fail", why: "no se pueden subir imágenes, documentos ni estudios DICOM" },
      { name: "MONGODB_URI", label: "Chat del equipo (Mongo)", level: "warn", why: "el chat interno no funciona" },
      { name: "META_ACCESS_TOKEN", label: "WhatsApp e Instagram (Meta)", level: "warn", why: "solo se usan las conexiones guardadas por sede" },
      { name: "ERROR_ALERT_EMAIL", label: "Aviso de errores por correo", level: "warn", why: "los errores nuevos solo se ven en esta página" },
    ],
  },
];

/** Crons esperados y cada cuánto deberían correr (minutos). */
export const EXPECTED_JOBS: { name: string; label: string; everyMinutes: number; via: string }[] = [
  { name: "appointment-reminders", label: "Recordatorios del día anterior", everyMinutes: 24 * 60, via: "Vercel" },
  { name: "satisfaction-surveys", label: "Encuestas de satisfacción", everyMinutes: 24 * 60, via: "Vercel" },
  { name: "payables-due", label: "Cuentas por pagar", everyMinutes: 24 * 60, via: "Vercel" },
  { name: "appointment-reminders-hourly", label: "Recordatorios «N horas antes»", everyMinutes: 15, via: "Vercel cada 15 minutos y la app abierta" },
  { name: "crm-scheduled", label: "Mensajes programados", everyMinutes: 15, via: "Vercel cada 15 minutos y la app abierta" },
  { name: "crm-flows", label: "Automatizaciones del CRM", everyMinutes: 15, via: "Vercel cada 15 minutos y la app abierta" },
  { name: "messaging-queue", label: "Mensajes en espera", everyMinutes: 15, via: "Vercel cada 15 minutos y la app abierta" },
  { name: "waitlist", label: "Lista de espera", everyMinutes: 15, via: "Vercel cada 15 minutos y la app abierta" },
  { name: "payments", label: "Abonos vencidos", everyMinutes: 15, via: "Vercel cada 15 minutos y la app abierta" },
  { name: "appointment-automations", label: "Tareas automáticas de citas", everyMinutes: 15, via: "Vercel cada 15 minutos y la app abierta" },
];

export type ReadinessInput = {
  env: Record<string, string | undefined>;
  now: Date;
  /** Última corrida de cada cron (y la última correcta). */
  jobs: Map<string, { lastStatus: string; lastAt: Date; lastOkAt: Date | null }>;
  holidaysByYear: Map<number, number>;
  crypto: { status: string; message: string };
};

const present = (env: ReadinessInput["env"], name: string | string[]) =>
  (Array.isArray(name) ? name : [name]).some((n) => Boolean(env[n]?.trim()));

function ago(ms: number) {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`;
}

export function evaluateReadiness(input: ReadinessInput): ReadinessGroup[] {
  const { env, now } = input;
  const groups: ReadinessGroup[] = ENV_RULES.map((g) => ({
    key: g.title,
    title: g.title,
    items: g.rules.map((r) => {
      const names = Array.isArray(r.name) ? r.name.join(" o ") : r.name;
      const ok = present(env, r.name);
      return { key: names, label: r.label, status: ok ? "ok" : r.level, detail: ok ? `${names} cargada` : `Falta ${names}: ${r.why}.` };
    }),
  }));

  const cryptoOk = input.crypto.status === "ok";
  const ai = env.AI_PROVIDER?.trim().toLowerCase();
  const aiReal = ai !== "mock" && Boolean(env.GEMINI_API_KEY?.trim());
  groups.push({
    key: "datos",
    title: "Datos y servicios",
    items: [
      {
        key: "crypto",
        label: "Clave clínica",
        status: cryptoOk ? "ok" : input.crypto.status === "rotating" ? "warn" : "fail",
        detail: cryptoOk ? "El registro de control se descifra con la clave actual." : input.crypto.message,
      },
      ...[now.getUTCFullYear(), now.getUTCFullYear() + 1].map((year, i) => {
        const n = input.holidaysByYear.get(year) ?? 0;
        return {
          key: `holidays-${year}`,
          label: `Feriados ${year}`,
          status: (n > 0 ? "ok" : i === 0 ? "fail" : "warn") as ReadinessStatus,
          detail: n > 0 ? `${n} feriados cargados` : `Sin feriados: la reserva online ofrece horas en días festivos. Corre scripts/sync-holidays.ts --year=${year}.`,
        };
      }),
      {
        key: "ai",
        label: "Proveedor de IA",
        status: aiReal ? "ok" : "warn",
        detail: aiReal ? "Gemini (real)" : "Simulado: el dictado y las sugerencias devuelven textos de ejemplo.",
      },
      {
        key: "mail-dry-run",
        label: "Envío de correos",
        status: env.MAIL_DRY_RUN === "1" ? "fail" : "ok",
        detail: env.MAIL_DRY_RUN === "1" ? "MAIL_DRY_RUN=1: ningún correo sale de verdad." : "Activo",
      },
    ],
  });

  groups.push({
    key: "crons",
    title: "Procesos programados",
    items: EXPECTED_JOBS.map((j) => {
      const run = input.jobs.get(j.name);
      // Margen: dos intervalos y media hora para los diarios (Vercel puede correrlos con atraso).
      // Los frecuentes corren de 7 a 22 h: de noche y al partir el día se espera la última corrida de ayer.
      const hour = Number(formatChile(now, "time").slice(0, 2));
      const limitMs = (j.everyMinutes >= 60 ? j.everyMinutes * 2 + 30 : hour < 8 || hour >= 22 ? 11 * 60 : j.everyMinutes * 3) * 60_000;
      if (!run) return { key: j.name, label: j.label, status: "fail" as const, detail: `Nunca ha corrido (lo llama ${j.via}).` };
      const okAge = run.lastOkAt ? now.getTime() - run.lastOkAt.getTime() : Infinity;
      if (okAge <= limitMs) return { key: j.name, label: j.label, status: "ok" as const, detail: `Correcto ${ago(okAge)}` };
      const lastAge = now.getTime() - run.lastAt.getTime();
      return {
        key: j.name,
        label: j.label,
        status: lastAge <= limitMs ? ("warn" as const) : ("fail" as const),
        detail:
          lastAge <= limitMs
            ? `Última corrida ${ago(lastAge)} con estado ${run.lastStatus}.`
            : `Sin correr ${ago(lastAge)} (lo llama ${j.via}).`,
      };
    }),
  });
  return groups;
}

export const readinessSummary = (groups: ReadinessGroup[]) => {
  const items = groups.flatMap((g) => g.items);
  return { fail: items.filter((i) => i.status === "fail").length, warn: items.filter((i) => i.status === "warn").length, total: items.length };
};
