"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { VIDEO_LINK_HELP, readVideoLink } from "@/lib/agenda/videoCall";
import { useToast } from "@/presentation/common/dialogs";
import { useFeature } from "@/presentation/plans/PlanGate";
import { Button, Field, Input } from "@/presentation/ui";
import { request } from "../kit";

type Props = { url: string; method: "PATCH" | "PUT"; saved: string | null; /** Lo ve la propia persona. */ mine?: boolean; onSaved?: (link: string | null) => void };

/** PA08 · Enlace fijo de videollamada de un profesional: lo guarda la administración o la misma persona. */
export default function VideoRoom(props: Props) {
  // Al guardarse, el campo parte de nuevo con el enlace ya corregido.
  return <Room key={props.saved ?? ""} {...props} />;
}

function Room({ url, method, saved, mine, onSaved }: Props) {
  const toast = useToast();
  const feature = useFeature("telemedicine");
  const [text, setText] = useState(saved ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Si el plan no lo incluye no se ofrece, pero lo que ya estaba guardado se puede quitar.
  if (feature.loading || (!feature.allowed && !saved)) return null;

  async function save() {
    if (text.trim() && !readVideoLink(text)) return setError("Ese enlace no sirve. Copia la dirección completa; tiene que empezar con https://.");
    setError(null);
    setBusy(true);
    const res = await request<{ videoLink: string | null; moved: number }>(url, method, { videoLink: text.trim() || null });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    const { videoLink, moved } = res.data;
    const also = moved === 1 ? " También cambió en 1 cita que ya estaba agendada: avísale." : moved ? ` También cambió en ${moved} citas que ya estaban agendadas: avísales.` : "";
    toast({ message: videoLink ? `Enlace guardado.${also}` : "Enlace quitado. Las citas ya agendadas conservan el suyo.", tone: "success" });
    onSaved?.(videoLink);
  }

  return (
    <section aria-label="Videollamada" className={mine ? "flex max-w-xl flex-col gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-5" : "flex flex-col gap-3 border-t border-line pt-4"}>
      <Field label={mine ? "Tu enlace de videollamada" : "Su enlace de videollamada"} optional hint={VIDEO_LINK_HELP} error={error ?? undefined}>
        <Input inputMode="url" value={text} onChange={(e) => setText(e.target.value)} placeholder="https://" />
      </Field>
      <div className="flex flex-wrap gap-2">
        {text.trim() !== (saved ?? "") ? <Button size="sm" loading={busy} onClick={() => void save()}>Guardar enlace</Button> : null}
        {saved ? <Button size="sm" variant="ghost" icon={ExternalLink} onClick={() => window.open(saved, "_blank", "noopener,noreferrer")}>Probar</Button> : null}
      </div>
    </section>
  );
}
