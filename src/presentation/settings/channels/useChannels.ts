"use client";

/**
 * Conexión de WhatsApp, Instagram y Messenger con Meta: toda la lógica, sin dibujar nada.
 * WhatsApp usa Embedded Signup; Instagram y Messenger, Facebook Login for Business con páginas.
 * La pantalla está en `ChannelsSettings.tsx`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/presentation/common/dialogs";
import { MessagingRepositoryHttp } from "@/data/messaging/MessagingRepository";
import type { ChannelConnection, ConnectionsState, InboxChannel } from "@/domain/messaging/entities";
import { isFacebookOrigin, loadFacebookSdk, parseSignupEvent, type SignupEvent } from "@/presentation/messaging/settings/facebookSdk";

export type UiState = "sin" | "conectando" | "conectado" | "error";
type Busy = null | { channel: InboxChannel; kind: "meta" | "saving" | "retry" | "disconnect" };

export const NAMES: Record<InboxChannel, string> = { WHATSAPP: "WhatsApp", INSTAGRAM: "Instagram", MESSENGER: "Facebook Messenger", WEB: "Chat de tu página web" };
const DEMO_STATE: Record<UiState, "DISCONNECTED" | "CONNECTING" | "CONNECTED" | "ERROR"> = { sin: "DISCONNECTED", conectando: "CONNECTING", conectado: "CONNECTED", error: "ERROR" };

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

export const isRevoked = (connection: ChannelConnection | null) => Boolean(connection && connection.status === "DISCONNECTED" && connection.revokedAt);

function uiStateOf(connection: ChannelConnection | null, busy: Busy, channel: InboxChannel): UiState {
  if (busy?.channel === channel && (busy.kind === "meta" || busy.kind === "saving")) return "conectando";
  if (isRevoked(connection)) return "error";
  if (!connection || connection.status === "DISCONNECTED") return "sin";
  if (connection.status === "PENDING") return "conectando";
  if (connection.status === "CONNECTED") return connection.tokenProblem ? "error" : "conectado";
  return "error";
}

export function useChannels() {
  const repo = useMemo(() => new MessagingRepositoryHttp(), []);
  const toast = useToast();
  const [state, setState] = useState<ConnectionsState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [errors, setErrors] = useState<Partial<Record<InboxChannel, string>>>({});
  const feeAccepted = useRef(false);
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
    // 2.3: en Esencial y Consulta, Instagram y Messenger tienen costo: la pantalla muestra el precio y pide confirmar antes de llegar aquí.
    const fee = state.channelPricing?.[channel] ?? 0;
    if (fee > 0 && !acceptFee) return;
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
  const activity = state?.activity;
  const missingVars = state && !demo && !state.configured ? [...state.missing.map((item) => item.name), ...state.problems] : [];

  return {
    state, loadError, load, busy, errors, demo, setDemo, simulateWhatsApp, finishPages,
    connectWhatsApp, connectPages, pageChoice, setPageChoice, choosePage,
    saveNumber, retry, disconnect,
    wa, ig, fb, waNumbers, waState, igState, fbState, activity,
    /** El servidor todavía no tiene los datos de Meta: nadie puede conectar desde aquí. */
    notReady: missingVars.length > 0,
    pagesUnavailable: Boolean(!demo && state && (!state.configured || state.pagesLoginMissing)),
  };
}
