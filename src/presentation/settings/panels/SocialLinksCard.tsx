"use client";

import { useEffect, useState } from "react";
import { useToast } from "@/presentation/common/dialogs";
import { Button, Input } from "@/presentation/ui";

const FIELDS = [
  { key: "instagramUrl", label: "Instagram", placeholder: "https://instagram.com/tuclinica" },
  { key: "facebookUrl", label: "Facebook", placeholder: "https://facebook.com/tuclinica" },
  { key: "tiktokUrl", label: "TikTok", placeholder: "https://tiktok.com/@tuclinica" },
] as const;
type Links = Record<(typeof FIELDS)[number]["key"], string>;
const EMPTY: Links = { instagramUrl: "", facebookUrl: "", tiktokUrl: "" };

/** Redes sociales de la clínica. El sitio web se edita arriba, con los datos de contacto. */
export default function SocialLinksCard({ readOnly }: { readOnly: boolean }) {
  const toast = useToast();
  const [saved, setSaved] = useState<Links | null>(null);
  const [form, setForm] = useState<Links>(EMPTY);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/clinic-settings/crm", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; item?: Partial<Record<keyof Links, string | null>> }) => {
        if (!j.ok) throw new Error();
        const v: Links = { instagramUrl: j.item?.instagramUrl ?? "", facebookUrl: j.item?.facebookUrl ?? "", tiktokUrl: j.item?.tiktokUrl ?? "" };
        setSaved(v);
        setForm(v);
      })
      .catch(() => setFailed(true));
  }, []);

  const dirty = saved !== null && FIELDS.some((f) => form[f.key].trim() !== saved[f.key]);
  async function save() {
    setBusy(true);
    try {
      const body = Object.fromEntries(FIELDS.map((f) => [f.key, form[f.key].trim() || null]));
      const res = await fetch("/api/clinic-settings/crm", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => null)) as { ok?: boolean } | null;
      if (!res.ok || !j?.ok) throw new Error();
      const v = Object.fromEntries(FIELDS.map((f) => [f.key, form[f.key].trim()])) as Links;
      setSaved(v);
      setForm(v);
      toast({ tone: "success", message: "Redes sociales guardadas." });
    } catch {
      toast({ tone: "error", message: "No se pudieron guardar las redes sociales." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-[24px] border border-line bg-surface p-5 shadow-sm">
      <h2 className="font-display text-lg font-bold text-ink">Redes sociales</h2>
      <p className="text-sm text-ink-2">Las ven tu equipo y tus pacientes. Deja vacías las que no uses.</p>
      {failed ? <p role="alert" className="mt-3 text-sm text-danger">No pudimos cargar tus redes. Recarga la página.</p> : null}
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className="grid gap-1.5 text-sm font-medium text-ink">
            {f.label}
            <Input value={form[f.key]} disabled={readOnly || saved === null} maxLength={250} placeholder={f.placeholder} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
          </label>
        ))}
      </div>
      {!readOnly && dirty ? <Button className="mt-4" loading={busy} onClick={() => void save()}>Guardar redes</Button> : null}
    </section>
  );
}
