"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { MessageCircle, Plus } from "lucide-react";
import type { WhatsAppTemplate } from "@/domain/messaging/entities";
import { FIRST_MESSAGE_MAX, TEXT_DATA, buildFirstMessage, firstMessageExample, firstMessageTitle, isZensyaText, usedData, withExamples } from "@/lib/chat/firstMessages";
import { useToast } from "@/presentation/common/dialogs";
import { Badge, Button, Field, Input, Textarea } from "@/presentation/ui";
import { Choice, ItemList, ItemRow, SettingCard, SettingWait, linkButton, request } from "../kit";

const STATUS: Record<WhatsAppTemplate["status"], { label: string; tone: "success" | "neutral" | "warning" | "danger" }> = {
  APPROVED: { label: "Listo para usar", tone: "success" },
  PENDING: { label: "En revisión", tone: "neutral" },
  REJECTED: { label: "Rechazado", tone: "danger" },
  PAUSED: { label: "En pausa", tone: "warning" },
  DISABLED: { label: "Ya no se puede usar", tone: "neutral" },
  OTHER: { label: "En revisión", tone: "neutral" },
};
const WHY: Record<string, string> = {
  INVALID_FORMAT: "WhatsApp no aceptó cómo está escrito. Prueba con un texto más simple.",
  TAG_CONTENT_MISMATCH: "WhatsApp lo leyó como promoción. Agrégalo de nuevo y elige «Una promoción».",
  PROMOTIONAL: "WhatsApp lo leyó como promoción. Agrégalo de nuevo y elige «Una promoción».",
};

/** Pasadas 24 horas sin respuesta, WhatsApp solo deja escribir con un texto aprobado. Aquí se piden y se ven. */
export default function FirstMessages() {
  const [items, setItems] = useState<WhatsAppTemplate[] | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async (fresh = false) => {
    setError(null);
    const res = await request<{ items: WhatsAppTemplate[] }>(`/api/chat-meta/templates${fresh ? "?fresh=1" : ""}`);
    if (res.ok) return setItems(res.data.items.filter((t) => !isZensyaText(t.name) && t.category !== "AUTHENTICATION"));
    if (res.code === "NOT_CONNECTED" || res.code === "META_NOT_CONFIGURED") setOff(true);
    else setError(res.error);
  }, []);
  useEffect(() => void load(), [load]);

  const card = { icon: MessageCircle, title: "Para escribir tú primero por WhatsApp" };
  if (off) return <SettingCard {...card} hint="Pasadas 24 horas sin respuesta, WhatsApp solo acepta textos aprobados antes. Para agregarlos, conecta tu WhatsApp." action={<Link href="/configuracion/conexiones" className={linkButton()}>Conectar WhatsApp</Link>}>{null}</SettingCard>;
  return (
    <SettingCard {...card} hint="Pasadas 24 horas sin respuesta, WhatsApp solo acepta textos aprobados antes. Los revisa en minutos; a veces, en un día." action={items && !adding ? <Button variant="secondary" icon={Plus} onClick={() => setAdding(true)}>Agregar texto</Button> : null}>
      {adding && items ? <NewText taken={items.map((t) => t.name)} onClose={() => setAdding(false)} onSent={async () => { setAdding(false); await load(true); }} /> : null}
      {!items ? (
        <SettingWait error={error} onRetry={() => void load()} />
      ) : items.length ? (
        <ItemList label={card.title}>
          {items.map((t) => {
            const id = `${t.name}-${t.language}`;
            const status = STATUS[t.status] ?? STATUS.OTHER;
            const text = firstMessageExample(t.name, t.body);
            return (
              <ItemRow key={id} title={firstMessageTitle(t.name)} detail={text} open={open === id} onToggle={() => setOpen(open === id ? null : id)} badge={t.status === "APPROVED" ? null : <Badge tone={status.tone}>{status.label}</Badge>}>
                <Bubble text={text} />
                {t.status === "REJECTED" ? <p className="text-[14.5px] text-danger">{WHY[t.rejectedReason ?? ""] ?? "WhatsApp no lo aceptó. Agrégalo de nuevo con otras palabras."}</p> : null}
              </ItemRow>
            );
          })}
        </ItemList>
      ) : adding ? null : (
        <p className="zs-inset rounded-2xl px-4 py-3.5 text-[14.5px] leading-relaxed text-ink-2">Todavía no tienes. Parte con uno que repitas: «Hola, ¿cómo te has sentido desde tu última sesión?».</p>
      )}
    </SettingCard>
  );
}

const Bubble = ({ text }: { text: string }) => <p className="max-w-[460px] whitespace-pre-wrap break-words rounded-2xl rounded-tl-md border border-slate-200 bg-white px-4 py-3 text-[15px] leading-relaxed text-ink">{text}</p>;

function NewText({ taken, onClose, onSent }: { taken: string[]; onClose: () => void; onSent: () => Promise<void> }) {
  const toast = useToast();
  const box = useRef<HTMLTextAreaElement>(null);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"UTILITY" | "MARKETING">("UTILITY");
  const [busy, setBusy] = useState(false);
  const used = usedData(text);

  function insert(key: string) {
    const el = box.current;
    const at = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? at;
    const before = text.slice(0, at);
    const token = `${before && !/\s$/.test(before) ? " " : ""}{${key}}`;
    setText(before + token + text.slice(end));
    window.setTimeout(() => { el?.focus(); el?.setSelectionRange(at + token.length, at + token.length); }, 0);
  }
  async function send() {
    const built = buildFirstMessage(title, text, taken);
    if (!built.ok) return toast({ message: built.problem, tone: "error" });
    setBusy(true);
    const res = await request("/api/chat-meta/templates", "POST", { name: built.name, category: kind, language: "es", body: built.body, examples: built.examples });
    setBusy(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    toast({ message: "Enviado. Cuando WhatsApp lo apruebe, aparece en Conversaciones.", tone: "success" });
    await onSent();
  }
  return (
    <form className="flex flex-col gap-4 rounded-2xl border border-accent/50 bg-white p-4" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <Field label="Nombre corto" hint="Solo lo ve tu equipo." className="max-w-[420px]"><Input value={title} autoFocus maxLength={50} placeholder="Control anual" onChange={(e) => setTitle(e.target.value)} /></Field>
      <div className="flex flex-col gap-2">
        <Field label="Mensaje"><Textarea ref={box} rows={4} value={text} maxLength={FIRST_MESSAGE_MAX} placeholder="Hola {nombre}, ya toca tu control. ¿Te agendamos una hora?" onChange={(e) => setText(e.target.value)} /></Field>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Agregar un dato que cambia">
          <span className="text-[14px] text-ink-2">Agregar:</span>
          {TEXT_DATA.map((d) => <Button key={d.key} type="button" size="sm" variant="secondary" disabled={used.includes(d.key)} onClick={() => insert(d.key)}>{d.label}</Button>)}
        </div>
      </div>
      <Choice label="¿Qué es?" hint={kind === "MARKETING" ? "Solo se les puede enviar a quienes aceptaron promociones." : undefined} value={kind} options={[{ value: "UTILITY", label: "Un aviso sobre su atención" }, { value: "MARKETING", label: "Una promoción" }]} onChange={setKind} />
      {text.trim() ? <div className="flex flex-col gap-2"><span className="text-[14px] text-ink-2">Así le llega</span><Bubble text={withExamples(text.trim())} /></div> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={busy}>Enviar a revisión</Button>
        <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>Cancelar</Button>
      </div>
    </form>
  );
}
