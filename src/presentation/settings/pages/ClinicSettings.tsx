"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Trash2, Upload } from "lucide-react";
import { BRAND_PRESETS, DEFAULT_BRAND_COLOR, brandSwatches, isHexColor } from "@/lib/brandColor";
import { socialName, socialUrl, webUrl, type Social } from "@/lib/clinic/links";
import { announceBrandColor, announceBrandLogo } from "@/presentation/common/ClinicBrandTheme";
import { useToast } from "@/presentation/common/dialogs";
import { refreshShell } from "@/presentation/shell/useShell";
import { Button, Field, Input } from "@/presentation/ui";
import ColorPick from "../ColorPick";
import { SaveBar, SettingCard, SettingPage, SettingWait, request } from "../kit";

const PROFILE = ["name", "city", "address", "phone", "email", "websiteUrl", "legalName", "taxId", "brandColor"] as const;
const SOCIAL = ["instagram", "facebook", "tiktok"] as const;
type Form = Record<(typeof PROFILE)[number] | Social, string>;
type Saved = Partial<Record<string, string | null>>;

/** Mi clínica › Nombre, logo y colores: todo en un formulario, con la vista previa al lado. */
export default function ClinicSettings() {
  const toast = useToast();
  const [saved, setSaved] = useState<Form | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [logo, setLogo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setError(null);
    const [profile, links] = await Promise.all([request<Saved>("/api/clinic-profile"), request<{ item?: Saved }>("/api/clinic-settings/crm")]);
    if (!profile.ok) return setError(profile.error);
    if (!links.ok) return setError(links.error);
    const next = {} as Form;
    for (const k of PROFILE) next[k] = profile.data[k] ?? "";
    if (!isHexColor(next.brandColor)) next.brandColor = DEFAULT_BRAND_COLOR;
    next.websiteUrl = next.websiteUrl.replace(/^https:\/\//, "");
    for (const k of SOCIAL) next[k] = socialName(k, links.data.item?.[`${k}Url`] ?? "");
    setLogo(profile.data.logoUrl ?? null);
    setSaved(next);
    setForm(next);
  }, []);
  useEffect(() => void load(), [load]);

  // El color se prueba en vivo en toda la app; si se sale sin guardar, vuelve el de antes.
  const color = form?.brandColor;
  const savedColor = useRef<string | null>(null);
  savedColor.current = saved?.brandColor ?? null;
  useEffect(() => {
    if (color) announceBrandColor(color);
  }, [color]);
  useEffect(() => () => void (savedColor.current && announceBrandColor(savedColor.current)), []);

  if (!form || !saved) {
    return (
      <SettingPage id="clinic" wide>
        <SettingWait error={error} onRetry={() => void load()} />
      </SettingPage>
    );
  }

  const set = (key: keyof Form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const changed = (keys: readonly (keyof Form)[]) => keys.some((k) => form[k].trim() !== saved[k]);
  const dirty = changed(PROFILE) || changed(SOCIAL);

  async function save() {
    if (!form) return;
    if (!form.name.trim()) return toast({ message: "Escribe el nombre de la clínica.", tone: "error" });
    setSaving(true);
    const jobs = [];
    if (changed(PROFILE)) {
      const body = Object.fromEntries(PROFILE.map((k) => [k, form[k].trim()]));
      jobs.push(request("/api/clinic-profile", "PATCH", { ...body, websiteUrl: webUrl(form.websiteUrl), brandColor: form.brandColor.toLowerCase() === DEFAULT_BRAND_COLOR ? "" : form.brandColor }));
    }
    if (changed(SOCIAL)) jobs.push(request("/api/clinic-settings/crm", "PUT", Object.fromEntries(SOCIAL.map((k) => [`${k}Url`, socialUrl(k, form[k]) || null]))));
    const results = await Promise.all(jobs);
    setSaving(false);
    const bad = results.find((r) => !r.ok);
    if (bad && !bad.ok) return toast({ message: bad.error, tone: "error" });
    refreshShell();
    await load();
    toast({ message: "Datos de la clínica guardados.", tone: "success" });
  }

  async function upload(file: File) {
    if (file.size > 2 * 1024 * 1024) return toast({ message: "La imagen pesa más de 2 MB. Prueba con una más liviana.", tone: "error" });
    setUploading(true);
    const data = new FormData();
    data.append("file", file);
    const res = await fetch("/api/clinic-profile/logo", { method: "POST", body: data }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { ok?: boolean; logoUrl?: string; error?: string } | null;
    setUploading(false);
    if (!res?.ok || !json?.ok || !json.logoUrl) return toast({ message: json?.error ?? "No se pudo subir el logo. Intenta otra vez.", tone: "error" });
    setLogo(json.logoUrl);
    announceBrandLogo(json.logoUrl);
    toast({ message: "Logo cambiado.", tone: "success" });
  }
  async function removeLogo() {
    setUploading(true);
    const res = await request("/api/clinic-profile/logo", "DELETE");
    setUploading(false);
    if (!res.ok) return toast({ message: res.error, tone: "error" });
    setLogo(null);
    announceBrandLogo(null);
  }

  return (
    <SettingPage id="clinic" wide>
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <SettingCard>
            <div className="flex flex-wrap items-center gap-5">
              <span className="grid grid-rows-[100%] h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-[22px] border border-slate-200 bg-white">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logo ? <img src={logo} alt="Logo de la clínica" className="h-full w-full object-contain p-2" /> : <ImagePlus className="h-8 w-8 text-ink-3" strokeWidth={1.5} aria-hidden />}
              </span>
              <div>
                <h2 className="font-display text-[18px] font-bold tracking-[-0.3px] text-ink">Logo</h2>
                <p className="mt-0.5 text-[14.5px] text-ink-2">Se ve mejor si es cuadrado. Hasta 2 MB.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void upload(file); }} />
                  <Button variant="secondary" icon={Upload} loading={uploading} onClick={() => fileRef.current?.click()}>{logo ? "Cambiar logo" : "Subir logo"}</Button>
                  {logo ? <Button variant="ghost" icon={Trash2} disabled={uploading} onClick={() => void removeLogo()}>Quitar</Button> : null}
                </div>
              </div>
            </div>
            <div>
              <h2 className="font-display text-[18px] font-bold tracking-[-0.3px] text-ink">Color</h2>
              <p className="mb-3 mt-0.5 text-[14.5px] text-ink-2">Toca uno y míralo en toda la app. El último es para elegir cualquier otro.</p>
              <ColorPick value={form.brandColor} colors={BRAND_PRESETS.map((c) => c.hex)} label="Color de la clínica" onChange={(brandColor) => setForm({ ...form, brandColor })} />
            </div>
          </SettingCard>

          <SettingCard title="Datos de la clínica" hint="Salen en los correos, los documentos y el portal del paciente.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Nombre" className="sm:col-span-2"><Input value={form.name} onChange={set("name")} placeholder="Centro Kinésico Andes" /></Field>
              <Field label="Dirección" className="sm:col-span-2"><Input value={form.address} onChange={set("address")} placeholder="Av. Providencia 1234, of. 501" /></Field>
              <Field label="Ciudad"><Input value={form.city} onChange={set("city")} placeholder="Santiago" /></Field>
              <Field label="Teléfono"><Input value={form.phone} inputMode="tel" onChange={set("phone")} placeholder="+56 9 1234 5678" /></Field>
              <Field label="Correo" className="sm:col-span-2"><Input value={form.email} type="email" onChange={set("email")} placeholder="contacto@miclinica.cl" /></Field>
            </div>
          </SettingCard>

          <SettingCard title="Página web y redes" hint="Deja vacías las que no uses.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Página web"><Input value={form.websiteUrl} onChange={set("websiteUrl")} placeholder="miclinica.cl" maxLength={200} /></Field>
              <Field label="Instagram"><Input value={form.instagram} onChange={set("instagram")} placeholder="@miclinica" maxLength={200} /></Field>
              <Field label="Facebook"><Input value={form.facebook} onChange={set("facebook")} placeholder="miclinica" maxLength={200} /></Field>
              <Field label="TikTok"><Input value={form.tiktok} onChange={set("tiktok")} placeholder="@miclinica" maxLength={200} /></Field>
            </div>
          </SettingCard>

          <SettingCard title="Datos de la empresa" hint="Para las boletas de honorarios que tus profesionales le hacen a la clínica.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Razón social" className="sm:col-span-2"><Input value={form.legalName} onChange={set("legalName")} placeholder="Centro Kinésico Andes SpA" /></Field>
              <Field label="RUT"><Input value={form.taxId} onChange={set("taxId")} placeholder="76.123.456-7" /></Field>
            </div>
          </SettingCard>
        </div>

        <Preview form={form} logo={logo} />
      </div>
      <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} onDiscard={() => setForm(saved)} />
    </SettingPage>
  );
}

/** Cómo queda el menú de la app y un correo, con lo que se está escribiendo. */
function Preview({ form, logo }: { form: Form; logo: string | null }) {
  const sw = brandSwatches(isHexColor(form.brandColor) ? form.brandColor : DEFAULT_BRAND_COLOR);
  const name = form.name.trim() || "Tu clínica";
  const initials = name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
  const place = [form.address, form.city].map((x) => x.trim()).filter(Boolean).join(", ");
  const contact = [form.phone, form.email, form.websiteUrl].map((x) => x.trim()).filter(Boolean).join(" · ");
  return (
    <aside aria-label="Vista previa" className="flex min-w-0 flex-col gap-4 xl:sticky xl:top-4">
      <div className="zs-glass rounded-[var(--radius-card)] p-5">
        <p className="mb-3 text-[13px] font-semibold text-ink-2">Así se ve tu menú</p>
        <div className="flex items-center gap-3">
          <span className="grid grid-rows-[100%] h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-white shadow">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {logo ? <img src={logo} alt="" className="h-full w-full object-contain p-1.5" /> : <b className="font-display text-sm" style={{ color: sw.strong }}>{initials}</b>}
          </span>
          <span className="min-w-0">
            <b className="block truncate font-display text-[15.5px] text-ink">{name}</b>
            <span className="block truncate text-[13px] text-ink-2">{form.city || "Ciudad"}</span>
          </span>
        </div>
        <span className="mt-4 inline-block rounded-full px-4 py-2 text-[14px] font-semibold" style={{ backgroundColor: sw.accent, color: sw.onAccent }}>Agendar cita</span>
      </div>
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-slate-200 bg-white">
        <p className="px-5 pb-3 pt-4 text-[13px] font-semibold text-slate-600">Así llega un correo</p>
        <div className="flex items-center gap-2.5 px-5 py-3" style={{ backgroundColor: sw.soft }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt="" className="h-8 w-8 rounded-lg bg-white object-contain p-0.5" /> : null}
          <b className="min-w-0 truncate font-display text-[14.5px]" style={{ color: sw.strong }}>{name}</b>
        </div>
        <div className="space-y-2.5 px-5 py-4 text-[14px] leading-relaxed text-slate-700">
          <p>Hola <b>Juan</b>, tu hora quedó para el <b>lunes a las 10:30</b>.</p>
          <span className="inline-block rounded-full px-4 py-2 text-[14px] font-semibold" style={{ backgroundColor: sw.accent, color: sw.onAccent }}>Confirmar</span>
          <p className="break-words border-t border-slate-100 pt-3 text-[12.5px] text-slate-600">{[place, contact].filter(Boolean).join(" · ") || "Aquí van tu dirección y tu teléfono."}</p>
        </div>
      </div>
    </aside>
  );
}
