"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import WhatsAppTemplatesCard from "./WhatsAppTemplatesCard";

// Tarjeta "WhatsApp Business" de Configuracion > CRM: conecta la sede con Embedded Signup de Meta.
// El SDK de Facebook solo se carga al pulsar "Conectar WhatsApp" (nunca en el resto de la app).

type ConnectionStatus = "PENDING" | "CONNECTED" | "DISCONNECTED" | "ERROR";

type Connection = {
  id: string;
  status: ConnectionStatus;
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  phoneNumberId: string | null;
  wabaId: string | null;
  connectedAt: string | null;
  lastEventAt: string | null;
  lastError: string | null;
  tokenProblem: string | null;
  webhookSubscribed: boolean;
  numberRegistered: boolean;
};

type StatusResponse = {
  ok: boolean;
  error?: string;
  configured: boolean;
  missing: Array<{ name: string; purpose: string }>;
  problems: string[];
  embeddedSignup: { appId: string; configId: string; graphApiVersion: string } | null;
  // Solo desarrollo con el Graph falso: permite simular el flujo de Meta sin el SDK real.
  testMode?: boolean;
  connections: Connection[];
};

type FacebookSdk = {
  init: (options: Record<string, unknown>) => void;
  login: (
    callback: (response: { authResponse?: { code?: string } | null; status?: string }) => void,
    options: Record<string, unknown>
  ) => void;
};

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

const SDK_URL = "https://connect.facebook.net/en_US/sdk.js";

function loadFacebookSdk(appId: string, version: string) {
  return new Promise<FacebookSdk>((resolve, reject) => {
    const init = () => {
      if (!window.FB) return reject(new Error("No se pudo cargar el SDK de Facebook."));
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      resolve(window.FB);
    };
    if (window.FB) return init();
    window.fbAsyncInit = init;
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.defer = true;
    script.crossOrigin = "anonymous";
    script.onerror = () =>
      reject(new Error("No se pudo cargar el SDK de Facebook. Revisa tu conexion o el bloqueador de anuncios."));
    document.body.appendChild(script);
  });
}

function isFacebookOrigin(origin: string) {
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && (url.hostname === "facebook.com" || url.hostname.endsWith(".facebook.com"));
  } catch {
    return false;
  }
}

type SignupEvent =
  | { kind: "FINISH"; phoneNumberId: string; wabaId: string; businessId: string | null; eventType: string | null }
  | { kind: "CANCEL"; step: string | null }
  | { kind: "ERROR"; message: string };

// Mensaje postMessage del flujo (informe 05, seccion 3, paso 4). Solo se aceptan ids numericos.
function parseSignupEvent(raw: unknown): SignupEvent | null {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== "object") return null;
  const message = data as { type?: unknown; event?: unknown; data?: Record<string, unknown> };
  if (message.type !== "WA_EMBEDDED_SIGNUP") return null;
  const payload = message.data ?? {};
  const numeric = (value: unknown) => (typeof value === "string" && /^\d{1,32}$/.test(value) ? value : null);

  if (typeof message.event === "string" && message.event.startsWith("FINISH")) {
    const phoneNumberId = numeric(payload.phone_number_id);
    const wabaId = numeric(payload.waba_id);
    if (!phoneNumberId || !wabaId) return { kind: "ERROR", message: "Meta no entrego el numero o la cuenta de WhatsApp." };
    return { kind: "FINISH", phoneNumberId, wabaId, businessId: numeric(payload.business_id), eventType: message.event };
  }
  if (message.event === "CANCEL") {
    return { kind: "CANCEL", step: typeof payload.current_step === "string" ? payload.current_step : null };
  }
  if (message.event === "ERROR") {
    const detail = typeof payload.error_message === "string" ? payload.error_message : "Meta informo un error en el flujo.";
    return { kind: "ERROR", message: detail };
  }
  return null;
}

function formatDate(value: string | null) {
  return value ? new Date(value).toLocaleString("es-CL", { dateStyle: "medium", timeStyle: "short" }) : "-";
}

const badgeStyles: Record<string, string> = {
  CONNECTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  ERROR: "bg-rose-50 text-rose-700 border-rose-200",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  NONE: "bg-slate-50 text-slate-600 border-slate-200",
};

export default function WhatsAppConnectionCard() {
  const confirm = useConfirm();
  const toast = useToast();
  const [state, setState] = useState<StatusResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "meta" | "saving" | "retry" | "disconnect">(null);
  const [flowError, setFlowError] = useState<string | null>(null);
  const pending = useRef<{ code: string | null; finish: Extract<SignupEvent, { kind: "FINISH" }> | null }>({
    code: null,
    finish: null,
  });
  const listener = useRef<((event: MessageEvent) => void) | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/meta/connection", { credentials: "include", cache: "no-store" });
      const data = (await res.json()) as StatusResponse;
      if (!res.ok || !data.ok) throw new Error(data.error ?? "No se pudo cargar el estado de WhatsApp.");
      setState(data);
      setLoadError(null);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "No se pudo cargar el estado de WhatsApp.");
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      if (listener.current) window.removeEventListener("message", listener.current);
    };
  }, [load]);

  const connection = state?.connections.find((item) => item.status !== "DISCONNECTED") ?? null;

  const submit = useCallback(async () => {
    const { code, finish } = pending.current;
    // El code vive 30 segundos: se envia en cuanto estan el code y los ids.
    if (!code || !finish) return;
    pending.current = { code: null, finish: null };
    setBusy("saving");
    try {
      const res = await fetch("/api/meta/embedded-signup/complete", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          wabaId: finish.wabaId,
          phoneNumberId: finish.phoneNumberId,
          businessId: finish.businessId,
          eventType: finish.eventType,
        }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? "No se pudo completar la conexion.");
      toast({ message: "WhatsApp conectado.", tone: "success" });
      setFlowError(null);
    } catch (error) {
      setFlowError(error instanceof Error ? error.message : "No se pudo completar la conexion.");
    } finally {
      setBusy(null);
      await load();
    }
  }, [load, toast]);

  // Modo de prueba (nunca en produccion): dispara el endpoint complete con un codigo del Graph falso.
  const simulateSignup = (which: "A" | "B") => {
    const fake =
      which === "A"
        ? { code: "FAKE_CODE_A", wabaId: "1000000000000001", phoneNumberId: "2000000000000001" }
        : { code: "FAKE_CODE_B", wabaId: "1000000000000002", phoneNumberId: "2000000000000002" };
    setFlowError(null);
    pending.current = {
      code: fake.code,
      finish: { kind: "FINISH", wabaId: fake.wabaId, phoneNumberId: fake.phoneNumberId, businessId: null, eventType: "FINISH" },
    };
    void submit();
  };

  const startConnect = async () => {
    if (!state?.embeddedSignup) return;
    setFlowError(null);
    setBusy("meta");
    pending.current = { code: null, finish: null };

    if (listener.current) window.removeEventListener("message", listener.current);
    listener.current = (event: MessageEvent) => {
      // Solo mensajes que vienen de facebook.com.
      if (!isFacebookOrigin(event.origin)) return;
      const parsed = parseSignupEvent(event.data);
      if (!parsed) return;
      if (parsed.kind === "FINISH") {
        pending.current.finish = parsed;
        void submit();
      } else if (parsed.kind === "CANCEL") {
        setBusy(null);
        setFlowError("Cancelaste el proceso antes de terminar. Puedes volver a intentarlo.");
      } else {
        setBusy(null);
        setFlowError(parsed.message);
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
            void submit();
          } else {
            setBusy((current) => (current === "meta" ? null : current));
          }
        },
        {
          config_id: configId,
          response_type: "code",
          override_default_response_type: true,
          extras: { setup: {} },
        }
      );
    } catch (error) {
      setBusy(null);
      setFlowError(error instanceof Error ? error.message : "No se pudo abrir Meta.");
    }
  };

  const retry = async () => {
    if (!connection) return;
    setBusy("retry");
    setFlowError(null);
    try {
      const res = await fetch("/api/meta/embedded-signup/retry", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId: connection.id }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? "No se pudo reintentar.");
      toast({ message: "Conexion reparada.", tone: "success" });
    } catch (error) {
      setFlowError(error instanceof Error ? error.message : "No se pudo reintentar.");
    } finally {
      setBusy(null);
      await load();
    }
  };

  const disconnect = async () => {
    if (!connection) return;
    const accepted = await confirm({
      title: "Desconectar WhatsApp",
      message: "Dejaras de recibir y enviar mensajes por este numero desde ZENSYA. El historial de la bandeja se conserva.",
      confirmLabel: "Desconectar",
      tone: "danger",
    });
    if (!accepted) return;
    setBusy("disconnect");
    setFlowError(null);
    try {
      const res = await fetch("/api/meta/disconnect", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ connectionId: connection.id }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? "No se pudo desconectar.");
      toast({ message: "WhatsApp desconectado.", tone: "info" });
    } catch (error) {
      setFlowError(error instanceof Error ? error.message : "No se pudo desconectar.");
    } finally {
      setBusy(null);
      await load();
    }
  };

  const statusKey = connection?.status ?? "NONE";
  const statusLabel =
    statusKey === "CONNECTED"
      ? `Conectado${connection?.displayPhoneNumber ? ` con ${connection.displayPhoneNumber}` : ""}`
      : statusKey === "ERROR"
        ? "Error de conexion"
        : statusKey === "PENDING"
          ? "Conexion en proceso"
          : "No conectado";
  const diagnostic = connection?.tokenProblem ?? connection?.lastError ?? null;
  const canConnect = Boolean(state?.configured && state.embeddedSignup) && busy === null;

  return (
    <>
    <section className="rounded-[28px] border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-green-50">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="text-green-600" aria-hidden="true">
              <path d="M12 2C6.477 2 2 6.477 2 12c0 1.89.525 3.66 1.438 5.168L2 22l4.832-1.438A9.955 9.955 0 0012 22c5.523 0 10-4.477 10-10S17.523 2 12 2zm0 18a7.96 7.96 0 01-4.108-1.14l-.29-.174-3.012.79.804-2.937-.192-.303A7.963 7.963 0 014 12c0-4.411 3.589-8 8-8s8 3.589 8 8-3.589 8-8 8z" fill="currentColor" />
            </svg>
          </div>
          <div>
            <h3 className="text-base font-semibold text-slate-900">WhatsApp Business</h3>
            <p className="text-xs text-slate-500">Recibe y responde los mensajes de tus pacientes desde la bandeja</p>
          </div>
        </div>
        <span className={`rounded-full border px-3 py-1 text-xs font-medium ${badgeStyles[statusKey]}`}>{statusLabel}</span>
      </div>

      {loadError && (
        <div className="mb-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{loadError}</div>
      )}

      {state && !state.configured && (
        <div className="mb-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p className="font-medium">La conexion con Meta aun no esta habilitada en el servidor.</p>
          <p className="mt-1 text-xs">
            Falta configurar:{" "}
            {[...state.missing.map((item) => item.name), ...state.problems].join(", ") || "variables de entorno"}. Los pasos estan
            en docs/CRM-META-TECH-PROVIDER.md.
          </p>
        </div>
      )}

      {connection?.status === "CONNECTED" && (
        <dl className="mb-3 grid gap-2 rounded-2xl bg-slate-50 px-4 py-3 text-xs text-slate-600 sm:grid-cols-2">
          <div>
            <dt className="text-slate-400">Nombre verificado</dt>
            <dd className="font-medium text-slate-800">{connection.verifiedName ?? "-"}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Conectado</dt>
            <dd className="font-medium text-slate-800">{formatDate(connection.connectedAt)}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Ultimo mensaje recibido</dt>
            <dd className="font-medium text-slate-800">{formatDate(connection.lastEventAt)}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Suscripcion de mensajes</dt>
            <dd className="font-medium text-slate-800">{connection.webhookSubscribed ? "Activa" : "Pendiente"}</dd>
          </div>
        </dl>
      )}

      {(diagnostic || flowError) && (
        <div className="mb-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700" role="alert">
          {flowError ?? diagnostic}
          {flowError && diagnostic && !flowError.includes(diagnostic) && !diagnostic.includes(flowError) && (
            <p className="mt-1 text-xs">{diagnostic}</p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {(!connection || connection.status === "PENDING") && (
          <button
            type="button"
            onClick={startConnect}
            disabled={!canConnect}
            className="rounded-2xl bg-[#19b3bc] px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-[#159ea7] disabled:cursor-not-allowed disabled:bg-[#19b3bc]/45"
          >
            {busy === "meta" ? "Esperando a Meta..." : busy === "saving" ? "Guardando conexion..." : "Conectar WhatsApp"}
          </button>
        )}
        {connection?.status === "ERROR" && (
          <>
            <button
              type="button"
              onClick={retry}
              disabled={busy !== null}
              className="rounded-2xl bg-[#19b3bc] px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-[#159ea7] disabled:cursor-not-allowed disabled:bg-[#19b3bc]/45"
            >
              {busy === "retry" ? "Reintentando..." : "Reintentar"}
            </button>
            <button
              type="button"
              onClick={startConnect}
              disabled={!canConnect}
              className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Conectar de nuevo
            </button>
          </>
        )}
        {connection && (
          <button
            type="button"
            onClick={disconnect}
            disabled={busy !== null}
            className="rounded-2xl border border-rose-200 px-5 py-3 text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === "disconnect" ? "Desconectando..." : "Desconectar"}
          </button>
        )}
      </div>
      {state?.testMode && (!connection || connection.status === "ERROR" || connection.status === "PENDING") && (
        <div className="mt-4 rounded-2xl border border-dashed border-amber-300 bg-amber-50/60 px-4 py-3 text-xs text-amber-900">
          <p className="font-medium">Modo de prueba (solo desarrollo)</p>
          <p className="mt-1">El SDK real de Facebook no carga contra el Graph falso. Simula el resultado del flujo:</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => simulateSignup("A")}
              disabled={busy !== null}
              className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 font-medium hover:bg-amber-100 disabled:opacity-50"
            >
              Simular conexion (numero A)
            </button>
            <button
              type="button"
              onClick={() => simulateSignup("B")}
              disabled={busy !== null}
              className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 font-medium hover:bg-amber-100 disabled:opacity-50"
            >
              Simular conexion (numero B)
            </button>
          </div>
        </div>
      )}
      <p className="mt-3 text-xs text-slate-400">
        Meta cobra los mensajes directamente a tu cuenta de WhatsApp Business. Agrega un medio de pago en WhatsApp Manager.
      </p>
    </section>
    {connection?.status === "CONNECTED" && <WhatsAppTemplatesCard key={connection.id} />}
    </>
  );
}
