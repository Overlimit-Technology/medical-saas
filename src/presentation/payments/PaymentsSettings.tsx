"use client";

import { useCallback, useEffect, useState } from "react";
import { CreditCard, FlaskConical, Landmark, Loader2 } from "lucide-react";
import { PageHead, View } from "@/presentation/ui/zs";
import { useConfirm } from "@/presentation/common/dialogs";

type Conn = { provider: string; label: string; status: string; accountLabel: string | null; liveMode: boolean; connectedAt: string; lastError: string | null };
type Data = { connections: Conn[]; available: { mercadopago: boolean; klap: boolean; simulado: boolean }; depositHoldMinutes: number };

const btn = "inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-50";

export default function PaymentsSettings({ ok, error }: { ok: string | null; error: string | null }) {
  const confirm = useConfirm();
  const [data, setData] = useState<Data | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(ok ? { tone: "ok", text: "Mercado Pago quedó conectado. Los pagos llegan directo a la cuenta de la clínica." } : error ? { tone: "err", text: error } : null);

  const load = useCallback(() => {
    fetch("/api/payments/connection", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: Data & { ok: boolean; error?: string }) => (j.ok ? setData(j) : setMessage({ tone: "err", text: j.error ?? "No se pudo cargar." })))
      .catch(() => setMessage({ tone: "err", text: "No se pudo cargar." }));
  }, []);
  useEffect(load, [load]);

  const [hold, setHold] = useState("");
  useEffect(() => {
    if (data) setHold(String(data.depositHoldMinutes));
  }, [data]);
  const saveHold = async () => {
    setBusy("hold");
    try {
      const res = await fetch("/api/payments/connection", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ depositHoldMinutes: Number(hold) }) });
      const j = (await res.json()) as { ok: boolean; error?: string };
      if (!j.ok) throw new Error(j.error ?? "No se pudo guardar.");
      setMessage({ tone: "ok", text: "Plazo del abono guardado." });
    } catch (e) {
      setMessage({ tone: "err", text: e instanceof Error ? e.message : "No se pudo guardar." });
    } finally {
      setBusy(null);
    }
  };

  const conn = (p: string) => data?.connections.find((c) => c.provider === p && c.status === "CONNECTED") ?? null;

  const act = async (provider: string, method: "POST" | "DELETE") => {
    if (method === "DELETE" && !(await confirm({ title: "¿Desconectar?", message: "Los pacientes ya no podrán pagar en línea con esta cuenta.", confirmLabel: "Desconectar" }))) return;
    setBusy(provider);
    try {
      const res = await fetch(method === "DELETE" ? `/api/payments/connection?provider=${provider}` : "/api/payments/connection", {
        method,
        headers: { "content-type": "application/json" },
        body: method === "POST" ? JSON.stringify({ provider }) : undefined,
      });
      const j = (await res.json()) as { ok: boolean; error?: string };
      if (!j.ok) throw new Error(j.error ?? "No se pudo completar.");
      setMessage({ tone: "ok", text: method === "DELETE" ? "Desconectado." : "Conectado." });
      load();
    } catch (e) {
      setMessage({ tone: "err", text: e instanceof Error ? e.message : "No se pudo completar." });
    } finally {
      setBusy(null);
    }
  };

  const card = (input: { provider: string; title: string; icon: typeof CreditCard; text: string; connect: React.ReactNode }) => {
    const c = conn(input.provider);
    const Icon = input.icon;
    return (
      <section key={input.provider} className="zs-glass flex flex-col gap-3 rounded-[24px] p-5" aria-labelledby={`pay-${input.provider}`}>
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-mist text-accent-strong">
            <Icon size={18} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 id={`pay-${input.provider}`} className="text-base font-semibold text-slate-900">
              {input.title}
            </h2>
            <p className="mt-0.5 text-sm text-slate-600">{input.text}</p>
            {c ? (
              <p className="mt-1 text-sm text-emerald-700">
                Conectado{c.accountLabel ? ` · ${c.accountLabel}` : ""} · desde el {new Date(c.connectedAt).toLocaleDateString("es-CL")}
                {!c.liveMode ? " · cuenta de prueba" : ""}
              </p>
            ) : null}
            {c?.lastError ? <p className="mt-1 text-sm text-amber-700">{c.lastError}</p> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {c ? (
            <button type="button" className={`${btn} border border-slate-200 bg-white text-slate-700`} disabled={busy !== null} onClick={() => void act(input.provider, "DELETE")}>
              {busy === input.provider ? <Loader2 size={14} className="animate-spin" aria-hidden /> : null} Desconectar
            </button>
          ) : (
            input.connect
          )}
        </div>
      </section>
    );
  };

  return (
    <View label="Pagos en línea">
      <PageHead tag="Configuración" title="Pagos" accent="en línea" lead="El dinero llega directo a la cuenta de la clínica: Zensya nunca lo recibe ni lo retiene." />
      {message ? (
        <p role={message.tone === "err" ? "alert" : "status"} className={`rounded-xl px-3.5 py-2.5 text-sm ${message.tone === "err" ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>
          {message.text}
        </p>
      ) : null}
      {!data ? <p className="text-sm text-slate-500">Cargando…</p> : null}
      {data ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {card({
            provider: "mercadopago",
            title: "Mercado Pago",
            icon: CreditCard,
            text: "Pagos en línea desde el portal y la reserva, máquinas Point en recepción y devoluciones. Mercado Pago cobra su comisión a la clínica.",
            connect: data.available.mercadopago ? (
              <a className={`${btn} bg-[#50C9D5] text-slate-900`} href="/api/payments/mercadopago/connect">
                Conectar Mercado Pago
              </a>
            ) : (
              <p className="text-sm text-slate-500">Aún no disponible: Zensya debe registrar su aplicación en Mercado Pago.</p>
            ),
          })}
          {card({
            provider: "klap",
            title: "Klap",
            icon: Landmark,
            text: "Preparado. Se habilita cuando Klap entregue su documentación y ambiente de pruebas.",
            connect: data.available.klap ? (
              <button type="button" className={`${btn} border border-slate-200 bg-white text-slate-700`} disabled={busy !== null} onClick={() => void act("klap", "POST")}>
                Conectar Klap (simulado)
              </button>
            ) : (
              <p className="text-sm text-slate-500">Próximamente.</p>
            ),
          })}
          {data.available.simulado
            ? card({
                provider: "simulado",
                title: "Modo de prueba",
                icon: FlaskConical,
                text: "Solo para desarrollo: el pago se aprueba o rechaza a mano y no se cobra dinero.",
                connect: (
                  <button type="button" className={`${btn} border border-slate-200 bg-white text-slate-700`} disabled={busy !== null} onClick={() => void act("simulado", "POST")}>
                    Activar modo de prueba
                  </button>
                ),
              })
            : null}
        </div>
      ) : null}
      {data ? (
        <section className="zs-glass flex flex-col gap-2 rounded-[24px] p-5" aria-labelledby="pay-hold">
          <h2 id="pay-hold" className="text-base font-semibold text-slate-900">
            Abono al reservar
          </h2>
          <p className="text-sm text-slate-600">
            El monto se define en cada tratamiento (Configuración › Tratamientos). Aquí eliges cuántos minutos tiene el paciente para pagarlo antes de que la hora se libere.
          </p>
          <div className="flex items-center gap-2">
            <input
              value={hold}
              onChange={(e) => setHold(e.target.value.replace(/\D/g, "").slice(0, 4))}
              inputMode="numeric"
              aria-label="Minutos para pagar el abono"
              className="w-24 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm tabular-nums"
            />
            <span className="text-sm text-slate-600">minutos</span>
            <button type="button" className={`${btn} border border-slate-200 bg-white text-slate-700`} disabled={busy !== null || !hold} onClick={() => void saveHold()}>
              Guardar
            </button>
          </div>
        </section>
      ) : null}
      <p className="text-xs text-slate-500">Sin una cuenta conectada, el portal muestra «Puedes pagar en recepción». Los pagos en línea entran solos a la caja «Pagos en línea».</p>
    </View>
  );
}
