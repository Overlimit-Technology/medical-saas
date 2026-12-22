"use client";

import SocialLinksCard from "./panels/SocialLinksCard";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Building2, Check, ChevronLeft, ImagePlus, Palette, Trash2, Upload } from "lucide-react";
import { Button, Field, Input } from "@/presentation/ui";
import { Loading, Notice, PageHead } from "@/presentation/ui/zs";
import { useToast } from "@/presentation/common/dialogs";
import { useUnsavedChanges } from "@/presentation/common/useUnsavedChanges";
import { announceBrandColor, announceBrandLogo } from "@/presentation/common/ClinicBrandTheme";
import { refreshShell } from "@/presentation/shell/useShell";
import { BRAND_PRESETS, DEFAULT_BRAND_COLOR, brandSwatches, isHexColor } from "@/lib/brandColor";

type Profile = {
  name: string;
  city: string;
  address: string;
  phone: string;
  email: string;
  websiteUrl: string;
  legalName: string;
  taxId: string;
  brandColor: string;
  logoUrl: string | null;
};

const EMPTY: Profile = { name: "", city: "", address: "", phone: "", email: "", websiteUrl: "", legalName: "", taxId: "", brandColor: DEFAULT_BRAND_COLOR, logoUrl: null };

/**
 * Personalización de la sede: logo, color de marca, nombre y datos de contacto.
 * El color se aplica a botones y acentos de la app; logo y datos se usan en correos, fichas y portal.
 */
export default function ClinicPersonalization() {
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [saved, setSaved] = useState<Profile>(EMPTY);
  const [form, setForm] = useState<Profile>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch("/api/clinic-profile", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        const next: Profile = {
          name: data.name ?? "",
          city: data.city ?? "",
          address: data.address ?? "",
          phone: data.phone ?? "",
          email: data.email ?? "",
          websiteUrl: data.websiteUrl ?? "",
          legalName: data.legalName ?? "",
          taxId: data.taxId ?? "",
          brandColor: isHexColor(data.brandColor) ? data.brandColor : DEFAULT_BRAND_COLOR,
          logoUrl: data.logoUrl ?? null,
        };
        setSaved(next);
        setForm(next);
        setIsAdmin(Boolean(data.isAdmin));
      })
      .catch(() => setError("No pudimos cargar los datos de la clínica."))
      .finally(() => setLoading(false));
  }, []);

  const dirty = useMemo(
    () => (Object.keys(form) as (keyof Profile)[]).some((k) => k !== "logoUrl" && form[k] !== saved[k]),
    [form, saved],
  );
  useUnsavedChanges(dirty);
  const colorValid = isHexColor(form.brandColor);
  const sw = brandSwatches(colorValid ? form.brandColor : DEFAULT_BRAND_COLOR);
  // El color se prueba en vivo en toda la app; si sales sin guardar, vuelve el guardado.
  const savedColor = saved.brandColor;
  const savedColorRef = useRef(savedColor);
  savedColorRef.current = savedColor;
  useEffect(() => () => void announceBrandColor(savedColorRef.current), []);
  useEffect(() => {
    if (loading) return;
    announceBrandColor(colorValid ? form.brandColor : savedColor);
  }, [form.brandColor, colorValid, savedColor, loading]);

  const set = <K extends keyof Profile>(key: K, value: Profile[K]) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    if (!form.name.trim()) return setError("El nombre de la clínica no puede quedar vacío.");
    if (!colorValid) return setError("El color debe tener el formato #RRGGBB, por ejemplo #3b82f6.");
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/clinic-profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          city: form.city.trim(),
          address: form.address.trim(),
          phone: form.phone.trim(),
          email: form.email.trim(),
          websiteUrl: form.websiteUrl.trim(),
          legalName: form.legalName.trim(),
          taxId: form.taxId.trim(),
          brandColor: form.brandColor.toLowerCase() === DEFAULT_BRAND_COLOR ? "" : form.brandColor,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo guardar.");
      setSaved(form);
      announceBrandColor(form.brandColor);
      refreshShell();
      toast({ tone: "success", message: "Listo: la clínica quedó personalizada." });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  const uploadLogo = async (file: File) => {
    setError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/clinic-profile/logo", { method: "POST", body: fd });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error ?? "No se pudo subir el logo.");
      setForm((f) => ({ ...f, logoUrl: json.logoUrl }));
      setSaved((s) => ({ ...s, logoUrl: json.logoUrl }));
      announceBrandLogo(json.logoUrl);
      toast({ tone: "success", message: "Logo actualizado." });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo subir el logo.");
    } finally {
      setUploading(false);
    }
  };

  const removeLogo = async () => {
    setUploading(true);
    try {
      const res = await fetch("/api/clinic-profile/logo", { method: "DELETE" });
      if (!res.ok) throw new Error();
      setForm((f) => ({ ...f, logoUrl: null }));
      setSaved((s) => ({ ...s, logoUrl: null }));
      announceBrandLogo(null);
    } catch {
      setError("No se pudo quitar el logo.");
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-[24px] border border-line bg-surface p-6">
        <Loading shape="form" />
      </div>
    );
  }

  const readOnly = !isAdmin;
  const initials = form.name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "Z";

  return (
    <div className="flex flex-col gap-6">
      <PageHead
        back={
          <Link href="/configuracion" aria-label="Volver a Configuración" className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink-2 hover:text-ink">
            <ChevronLeft className="h-4 w-4" />
          </Link>
        }
        tag="Configuración"
        title="Personaliza"
        accent="tu clínica"
        lead="Logo, color, nombre y datos de contacto. Se usan en la app, en los correos a pacientes y en el portal."
        actions={
          !readOnly ? (
            <Button icon={Check} loading={saving} disabled={!dirty} onClick={() => void save()}>
              {dirty ? "Guardar cambios" : "Guardado"}
            </Button>
          ) : null
        }
      />

      {readOnly ? <Notice>Solo el administrador de la sede puede cambiar estos datos.</Notice> : null}
      {error ? <Notice tone="err">{error}</Notice> : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          {/* Logo */}
          <section className="rounded-[24px] border border-line bg-surface p-5 shadow-sm">
            <h2 className="font-display text-lg font-bold text-ink">Logo</h2>
            <p className="text-sm text-ink-2">Reemplaza al logo de Zensya en la barra lateral y aparece en correos, fichas y el portal. PNG, JPG o SVG de hasta 2 MB; se ve mejor cuadrado.</p>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <div className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-[22px] border border-line bg-surface-2">
                {form.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={form.logoUrl} alt="Logo de la clínica" className="h-full w-full object-contain p-2" />
                ) : (
                  <ImagePlus className="h-8 w-8 text-ink-3" strokeWidth={1.5} aria-hidden />
                )}
              </div>
              {!readOnly ? (
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (file) void uploadLogo(file);
                    }}
                  />
                  <Button variant="secondary" icon={Upload} loading={uploading} onClick={() => fileRef.current?.click()}>
                    {form.logoUrl ? "Cambiar logo" : "Subir logo"}
                  </Button>
                  {form.logoUrl ? (
                    <Button variant="ghost" icon={Trash2} disabled={uploading} onClick={() => void removeLogo()}>
                      Quitar
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </section>

          {/* Color */}
          <section className="rounded-[24px] border border-line bg-surface p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <Palette className="h-5 w-5 text-accent-strong" strokeWidth={1.8} aria-hidden />
              <h2 className="font-display text-lg font-bold text-ink">Color de la clínica</h2>
            </div>
            <p className="text-sm text-ink-2">Se aplica en toda la app: botones, menú, íconos, gráficos, pestañas y el difuminado del fondo. Lo ves en vivo mientras eliges; ajustamos el tono del texto para que siempre se lea bien.</p>
            <div className="mt-4 flex flex-wrap gap-2.5" role="radiogroup" aria-label="Colores sugeridos">
              {BRAND_PRESETS.map((c) => {
                const active = form.brandColor.toLowerCase() === c.hex;
                return (
                  <button
                    key={c.hex}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={c.name}
                    title={c.name}
                    disabled={readOnly}
                    onClick={() => set("brandColor", c.hex)}
                    className={`grid h-11 w-11 place-items-center rounded-full ring-offset-2 ring-offset-surface transition ${active ? "ring-2 ring-ink" : "hover:scale-105"}`}
                    style={{ backgroundColor: c.hex }}
                  >
                    {active ? <Check className="h-5 w-5" style={{ color: brandSwatches(c.hex).onAccent }} strokeWidth={2.5} /> : null}
                  </button>
                );
              })}
            </div>
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <Field label="Otro color" hint="Elige con el selector o escribe el código, por ejemplo #3b82f6." error={!colorValid ? "Usa el formato #RRGGBB." : undefined}>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Selector de color"
                    value={colorValid ? form.brandColor : DEFAULT_BRAND_COLOR}
                    disabled={readOnly}
                    onChange={(e) => set("brandColor", e.target.value)}
                    className="h-11 w-14 cursor-pointer rounded-xl border border-line bg-surface p-1"
                  />
                  <Input value={form.brandColor} disabled={readOnly} onChange={(e) => set("brandColor", e.target.value.trim())} className="w-32 font-mono" maxLength={7} />
                </div>
              </Field>
              {form.brandColor.toLowerCase() !== DEFAULT_BRAND_COLOR && !readOnly ? (
                <Button variant="ghost" size="sm" onClick={() => set("brandColor", DEFAULT_BRAND_COLOR)}>
                  Volver al turquesa de Zensya
                </Button>
              ) : null}
            </div>
          </section>

          {/* Datos */}
          <section className="rounded-[24px] border border-line bg-surface p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-accent-strong" strokeWidth={1.8} aria-hidden />
              <h2 className="font-display text-lg font-bold text-ink">Datos de la clínica</h2>
            </div>
            <p className="text-sm text-ink-2">Aparecen en los correos, recordatorios y en el portal del paciente.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Nombre de la clínica" required className="sm:col-span-2">
                <Input value={form.name} disabled={readOnly} onChange={(e) => set("name", e.target.value)} placeholder="Ej: Centro Kinésico Andes" />
              </Field>
              <Field label="Ciudad">
                <Input value={form.city} disabled={readOnly} onChange={(e) => set("city", e.target.value)} placeholder="Ej: Santiago" />
              </Field>
              <Field label="Dirección" optional>
                <Input value={form.address} disabled={readOnly} onChange={(e) => set("address", e.target.value)} placeholder="Ej: Av. Providencia 1234, of. 501" />
              </Field>
              <Field label="Teléfono" optional>
                <Input value={form.phone} disabled={readOnly} inputMode="tel" onChange={(e) => set("phone", e.target.value)} placeholder="+56 9 1234 5678" />
              </Field>
              <Field label="Correo de contacto" optional>
                <Input value={form.email} disabled={readOnly} type="email" onChange={(e) => set("email", e.target.value)} placeholder="contacto@tuclinica.cl" />
              </Field>
              <Field label="Sitio web" optional className="sm:col-span-2">
                <Input value={form.websiteUrl} disabled={readOnly} onChange={(e) => set("websiteUrl", e.target.value)} placeholder="https://tuclinica.cl" />
              </Field>
              <Field label="Razón social" optional hint="Para las boletas de honorarios.">
                <Input value={form.legalName} disabled={readOnly} onChange={(e) => set("legalName", e.target.value)} />
              </Field>
              <Field label="RUT de la empresa" optional>
                <Input value={form.taxId} disabled={readOnly} onChange={(e) => set("taxId", e.target.value)} placeholder="76.123.456-7" />
              </Field>
            </div>
          </section>
          <SocialLinksCard readOnly={readOnly} />
        </div>

        {/* Vista previa */}
        <aside className="min-w-0 xl:sticky xl:top-4 xl:self-start" aria-label="Vista previa">
          <section className="overflow-hidden rounded-[24px] border border-line bg-surface-2 shadow-sm">
            <p className="border-b border-line bg-surface px-5 py-3 text-sm font-semibold text-ink">Vista previa</p>
            <div className="flex flex-col gap-4 p-5">
              {/* Menú de la app */}
              <div className="rounded-[20px] border border-line bg-surface p-4">
                <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-3">Así se ve tu menú</p>
                <div className="flex items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-white shadow">
                    {form.logoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={form.logoUrl} alt="" className="h-full w-full object-contain p-1.5" />
                    ) : (
                      <span className="font-display text-sm font-bold" style={{ color: sw.strong }}>{initials}</span>
                    )}
                  </span>
                  <span className="min-w-0">
                    <b className="block truncate font-display text-[15px] text-ink">{form.name || "Tu clínica"}</b>
                    <small className="block truncate text-xs text-ink-3">{form.city || "Ciudad"}</small>
                  </span>
                </div>
                <div className="mt-3 flex flex-col gap-1">
                  {["Inicio", "Agenda", "Pacientes"].map((item, i) => (
                    <span key={item} className="flex items-center gap-3 rounded-full py-1.5 pl-1.5 text-sm font-medium text-ink-2">
                      <span className="h-7 w-7 rounded-full" style={{ backgroundColor: i === 1 ? sw.accent : "rgb(var(--rd-surface-2))" }} />
                      <span className={i === 1 ? "text-ink" : ""}>{item}</span>
                    </span>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="rounded-full px-4 py-2 text-sm font-semibold" style={{ backgroundColor: sw.accent, color: sw.onAccent }}>Agendar cita</span>
                  <span className="rounded-full px-3 py-2 text-sm font-semibold" style={{ backgroundColor: sw.soft, color: sw.strong }}>Ver pacientes</span>
                </div>
              </div>

              {/* Correo */}
              <div className="overflow-hidden rounded-[20px] border border-line bg-white">
                <p className="border-b border-slate-100 px-4 py-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">Así llega un correo</p>
                <div className="flex items-center gap-2.5 px-4 py-3" style={{ backgroundColor: sw.soft }}>
                  {form.logoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={form.logoUrl} alt="" className="h-8 w-8 rounded-lg bg-white object-contain p-0.5" />
                  ) : null}
                  <b className="font-display text-sm" style={{ color: sw.strong }}>{form.name || "Tu clínica"}</b>
                </div>
                <div className="space-y-2 px-4 py-4 text-sm text-slate-700">
                  <p>Hola <b>Juan Pérez</b>,</p>
                  <p>Tu cita quedó agendada para el <b>lunes 2 de diciembre, 10:30</b>.</p>
                  <span className="inline-block rounded-full px-4 py-2 text-sm font-semibold" style={{ backgroundColor: sw.accent, color: sw.onAccent }}>Confirmar asistencia</span>
                </div>
                <div className="border-t border-slate-100 px-4 py-3 text-[11.5px] leading-relaxed text-slate-500">
                  {form.name || "Tu clínica"}
                  {form.address ? ` · ${form.address}` : ""}
                  {form.city ? `, ${form.city}` : ""}
                  {form.phone ? <><br />{form.phone}</> : null}
                  {form.email ? ` · ${form.email}` : ""}
                  {form.websiteUrl ? <><br />{form.websiteUrl.replace(/^https?:\/\//, "")}</> : null}
                </div>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
