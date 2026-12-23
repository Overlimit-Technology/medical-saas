"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronLeft, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Field, Input } from "@/presentation/ui";
import { Loading, Notice, PageHead } from "@/presentation/ui/zs";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { API_SCOPES } from "@/lib/api/scopes";
import PowerBiPanel from "@/presentation/settings/PowerBiPanel";
import WebhooksPanel from "@/presentation/settings/WebhooksPanel";

/**
 * F-062 · Configuración › API y webhooks. Llaves por sede con permisos de solo lectura. La llave se muestra
 * una sola vez; después solo se ve su inicio. Revocar la corta al tiro.
 */

type Key = { id: string; name: string; prefix: string; scopes: string[]; createdAt: string; lastUsedAt: string | null; revokedAt: string | null };

const when = (iso: string) =>
  new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "America/Santiago" }).format(new Date(iso));
const scopeLabel = (k: string) => API_SCOPES.find((s) => s.key === k)?.label ?? k;

export default function ApiSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const [items, setItems] = useState<Key[] | null>(null);
  const [available, setAvailable] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<string[]>(["appointments:read"]);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [origin, setOrigin] = useState("https://app.zensya.cl");

  const load = useCallback(async () => {
    const res = await fetch("/api/configuracion/api-keys", { cache: "no-store" }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok || !j?.ok) return setError(j?.error ?? "No se pudieron cargar las llaves.");
    setError(null);
    setItems(j.items);
    setAvailable(Boolean(j.available));
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, [load]);

  const create = async () => {
    if (!name.trim()) return toast({ tone: "error", message: "Ponle un nombre a la llave." });
    if (!scopes.length) return toast({ tone: "error", message: "Elige al menos un permiso." });
    setBusy(true);
    const res = await fetch("/api/configuracion/api-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: name.trim(), scopes }) }).catch(() => null);
    const j = await res?.json().catch(() => null);
    setBusy(false);
    if (!res?.ok || !j?.ok) return toast({ tone: "error", message: j?.error ?? "No se pudo crear la llave." });
    setCreated({ name: name.trim(), key: j.key });
    setName("");
    await load();
  };

  const revoke = async (k: Key) => {
    const yes = await confirm({ title: `¿Revocar «${k.name}»?`, message: "El sistema que la usa dejará de poder leer datos al tiro. No se puede deshacer: tendrías que crear otra.", confirmLabel: "Revocar", tone: "danger" });
    if (!yes) return;
    const res = await fetch(`/api/configuracion/api-keys/${k.id}`, { method: "DELETE" }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok || !j?.ok) return toast({ tone: "error", message: j?.error ?? "No se pudo revocar." });
    toast({ tone: "success", message: "Llave revocada." });
    await load();
  };

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text).catch(() => undefined);
    toast({ tone: "success", message: "Copiada." });
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        back={
          <Link href="/configuracion" aria-label="Volver a Configuración" className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:text-ink">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        }
        tag="Integraciones"
        title="API"
        accent="y webhooks"
        lead="Llaves para que otro sistema de la sede (un ERP, una planilla, un sitio web) lea pacientes, citas y profesionales, y avisos automáticos cuando cambian. Nunca datos clínicos."
      />

      {error ? <Notice tone="err">{error}</Notice> : null}
      {!items && !error ? <Loading /> : null}

      {items ? (
        <>
          {!available ? <Notice>La API está disponible desde el plan Total. Revisa tu plan en Configuración › Plan.</Notice> : null}

          <PowerBiPanel available={available} origin={origin} onChanged={load} />

          {created ? (
            <section className="rounded-2xl border border-accent bg-accent/[0.06] p-4">
              <h2 className="font-semibold text-ink">Copia la llave «{created.name}» ahora</h2>
              <p className="mt-1 text-sm text-ink-2">Es la única vez que se muestra completa. Guárdala en el sistema que la usará, no la envíes por correo ni chat.</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <code className="break-all rounded-lg border border-line bg-white px-3 py-2 font-mono text-[13px] text-ink">{created.key}</code>
                <Button size="sm" variant="secondary" icon={Copy} onClick={() => void copy(created.key)}>
                  Copiar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setCreated(null)}>
                  Ya la guardé
                </Button>
              </div>
            </section>
          ) : null}

          <section className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="font-semibold text-ink">Llaves de la sede</h2>
            {items.length ? (
              <ul className="mt-2 divide-y divide-line">
                {items.map((k) => (
                  <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                        <KeyRound className="h-4 w-4 text-ink-2" aria-hidden />
                        {k.name}
                        <code className="font-mono text-xs text-ink-2">{k.prefix}…</code>
                        {k.revokedAt ? <Badge tone="danger">Revocada</Badge> : <Badge tone="success">Activa</Badge>}
                      </p>
                      <p className="text-xs text-ink-2">
                        {k.scopes.map(scopeLabel).join(" · ")} · creada {when(k.createdAt)}
                        {k.lastUsedAt ? ` · último uso ${when(k.lastUsedAt)}` : " · sin uso"}
                        {k.revokedAt ? ` · revocada ${when(k.revokedAt)}` : ""}
                      </p>
                    </div>
                    {!k.revokedAt ? <Button size="sm" variant="ghost" icon={Trash2} onClick={() => void revoke(k)}>Revocar</Button> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-ink-2">Todavía no hay llaves.</p>
            )}

            {available ? (
              <div className="mt-4 grid gap-3 border-t border-line pt-4">
                <Field label="Nueva llave" hint="Un nombre que diga quién la usa, por ejemplo «ERP contabilidad».">
                  <Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
                </Field>
                <fieldset className="flex flex-col gap-2">
                  <legend className="mb-1 text-sm font-medium text-ink">Qué puede leer</legend>
                  {API_SCOPES.map((s) => (
                    <label key={s.key} className="flex items-start gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        className="mt-1"
                        checked={scopes.includes(s.key)}
                        onChange={(e) => setScopes((cur) => (e.target.checked ? [...cur, s.key] : cur.filter((x) => x !== s.key)))}
                      />
                      <span>
                        <span className="font-medium">{s.label}</span>
                        <span className="block text-xs text-ink-2">{s.hint}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <div>
                  <Button icon={Plus} loading={busy} onClick={() => void create()}>
                    Crear llave
                  </Button>
                </div>
              </div>
            ) : null}
          </section>

          <WebhooksPanel available={available} />

          <section className="rounded-2xl border border-line bg-surface p-4 text-sm text-ink">
            <h2 className="font-semibold">Cómo se usa la API</h2>
            <p className="mt-1 text-ink-2">Envía la llave en el encabezado Authorization. Hasta 120 solicitudes por minuto por llave; cada lectura queda en el Historial de actividades.</p>
            <pre className="mt-3 overflow-x-auto rounded-lg bg-[#0d1b2a] p-3 font-mono text-[12.5px] leading-relaxed text-white">
              {`curl -H "Authorization: Bearer zk_…" \\
  "${origin}/api/v1/appointments?from=2026-12-01T00:00:00-03:00&to=2026-12-31T00:00:00-03:00"`}
            </pre>
            <ul className="mt-3 list-disc space-y-1 pl-5 text-ink-2">
              <li><code>GET /api/v1/patients</code> · <code>?updatedSince=</code>, <code>?limit=</code> (1 a 200), <code>?cursor=</code></li>
              <li><code>GET /api/v1/patients/{"{id}"}</code></li>
              <li><code>GET /api/v1/appointments</code> · <code>from</code> y <code>to</code> obligatorios (máximo 93 días), <code>?status=</code>, <code>?patientId=</code></li>
              <li><code>GET /api/v1/professionals</code></li>
              <li><code>GET /api/v1/reports/{"{citas|ingresos|tratamientos|insumos|sedes}"}</code> · CSV, <code>?from=</code> y <code>?to=</code> (AAAA-MM-DD, máximo 731 días)</li>
            </ul>
            <p className="mt-2 text-ink-2">Las listas responden <code>{"{ data, nextCursor }"}</code>: si <code>nextCursor</code> no es null, pide la página siguiente con <code>?cursor=</code>.</p>
          </section>

          {/* F-042: conectar con otras apps sin programar, usando los webhooks y la API de arriba. */}
          <section className="rounded-2xl border border-line bg-surface p-4 text-sm text-ink">
            <h2 className="font-semibold">Conectar con otras apps (Zapier, Make, n8n)</h2>
            <p className="mt-1 text-ink-2">Con los webhooks, cada cita o paciente nuevo puede llegar a tu planilla, tu CRM externo o tu correo, sin programar:</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-ink-2">
              <li>En Zapier crea un Zap con <b>Webhooks by Zapier › Catch Hook</b> (en Make: <b>Webhooks › Custom webhook</b>; en n8n: el nodo <b>Webhook</b>) y copia la dirección que te da.</li>
              <li>Pégala arriba en <b>Dirección (https)</b>, elige los eventos (por ejemplo, «Cita creada») y pulsa <b>Agregar webhook</b>.</li>
              <li>Pulsa <b>Probar</b>: la app recibe un evento <code>ping</code> y ya puedes mapear los campos (<code>data.startAt</code>, <code>data.status</code>, <code>data.patientId</code>; en pacientes, <code>data.firstName</code>, <code>data.email</code>…).</li>
              <li>Agrega el paso siguiente: una fila en Google Sheets, un contacto en tu CRM, un aviso en Slack…</li>
            </ol>
            <p className="mt-2 text-ink-2">Para leer datos en vez de recibirlos (por ejemplo, la agenda de mañana), usa un paso HTTP con la llave en <code>Authorization</code>. Si la app permite un paso de código, verifica la firma <code>Zensya-Signature</code> como se explica en la documentación de la API.</p>
          </section>
        </>
      ) : null}
    </div>
  );
}
