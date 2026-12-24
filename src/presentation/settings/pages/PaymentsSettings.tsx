"use client";

import Link from "next/link";
import { useState } from "react";
import { CreditCard, FlaskConical, Landmark, type LucideIcon } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Button } from "@/presentation/ui";
import { Banner, Choice, SettingCard, SettingPage, SettingWait, linkButton, request, useSetting, withCurrent } from "../kit";

type Conn = { provider: string; label: string; status: string; accountLabel: string | null; liveMode: boolean; connectedAt: string; lastError: string | null };
type Data = { connections: Conn[]; available: { mercadopago: boolean; klap: boolean; simulado: boolean }; depositHoldMinutes: number };

const API = "/api/payments/connection";
const HOLD = [{ value: 15, label: "15 minutos" }, { value: 30, label: "30 minutos" }, { value: 60, label: "1 hora" }, { value: 180, label: "3 horas" }, { value: 1440, label: "1 día" }];
const holdText = (m: number) => (m % 60 ? `${m} minutos` : `${m / 60} horas`);
const since = (iso: string) => new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Santiago" }).format(new Date(iso));

/** Cobros y plan › Pagos por internet: conectar la cuenta y el plazo del abono. */
export default function PaymentsSettings({ ok, error }: { ok: string | null; error: string | null }) {
  const confirm = useConfirm();
  const toast = useToast();
  const pay = useSetting(API, (j) => j as unknown as Data);
  const [busy, setBusy] = useState<string | null>(null);

  const data = pay.value;
  if (!data) {
    return (
      <SettingPage id="payments">
        <SettingWait error={pay.error} onRetry={() => void pay.load()} />
      </SettingPage>
    );
  }
  const connected = (provider: string) => data.connections.find((c) => c.provider === provider && c.status === "CONNECTED");
  const any = data.connections.some((c) => c.status === "CONNECTED");

  async function connect(provider: string) {
    setBusy(provider);
    const res = await request(API, "POST", { provider });
    setBusy(null);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    toast({ message: "Conectado.", tone: "success" });
    await pay.load();
  }
  async function disconnect(c: Conn) {
    if (!(await confirm({ title: `¿Desconectar ${c.label}?`, message: "Tus pacientes ya no podrán pagar por internet. Lo que ya pagaron no cambia.", confirmLabel: "Desconectar", tone: "danger" }))) return;
    setBusy(c.provider);
    const res = await request(`${API}?provider=${c.provider}`, "DELETE");
    setBusy(null);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    toast({ message: "Desconectado.", tone: "success" });
    await pay.load();
  }
  const account = (provider: string, title: string, icon: LucideIcon, hint: string, action: React.ReactNode, missing?: string) => {
    const c = connected(provider);
    return (
      <SettingCard key={provider} icon={icon} title={title} hint={hint} action={c ? <Button variant="ghost" loading={busy === provider} onClick={() => void disconnect(c)}>Desconectar</Button> : action}>
        {c?.lastError ? (
          <Banner tone="warning">{c.lastError}</Banner>
        ) : c ? (
          <Banner tone="success">
            <b>Conectado{c.accountLabel ? ` a ${c.accountLabel}` : ""}</b> desde el {since(c.connectedAt)}.{c.liveMode ? "" : " Es una cuenta de prueba: no se cobra de verdad."}
          </Banner>
        ) : missing ? (
          <p className="text-[14.5px] leading-relaxed text-ink-2">{missing}</p>
        ) : null}
      </SettingCard>
    );
  };

  return (
    <SettingPage id="payments" state={pay.state}>
      {error ? <Banner tone="danger">{error}</Banner> : ok ? <Banner tone="success">Listo: Mercado Pago quedó conectado.</Banner> : null}
      {account(
        "mercadopago",
        "Mercado Pago",
        CreditCard,
        "Tus pacientes pagan con tarjeta al reservar, desde el portal o en recepción con la máquina. La plata llega directo a tu cuenta; Mercado Pago descuenta su comisión.",
        data.available.mercadopago ? <a className={linkButton(true)} href="/api/payments/mercadopago/connect">Conectar Mercado Pago</a> : null,
        data.available.mercadopago ? undefined : "Todavía no se puede conectar: falta que Zensya registre su aplicación en Mercado Pago. Mientras tanto, tus pacientes ven «Puedes pagar en recepción».",
      )}
      {data.available.klap || connected("klap") ? account("klap", "Klap", Landmark, "Conexión de prueba: no cobra de verdad.", <Button variant="secondary" loading={busy === "klap"} onClick={() => void connect("klap")}>Conectar Klap</Button>) : null}
      {data.available.simulado || connected("simulado") ? account("simulado", "Pagos de prueba", FlaskConical, "Para practicar: apruebas o rechazas el pago a mano y no se cobra nada.", <Button variant="secondary" loading={busy === "simulado"} onClick={() => void connect("simulado")}>Usar pagos de prueba</Button>) : null}
      {any ? (
        <SettingCard title="Abono al reservar" hint={<>Cuánto se paga por adelantado se decide en cada tratamiento. <Link href="/configuracion/tratamientos" className="font-semibold text-accent-strong hover:underline">Ir a Tratamientos</Link></>}>
          <Choice
            label="¿Cuánto tiempo tiene el paciente para pagarlo?"
            hint="Si no alcanza a pagar, la hora queda libre otra vez."
            value={data.depositHoldMinutes}
            options={withCurrent(HOLD, data.depositHoldMinutes, holdText)}
            onChange={(depositHoldMinutes) => void pay.save({ depositHoldMinutes })}
          />
        </SettingCard>
      ) : null}
    </SettingPage>
  );
}
