"use client";

import { useEffect, useState } from "react";
import { useProfileViewModel, getInitials } from "@/presentation/profile/ProfileViewModel";
import Select from "@/presentation/common/Select";

type TeamCategory = { id: string; name: string };

export default function ProfileTab() {
  const { state, actions } = useProfileViewModel();
  const { form, clinicLabel, loading, saving, uploading, error, success, fullName } = state;
  const { setForm, submit, handleFileUpload } = actions;

  const [teams, setTeams] = useState<TeamCategory[]>([]);

  useEffect(() => {
    const loadTeams = async () => {
      try {
        const res = await fetch("/api/team-categories", { credentials: "include" });
        const data = await res.json();
        if (data.ok) setTeams(data.items ?? []);
      } catch {
        // Teams are optional
      }
    };
    void loadTeams();
  }, []);

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-2xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
        <section className="rounded-[28px] border border-line bg-surface p-6 shadow-sm">
          <div className="flex flex-col items-center text-center">
            {form.image ? (
              <img
                src={form.image}
                alt={fullName}
                className="h-28 w-28 rounded-[28px] object-cover shadow-sm"
              />
            ) : (
              <div className="flex h-28 w-28 items-center justify-center rounded-[28px] bg-accent text-3xl font-semibold text-on-accent">
                {getInitials(form.firstName, form.lastName, form.email)}
              </div>
            )}
            <h2 className="mt-4 text-xl font-semibold text-ink">{fullName}</h2>
            <p className="mt-1 text-sm text-ink-2">{form.email}</p>
            <div className="mt-4 rounded-full bg-accent-soft px-3 py-1 text-xs font-medium text-accent-strong">
              {clinicLabel}
            </div>
          </div>
        </section>

        <section className="rounded-[28px] border border-line bg-surface p-6 shadow-sm">
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="grid gap-2 text-sm text-ink-2">
                <span>Nombre</span>
                <input
                  value={form.firstName}
                  onChange={(event) => setForm({ ...form, firstName: event.target.value })}
                  className="rounded-2xl border border-line px-4 py-3 text-sm text-ink outline-none focus:border-ink-3"
                />
              </label>
              <label className="grid gap-2 text-sm text-ink-2">
                <span>Apellido</span>
                <input
                  value={form.lastName}
                  onChange={(event) => setForm({ ...form, lastName: event.target.value })}
                  className="rounded-2xl border border-line px-4 py-3 text-sm text-ink outline-none focus:border-ink-3"
                />
              </label>
            </div>

            <label className="grid gap-2 text-sm text-ink-2">
              <span>Correo</span>
              <input
                value={form.email}
                disabled
                className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2"
              />
            </label>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="grid gap-2 text-sm text-ink-2">
                <span>Teléfono</span>
                <input
                  value={form.phone}
                  onChange={(event) => setForm({ ...form, phone: event.target.value })}
                  className="rounded-2xl border border-line px-4 py-3 text-sm text-ink outline-none focus:border-ink-3"
                />
              </label>
              <label className="grid gap-2 text-sm text-ink-2">
                <span>Rol</span>
                <input
                  value={({ ADMIN: "Administrador", SECRETARY: "Secretaria", DOCTOR: "Profesional" } as Record<string, string>)[form.role] ?? form.role}
                  disabled
                  className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2"
                />
              </label>
            </div>

            {teams.length > 0 && (
              <label className="grid gap-2 text-sm text-ink-2">
                <span>Equipo de trabajo</span>
                <Select
                  value={form.teamCategoryId}
                  onChange={(next) => setForm({ ...form, teamCategoryId: next })}
                  ariaLabel="Equipo de trabajo"
                  options={[{ value: "", label: "Sin equipo asignado" }, ...teams.map((t) => ({ value: t.id, label: t.name }))]}
                />
              </label>
            )}

            <div className="grid gap-3">
              <span className="text-sm text-ink-2">Foto de perfil</span>
              <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-dashed border-line bg-surface-2 px-4 py-3 text-sm text-ink-2 transition hover:border-ink-3 hover:bg-surface-2">
                <span>{uploading ? "Subiendo imagen..." : "Seleccionar imagen"}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileUpload}
                  className="hidden"
                />
              </label>
              {form.image ? (
                <input
                  value={form.image}
                  onChange={(event) => setForm({ ...form, image: event.target.value })}
                  className="rounded-2xl border border-line bg-surface-2 px-4 py-3 text-sm text-ink-2 outline-none"
                />
              ) : null}
            </div>

            <div className="flex items-center justify-between rounded-2xl border border-line bg-surface-2 px-4 py-3">
              <button
                type="submit"
                disabled={loading || saving || uploading}
                className="rounded-2xl bg-accent px-5 py-3 text-sm font-medium text-on-accent transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:bg-accent"
              >
                {saving ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </form>
        </section>
      </div>

      {success && (
        <div className="fixed bottom-6 right-6 z-50 rounded-2xl bg-success px-4 py-3 text-sm font-medium text-white shadow-lg shadow-success/30">
          {success}
        </div>
      )}
    </div>
  );
}
