"use client";

import { useState } from "react";
import { Globe } from "lucide-react";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { useSiteOrigin } from "@/presentation/common/useSiteOrigin";
import { Button, Field, Input, Textarea } from "@/presentation/ui";
import { SaveBar, SettingWait, ToggleCard, useSetting } from "../kit";
import ColorPick from "../ColorPick";

type WebChat = { enabled: boolean; publicKey: string; title: string; greeting: string; color: string; allowedOrigins: string[] };

/** El botón de chat para la página web de la clínica. Los mensajes llegan a la misma bandeja. */
export default function WebChatSettings() {
  const toast = useToast();
  const confirm = useConfirm();
  const origin = useSiteOrigin();
  const chat = useSetting<WebChat>("/api/chat-meta/web-chat", (j) => j.settings as WebChat, { method: "PUT", reply: true });
  const [draft, setDraft] = useState<Partial<WebChat>>({});
  const s = chat.value;
  if (!s) return chat.error ? <SettingWait error={chat.error} onRetry={() => void chat.load()} /> : null;
  const v = { ...s, ...draft };
  const dirty = (Object.keys(draft) as Array<keyof WebChat>).some((k) => JSON.stringify(draft[k]) !== JSON.stringify(s[k]));
  const code = `<script src="${origin}/api/public/webchat/${s.publicKey}/script" async></script>`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      toast({ message: "Copiado. Mándaselo a quien hizo tu página web.", tone: "success" });
    } catch {
      toast({ message: "No se pudo copiar. Selecciona el código y cópialo a mano.", tone: "error" });
    }
  }
  async function renew() {
    if (!(await confirm({ title: "¿Cambiar el código?", message: "El que ya está en tu página deja de funcionar y hay que poner el nuevo. Sirve si el chat apareció en una página que no es tuya.", confirmLabel: "Cambiar código", tone: "danger" }))) return;
    const res = await fetch("/api/chat-meta/web-chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "rotate" }) }).catch(() => null);
    if (!res?.ok) return toast({ message: "No se pudo cambiar el código. Intenta otra vez.", tone: "error" });
    await chat.load();
    toast({ message: "Código cambiado. Copia el nuevo.", tone: "success" });
  }
  async function save() {
    const clean = draft.allowedOrigins ? { ...draft, allowedOrigins: draft.allowedOrigins.map((x) => x.trim()).filter(Boolean) } : draft;
    if (await chat.save(clean)) {
      setDraft({});
      toast({ message: "Chat actualizado.", tone: "success" });
    }
  }

  return (
    <ToggleCard icon={Globe} title="Chat de tu página web" hint="Un botón para que te escriban desde tu página. Los mensajes llegan a la misma bandeja." checked={s.enabled} onChange={(enabled) => void chat.save({ enabled })}>
      <div className="zs-inset flex flex-col gap-3 rounded-2xl p-4">
        <p className="text-[15px] text-ink">Copia este código y mándaselo a quien hizo tu página web. Se pega una sola vez.</p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void copy()}>Copiar código</Button>
          <a href={`/chat-sitio/${s.publicKey}`} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center rounded-full border border-slate-200 bg-white px-4 text-[14.5px] font-semibold text-ink transition hover:border-accent">Probar el chat</a>
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Qué dice el botón"><Input value={v.title} maxLength={40} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
        <div>
          <p className="mb-1.5 text-[14px] font-semibold text-ink">Color</p>
          <ColorPick value={v.color} onChange={(color) => setDraft({ ...draft, color })} label="Color del chat" />
        </div>
      </div>
      <Field label="Saludo"><Textarea rows={2} value={v.greeting} maxLength={240} onChange={(e) => setDraft({ ...draft, greeting: e.target.value })} /></Field>
      <details className="text-[14.5px] text-ink-2">
        <summary className="cursor-pointer font-medium text-ink">¿El chat apareció en una página que no es tuya?</summary>
        <div className="mt-3 flex flex-col gap-3">
          <Field label="Páginas donde puede aparecer" hint="Una por línea. Vacío: en cualquiera que tenga el código."><Textarea rows={2} placeholder="miclinica.cl" value={v.allowedOrigins.join("\n")} onChange={(e) => setDraft({ ...draft, allowedOrigins: e.target.value.split(/[\n,]/).map((x) => x.trimStart()) })} /></Field>
          <Button variant="secondary" className="self-start" onClick={() => void renew()}>Cambiar el código</Button>
        </div>
      </details>
      <SaveBar dirty={dirty} saving={chat.state === "saving"} onSave={() => void save()} onDiscard={() => setDraft({})} />
    </ToggleCard>
  );
}
