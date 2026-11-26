"use client";

import { useEffect, useMemo, useState } from "react";
import ChannelsSettings from "@/presentation/messaging/settings/ChannelsSettings";
import { ClinicSettingsRepositoryHttp } from "@/data/clinic-settings/ClinicSettingsRepository";
import {
  GetCrmSettingsUseCase,
  UpdateCrmSettingsUseCase,
} from "@/domain/clinic-settings/usecases/ClinicSettingsUseCases";

type FormState = {
  instagramUrl: string;
  facebookUrl: string;
  tiktokUrl: string;
  websiteUrl: string;
};

const EMPTY_FORM: FormState = {
  instagramUrl: "",
  facebookUrl: "",
  tiktokUrl: "",
  websiteUrl: "",
};

export default function CrmTab() {
  const { getCrmSettingsUseCase, updateCrmSettingsUseCase } = useMemo(() => {
    const repo = new ClinicSettingsRepositoryHttp();
    return {
      getCrmSettingsUseCase: new GetCrmSettingsUseCase(repo),
      updateCrmSettingsUseCase: new UpdateCrmSettingsUseCase(repo),
    };
  }, []);

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getCrmSettingsUseCase.execute();
        setForm({
                                  instagramUrl: data.instagramUrl ?? "",
          facebookUrl: data.facebookUrl ?? "",
          tiktokUrl: data.tiktokUrl ?? "",
          websiteUrl: data.websiteUrl ?? "",
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : "No se pudo cargar la configuracion.");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [getCrmSettingsUseCase]);

  useEffect(() => {
    if (!success) return;
    const id = window.setTimeout(() => setSuccess(null), 2500);
    return () => window.clearTimeout(id);
  }, [success]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const data = await updateCrmSettingsUseCase.execute({
                          instagramUrl: form.instagramUrl || null,
        facebookUrl: form.facebookUrl || null,
        tiktokUrl: form.tiktokUrl || null,
        websiteUrl: form.websiteUrl || null,
      });
      setForm({
                          instagramUrl: data.instagramUrl ?? "",
        facebookUrl: data.facebookUrl ?? "",
        tiktokUrl: data.tiktokUrl ?? "",
        websiteUrl: data.websiteUrl ?? "",
      });
      setSuccess("Configuracion CRM actualizada.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  };

  const fieldClassName =
    "w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400";

  if (loading) {
    return (
      <div className="flex items-center justify-center rounded-2xl border border-slate-200 bg-white p-12">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-accent-mid/20 border-t-accent-mid" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </div>
      )}

      <ChannelsSettings />

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Redes sociales */}
        <section className="rounded-[28px] border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-violet-600">
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/>
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>
              </svg>
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">Redes sociales</h3>
              <p className="text-xs text-slate-500">Links visibles para tu equipo y pacientes</p>
            </div>
          </div>

          <div className="grid gap-4">
            <label className="grid gap-2 text-sm text-slate-600">
              <span>Instagram</span>
              <input
                value={form.instagramUrl}
                onChange={(e) => setForm({ ...form, instagramUrl: e.target.value })}
                placeholder="https://instagram.com/tu-clinica"
                className={fieldClassName}
              />
            </label>
            <label className="grid gap-2 text-sm text-slate-600">
              <span>Facebook</span>
              <input
                value={form.facebookUrl}
                onChange={(e) => setForm({ ...form, facebookUrl: e.target.value })}
                placeholder="https://facebook.com/tu-clinica"
                className={fieldClassName}
              />
            </label>
            <label className="grid gap-2 text-sm text-slate-600">
              <span>TikTok</span>
              <input
                value={form.tiktokUrl}
                onChange={(e) => setForm({ ...form, tiktokUrl: e.target.value })}
                placeholder="https://tiktok.com/@tu-clinica"
                className={fieldClassName}
              />
            </label>
            <label className="grid gap-2 text-sm text-slate-600">
              <span>Sitio web</span>
              <input
                value={form.websiteUrl}
                onChange={(e) => setForm({ ...form, websiteUrl: e.target.value })}
                placeholder="https://tu-clinica.cl"
                className={fieldClassName}
              />
            </label>
          </div>
        </section>

        <div className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-2xl bg-accent-mid px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-accent-mid disabled:cursor-not-allowed disabled:bg-accent-mid/45"
          >
            {saving ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </form>

      {success && (
        <div className="fixed bottom-6 right-6 z-50 rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/30">
          {success}
        </div>
      )}
    </div>
  );
}
