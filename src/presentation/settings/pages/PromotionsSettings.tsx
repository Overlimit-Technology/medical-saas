"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Megaphone, ShieldCheck } from "lucide-react";
import type { ConsentSection } from "@/lib/consent/consent";
import { dayLabel } from "@/lib/events/format";
import { useToast } from "@/presentation/common/dialogs";
import { Button, Input, ProgressBar, Textarea } from "@/presentation/ui";
import { SaveBar, SettingCard, SettingPage, SettingWait, ToggleCard, useSetting } from "../kit";

type SendRow = { id: string; about: string | null; subject: string; total: number; sent: number; status: string; createdAt: string };
type Consent = { version: number; sections: ConsentSection[]; canEdit: boolean };

/** Mensajes y avisos › Promociones y permiso: los correos a muchos pacientes y el texto que aceptan para recibirlos. */
export default function PromotionsSettings() {
  const mass = useSetting("/api/clinic-settings/mass-messaging", (j) => ({ enabled: Boolean(j.enabled), maxRecipients: Number(j.maxRecipients), limited: j.provider === "gmail", patients: j.patients as { total: number; consented: number; emailable: number } }), { reply: true });
  const [sends, setSends] = useState<SendRow[]>([]);
  useEffect(() => {
    fetch("/api/mass-sends", { cache: "no-store" }).then((r) => r.json()).then((j) => j.ok && setSends(j.items)).catch(() => undefined);
  }, []);
  const s = mass.value;

  return (
    <SettingPage id="promotions" state={mass.state}>
      {!s ? (
        <SettingWait error={mass.error} onRetry={mass.load} />
      ) : (
        <>
          <ToggleCard icon={Megaphone} title="Enviar promociones y eventos por correo" hint="A muchos pacientes de una vez. Solo les llega a quienes aceptaron, y pueden darse de baja en el mismo correo." checked={s.enabled} onChange={(enabled) => void mass.save({ enabled })}>
            <div>
              <ProgressBar value={s.patients.consented} max={s.patients.total} label="Pacientes que aceptan recibirlos" />
              <p className="mt-2.5 text-[14.5px] text-ink-2">Se les pregunta al registrarse, al reservar por internet y en su portal.{s.limited ? ` Cada envío llega hasta ${s.maxRecipients.toLocaleString("es-CL")} personas.` : ""}</p>
            </div>
            {sends.length ? (
              <div>
                <p className="text-[15.5px] font-semibold text-ink">Lo último que enviaste</p>
                <ul className="mt-1 divide-y divide-slate-200/80">
                  {sends.slice(0, 3).map((h) => (
                    <li key={h.id} className="flex flex-wrap justify-between gap-x-4 py-2.5 text-[14.5px]">
                      <span className="min-w-0 truncate font-medium text-ink">{h.about ?? h.subject}</span>
                      <span className="text-ink-2">{dayLabel(new Date(h.createdAt))} · {h.status === "SENDING" ? `quedó a medias, en ${h.sent} de ${h.total}` : `${h.sent} de ${h.total} enviados`}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p className="text-[14.5px] text-ink-2">Para enviar uno, abre <Link href="/eventos" className="font-semibold text-accent-strong hover:underline">Eventos</Link>, elige cuál y toca «Compartir».</p>
          </ToggleCard>
          <ConsentText />
        </>
      )}
    </SettingPage>
  );
}

/** El texto legal: se lee plegado y se cambia solo si hace falta. Quien ya aceptó conserva el suyo. */
function ConsentText() {
  const toast = useToast();
  const consent = useSetting<Consent>("/api/consent", (j) => ({ version: Number(j.version), sections: j.sections as ConsentSection[], canEdit: Boolean(j.canEdit) }), { method: "POST", reply: true });
  const [draft, setDraft] = useState<ConsentSection[] | null>(null);
  const c = consent.value;
  const list = draft ?? c?.sections ?? [];
  const dirty = Boolean(draft && c && JSON.stringify(draft) !== JSON.stringify(c.sections));
  const set = (i: number, patch: Partial<ConsentSection>) => setDraft(list.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  async function publish() {
    if (await consent.save({ sections: list }, { sections: list })) {
      setDraft([...list]);
      toast({ message: "Listo. Desde ahora los pacientes aceptan el texto nuevo.", tone: "success" });
    }
  }

  return (
    <SettingCard icon={ShieldCheck} title="El permiso que acepta el paciente" hint="Al registrarse marca una casilla que lleva a este texto. La publicidad va en otra casilla, que puede dejar sin marcar." action={c ? <Button variant="secondary" onClick={() => setDraft(draft ? null : c.sections)} disabled={dirty}>{draft ? "Cerrar" : c.canEdit ? "Ver o cambiar" : "Ver el texto"}</Button> : undefined}>
      {consent.error ? <SettingWait error={consent.error} onRetry={consent.load} /> : null}
      {draft ? (
        <>
          {list.map((s, i) => (
            <div key={s.key} className="flex flex-col gap-2">
              <Input aria-label={`Título de la parte ${i + 1}`} value={s.title} maxLength={120} disabled={!c?.canEdit} onChange={(e) => set(i, { title: e.target.value })} className="font-semibold" />
              <Textarea aria-label={s.title} rows={5} value={s.body} maxLength={4000} disabled={!c?.canEdit} onChange={(e) => set(i, { body: e.target.value })} />
            </div>
          ))}
          <p className="text-[14.5px] text-ink-2">Es un texto legal: si lo cambias, pide que lo revise tu abogado. Quien ya aceptó conserva el texto que aceptó.</p>
          <SaveBar dirty={dirty} saving={consent.state === "saving"} label="Publicar el texto nuevo" onSave={() => void publish()} onDiscard={() => setDraft(c?.sections ?? null)} />
        </>
      ) : null}
    </SettingCard>
  );
}
