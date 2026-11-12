"use client";

import { useRouter } from "next/navigation";
import { ProfessionSelect } from "./ProfessionSelect";
import { DeleteIconButton } from "@/presentation/common/DeleteIconButton";
import { useDoctorsViewModel, formatRelativeDate } from "./DoctorsViewModel";
import Select from "@/presentation/common/Select";

const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Admin",
  DOCTOR: "Profesional",
  SECRETARY: "Secretaria",
};

const ROLE_COLORS: Record<string, string> = {
  ADMIN: "bg-success-soft text-success",
  DOCTOR: "bg-accent-soft text-accent-strong",
  SECRETARY: "bg-accent-soft text-accent-strong",
};

function getRoleLabel(role: string, isSuperAdmin?: boolean) {
  if (role === "ADMIN" && isSuperAdmin) return "Super Admin";
  return ROLE_LABELS[role] ?? role;
}

export default function Doctors() {
  const router = useRouter();
  const { state, actions } = useDoctorsViewModel();

  return (
    <div className="mx-auto max-w-6xl">
      <div className="rounded-2xl border border-line bg-surface px-6 pb-6 pt-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-ink">Usuarios</h1>
            <div className="mt-1 flex items-center gap-2">
              <span className="text-xs text-ink-3">{state.totalLabel}</span>
              {state.headerHint && (
                <span className="text-xs text-ink-3">&middot; {state.headerHint}</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
              <input
                value={state.query}
                onChange={(e) => actions.setQuery(e.target.value)}
                placeholder="Buscar"
                className="w-48 rounded-full border border-line bg-surface-2 py-2 pl-9 pr-4 text-sm outline-none transition-all focus:w-64 focus:border-accent/30 focus:bg-surface focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 border-b border-line pb-3">
          <button
            onClick={actions.openCreateModal}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-2 transition-colors hover:border-line hover:bg-surface-2 hover:text-ink"
            aria-label="Nuevo usuario"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
          </button>
        </div>

        <div className="mt-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-3">
                <th className="px-4 py-3 font-medium">Nombre</th>
                <th className="px-4 py-3 font-medium">Correo</th>
                <th className="px-4 py-3 font-medium">Rol</th>
                <th className="px-4 py-3 font-medium">RUN</th>
                <th className="px-4 py-3 font-medium">Fecha</th>
                <th className="px-4 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              {state.loading && (
                <tr>
                  <td className="px-4 py-8 text-center text-ink-3" colSpan={6}>
                    Cargando usuarios...
                  </td>
                </tr>
              )}
              {!state.loading && state.items.length === 0 && !state.query.trim() && (
                <tr>
                  <td className="px-4 py-8 text-center text-ink-3" colSpan={6}>
                    No hay usuarios registrados.
                  </td>
                </tr>
              )}
              {!state.loading && state.items.length === 0 && state.query.trim() && (
                <tr>
                  <td className="px-4 py-8 text-center text-ink-3" colSpan={6}>
                    No se encontraron usuarios con ese criterio.
                  </td>
                </tr>
              )}
              {state.items.map((user, idx) => {
                const firstName = user.profile?.firstName ?? "";
                const lastName = user.profile?.lastName ?? "";
                const initials = `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase() || "?";
                const rut = user.doctorProfile?.rut ?? user.profile?.rut ?? "-";
                return (
                  <tr
                    key={user.id}
                    style={{ animationDelay: `${idx * 25}ms` }}
                    className="animate-card-in group cursor-pointer border-b border-line transition-colors last:border-b-0 hover:bg-surface-2"
                    onClick={() => router.push(`/equipo/${user.id}`)}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-surface-2 text-xs font-semibold text-ink-2">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <span className="block font-medium text-ink">
                            {firstName} {lastName}
                          </span>
                          <span className="block truncate text-xs text-ink-3">
                            {user.permissions?.length
                              ? `${user.permissions.length} permiso${user.permissions.length === 1 ? "" : "s"}`
                              : "Mi perfil y Vista General"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-ink-2">{user.email}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${ROLE_COLORS[user.role] ?? "bg-surface-2 text-ink-2"}`}>
                        {getRoleLabel(user.role, user.isSuperAdmin)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-ink-2">{rut}</td>
                    <td className="px-4 py-3">
                      <span className="text-ink-3">
                        {user.createdAt ? formatRelativeDate(user.createdAt) : "-"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                        <DeleteIconButton
                          ariaLabel={`Eliminar ${firstName || "usuario"}`}
                          onClick={() => actions.setDeleteTarget(user)}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {state.isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 py-6 sm:items-center">
          <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={actions.closeModal} />
          <div className="relative flex max-h-[calc(100vh-3rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-surface p-6 shadow-2xl shadow-slate-900/10 animate-modal-in">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-surface-2">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-ink"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><line x1="19" y1="8" x2="19" y2="14" /><line x1="22" y1="11" x2="16" y2="11" /></svg>
            </div>

            <h2 className="text-lg font-semibold text-ink">Nuevo usuario</h2>
            <p className="mt-1 text-xs text-ink-2">La contraseña se genera automáticamente y se envía al correo.</p>

            <form onSubmit={actions.handleSubmit} className="mt-5 grid gap-4 overflow-y-auto pr-1">
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Rol</label>
                <Select
                  value={state.form.role}
                  onChange={(next) => actions.handleFieldChange("role", next)}
                  ariaLabel="Rol"
                  options={[
                    { value: "ADMIN", label: "Admin" },
                    { value: "DOCTOR", label: "Profesional" },
                    { value: "SECRETARY", label: "Secretaria" },
                  ]}
                />
              </div>

              {state.form.role === "ADMIN" && (
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-warning/30 bg-warning-soft px-3 py-3 text-sm text-warning">
                  <input
                    type="checkbox"
                    checked={state.form.isSuperAdmin}
                    onChange={(e) => actions.handleSuperAdminChange(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-amber-700"
                  />
                  <span>
                    <span className="block font-medium">Convertir en super admin</span>
                    <span className="block text-xs text-amber-800/80">
                      Tendrá todo lo del admin y quedará listo para permisos especiales después.
                    </span>
                  </span>
                </label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Nombre</label>
                  <input
                    value={state.form.firstName}
                    onChange={(e) => actions.handleFieldChange("firstName", e.target.value)}
                    placeholder="Nombre"
                    className={`w-full rounded-xl border bg-surface-2 px-3 py-2.5 text-sm transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.firstName ? "border-danger/30 focus:border-danger focus:ring-rose-100" : "border-line focus:border-accent"}`}
                  />
                  {state.errors.firstName && <p className="mt-1 text-[11px] text-danger">{state.errors.firstName}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Apellido</label>
                  <input
                    value={state.form.lastName}
                    onChange={(e) => actions.handleFieldChange("lastName", e.target.value)}
                    placeholder="Apellido"
                    className={`w-full rounded-xl border bg-surface-2 px-3 py-2.5 text-sm transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.lastName ? "border-danger/30 focus:border-danger focus:ring-rose-100" : "border-line focus:border-accent"}`}
                  />
                  {state.errors.lastName && <p className="mt-1 text-[11px] text-danger">{state.errors.lastName}</p>}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Correo</label>
                <input
                  value={state.form.email}
                  onChange={(e) => actions.handleFieldChange("email", e.target.value)}
                  placeholder="correo@ejemplo.com"
                  className={`w-full rounded-xl border bg-surface-2 px-3 py-2.5 text-sm transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.email ? "border-danger/30 focus:border-danger focus:ring-rose-100" : "border-line focus:border-accent"}`}
                />
                {state.errors.email && <p className="mt-1 text-[11px] text-danger">{state.errors.email}</p>}
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">RUN</label>
                <input
                  value={state.form.rut}
                  onChange={(e) => actions.handleFieldChange("rut", e.target.value)}
                  placeholder="12.345.678-5"
                  className={`w-full rounded-xl border bg-surface-2 px-3 py-2.5 text-sm transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.rut ? "border-danger/30 focus:border-danger focus:ring-rose-100" : "border-line focus:border-accent"}`}
                />
                {state.errors.rut && <p className="mt-1 text-[11px] text-danger">{state.errors.rut}</p>}
              </div>

              {state.form.role === "DOCTOR" && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Profesión</label>
                  <ProfessionSelect
                    value={{ professionId: state.form.professionId, professionName: state.form.professionName }}
                    onChange={(next) => {
                      actions.handleFieldChange("professionId", next.professionId);
                      actions.handleFieldChange("professionName", next.professionName);
                    }}
                  />
                  <label className="mb-1 mt-3 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Especialidad</label>
                  <input
                    value={state.form.specialty}
                    onChange={(e) => actions.handleFieldChange("specialty", e.target.value)}
                    placeholder="Opcional"
                    className="w-full rounded-xl border border-line bg-surface-2 px-3 py-2.5 text-sm transition-colors focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              )}

              <div className="rounded-xl border border-line bg-surface-2 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-ink-3">Sedes</p>
                <p className="mt-0.5 text-[11px] text-ink-3">Selecciona una o más sedes para este usuario.</p>
                <div className="mt-2 grid gap-2">
                  {state.clinics.length === 0 && <p className="text-xs text-ink-3">Sin sedes disponibles.</p>}
                  {state.clinics.map((clinic) => {
                    const checked = state.form.clinicIds.includes(clinic.id);
                    return (
                      <label key={clinic.id} className="flex cursor-pointer items-center justify-between rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink transition-colors hover:border-line">
                        <span>{clinic.name} · {clinic.city}</span>
                        <input type="checkbox" checked={checked} onChange={() => actions.toggleClinic(clinic.id)} className="h-4 w-4 accent-slate-900" />
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-line bg-surface-2 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-ink-3">Permisos</p>
                <p className="mt-0.5 text-[11px] text-ink-3">Por defecto solo tendrá Mi perfil y Vista General.</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {state.availablePermissions.map((permission) => {
                    const checked = state.form.permissions.includes(permission.key);
                    return (
                      <label
                        key={permission.key}
                        className="flex cursor-pointer items-center justify-between rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink transition-colors hover:border-line"
                      >
                        <span>{permission.label}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => actions.togglePermission(permission.key)}
                          className="h-4 w-4 accent-slate-900"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              {state.apiError && (
                <div className="animate-fade-in rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                  {state.apiError}
                </div>
              )}

              <div className="mt-2 flex gap-3">
                <button type="button" onClick={actions.closeModal} className="flex-1 rounded-full border border-line py-2.5 text-sm font-medium text-ink-2 transition-colors hover:border-line hover:text-ink">
                  Cancelar
                </button>
                <button type="submit" disabled={state.isSubmitDisabled} className="flex-1 rounded-full bg-accent py-2.5 text-sm font-semibold text-on-accent transition-all hover:bg-accent hover:shadow-lg hover:shadow-slate-900/20 disabled:cursor-not-allowed disabled:bg-ink-3 disabled:shadow-none">
                  {state.saving ? "Guardando..." : "Guardar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {state.successMessage && (
        <div className="animate-fade-in fixed bottom-6 right-6 z-50 rounded-2xl bg-success px-4 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/30">
          {state.successMessage}
        </div>
      )}

      {state.deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={actions.dismissDeleteModal} />
          <div className="relative w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl shadow-slate-900/10 animate-modal-in">
            <h3 className="text-lg font-semibold text-ink">Eliminar usuario</h3>
            <p className="mt-2 text-sm text-ink-2">
              ¿Estás seguro de eliminar al usuario {state.deleteTarget.profile?.firstName} {state.deleteTarget.profile?.lastName}?
              Esta acción no se puede deshacer.
            </p>
            {state.deleteError && (
              <div className="mt-4 animate-fade-in rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
                {state.deleteError}
              </div>
            )}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button onClick={actions.dismissDeleteModal} className="rounded-full border border-line px-4 py-2.5 text-sm font-medium text-ink-2 transition-colors hover:border-line hover:text-ink">
                Cancelar
              </button>
              <button onClick={actions.handleDelete} disabled={!!state.deletingId} className="rounded-full bg-danger px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-danger hover:shadow-lg hover:shadow-rose-500/20 disabled:bg-rose-300">
                {state.deletingId ? "Eliminando..." : "Eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
