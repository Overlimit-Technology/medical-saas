"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useConfirm } from "@/presentation/common/dialogs";
import { refreshShell } from "@/presentation/shell/useShell";
import { toast } from "@/presentation/ui/toast";
import type { ReceptionPanelData } from "@/server/recepcion/RecepcionService";
import { useClinicEvents } from "./useClinicEvents";
import type { ApptAction, PanelCtx } from "./widgets/shared";

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo completar. Prueba de nuevo.");
}

/**
 * Datos y acciones del día para la agenda, la sala de espera y los indicadores.
 * Se actualiza en tiempo real (eventos de la sede) y, como respaldo, cada 20 s.
 */
export function useReceptionData(): PanelCtx & { chargeId: string | null; closeCharge: () => void } {
  const confirm = useConfirm();
  const [data, setData] = useState<ReceptionPanelData | null>(null);
  const [status, setStatus] = useState<"loading" | "error" | "ready">("loading");
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [chargeId, setChargeId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/recepcion/panel", { cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error();
      setData(json.data);
      setNow(new Date());
      setStatus("ready");
    } catch {
      setStatus((s) => (s === "ready" ? "ready" : "error"));
    }
  }, []);

  useEffect(() => {
    void reload();
    const tick = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(tick);
  }, [reload]);
  useClinicEvents(["appointments", "waiting-room", "cash"], () => void reload(), 20_000);

  const act = useCallback(
    async (id: string, action: ApptAction) => {
      const a = data?.appointments.find((x) => x.id === id);
      const who = a?.patientName ?? "El paciente";
      if (action === "noshow") {
        const ok = await confirm({ title: `¿${who} no vino?`, message: "La cita queda como “No asistió”. Puedes cambiarlo después desde la Agenda.", confirmLabel: "Sí, no vino", tone: "danger" });
        if (!ok) return;
      }
      setBusy(id);
      try {
        const base = `/api/appointments/${id}`;
        if (action === "confirm") await send(base, "PATCH", { status: "CONFIRMED" });
        else if (action === "noshow") await send(base, "PATCH", { status: "NO_SHOW" });
        else if (action === "arrive") await send(`${base}/arrival`, "POST", { status: "ARRIVED", notify: true });
        else if (action === "unarrive") await send(`${base}/arrival`, "POST", { status: "WAITING" });
        else await send(`${base}/stage`, "POST", { action });
        const msg: Record<ApptAction, string> = {
          confirm: `Cita de ${who} confirmada`,
          arrive: `${who} llegó. Se avisó a ${a?.doctorName ?? "su profesional"}`,
          unarrive: `Se quitó la llegada de ${who}`,
          noshow: `${who}: no asistió`,
          call: `Llamando a ${who}`,
          start: `${who} pasó a atención`,
          back: `${who} volvió a la sala de espera`,
        };
        toast(msg[action], action === "arrive" ? { undo: () => void send(`${base}/arrival`, "POST", { status: "WAITING" }).then(reload) } : {});
        refreshShell();
      } catch (e) {
        toast(e instanceof Error ? e.message : "No se pudo completar. Prueba de nuevo.");
      } finally {
        setBusy(null);
        void reload();
      }
    },
    [data, confirm, reload],
  );

  return useMemo(
    () => ({ data, status, now, reload: () => void reload(), act, busy, charge: setChargeId, chargeId, closeCharge: () => setChargeId(null) }),
    [data, status, now, reload, act, busy, chargeId],
  );
}
