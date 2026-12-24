"use client";

import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { MessageCircle, RotateCcw } from "lucide-react";
import { DEFAULT_TEMPLATES, EMAIL_TEMPLATE_META, type EmailTemplate } from "@/domain/clinic-settings/entities/EmailTemplate";
import WysiwygEditor, { type WysiwygEditorApi } from "@/presentation/common/WysiwygEditor";
import { useConfirm, useToast } from "@/presentation/common/dialogs";
import { Button, Field, Input } from "@/presentation/ui";
import { SaveBar, SettingCard, SettingPage, type SaveState } from "../kit";
import type { WaText } from "./NoticesSettings";
import { currentText, subjectToRead, subjectToSave, toEditor, whatsappExample, withExamples, type Notice } from "./notices";

/** Leer y cambiar un aviso: a la izquierda se escribe, a la derecha se ve como le llega a la persona. */
export default function MessageEditor({ notice, saved, whatsapp, state, onBack, onSave }: { notice: Notice; saved?: EmailTemplate; whatsapp?: WaText; state: SaveState; onBack: () => void; onSave: (text: { subject: string; body: string }) => Promise<boolean> }) {
  const confirm = useConfirm();
  const toast = useToast();
  const start = currentText(notice.type, saved);
  const [base, setBase] = useState({ subject: start.subject, body: toEditor(start.body) });
  const [subject, setSubject] = useState(base.subject);
  const [body, setBody] = useState(base.body);
  const [version, setVersion] = useState(0);
  const [field, setField] = useState<"subject" | "body">("body");
  const [saving, setSaving] = useState(false);
  const editor = useRef<WysiwygEditorApi | null>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const onReady = useCallback((api: WysiwygEditorApi) => void (editor.current = api), []);
  const touched = useRef(false);
  const variables = EMAIL_TEMPLATE_META[notice.type].variables;
  const shown = subjectToRead(subject, notice.type);
  const dirty = touched.current && (subject !== base.subject || body !== base.body);

  function put(next: { subject: string; body: string }) {
    setSubject(next.subject);
    setBody(next.body);
    setVersion((v) => v + 1);
  }
  function insert(key: string) {
    touched.current = true;
    if (field === "body") return editor.current?.insertVariable(key);
    const input = subjectRef.current;
    const at = input?.selectionStart ?? shown.length;
    write(at, input?.selectionEnd ?? at, `[${variables.find((v) => v.key === key)?.label}]`);
  }
  /** Cambia un trozo del asunto y deja el cursor justo después. */
  function write(from: number, to: number, text: string) {
    touched.current = true;
    setSubject(subjectToSave(shown.slice(0, from) + text + shown.slice(to), notice.type));
    requestAnimationFrame(() => subjectRef.current?.setSelectionRange(from + text.length, from + text.length));
  }
  /** Un dato se borra entero, no letra por letra. */
  function eraseWhole(e: KeyboardEvent<HTMLInputElement>) {
    const { selectionStart: at, selectionEnd: end } = e.currentTarget;
    if ((e.key !== "Backspace" && e.key !== "Delete") || at === null || at !== end) return;
    const tag = variables.map((v) => `[${v.label}]`).find((t) => (e.key === "Backspace" ? shown.slice(0, at).endsWith(t) : shown.slice(at).startsWith(t)));
    if (!tag) return;
    e.preventDefault();
    if (e.key === "Backspace") write(at - tag.length, at, "");
    else write(at, at + tag.length, "");
  }
  async function save(text = { subject, body }) {
    if (!text.subject.trim() || !text.body.replace(/<[^>]+>/g, "").trim()) return toast({ message: "El asunto y el mensaje no pueden quedar vacíos.", tone: "error" });
    setSaving(true);
    const ok = await onSave(text);
    setSaving(false);
    if (!ok) return;
    touched.current = false;
    setBase(text);
    toast({ message: "Mensaje guardado.", tone: "success" });
  }
  async function original() {
    if (!(await confirm({ title: "¿Volver al texto de Zensya?", message: "Se borra lo que escribiste en este mensaje.", confirmLabel: "Volver al original" }))) return;
    const d = DEFAULT_TEMPLATES[notice.type];
    const text = { subject: d.subject, body: toEditor(d.body) };
    put(text);
    // Se guarda tal cual el nuestro: así seguirá recibiendo las mejoras.
    await save({ subject: d.subject, body: d.body });
    setBase(text);
  }
  async function back() {
    if (dirty && !(await confirm({ title: "¿Salir sin guardar?", message: "Los cambios de este mensaje se pierden.", confirmLabel: "Salir sin guardar", tone: "danger" }))) return;
    onBack();
  }

  return (
    <SettingPage title={notice.title} lead={notice.hint} state={state} wide back={{ label: "Avisos automáticos", onClick: () => void back() }} actions={start.own ? <Button variant="ghost" icon={RotateCcw} onClick={() => void original()}>Volver al texto de Zensya</Button> : undefined}>
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <SettingCard title="El correo">
          <Field label="Asunto">
            <Input ref={subjectRef} value={shown} maxLength={240} onFocus={() => setField("subject")} onKeyDown={eraseWhole} onChange={(e) => { touched.current = true; setSubject(subjectToSave(e.target.value, notice.type)); }} />
          </Field>
          <div>
            <p className="mb-1.5 text-[14px] font-semibold text-ink">Mensaje</p>
            <WysiwygEditor key={version} content={body} onChange={(html) => { setBody(html); /* Al abrir, el editor ordena el texto por dentro: eso no es un cambio de la persona. */ if (!touched.current) setBase((b) => ({ ...b, body: html })); }} variables={variables} hideVariableBar onReady={onReady} onFocus={() => { touched.current = true; setField("body"); }} placeholder="Escribe aquí el mensaje…" />
          </div>
          <div>
            <p className="text-[14px] font-semibold text-ink">Datos que se ponen solos</p>
            <p className="mt-0.5 text-[14px] text-ink-2">Toca uno y se agrega {field === "subject" ? "en el asunto" : "donde estás escribiendo"}.</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {variables.map((v) => (
                <button key={v.key} type="button" title={`Ejemplo: ${v.example}`} onMouseDown={(e) => e.preventDefault()} onClick={() => insert(v.key)} className="h-10 rounded-full border border-slate-200 bg-white px-3.5 text-[14px] font-medium text-ink transition hover:border-accent">
                  + {v.label}
                </button>
              ))}
            </div>
          </div>
        </SettingCard>

        <div className="flex flex-col gap-5 lg:sticky lg:top-24">
          <SettingCard title="Así le llega" hint="Con datos de ejemplo.">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
              <div className="border-b border-slate-100 px-5 py-3.5">
                <p className="text-[15.5px] font-semibold text-slate-900">{withExamples(subject, notice.type) || "(sin asunto)"}</p>
              </div>
              <div className="px-5 py-4 text-[15px] leading-relaxed text-slate-700 [&_a]:text-accent-strong [&_a]:underline [&_h2]:text-[18px] [&_h2]:font-bold [&_h3]:font-bold [&_li]:ml-5 [&_ol]:list-decimal [&_p]:my-2 [&_ul]:list-disc" dangerouslySetInnerHTML={{ __html: withExamples(body, notice.type, true) }} />
            </div>
          </SettingCard>
          {whatsapp ? (
            <SettingCard icon={MessageCircle} title="Por WhatsApp" hint="Este texto lo aprueba WhatsApp, por eso no se puede cambiar.">
              <div className="rounded-2xl rounded-tl-md bg-[#e7f7ee] px-4 py-3 text-[15px] leading-relaxed text-slate-800">
                {whatsappExample(whatsapp.body, whatsapp.example)}
                {whatsapp.buttons.length ? <div className="mt-3 flex gap-2 border-t border-emerald-900/10 pt-2.5">{whatsapp.buttons.map((b) => <span key={b} className="flex-1 rounded-full bg-white py-1.5 text-center text-[14px] font-semibold text-emerald-800">{b}</span>)}</div> : null}
              </div>
            </SettingCard>
          ) : null}
        </div>
      </div>
      <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} onDiscard={() => { touched.current = false; put(base); }} />
    </SettingPage>
  );
}
