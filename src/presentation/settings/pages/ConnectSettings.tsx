"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BarChart3, Copy, KeyRound, Plus, Trash2, Zap } from "lucide-react";
import { API_SCOPES, type ApiScope } from "@/lib/api/scopes";
import { REPORT_TABLES, powerQuery, sheetsScript, type ReportTable } from "@/lib/reportes/connect";
import { WEBHOOK_EVENTS, type WebhookEvent } from "@/lib/webhooks/events";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Badge, Button, Field, Input } from "@/presentation/ui";
import { Switch } from "@/presentation/ui/Switch";
import { Banner, Choice, ItemList, ItemRow, Multi, SettingCard, SettingPage, SettingWait, linkButton, request, useSetting } from "../kit";

type Key = { id: string; name: string; prefix: string; scopes: string[]; createdAt: string; lastUsedAt: string | null; revokedAt: string | null };
type Endpoint = { id: string; url: string; events: string[]; description: string | null; active: boolean; consecutiveFailures: number; lastDeliveryAt: string | null; disabledReason: string | null };

const KEYS = "/api/configuracion/api-keys";
const HOOKS = "/api/configuracion/webhooks";
const when = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Santiago" }).format(new Date(iso));
const host = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};
const join = (list: string[]) => (list.length < 2 ? (list[0] ?? "") : `${list.slice(0, -1).join(", ")} y ${list[list.length - 1]}`);

/** Lo que puede leer cada llave y lo que avisa Zensya, en palabras de la clínica. */
const READS: Record<ApiScope, { label: string; hint: string }> = {
  "patients:read": { label: "Pacientes", hint: "Nombre, RUT, contacto y fecha de nacimiento." },
  "appointments:read": { label: "Citas", hint: "Fecha, hora, estado, profesional y box." },
  "professionals:read": { label: "Profesionales", hint: "Quiénes atienden en la clínica." },
  "reports:read": { label: "Reportes", hint: "Cifras de citas, ingresos e insumos, sin nombres." },
};
const TELLS: Record<WebhookEvent, string> = { "appointment.created": "Cita nueva", "appointment.updated": "Una cita cambia", "appointment.cancelled": "Una cita se anula", "patient.created": "Paciente nuevo", "patient.updated": "Un paciente cambia" };

function useCopy() {
  const toast = useToast();
  return async (text: string, message = "Copiado.") => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ message, tone: "success" });
    } catch {
      toast({ message: "No se pudo copiar. Selecciona el texto y cópialo a mano.", tone: "error" });
    }
  };
}

/** Equipo y seguridad › Conectar otros programas. Lo común arriba; lo de programadores, al final y cerrado. */
export default function ConnectSettings() {
  const keys = useSetting(KEYS, (j) => ({ items: (j.items as Key[]) ?? [], available: Boolean(j.available) }));
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  if (!keys.value) {
    return (
      <SettingPage id="api">
        <SettingWait error={keys.error} onRetry={() => void keys.load()} />
      </SettingPage>
    );
  }
  const { items, available } = keys.value;
  return (
    <SettingPage id="api">
      {available ? null : <Banner tone="warning" action={<Link href="/configuracion/plan" className={linkButton()}>Ver los planes</Link>}>Conectar otros programas viene en el plan Total.</Banner>}
      {available ? <Sheets origin={origin} reload={keys.load} /> : null}
      <Tells available={available} />
      <Reads items={items} available={available} reload={keys.load} />
      {available ? <ForDevelopers origin={origin} /> : null}
    </SettingPage>
  );
}

const APPS = [{ value: "excel" as const, label: "Excel" }, { value: "sheets" as const, label: "Google Sheets" }, { value: "powerbi" as const, label: "Power BI" }];
type App = (typeof APPS)[number]["value"];
const STEPS: Record<App, string[]> = {
  excel: ["En Excel abre Datos › Obtener datos › De otras fuentes › Consulta en blanco.", "Abre «Editor avanzado», borra lo que hay, pega el texto y aprieta «Listo».", "Si pregunta cómo conectarse, elige «Anónimo».", "Para traer lo nuevo, aprieta «Actualizar todo»."],
  sheets: ["En Google Sheets abre Extensiones › Apps Script.", "Borra lo que hay, pega el texto y aprieta «Ejecutar». Google te pedirá permiso.", "Cada tema queda en su propia hoja.", "Para que se actualice solo, agrega un activador diario en el ícono del reloj."],
  powerbi: ["En Power BI Desktop abre «Obtener datos» y elige «Consulta en blanco».", "Abre «Editor avanzado», borra lo que hay, pega el texto y aprieta «Listo».", "Si pregunta cómo conectarse, elige «Anónimo».", "Repite con cada tema que quieras cruzar."],
};

function Sheets({ origin, reload }: { origin: string; reload: () => Promise<void> }) {
  const toast = useToast();
  const copy = useCopy();
  const [app, setApp] = useState<App>("excel");
  const [table, setTable] = useState<ReportTable>("citas");
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function start() {
    setBusy(true);
    const res = await request<{ key: string }>(KEYS, "POST", { name: "Excel, Sheets y Power BI", scopes: ["reports:read"] });
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    setKey(res.data.key);
    await reload();
  }
  const text = key ? (app === "sheets" ? sheetsScript(origin, key) : powerQuery(origin, key, table)) : "";
  return (
    <SettingCard id="power-bi" icon={BarChart3} title="Ver tus cifras en Excel, Google Sheets o Power BI" hint="Citas, ingresos, tratamientos, insumos y sedes. Sin nombres de pacientes, RUT ni datos clínicos.">
      <Choice label="¿Qué programa usas?" value={app} options={APPS} onChange={setApp} />
      {app === "sheets" ? null : <Choice label="¿Qué quieres ver?" value={table} options={REPORT_TABLES.map((t) => ({ value: t.key as ReportTable, label: t.label }))} onChange={setTable} />}
      {key ? (
        <>
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-[15px] leading-relaxed text-ink marker:font-semibold marker:text-accent-strong">
            <li>Copia este texto: <Button size="sm" icon={Copy} className="ml-1" onClick={() => void copy(text, "Copiado. Ahora sigue los pasos.")}>Copiar</Button></li>
            {STEPS[app].map((s) => <li key={s}>{s}</li>)}
          </ol>
          <p className="text-[14px] text-ink-2">El texto lleva tu llave: no se lo mandes a nadie. Al salir de esta página no se vuelve a mostrar.</p>
        </>
      ) : (
        <Button className="self-start" loading={busy} onClick={() => void start()}>Conectar</Button>
      )}
    </SettingCard>
  );
}

function Tells({ available }: { available: boolean }) {
  const toast = useToast();
  const confirm = useConfirm();
  const copy = useCopy();
  const hooks = useSetting(HOOKS, (j) => ({ endpoints: (j.endpoints as Endpoint[]) ?? [] }));
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEvent[]>(["appointment.created", "appointment.updated", "appointment.cancelled"]);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const list = hooks.value?.endpoints ?? [];
  if (!available && !list.length) return null;

  async function call<T>(key: string, path: string, method: string, body?: unknown): Promise<T | null> {
    setBusy(key);
    const res = await request<T>(path, method, body);
    setBusy(null);
    if (res.ok) return res.data;
    toast({ message: res.error, tone: "error" });
    return null;
  }
  async function add() {
    if (!/^https:\/\/\S+\.\S+/.test(url.trim())) return toast({ message: "Pega la dirección que te dio el otro programa. Empieza con https://", tone: "error" });
    if (!events.length) return toast({ message: "Elige al menos una cosa para avisar.", tone: "error" });
    const res = await call<{ secret: string }>("add", HOOKS, "POST", { url: url.trim(), events, description: null });
    if (!res) return;
    setSecret(res.secret);
    setUrl("");
    setAdding(false);
    toast({ message: "Listo. Zensya avisará lo que pase desde ahora.", tone: "success" });
    await hooks.load();
  }
  async function test(e: Endpoint) {
    const res = await call<{ result: { ok: boolean; error: string | null } }>(e.id, `${HOOKS}/${e.id}/probar`, "POST");
    if (!res) return;
    toast(res.result.ok ? { message: `Funciona: ${host(e.url)} recibió la prueba.`, tone: "success" } : { message: `${host(e.url)} no recibió la prueba. Revisa que la dirección esté bien copiada.`, tone: "error" });
    await hooks.load();
  }
  async function remove(e: Endpoint) {
    if (!(await confirm({ title: `¿Dejar de avisar a ${host(e.url)}?`, message: "Ese programa ya no recibirá nada de Zensya. Si lo quieres de vuelta, hay que agregarlo otra vez.", confirmLabel: "Dejar de avisar", tone: "danger" }))) return;
    if (await call(e.id, `${HOOKS}/${e.id}`, "DELETE")) await hooks.load();
  }

  return (
    <SettingCard icon={Zap} title="Avisar a otro programa cuando algo pasa" hint="Por ejemplo: cada cita nueva se anota sola en tu planilla. Sirve con Zapier, Make, n8n o el programa que te haga tu informático." action={available && !adding ? <Button variant="secondary" icon={Plus} onClick={() => setAdding(true)}>Agregar</Button> : null}>
      {secret ? (
        <Banner tone="success" action={<><Button size="sm" variant="secondary" icon={Copy} onClick={() => void copy(secret)}>Copiar clave</Button><Button size="sm" variant="ghost" onClick={() => setSecret(null)}>No la necesito</Button></>}>
          <b>Ya quedó conectado.</b> Si tu programador te pide la clave secreta, cópiala ahora: no se vuelve a mostrar.
        </Banner>
      ) : null}
      {adding ? (
        <form className="flex flex-col gap-5 rounded-2xl border border-accent/50 bg-white p-4" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <Field label="Pega la dirección que te dio el otro programa"><Input value={url} maxLength={500} inputMode="url" placeholder="https://hooks.zapier.com/…" onChange={(e) => setUrl(e.target.value)} /></Field>
          <Multi label="¿Qué quieres que avise?" values={events} options={WEBHOOK_EVENTS.map((e) => ({ value: e.key as WebhookEvent, label: TELLS[e.key as WebhookEvent] }))} onChange={setEvents} />
          <details className="text-[14.5px] text-ink-2">
            <summary className="cursor-pointer font-semibold text-accent-strong">¿De dónde saco esa dirección?</summary>
            <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 leading-relaxed">
              <li><b className="text-ink">Zapier:</b> crea un Zap, elige «Webhooks by Zapier» y luego «Catch Hook».</li>
              <li><b className="text-ink">Make:</b> agrega «Webhooks» y luego «Custom webhook».</li>
              <li><b className="text-ink">n8n:</b> agrega el nodo «Webhook».</li>
              <li><b className="text-ink">Otro programa:</b> pídesela a quien lo maneja.</li>
            </ul>
          </details>
          <div className="flex gap-2"><Button type="submit" loading={busy === "add"}>Guardar</Button><Button variant="ghost" onClick={() => setAdding(false)}>Cancelar</Button></div>
        </form>
      ) : null}
      {list.length ? (
        <ItemList label="Programas a los que avisa">
          {list.map((e) => (
            <ItemRow
              key={e.id}
              title={host(e.url)}
              detail={join(e.events.map((k) => TELLS[k as WebhookEvent] ?? k)).toLowerCase()}
              open={open === e.id}
              onToggle={() => setOpen(open === e.id ? null : e.id)}
              muted={!e.active}
              badge={e.consecutiveFailures ? <Badge tone="warning">No responde</Badge> : null}
              trailing={<Switch checked={e.active} busy={busy === e.id} label={`Avisar a ${host(e.url)}`} onChange={async (active) => { if (await call(e.id, `${HOOKS}/${e.id}`, "PATCH", { active })) await hooks.load(); }} />}
            >
              <p className="break-all text-[14.5px] text-ink-2">{e.url}</p>
              <p className="text-[14.5px] text-ink-2">{e.disabledReason && !e.active ? e.disabledReason : e.lastDeliveryAt ? `Último aviso: ${when(e.lastDeliveryAt)}.` : "Todavía no ha avisado nada."}</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" loading={busy === e.id} onClick={() => void test(e)}>Mandar una prueba</Button>
                <Button size="sm" variant="ghost" icon={Trash2} className="!text-danger" onClick={() => void remove(e)}>Dejar de avisar</Button>
              </div>
            </ItemRow>
          ))}
        </ItemList>
      ) : null}
    </SettingCard>
  );
}

function Reads({ items, available, reload }: { items: Key[]; available: boolean; reload: () => Promise<void> }) {
  const toast = useToast();
  const confirm = useConfirm();
  const copy = useCopy();
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<ApiScope[]>(["appointments:read"]);
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const active = items.filter((k) => !k.revokedAt);
  const old = items.filter((k) => k.revokedAt);
  if (!available && !active.length) return null;

  async function create() {
    if (!name.trim()) return toast({ message: "Escribe quién la va a usar.", tone: "error" });
    if (!scopes.length) return toast({ message: "Elige al menos una cosa que pueda leer.", tone: "error" });
    setBusy(true);
    const res = await request<{ key: string }>(KEYS, "POST", { name: name.trim(), scopes });
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    setCreated({ name: name.trim(), key: res.data.key });
    setName("");
    setAdding(false);
    await reload();
  }
  async function revoke(k: Key) {
    if (!(await confirm({ title: `¿Cortar el acceso de «${k.name}»?`, message: "Deja de leer tus datos al tiro. No se puede deshacer: si lo quieres de vuelta, hay que crear otra llave.", confirmLabel: "Cortar el acceso", tone: "danger" }))) return;
    const res = await request(`${KEYS}/${k.id}`, "DELETE");
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    await reload();
  }
  return (
    <SettingCard icon={KeyRound} title="Dejar que otro programa lea tus datos" hint="Le das una llave a tu programador o al otro sistema. Solo puede leer, nunca cambiar nada, y nunca ve fichas clínicas." action={available && !adding ? <Button variant="secondary" icon={Plus} onClick={() => setAdding(true)}>Crear llave</Button> : null}>
      {created ? (
        <Banner tone="success" action={<Button size="sm" variant="ghost" onClick={() => setCreated(null)}>Ya la guardé</Button>}>
          <b>Copia la llave de «{created.name}» ahora.</b> No se vuelve a mostrar.
          <span className="mt-2 flex flex-wrap items-center gap-2"><code className="select-all break-all rounded-lg bg-white px-3 py-2 text-[13.5px] text-ink">{created.key}</code><Button size="sm" icon={Copy} onClick={() => void copy(created.key)}>Copiar</Button></span>
        </Banner>
      ) : null}
      {adding ? (
        <form className="flex flex-col gap-5 rounded-2xl border border-accent/50 bg-white p-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <Field label="¿Quién la va a usar?"><Input value={name} maxLength={60} placeholder="Programa de contabilidad" onChange={(e) => setName(e.target.value)} /></Field>
          <Multi cards label="¿Qué puede leer?" values={scopes} options={API_SCOPES.map((s) => ({ value: s.key as ApiScope, ...READS[s.key as ApiScope] }))} onChange={setScopes} />
          <div className="flex gap-2"><Button type="submit" loading={busy}>Crear llave</Button><Button variant="ghost" onClick={() => setAdding(false)}>Cancelar</Button></div>
        </form>
      ) : null}
      {active.length ? (
        <ItemList label="Programas que leen tus datos">
          {active.map((k) => (
            <ItemRow key={k.id} title={k.name} detail={`Lee ${join(k.scopes.map((s) => (READS[s as ApiScope]?.label ?? s).toLowerCase()))}`} open={open === k.id} onToggle={() => setOpen(open === k.id ? null : k.id)}>
              <p className="text-[14.5px] leading-relaxed text-ink-2">Creada el {when(k.createdAt)}. {k.lastUsedAt ? `Se usó por última vez el ${when(k.lastUsedAt)}.` : "Todavía no se usa."} Empieza con {k.prefix}…</p>
              <Button size="sm" variant="ghost" icon={Trash2} className="self-start !text-danger" onClick={() => void revoke(k)}>Cortar el acceso</Button>
            </ItemRow>
          ))}
        </ItemList>
      ) : null}
      {old.length ? (
        <details className="text-[14.5px] text-ink-2">
          <summary className="cursor-pointer font-medium">Accesos que ya cortaste ({old.length})</summary>
          <ul className="mt-2 flex flex-col gap-1">{old.map((k) => <li key={k.id}>{k.name}, cortado el {when(k.revokedAt!)}</li>)}</ul>
        </details>
      ) : null}
    </SettingCard>
  );
}

/** Lo único técnico de la página: para quien programa la conexión. */
function ForDevelopers({ origin }: { origin: string }) {
  const code = "rounded bg-slate-100 px-1.5 py-0.5 text-[13px]";
  return (
    <SettingCard>
      <details>
        <summary className="cursor-pointer text-[15.5px] font-semibold text-ink">Para quien programa la conexión</summary>
        <div className="mt-4 flex flex-col gap-4 text-[14.5px] leading-relaxed text-ink-2">
          <p>Manda esta parte a tu programador. La llave va en el encabezado <code className={code}>Authorization</code>. Hasta 120 solicitudes por minuto por llave; cada lectura queda en el Historial.</p>
          <pre className="overflow-x-auto rounded-xl bg-[#0d1b2a] p-4 text-[12.5px] text-white">{`curl -H "Authorization: Bearer zk_…" \\\n  "${origin}/api/v1/appointments?from=2027-01-01T00:00:00-03:00&to=2027-01-31T00:00:00-03:00"`}</pre>
          <ul className="flex list-disc flex-col gap-1.5 pl-5">
            <li><code className={code}>GET /api/v1/patients</code> con <code className={code}>updatedSince</code>, <code className={code}>limit</code> (1 a 200) y <code className={code}>cursor</code></li>
            <li><code className={code}>GET /api/v1/patients/{"{id}"}</code></li>
            <li><code className={code}>GET /api/v1/appointments</code> con <code className={code}>from</code> y <code className={code}>to</code> obligatorios (máximo 93 días), <code className={code}>status</code> y <code className={code}>patientId</code></li>
            <li><code className={code}>GET /api/v1/professionals</code></li>
            <li><code className={code}>GET /api/v1/reports/{"{citas|ingresos|tratamientos|insumos|sedes}"}</code> en CSV, con <code className={code}>from</code> y <code className={code}>to</code> (AAAA-MM-DD, máximo 731 días)</li>
          </ul>
          <p>Las listas responden <code className={code}>{"{ data, nextCursor }"}</code>. Si <code className={code}>nextCursor</code> no es null, pide la página siguiente con <code className={code}>cursor</code>.</p>
          <p>Cada aviso es un POST JSON <code className={code}>{"{ id, type, createdAt, clinicId, data }"}</code> con <code className={code}>Zensya-Event</code>, <code className={code}>Zensya-Delivery</code> y <code className={code}>Zensya-Signature: t=…,v1=…</code>, donde v1 es el HMAC-SHA256 en hex de <code className={code}>{"`${t}.${cuerpo}`"}</code> con la clave secreta. Se envían cada 5 minutos y se reintentan hasta 12 horas. Responde 2xx para darlo por recibido.</p>
        </div>
      </details>
    </SettingCard>
  );
}
