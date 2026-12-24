"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Facebook, Instagram, Loader2, MessageCircle, Plus, type LucideIcon } from "lucide-react";
import type { ChannelConnection, InboxChannel } from "@/domain/messaging/entities";
import { formatCLPNet } from "@/lib/format/clp";
import { agoLabel } from "@/presentation/messaging/format";
import { useConfirm } from "@/presentation/common/dialogs";
import { Badge, Button, Input } from "@/presentation/ui";
import { SettingCard, SettingPage, SettingWait } from "../kit";
import WebChatSettings from "./WebChatSettings";
import { NAMES, isRevoked, useChannels, type UiState } from "./useChannels";

type PageChannel = "MESSENGER" | "INSTAGRAM";
const LOGO: Record<"WHATSAPP" | PageChannel, { icon: LucideIcon; color: string }> = {
  WHATSAPP: { icon: MessageCircle, color: "#1a7f45" },
  INSTAGRAM: { icon: Instagram, color: "#b0296f" },
  MESSENGER: { icon: Facebook, color: "#1559c7" },
};

/** Mensajes y avisos › Conectar WhatsApp e Instagram: una tarjeta por cuenta, con un solo botón a la vista. */
export default function ChannelsSettings() {
  const c = useChannels();
  const confirm = useConfirm();
  const { state, busy } = c;

  async function disconnect(channel: InboxChannel, connection: ChannelConnection | null, account: string) {
    if (await confirm({ title: `¿Desconectar ${NAMES[channel]}?`, message: `Dejarán de llegar los mensajes de ${account}. Las conversaciones que ya tienes quedan guardadas.`, confirmLabel: "Desconectar", tone: "danger" })) void c.disconnect(channel, connection);
  }

  if (!state) {
    return (
      <SettingPage id="connections">
        <SettingWait error={c.loadError} onRetry={c.load} shape="list" />
      </SettingPage>
    );
  }

  const page = (channel: PageChannel, ui: UiState, connection: ChannelConnection | null, account: string, before: string) => {
    const fee = state.channelPricing?.[channel] ?? 0;
    const price = c.demo || !state.channelPricing ? "" : fee > 0 ? ` Cuesta ${formatCLPNet(fee)} al mes en tu plan.` : " Va incluido en tu plan.";
    const connect = async () => {
      if (fee > 0 && !c.demo && !(await confirm({ title: `¿Conectar ${NAMES[channel]} por ${formatCLPNet(fee)} al mes?`, message: "Se suma a la cuota de tu plan desde este mes, y se deja de cobrar si lo desconectas. En los planes Plus y Total va incluido.", confirmLabel: "Conectar" }))) return;
      void c.connectPages(channel, fee > 0);
    };
    return (
      <Channel
        channel={channel}
        ui={ui}
        error={problem(connection, c.errors[channel])}
        text={ui === "conectado" ? `${account} · ${last(connection?.lastEventAt ?? c.activity?.lastInbound[channel])}` : ui === "conectando" ? "Elige la cuenta de tu clínica en la ventana que se abrió y acepta los permisos." : before + price}
        action={
          ui === "conectado" ? <Button variant="ghost" disabled={busy !== null} onClick={() => void disconnect(channel, connection, account)}>Desconectar</Button>
          : ui === "conectando" ? null
          : <Button disabled={busy !== null || c.pagesUnavailable} onClick={() => void connect()}>{ui === "error" ? "Conectar de nuevo" : `Conectar ${channel === "INSTAGRAM" ? "Instagram" : "Facebook"}`}</Button>
        }
      />
    );
  };

  return (
    <SettingPage id="connections">
      {c.notReady ? (
        <SettingCard tone="warning" title="Todavía no se puede conectar desde aquí">
          <p className="-mt-3 text-[14.5px] text-ink-2">Falta que Zensya active esta parte para tu clínica. Escríbenos y lo dejamos listo.</p>
        </SettingCard>
      ) : null}

      {c.pageChoice ? (
        <SettingCard title="¿Cuál es la de tu clínica?" hint="Autorizaste varias páginas. Elige una.">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {c.pageChoice.pages.map((p) => (
              <button key={p.id} type="button" onClick={() => void c.choosePage(p.id)} className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left transition hover:border-accent">
                <b className="block text-[15.5px] text-ink">{p.name}</b>
                {p.instagramUsername ? <span className="text-[14px] text-ink-2">@{p.instagramUsername}</span> : null}
              </button>
            ))}
          </div>
          <Button variant="ghost" className="self-start" onClick={() => c.setPageChoice(null)}>Cancelar</Button>
        </SettingCard>
      ) : null}

      <Channel
        channel="WHATSAPP"
        ui={c.waState}
        error={problem(c.wa, c.errors.WHATSAPP)}
        text={
          c.waState === "conectado" ? `${c.wa?.displayPhoneNumber ?? "Tu número"} · ${last(c.wa?.lastEventAt ?? c.activity?.lastInbound.WHATSAPP)}`
          : c.waState === "conectando" ? (busy?.kind === "saving" ? "Guardando la conexión…" : "Sigue los pasos en la ventana que se abrió. Esta página se actualiza sola.")
          : "Respondes a tus pacientes desde Zensya y los avisos salen por ahí."
        }
        action={
          c.waState === "conectado" ? <Button variant="ghost" disabled={busy !== null} onClick={() => void disconnect("WHATSAPP", c.wa, c.wa?.displayPhoneNumber ?? "este número")}>Desconectar</Button>
          : c.waState === "conectando" ? null
          : c.waState === "error" && c.wa?.status === "ERROR" ? <Button loading={busy?.kind === "retry"} disabled={busy !== null} onClick={() => void c.retry(c.wa!)}>Intentar otra vez</Button>
          : <Button disabled={busy !== null || (!c.demo && !state.embeddedSignup)} onClick={() => void c.connectWhatsApp()}>{c.waState === "error" ? "Conectar de nuevo" : "Conectar WhatsApp"}</Button>
        }
      >
        {c.waState === "sin" ? (
          <ol className="zs-inset flex flex-col gap-2.5 rounded-2xl p-4 text-[15px] text-ink">
            <li><b className="font-semibold">1.</b> Entra con el Facebook de la clínica.</li>
            <li><b className="font-semibold">2.</b> Escribe el número y el código que te llega a ese celular.</li>
            <li><b className="font-semibold">3.</b> Acepta los permisos. Listo.</li>
          </ol>
        ) : null}
        {c.waState === "conectado" && c.waNumbers.length ? <Numbers c={c} /> : null}
        {c.activity && c.waState === "conectado" && c.activity.templateRecipients24h >= c.activity.templateRecipientLimit * 0.8 ? (
          <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[14.5px] text-amber-900">
            Hoy le escribiste primero a {c.activity.templateRecipients24h.toLocaleString("es-CL")} personas. WhatsApp permite {c.activity.templateRecipientLimit.toLocaleString("es-CL")} al día; responder a quien te escribe no cuenta.
          </p>
        ) : null}
      </Channel>

      {page("INSTAGRAM", c.igState, c.ig, c.ig?.instagramUsername ? `@${c.ig.instagramUsername}` : "tu cuenta", "Los mensajes directos llegan a la misma bandeja. Tu cuenta tiene que ser profesional y estar unida al Facebook de la clínica.")}
      {page("MESSENGER", c.fbState, c.fb, c.fb?.pageName ?? "tu página", "Los mensajes de tu página de Facebook, en la misma bandeja. Tienes que administrar la página.")}
      <WebChatSettings />
      {c.demo || state.testMode ? <TestTools c={c} /> : null}
    </SettingPage>
  );
}

const last = (at?: string | null) => (at ? `último mensaje ${agoLabel(at)}` : "todavía no llegan mensajes");
function problem(connection: ChannelConnection | null, error?: string) {
  if (isRevoked(connection)) return `${connection?.revokedReason ?? "Facebook cortó el acceso."} No llegan ni salen mensajes hasta que lo conectes de nuevo.`;
  return error ?? connection?.tokenProblem ?? connection?.lastError ?? null;
}

function Channel({ channel, ui, text, error, action, children }: { channel: "WHATSAPP" | PageChannel; ui: UiState; text: string; error: string | null; action: ReactNode; children?: ReactNode }) {
  const { icon: Icon, color } = LOGO[channel];
  return (
    <SettingCard>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-white" style={{ background: color }}><Icon className="h-6 w-6" strokeWidth={1.9} aria-hidden /></span>
        <div className="min-w-[220px] flex-1">
          <h2 className="flex flex-wrap items-center gap-2.5 font-display text-[18px] font-bold text-ink">
            {NAMES[channel]}
            {ui === "conectado" ? <Badge tone="success">Conectado</Badge> : ui === "conectando" ? <Badge tone="neutral">Conectando</Badge> : ui === "error" ? <Badge tone="danger">Hay un problema</Badge> : null}
          </h2>
          <p className="mt-0.5 max-w-[58ch] text-[14.5px] leading-relaxed text-ink-2">{text}</p>
        </div>
        {ui === "conectando" ? <Loader2 className="h-6 w-6 animate-spin text-accent-strong" aria-label="Conectando" /> : action}
      </div>
      {error && ui !== "conectando" && ui !== "conectado" ? (
        <p role="alert" className="flex items-start gap-2.5 rounded-2xl bg-danger-soft px-4 py-3 text-[14.5px] text-danger"><AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0" aria-hidden /> {error}</p>
      ) : null}
      {children}
    </SettingCard>
  );
}

/** Con un solo número no hay nada que elegir; con varios se nombra cada uno y se marca desde cuál salen los avisos. */
function Numbers({ c }: { c: ReturnType<typeof useChannels> }) {
  const [names, setNames] = useState<Record<string, string>>({});
  const many = c.waNumbers.length > 1;
  const main = c.waNumbers.find((n) => n.isDefault)?.id ?? c.waNumbers[0]?.id;
  return (
    <div className="flex flex-col gap-3">
      {many ? (
        <ul className="flex flex-col gap-2">
          {c.waNumbers.map((n) => (
            <li key={n.id} className="zs-inset flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
              <span className="min-w-[150px] text-[15.5px] font-semibold tabular-nums text-ink">{n.displayPhoneNumber ?? "Número"}</span>
              <Input aria-label={`Nombre del número ${n.displayPhoneNumber ?? ""}`} placeholder="Ponle un nombre: Recepción" maxLength={40} className="min-w-[170px] flex-1" value={names[n.id] ?? n.label ?? ""} onChange={(e) => setNames((x) => ({ ...x, [n.id]: e.target.value }))} onBlur={() => { const v = (names[n.id] ?? n.label ?? "").trim(); if (v !== (n.label ?? "")) void c.saveNumber(n, { label: v || null }); }} />
              {n.id === main ? <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-accent-strong"><CheckCircle2 className="h-4 w-4" aria-hidden /> Los avisos salen de aquí</span> : <Button variant="secondary" size="sm" onClick={() => void c.saveNumber(n, { isDefault: true })}>Usar para los avisos</Button>}
            </li>
          ))}
        </ul>
      ) : null}
      <Button variant="ghost" icon={Plus} className="self-start" disabled={c.busy !== null || !c.state?.embeddedSignup} onClick={() => void c.connectWhatsApp()}>Agregar otro número</Button>
    </div>
  );
}

/** Solo aparece fuera de producción (modo de demostración): sirve para probar cada estado sin cuentas reales. */
function TestTools({ c }: { c: ReturnType<typeof useChannels> }) {
  const states: Array<[UiState, string]> = [["sin", "Sin conectar"], ["conectando", "Conectando"], ["conectado", "Conectado"], ["error", "Con error"]];
  return (
    <details className="rounded-2xl border border-dashed border-slate-300 px-4 py-3 text-[14px] text-ink-2">
      <summary className="cursor-pointer font-medium">Solo para probar (las clínicas no ven esto)</summary>
      <div className="mt-3 flex flex-col gap-3">
        {c.demo
          ? (["WHATSAPP", "INSTAGRAM", "MESSENGER"] as const).map((ch) => (
              <div key={ch} className="flex flex-wrap items-center gap-2">
                <span className="w-40">{NAMES[ch]}</span>
                {states.map(([ui, label]) => <Button key={ui} size="sm" variant="secondary" onClick={() => void c.setDemo(ch, ui)}>{label}</Button>)}
              </div>
            ))
          : (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => c.simulateWhatsApp("A")}>WhatsApp, número A</Button>
              <Button size="sm" variant="secondary" onClick={() => c.simulateWhatsApp("B")}>WhatsApp, número B</Button>
              <Button size="sm" variant="secondary" onClick={() => void c.finishPages("INSTAGRAM", `FAKE_PAGE_CODE_ONE_${Date.now()}`)}>Instagram</Button>
              <Button size="sm" variant="secondary" onClick={() => void c.finishPages("MESSENGER", `FAKE_PAGE_CODE_${Date.now()}`)}>Messenger, 2 páginas</Button>
            </div>
          )}
      </div>
    </details>
  );
}
