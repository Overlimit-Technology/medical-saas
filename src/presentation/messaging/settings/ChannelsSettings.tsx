"use client";

import "../messaging.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/presentation/common/dialogs";
import { MessagingRepositoryHttp } from "@/data/messaging/MessagingRepository";
import type { ChannelConnection, ConnectionsState, InboxChannel } from "@/domain/messaging/entities";
import { AlertIcon, CheckIcon } from "../icons";
import { agoLabel } from "../format";
import { useCrmTheme } from "../useCrmTheme";
import TemplatesCard from "./TemplatesCard";
import WebChatCard from "./WebChatCard";
import { isFacebookOrigin, loadFacebookSdk, parseSignupEvent, type SignupEvent } from "./facebookSdk";
import { formatCLPNet } from "@/lib/format/clp";

// Configuracion > CRM > "Conectar canales": WhatsApp (Embedded Signup), Instagram y Messenger
// (Facebook Login for Business con paginas) y Plantillas de WhatsApp. En modo prototipo los estados
// son simulados y se pueden cambiar con "Estado de ejemplo (solo prototipo)".

type UiState = "sin" | "conectando" | "conectado" | "error";
type Busy = null | { channel: InboxChannel; kind: "meta" | "saving" | "retry" | "disconnect" };

const UI_LABEL: Record<UiState, string> = { sin: "Sin conectar", conectando: "Conectando", conectado: "Conectado", error: "Error" };
const UI_PILL: Record<UiState, string> = { sin: "pill neutral", conectando: "pill st-pend", conectado: "pill st-res", error: "pill danger" };
const NAMES: Record<InboxChannel, string> = { WHATSAPP: "WhatsApp", INSTAGRAM: "Instagram", MESSENGER: "Facebook Messenger", WEB: "Chat del sitio web" };
const DEMO_STATE: Record<UiState, "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "ERROR"> = { sin: "DISCONNECTED", conectando: "CONNECTING", conectado: "CONNECTED", error: "ERROR" };

const WA_STEPS: Array<[string, string]> = [
  ["Inicia sesión en Meta", "Cuenta de Facebook y portafolio comercial"],
  ["Elige y verifica el número", "Código por SMS o llamada"],
  ["Autoriza a Zensya", "Permisos para recibir y enviar mensajes"],
];

function pickConnection(state: ConnectionsState | null, channel: InboxChannel): ChannelConnection | null {
  const rows = (state?.connections ?? []).filter((item) => item.channel === channel);
  return (
    // 2.3: con varios números, la tarjeta muestra primero el por defecto.
    rows.find((item) => item.status === "CONNECTED" && item.isDefault) ??
    rows.find((item) => item.status === "CONNECTED") ??
    rows.find((item) => item.status === "ERROR" || item.status === "PENDING") ??
    // 2.1: si Meta cortó el acceso, la tarjeta lo dice y ofrece «Reconectar».
    rows.filter((item) => item.status === "DISCONNECTED" && item.revokedAt).sort((a, b) => (b.revokedAt ?? "").localeCompare(a.revokedAt ?? ""))[0] ??
    null
  );
}

const isRevoked = (connection: ChannelConnection | null) => Boolean(connection && connection.status === "DISCONNECTED" && connection.revokedAt);

function uiStateOf(connection: ChannelConnection | null, busy: Busy, channel: InboxChannel): UiState {
  if (busy?.channel === channel && (busy.kind === "meta" || busy.kind === "saving")) return "conectando";
  if (isRevoked(connection)) return "error";
  if (!connection || connection.status === "DISCONNECTED") return "sin";
  if (connection.status === "PENDING") return "conectando";
  if (connection.status === "CONNECTED") return connection.tokenProblem ? "error" : "conectado";
  return "error";
}

export default function ChannelsSettings({ isAdmin = true }: { isAdmin?: boolean }) {
  const repo = useMemo(() => new MessagingRepositoryHttp(), []);
  const toast = useToast();
  const { theme } = useCrmTheme();
  const [state, setState] = useState<ConnectionsState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [errors, setErrors] = useState<Partial<Record<InboxChannel, string>>>({});
  const [askDisconnect, setAskDisconnect] = useState<InboxChannel | null>(null);
  // 2.3: canal con costo esperando que el administrador confirme el precio.
  const [feeAsk, setFeeAsk] = useState<"MESSENGER" | "INSTAGRAM" | null>(null);
  const feeAccepted = useRef(false);
  const [labels, setLabels] = useState<Record<string, string>>({});
  const [pageChoice, setPageChoice] = useState<null | { channel: "MESSENGER" | "INSTAGRAM"; connectionId: string; pages: Array<{ id: string; name: string; instagramUsername: string | null }> }>(null);
  const pending = useRef<{ code: string | null; finish: Extract<SignupEvent, { kind: "FINISH" }> | null }>({ code: null, finish: null });
  const listener = useRef<((event: MessageEvent) => void) | null>(null);

  const load = useCallback(async () => {
    try {
      setState(await repo.connections());
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "No se pudo cargar el estado de los canales.");
    }
  }, [repo]);

  useEffect(() => {
    void load();
    return () => {
      if (listener.current) window.removeEventListener("message", listener.current);
    };
  }, [load]);

  const demo = state?.mode.demo ?? false;
  const setError = (channel: InboxChannel, message: string | null) => setErrors((current) => ({ ...current, [channel]: message ?? undefined }));

  // ---------- Prototipo ----------
  const setDemo = async (channel: InboxChannel, ui: UiState, step = 1) => {
    try {
      await repo.setDemoChannel(channel, DEMO_STATE[ui], step);
      setAskDisconnect(null);
      await load();
    } catch (error) {
      toast({ message: error instanceof Error ? error.message : "No se pudo cambiar el estado.", tone: "error" });
    }
  };

  // ---------- WhatsApp real (Embedded Signup) ----------
  const submitWhatsApp = useCallback(async () => {
    const { code, finish } = pending.current;
    if (!code || !finish) return; // El code vive 30 s: se envia en cuanto estan el code y los ids.
    pending.current = { code: null, finish: null };
    setBusy({ channel: "WHATSAPP", kind: "saving" });
    try {
      await repo.completeWhatsApp({ code, wabaId: finish.wabaId, phoneNumberId: finish.phoneNumberId, businessId: finish.businessId, eventType: finish.eventType });
      toast({ message: "WhatsApp conectado.", tone: "success" });
      setError("WHATSAPP", null);
    } catch (error) {
      setError("WHATSAPP", error instanceof Error ? error.message : "No se pudo completar la conexión.");
    } finally {
      setBusy(null);
      await load();
    }
  }, [repo, toast, load]);

  const connectWhatsApp = async () => {
    if (demo) return setDemo("WHATSAPP", "conectando", 1);
    if (!state?.embeddedSignup) return;
    setError("WHATSAPP", null);
    setBusy({ channel: "WHATSAPP", kind: "meta" });
    pending.current = { code: null, finish: null };
    if (listener.current) window.removeEventListener("message", listener.current);
    listener.current = (event: MessageEvent) => {
      if (!isFacebookOrigin(event.origin)) return;
      const parsed = parseSignupEvent(event.data);
      if (!parsed) return;
      if (parsed.kind === "FINISH") {
        pending.current.finish = parsed;
        void submitWhatsApp();
      } else {
        setBusy(null);
        setError("WHATSAPP", parsed.kind === "CANCEL" ? "Cancelaste el proceso antes de terminar. Puedes volver a intentarlo." : parsed.message);
      }
    };
    window.addEventListener("message", listener.current);
    try {
      const { appId, configId, graphApiVersion } = state.embeddedSignup;
      const fb = await loadFacebookSdk(appId, graphApiVersion);
      fb.login(
        (response) => {
          const code = response.authResponse?.code;
          if (code) {
            pending.current.code = code;
            void submitWhatsApp();
          } else setBusy((current) => (current?.kind === "meta" ? null : current));
        },
        { config_id: configId, response_type: "code", override_default_response_type: true, extras: { setup: {} } }
      );
    } catch (error) {
      setBusy(null);
      setError("WHATSAPP", error instanceof Error ? error.message : "No se pudo abrir Meta.");
    }
  };

  const simulateWhatsApp = (which: "A" | "B") => {
    const fake = which === "A" ? { code: "FAKE_CODE_A", wabaId: "1000000000000001", phoneNumberId: "2000000000000001" } : { code: "FAKE_CODE_B", wabaId: "1000000000000002", phoneNumberId: "2000000000000002" };
    pending.current = { code: fake.code, finish: { kind: "FINISH", wabaId: fake.wabaId, phoneNumberId: fake.phoneNumberId, businessId: null, eventType: "FINISH" } };
    void submitWhatsApp();
  };

  // ---------- Messenger e Instagram reales (paginas) ----------
  const finishPages = async (channel: "MESSENGER" | "INSTAGRAM", code: string) => {
    setBusy({ channel, kind: "saving" });
    try {
      const result = await repo.completePages(channel, code, feeAccepted.current);
      if (result.needsSelection) {
        setPageChoice({ channel, connectionId: result.connection.id, pages: result.pages });
      } else {
        toast({ message: `${NAMES[channel]} conectado.`, tone: "success" });
        setError(channel, null);
      }
    } catch (error) {
      setError(channel, error instanceof Error ? error.message : "No se pudo conectar.");
    } finally {
      setBusy(null);
      await load();
    }
  };

  const connectPages = async (channel: "MESSENGER" | "INSTAGRAM", acceptFee = false) => {
    if (demo) return setDemo(channel, "conectando");
    if (!state?.pagesLogin) return;
    // 2.3: en Esencial y Consulta, Instagram y Messenger tienen costo: primero se muestra el precio y se pide confirmar.
    const fee = state.channelPricing?.[channel] ?? 0;
    if (fee > 0 && !acceptFee) {
      setFeeAsk(channel);
      return;
    }
    setFeeAsk(null);
    feeAccepted.current = acceptFee;
    setError(channel, null);
    setBusy({ channel, kind: "meta" });
    try {
      const { appId, configId, graphApiVersion } = state.pagesLogin;
      const fb = await loadFacebookSdk(appId, graphApiVersion);
      fb.login(
        (response) => {
          const code = response.authResponse?.code;
          if (code) void finishPages(channel, code);
          else {
            setBusy(null);
            setError(channel, "No se completó la autorización en Meta. Vuelve a intentarlo y acepta todos los permisos.");
          }
        },
        { config_id: configId, response_type: "code", override_default_response_type: true }
      );
    } catch (error) {
      setBusy(null);
      setError(channel, error instanceof Error ? error.message : "No se pudo abrir Meta.");
    }
  };

  const choosePage = async (pageId: string) => {
    if (!pageChoice) return;
    const { channel, connectionId } = pageChoice;
    setPageChoice(null);
    setBusy({ channel, kind: "saving" });
    try {
      await repo.selectPage(connectionId, pageId);
      toast({ message: `${NAMES[channel]} conectado.`, tone: "success" });
      setError(channel, null);
    } catch (error) {
      setError(channel, error instanceof Error ? error.message : "No se pudo conectar la página.");
    } finally {
      setBusy(null);
      await load();
    }
  };

  // ---------- 2.3: varios números de WhatsApp ----------
  const saveNumber = async (connection: ChannelConnection, input: { label?: string | null; isDefault?: true }) => {
    try {
      await repo.setConnectionPreferences(connection.id, input);
      if (input.isDefault) toast({ message: `${input.label ?? connection.label ?? connection.displayPhoneNumber ?? "El número"} queda como número por defecto.`, tone: "success" });
      await load();
    } catch (error) {
      toast({ message: error instanceof Error ? error.message : "No se pudo guardar el número.", tone: "error" });
    }
  };

  // ---------- Comunes ----------
  const retry = async (connection: ChannelConnection) => {
    setBusy({ channel: connection.channel, kind: "retry" });
    try {
      await repo.retryWhatsApp(connection.id);
      toast({ message: "Conexión reparada.", tone: "success" });
      setError(connection.channel, null);
    } catch (error) {
      setError(connection.channel, error instanceof Error ? error.message : "No se pudo reintentar.");
    } finally {
      setBusy(null);
      await load();
    }
  };

  const disconnect = async (channel: InboxChannel, connection: ChannelConnection | null) => {
    if (demo) {
      await setDemo(channel, "sin");
      toast({ message: `${NAMES[channel]} desconectado (prototipo).`, tone: "info" });
      return;
    }
    if (!connection) return;
    setBusy({ channel, kind: "disconnect" });
    try {
      const warning = await repo.disconnect(connection.id);
      toast({ message: warning ? `${NAMES[channel]} desconectado. Aviso: ${warning}` : `${NAMES[channel]} desconectado.`, tone: "info" });
      setAskDisconnect(null);
    } catch (error) {
      setError(channel, error instanceof Error ? error.message : "No se pudo desconectar.");
    } finally {
      setBusy(null);
      await load();
    }
  };

  const wa = pickConnection(state, "WHATSAPP");
  const waNumbers = (state?.connections ?? []).filter((item) => item.channel === "WHATSAPP" && item.status === "CONNECTED");
  const ig = pickConnection(state, "INSTAGRAM");
  const fb = pickConnection(state, "MESSENGER");
  const waState = uiStateOf(wa, busy, "WHATSAPP");
  const igState = uiStateOf(ig, busy, "INSTAGRAM");
  const fbState = uiStateOf(fb, busy, "MESSENGER");
  const waStep = demo ? wa?.demoStep ?? 1 : 1;
  const activity = state?.activity;
  const missingVars = state && !demo && !state.configured ? [...state.missing.map((item) => item.name), ...state.problems] : [];

  const simSelector = (channel: InboxChannel, current: UiState) =>
    demo && (
      <div className="sim">
        <span className="seg-l">Estado de ejemplo (solo prototipo)</span>
        <div className="seg" role="group" aria-label={`Estado de ejemplo de ${NAMES[channel]}`}>
          {(["sin", "conectando", "conectado", "error"] as UiState[]).map((option) => (
            <button key={option} type="button" aria-pressed={current === option} onClick={() => void setDemo(channel, option)}>
              {UI_LABEL[option]}
            </button>
          ))}
        </div>
      </div>
    );

  const disconnectBlock = (channel: InboxChannel, connection: ChannelConnection | null, question: string, extra?: React.ReactNode) =>
    askDisconnect === channel ? (
      <>
        <div className="alert err" role="alert">
          <span>
            <b>¿Desconectar {NAMES[channel]}?</b>
            {question}
          </span>
        </div>
        <div className="actions start">
          <button type="button" className="btn" onClick={() => setAskDisconnect(null)}>
            Cancelar
          </button>
          <button type="button" className="btn btn-d" disabled={busy !== null} onClick={() => void disconnect(channel, connection)}>
            {busy?.kind === "disconnect" ? "Desconectando…" : "Sí, desconectar"}
          </button>
        </div>
      </>
    ) : (
      <div className="actions start">
        {extra}
        <button type="button" className="btn btn-d" onClick={() => setAskDisconnect(channel)}>
          Desconectar
        </button>
      </div>
    );

  const errorAlert = (channel: InboxChannel, connection: ChannelConnection | null, title: string) => {
    const revoked = isRevoked(connection);
    const message = revoked
      ? `${connection?.revokedReason ?? "Meta cortó el acceso."} No llegan ni salen mensajes por este canal hasta que lo reconectes.`
      : errors[channel] ?? connection?.tokenProblem ?? connection?.lastError ?? "Meta rechazó la conexión. Vuelve a intentarlo.";
    return (
      <div className="alert err" role="alert">
        <AlertIcon />
        <span>
          <b>{revoked ? "Se desconectó desde Meta" : title}</b>
          {message}
        </span>
      </div>
    );
  };

  const flowError = (channel: InboxChannel, ui: UiState) =>
    errors[channel] && ui !== "error" ? (
      <div className="alert err" role="alert">
        <AlertIcon />
        <span>{errors[channel]}</span>
      </div>
    ) : null;

  const pagesUnavailable = !demo && state && (!state.configured || state.pagesLoginMissing);

  // 2.3: precio del canal según el plan, y confirmación antes de abrir Meta.
  const priceLine = (channel: "MESSENGER" | "INSTAGRAM") => {
    if (demo || !state?.channelPricing) return null;
    const fee = state.channelPricing[channel] ?? 0;
    return <p className="hint">{fee > 0 ? `Cuesta ${formatCLPNet(fee)} al mes en tu plan. Se suma a tu próxima cuota.` : "Incluido en tu plan."}</p>;
  };
  const feeConfirm = (channel: "MESSENGER" | "INSTAGRAM") =>
    feeAsk === channel ? (
      <>
        <div className="alert warn" role="alert">
          <span>
            <b>¿Conectar {NAMES[channel]} por {formatCLPNet(state?.channelPricing?.[channel] ?? 0)} al mes?</b>
            El cargo se suma a la cuota de tu suscripción desde este mes y se deja de cobrar si lo desconectas. En los planes Plus y Total va incluido.
          </span>
        </div>
        <div className="actions start">
          <button type="button" className="btn" onClick={() => setFeeAsk(null)}>Cancelar</button>
          <button type="button" className="btn btn-p" disabled={busy !== null} onClick={() => void connectPages(channel, true)}>Sí, conectar</button>
        </div>
      </>
    ) : null;

  const numbersBlock =
    !demo && waNumbers.length > 0 ? (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span className="seg-l">Números de la sede</span>
        <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
          Los recordatorios y avisos automáticos salen del número por defecto. En la bandeja, cada conversación se responde por el número que recibió el mensaje.
        </p>
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
          {waNumbers.map((n) => {
            const isDefault = n.isDefault || (!waNumbers.some((x) => x.isDefault) && n.id === waNumbers[0]?.id);
            return (
              <li key={n.id} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span className="mono" style={{ minWidth: 140 }}>{n.displayPhoneNumber ?? "—"}</span>
                <input
                  aria-label={`Nombre del número ${n.displayPhoneNumber ?? ""}`}
                  placeholder="Nombre (ej.: Recepción)"
                  maxLength={40}
                  disabled={!isAdmin}
                  value={labels[n.id] ?? n.label ?? ""}
                  onChange={(e) => setLabels((cur) => ({ ...cur, [n.id]: e.target.value }))}
                  onBlur={() => {
                    const next = (labels[n.id] ?? n.label ?? "").trim();
                    if (next !== (n.label ?? "")) void saveNumber(n, { label: next || null });
                  }}
                  style={{ flex: 1, minWidth: 160, minHeight: 36, border: "1px solid var(--line)", borderRadius: 10, background: "var(--surface)", padding: "0 10px", color: "var(--fg)", fontSize: 13.5 }}
                />
                {isDefault ? (
                  <span className="pill st-res">Por defecto</span>
                ) : (
                  <button type="button" className="btn" disabled={!isAdmin} onClick={() => void saveNumber(n, { isDefault: true })}>
                    Usar por defecto
                  </button>
                )}
                {waNumbers.length > 1 && (
                  <button type="button" className="btn btn-d" disabled={!isAdmin || busy !== null} onClick={() => void disconnect("WHATSAPP", n)}>
                    Quitar
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <div className="actions start">
          <button type="button" className="btn" disabled={!isAdmin || busy !== null || !state?.embeddedSignup} onClick={() => void connectWhatsApp()}>
            Agregar otro número
          </button>
        </div>
      </div>
    ) : null;

  return (
    <div className="zcrm" data-theme={theme} style={{ background: "transparent" }}>
      <div className="cfg">
        <div>
          <nav className="crumb" aria-label="Ruta">
            <span>Configuración</span>
            <span aria-hidden="true">/</span>
            <span>CRM</span>
            <span aria-hidden="true">/</span>
            <span aria-current="page" style={{ color: "var(--fg)", fontWeight: 600 }}>Canales de mensajería</span>
          </nav>
          <h1>Conectar canales</h1>
          <p className="lead">
            Conecta las cuentas de Meta de {demo ? "Clínica Demo" : "tu clínica"} para responder WhatsApp, Instagram y Messenger desde una sola bandeja. Cada canal se conecta una vez y lo usa todo el equipo.
          </p>
          {demo && (
            <p className="lead" style={{ marginTop: 8 }}>
              <span className="tag-proto">Modo prototipo</span> Las conexiones son simuladas: no se llama a Meta.
            </p>
          )}
        </div>

        {loadError && (
          <div className="alert err" role="alert">
            <span>{loadError}</span>
          </div>
        )}
        {missingVars.length > 0 && (
          <div className="alert warn" role="status">
            <span>
              <b>La conexión con Meta aún no está habilitada en el servidor.</b>
              Falta configurar: {missingVars.join(", ")}. Los pasos están en docs/CRM-MENSAJERIA.md.
            </span>
          </div>
        )}

        <div className="cards">
          {/* WhatsApp */}
          <section className="card" aria-labelledby="h-wa">
            <div className="card-h">
              <span className="ch-logo" style={{ background: "#1a7f45" }} aria-hidden="true">WA</span>
              <div>
                <h2 id="h-wa">WhatsApp Business</h2>
                <div className="card-sub">Mensajes y plantillas</div>
              </div>
              <span className={UI_PILL[waState]}>{UI_LABEL[waState]}</span>
            </div>
            {flowError("WHATSAPP", waState)}

            {waState === "sin" && (
              <>
                <p className="muted">Se abre una ventana de Meta donde completas tres pasos. Ten a mano el celular con el número que usarás, para recibir el código.</p>
                <ol className="steps">
                  <li className="step"><span className="snum">1</span><div><b>Inicia sesión en Meta</b><p>Entra con la cuenta de Facebook de la clínica y elige o crea su portafolio comercial.</p></div></li>
                  <li className="step"><span className="snum">2</span><div><b>Elige y verifica el número</b><p>Indica el número de WhatsApp y confírmalo con el código que llega por SMS o llamada.</p></div></li>
                  <li className="step"><span className="snum">3</span><div><b>Autoriza a Zensya</b><p>Acepta los permisos para recibir y enviar mensajes. Vuelves aquí con el número conectado.</p></div></li>
                </ol>
                <button type="button" className="btn btn-p btn-l" onClick={() => void connectWhatsApp()} disabled={!isAdmin || busy !== null || (!demo && !state?.embeddedSignup)}>
                  Conectar con WhatsApp
                </button>
              </>
            )}

            {waState === "conectando" && (
              <>
                <div className="alert info" role="status">
                  <span className="spin" aria-hidden="true" />
                  <span>
                    <b>{busy?.kind === "saving" ? "Guardando la conexión" : "Ventana de Meta abierta"}</b>
                    Completa los pasos en la ventana emergente. Esta pantalla se actualiza sola al terminar.
                  </span>
                </div>
                <ol className="steps">
                  {WA_STEPS.map(([title, sub], index) => {
                    const n = index + 1;
                    const done = n < waStep;
                    const cur = n === waStep;
                    return (
                      <li key={title} className={done ? "step done" : cur ? "step cur" : "step"}>
                        <span className="snum">{done ? "✓" : n}</span>
                        <div>
                          <b>{title}</b>
                          <p>{done ? "Listo" : cur ? `En curso: ${sub}` : sub}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
                {demo && (
                  <div className="actions start">
                    <button
                      type="button"
                      className="btn btn-p"
                      onClick={async () => {
                        if (waStep < 3) await setDemo("WHATSAPP", "conectando", waStep + 1);
                        else {
                          await setDemo("WHATSAPP", "conectado");
                          toast({ message: "WhatsApp conectado: +56 9 0000 0100 (prototipo)", tone: "success" });
                        }
                      }}
                    >
                      Simular paso siguiente
                    </button>
                    <button type="button" className="btn" onClick={() => void setDemo("WHATSAPP", "sin")}>
                      Cancelar
                    </button>
                  </div>
                )}
              </>
            )}

            {waState === "conectado" && wa && (
              <>
                <dl className="kv2">
                  <div><dt>Número</dt><dd className="mono">{wa.displayPhoneNumber ?? "—"}</dd></div>
                  <div><dt>Nombre visible</dt><dd>{wa.verifiedName ?? "—"}</dd></div>
                  <div><dt>Recepción de mensajes</dt><dd><span className={wa.webhookSubscribed ? "pill st-res" : "pill st-pend"}>{wa.webhookSubscribed ? "Activa" : "Pendiente"}</span></dd></div>
                  <div><dt>Conectado desde</dt><dd>{wa.connectedAt ? new Date(wa.connectedAt).toLocaleDateString("es-CL", { dateStyle: "medium" }) : "—"}</dd></div>
                </dl>
                {activity && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13 }}>
                      <span className="muted">Contactos con plantilla en las últimas 24 h (límite de Meta)</span>
                      <span className="mono" style={{ fontWeight: 600 }}>
                        {activity.templateRecipients24h.toLocaleString("es-CL")} / {activity.templateRecipientLimit.toLocaleString("es-CL")}
                      </span>
                    </div>
                    <div className="meter" role="img" aria-label={`${activity.templateRecipients24h} de ${activity.templateRecipientLimit} usados`}>
                      <span style={{ width: `${Math.min(100, Math.round((activity.templateRecipients24h / Math.max(1, activity.templateRecipientLimit)) * 100))}%` }} />
                    </div>
                    <span className="muted" style={{ fontSize: 12 }}>Las respuestas a pacientes dentro de la ventana de 24 h no cuentan para este límite.</span>
                  </div>
                )}
                {(() => {
                  const last = wa.lastEventAt ?? activity?.lastInbound.WHATSAPP ?? null;
                  return (
                    <div className="alert info">
                      <CheckIcon size={16} />
                      <span>{last ? `Recibiendo mensajes. Último mensaje ${agoLabel(last)}.` : "Conectado. Todavía no llegan mensajes por este número."}</span>
                    </div>
                  );
                })()}
                {numbersBlock}
                {disconnectBlock(
                  "WHATSAPP",
                  wa,
                  ` Dejarás de recibir mensajes de ${wa.displayPhoneNumber ?? "este número"}. El historial queda guardado.`,
                  demo ? (
                    <button type="button" className="btn" onClick={() => toast({ message: "Mensaje de prueba enviado a +56 9 0000 0100 (simulado).", tone: "success" })}>
                      Enviar mensaje de prueba
                    </button>
                  ) : undefined
                )}
              </>
            )}

            {waState === "error" && (
              <>
                {errorAlert("WHATSAPP", wa, "No pudimos conectar el número")}
                <div className="actions start">
                  {!demo && wa && wa.status === "ERROR" && (
                    <button type="button" className="btn btn-p" disabled={busy !== null} onClick={() => void retry(wa)}>
                      {busy?.kind === "retry" ? "Reintentando…" : "Reintentar"}
                    </button>
                  )}
                  <button type="button" className={demo || isRevoked(wa) ? "btn btn-p" : "btn"} disabled={busy !== null || (!demo && !state?.embeddedSignup)} onClick={() => void connectWhatsApp()}>
                    {isRevoked(wa) ? "Reconectar" : "Volver a intentar"}
                  </button>
                  {!demo && wa && !isRevoked(wa) && (
                    <button type="button" className="btn btn-d" disabled={busy !== null} onClick={() => void disconnect("WHATSAPP", wa)}>
                      Desconectar
                    </button>
                  )}
                </div>
              </>
            )}

            {!demo && state?.testMode && waState !== "conectado" && (
              <div className="sim">
                <span className="seg-l">Modo de prueba (Graph falso, solo desarrollo)</span>
                <div className="actions start">
                  <button type="button" className="btn" disabled={busy !== null} onClick={() => simulateWhatsApp("A")}>Simular conexión (número A)</button>
                  <button type="button" className="btn" disabled={busy !== null} onClick={() => simulateWhatsApp("B")}>Simular conexión (número B)</button>
                </div>
              </div>
            )}
            {simSelector("WHATSAPP", waState)}
          </section>

          {/* Instagram */}
          <section className="card" aria-labelledby="h-ig">
            <div className="card-h">
              <span className="ch-logo" style={{ background: "#b0296f" }} aria-hidden="true">IG</span>
              <div>
                <h2 id="h-ig">Instagram</h2>
                <div className="card-sub">Mensajes directos y respuestas a historias</div>
              </div>
              <span className={UI_PILL[igState]}>{UI_LABEL[igState]}</span>
            </div>
            {flowError("INSTAGRAM", igState)}
            {igState === "sin" && (
              <>
                <p className="muted">Necesitas una cuenta profesional de Instagram vinculada a la página de Facebook de la clínica.</p>
                <ul className="steps">
                  <li className="step"><span className="snum" aria-hidden="true">·</span><div><b>Cuenta profesional</b><p>Empresa o creador. Se cambia en la configuración de Instagram.</p></div></li>
                  <li className="step"><span className="snum" aria-hidden="true">·</span><div><b>Acceso a mensajes</b><p>En Instagram, activa “Permitir acceso a los mensajes” en Herramientas conectadas.</p></div></li>
                </ul>
                {pagesUnavailable && <p className="hint">Falta META_PAGES_LOGIN_CONFIG_ID en el servidor (configuración de Facebook Login for Business con permisos de páginas).</p>}
                {priceLine("INSTAGRAM")}
                {feeConfirm("INSTAGRAM")}
                <button type="button" className="btn btn-p btn-l" onClick={() => void connectPages("INSTAGRAM")} disabled={!isAdmin || busy !== null || Boolean(pagesUnavailable)}>
                  Conectar con Instagram
                </button>
              </>
            )}
            {igState === "conectando" && (
              <>
                <div className="alert info" role="status">
                  <span className="spin" aria-hidden="true" />
                  <span>
                    <b>Esperando a Meta</b>
                    Elige la cuenta {demo ? "@clinica.demo" : "de la clínica"} en la ventana emergente y acepta los permisos de mensajes.
                  </span>
                </div>
                {demo && (
                  <div className="actions start">
                    <button type="button" className="btn btn-p" onClick={async () => { await setDemo("INSTAGRAM", "conectado"); toast({ message: "Instagram conectado (prototipo)", tone: "success" }); }}>
                      Simular fin
                    </button>
                    <button type="button" className="btn" onClick={() => void setDemo("INSTAGRAM", "sin")}>Cancelar</button>
                  </div>
                )}
              </>
            )}
            {igState === "conectado" && ig && (
              <>
                <dl className="kv2">
                  <div><dt>Cuenta</dt><dd>{ig.instagramUsername ? `@${ig.instagramUsername}` : "—"}</dd></div>
                  <div><dt>Página vinculada</dt><dd>{ig.pageName ?? "—"}</dd></div>
                  <div><dt>Mensajes directos</dt><dd>{ig.webhookSubscribed ? "Recibiendo" : "Pendiente"}</dd></div>
                  <div><dt>Último mensaje</dt><dd>{agoLabel(ig.lastEventAt ?? activity?.lastInbound.INSTAGRAM ?? null) ?? "—"}</dd></div>
                </dl>
                {disconnectBlock("INSTAGRAM", ig, ` Dejarás de recibir los mensajes directos de ${ig.instagramUsername ? `@${ig.instagramUsername}` : "la cuenta"}.`)}
              </>
            )}
            {igState === "error" && (
              <>
                {errorAlert("INSTAGRAM", ig, "Falta un permiso")}
                <div className="actions start">
                  <button type="button" className="btn btn-p" disabled={busy !== null || Boolean(pagesUnavailable)} onClick={() => void connectPages("INSTAGRAM")}>Reconectar</button>
                </div>
              </>
            )}
            {!demo && state?.testMode && igState !== "conectado" && (
              <div className="sim">
                <span className="seg-l">Modo de prueba (Graph falso, solo desarrollo)</span>
                <div className="actions start">
                  <button type="button" className="btn" disabled={busy !== null} onClick={() => void finishPages("INSTAGRAM", `FAKE_PAGE_CODE_ONE_${Date.now()}`)}>Simular conexión</button>
                </div>
              </div>
            )}
            {simSelector("INSTAGRAM", igState)}
          </section>

          {/* Messenger */}
          <section className="card" aria-labelledby="h-fb">
            <div className="card-h">
              <span className="ch-logo" style={{ background: "#1559c7" }} aria-hidden="true">FB</span>
              <div>
                <h2 id="h-fb">Facebook Messenger</h2>
                <div className="card-sub">Mensajes de la página</div>
              </div>
              <span className={UI_PILL[fbState]}>{UI_LABEL[fbState]}</span>
            </div>
            {flowError("MESSENGER", fbState)}
            {fbState === "sin" && (
              <>
                <p className="muted">Conecta la página de Facebook de la clínica. Debes ser administrador de la página.</p>
                {pagesUnavailable && <p className="hint">Falta META_PAGES_LOGIN_CONFIG_ID en el servidor (configuración de Facebook Login for Business con permisos de páginas).</p>}
                {priceLine("MESSENGER")}
                {feeConfirm("MESSENGER")}
                <button type="button" className="btn btn-p btn-l" onClick={() => void connectPages("MESSENGER")} disabled={!isAdmin || busy !== null || Boolean(pagesUnavailable)}>
                  Conectar con Facebook
                </button>
              </>
            )}
            {fbState === "conectando" && (
              <>
                <div className="alert info" role="status">
                  <span className="spin" aria-hidden="true" />
                  <span>
                    <b>Esperando a Meta</b>
                    Elige la página {demo ? "Clínica Demo" : "de la clínica"} en la ventana emergente.
                  </span>
                </div>
                {demo && (
                  <div className="actions start">
                    <button type="button" className="btn btn-p" onClick={async () => { await setDemo("MESSENGER", "conectado"); toast({ message: "Facebook Messenger conectado (prototipo)", tone: "success" }); }}>
                      Simular fin
                    </button>
                    <button type="button" className="btn" onClick={() => void setDemo("MESSENGER", "sin")}>Cancelar</button>
                  </div>
                )}
              </>
            )}
            {fbState === "conectado" && fb && (
              <>
                <dl className="kv2">
                  <div><dt>Página</dt><dd>{fb.pageName ?? "—"}</dd></div>
                  <div><dt>Mensajes</dt><dd>{fb.webhookSubscribed ? "Recibiendo" : "Pendiente"}</dd></div>
                </dl>
                {disconnectBlock("MESSENGER", fb, ` Dejarás de recibir los mensajes de la página ${fb.pageName ?? ""}.`)}
              </>
            )}
            {fbState === "error" && (
              <>
                {errorAlert("MESSENGER", fb, "Se perdió el acceso a la página")}
                <div className="actions start">
                  <button type="button" className="btn btn-p" disabled={busy !== null || Boolean(pagesUnavailable)} onClick={() => void connectPages("MESSENGER")}>Reconectar</button>
                </div>
              </>
            )}
            {!demo && state?.testMode && fbState !== "conectado" && (
              <div className="sim">
                <span className="seg-l">Modo de prueba (Graph falso, solo desarrollo)</span>
                <div className="actions start">
                  <button type="button" className="btn" disabled={busy !== null} onClick={() => void finishPages("MESSENGER", `FAKE_PAGE_CODE_${Date.now()}`)}>Simular conexión (2 páginas)</button>
                </div>
              </div>
            )}
            {simSelector("MESSENGER", fbState)}
          </section>

          <WebChatCard isAdmin={isAdmin} />
        </div>

        {pageChoice && (
          <section className="card" aria-labelledby="h-pages">
            <h2 id="h-pages">Elige la página de {pageChoice.channel === "INSTAGRAM" ? "Instagram" : "Facebook"}</h2>
            <p className="muted">Autorizaste varias páginas. Elige la de la clínica.</p>
            <div className="pages">
              {pageChoice.pages.map((page) => (
                <button key={page.id} type="button" onClick={() => void choosePage(page.id)}>
                  <b>{page.name}</b>
                  {page.instagramUsername && <span className="muted"> · @{page.instagramUsername}</span>}
                </button>
              ))}
            </div>
            <div className="actions start">
              <button type="button" className="btn" onClick={() => setPageChoice(null)}>Cancelar</button>
            </div>
          </section>
        )}

        {(demo || waState === "conectado") && <TemplatesCard canCreate={isAdmin} theme={theme} demo={demo} />}
        {!demo && waState !== "conectado" && (
          <section className="card">
            <h2>Plantillas de WhatsApp</h2>
            <p className="muted">Conecta WhatsApp para ver, crear y enviar plantillas.</p>
          </section>
        )}
      </div>
    </div>
  );
}
