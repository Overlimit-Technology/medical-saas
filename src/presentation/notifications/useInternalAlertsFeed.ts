"use client";

import { useEffect, useSyncExternalStore } from "react";
import { InternalAlertsRepositoryHttp } from "@/data/internal-alerts/InternalAlertsRepository";
import type { InternalAlert } from "@/domain/internal-alerts/entities/InternalAlert";
import {
  ListInternalAlertsUseCase,
  MarkInternalAlertAsReadUseCase,
} from "@/domain/internal-alerts/usecases/InternalAlertsUseCases";
import { isSessionErrorMessage } from "@/lib/auth/sessionErrors";
import { sortInternalAlerts } from "./internal-alerts.mapper";
import { playNotificationChime, unlockNotificationSound } from "./notificationSound";

type RefreshOptions = {
  silent?: boolean;
};

type FeedState = {
  alerts: InternalAlert[];
  /** No leídas según el servidor: cuenta todas, no solo las que trae la lista (que va acotada). */
  unreadCount: number;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  markingIds: string[];
};

/*
 * Un solo feed de avisos para toda la app: la campana del header (sus dos copias, celular y
 * escritorio) y la página Notificaciones leen el mismo estado. Así hay una sola consulta, el
 * contador y la lista no se contradicen y el sonido de aviso suena una vez.
 */

// Cada 30 s con la pestaña visible (antes 5 s: cada consulta tarda ~1 s en el servidor y se pedía
// aunque nadie mirara). Al volver a la pestaña o abrir la campana se actualiza al tiro.
const POLL_INTERVAL_MS = 30_000;
// Quien se monta reusa lo que ya hay si es así de reciente; si no, lo pide de nuevo en silencio.
const FRESH_MS = 10_000;

const repo = new InternalAlertsRepositoryHttp();
const listInternalAlertsUseCase = new ListInternalAlertsUseCase(repo);
const markInternalAlertAsReadUseCase = new MarkInternalAlertAsReadUseCase(repo);

const INITIAL_STATE: FeedState = {
  alerts: [],
  unreadCount: 0,
  loading: true,
  refreshing: false,
  error: null,
  markingIds: [],
};

let state = INITIAL_STATE;
const listeners = new Set<() => void>();
let lastLoadedAt = 0;
let inflight: Promise<void> | null = null;
// Ids no leídos ya vistos: distingue una alerta realmente nueva de una que ya estaba, para sonar
// solo cuando corresponde.
let seenUnreadIds: Set<string> | null = null;
let consumers = 0;
let stopWatching: (() => void) | null = null;

function setState(patch: Partial<FeedState>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function refresh(options: RefreshOptions = {}): Promise<void> {
  // Dos pedidos casi simultáneos (foco y visibilidad, dos copias del header) comparten la respuesta.
  if (inflight) return inflight;
  setState(options.silent ? { refreshing: true } : { loading: true });

  inflight = (async () => {
    try {
      const result = await listInternalAlertsUseCase.execute();
      const unreadIds = result.items.filter((item) => !item.isRead).map((item) => item.id);
      const previouslySeen = seenUnreadIds;

      // En la primera carga solo se toma la foto: no suena por el historial.
      if (previouslySeen && unreadIds.some((id) => !previouslySeen.has(id))) {
        playNotificationChime();
      }

      seenUnreadIds = new Set(unreadIds);
      lastLoadedAt = Date.now();
      setState({
        alerts: sortInternalAlerts(result.items),
        unreadCount: result.unreadCount,
        error: null,
      });
    } catch (refreshError) {
      const message =
        refreshError instanceof Error
          ? refreshError.message
          : "No se pudieron sincronizar las notificaciones.";

      if (isSessionErrorMessage(message)) {
        setState({ alerts: [], unreadCount: 0, error: null });
      } else {
        setState({ error: message });
      }
    } finally {
      inflight = null;
      setState({ loading: false, refreshing: false });
    }
  })();

  return inflight;
}

async function markAsRead(alertId: string) {
  if (state.markingIds.includes(alertId)) return;

  const previous = { alerts: state.alerts, unreadCount: state.unreadCount };
  const wasUnread = state.alerts.some((alert) => alert.id === alertId && !alert.isRead);
  const optimisticReadAt = new Date().toISOString();

  setState({
    error: null,
    markingIds: [...state.markingIds, alertId],
    alerts: state.alerts.map((alert) =>
      alert.id === alertId
        ? { ...alert, isRead: true, readAt: alert.readAt ?? optimisticReadAt }
        : alert
    ),
    unreadCount: wasUnread ? Math.max(0, state.unreadCount - 1) : state.unreadCount,
  });

  try {
    await markInternalAlertAsReadUseCase.execute(alertId);
    // Una consulta que salió antes de marcar traería la alerta como no leída: se espera y se pide otra.
    if (inflight) await inflight;
    await refresh({ silent: true });
  } catch (markError) {
    setState({
      ...previous,
      error:
        markError instanceof Error
          ? markError.message
          : "No se pudo marcar la notificación como leída.",
    });
  } finally {
    setState({ markingIds: state.markingIds.filter((currentId) => currentId !== alertId) });
  }
}

/** Sondeo, foco y visibilidad: se activan con el primer componente que usa el feed y se apagan con el último. */
function startWatching() {
  const refreshSilently = () => void refresh({ silent: true });
  const handleVisibilityChange = () => {
    if (!document.hidden) refreshSilently();
  };
  // El navegador mantiene el audio suspendido hasta el primer gesto del usuario.
  const handleGesture = () => unlockNotificationSound();

  const intervalId = window.setInterval(() => {
    // Con la pestaña oculta no se consulta; al volver, el listener de visibilidad refresca.
    if (!document.hidden) refreshSilently();
  }, POLL_INTERVAL_MS);

  window.addEventListener("focus", refreshSilently);
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("pointerdown", handleGesture, { once: true });
  window.addEventListener("keydown", handleGesture, { once: true });

  return () => {
    window.clearInterval(intervalId);
    window.removeEventListener("focus", refreshSilently);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    window.removeEventListener("pointerdown", handleGesture);
    window.removeEventListener("keydown", handleGesture);
  };
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getSnapshot = () => state;
const getServerSnapshot = () => INITIAL_STATE;
const actions = { refresh, markAsRead };

export function useInternalAlertsFeed() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    consumers += 1;
    if (consumers === 1) stopWatching = startWatching();
    if (Date.now() - lastLoadedAt > FRESH_MS) void refresh({ silent: lastLoadedAt > 0 });

    return () => {
      consumers -= 1;
      if (consumers === 0) {
        stopWatching?.();
        stopWatching = null;
      }
    };
  }, []);

  return { state: snapshot, actions };
}
