"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, UserCog, UsersRound } from "lucide-react";
import TeamsCard from "./TeamsCard";
import { PageHead, Segmented, View, zs } from "@/presentation/ui/zs";
import { ProfessionSelect } from "./ProfessionSelect";
import { DeleteIconButton } from "@/presentation/common/DeleteIconButton";
import { useDoctorsViewModel, formatRelativeDate } from "./DoctorsViewModel";

const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Admin",
  DOCTOR: "Profesional",
  SECRETARY: "Secretaria",
};

const ROLE_COLORS: Record<string, string> = {
  ADMIN: "bg-accent/[0.12] text-accent-strong",
  DOCTOR: "bg-slate-100 text-slate-700",
  SECRETARY: "bg-[#e8a020]/[0.14] text-[#8a5a0b]",
};

/** "Kinesiólogo" -> "Kinesiólogos", "Enfermera" -> "Enfermeras", "Médico general" -> "Médicos generales". */
function pluralize(name: string) {
  const words = name.split(" ");
  // Después de "de", "del", "en" o "y" ya no se pluraliza ("Técnicos en enfermería").
  const stop = words.findIndex((w, i) => i > 0 && /^(de|del|en|y)$/i.test(w));
  return words
    .map((w, i) => {
      if (stop >= 0 && i >= stop) return w;
      if (/[aeiouáéó]$/i.test(w)) return `${w}s`;
      if (/[lrnd]$/i.test(w)) return `${w}es`;
      return w;
    })
    .join(" ");
}

type Group = { id: string; label: string; count: number };

/** Clave de grupo de una persona: su profesión (profesionales), o su rol (secretaria/admin). */
function groupOf(user: { role: string; doctorProfile?: { profession?: { name: string } | null } | null }) {
  if (user.role === "DOCTOR") {
    const name = user.doctorProfile?.profession?.name?.trim();
    return name ? `prof:${name}` : "prof:";
  }
  return `role:${user.role}`;
}

function getRoleLabel(role: string, isSuperAdmin?: boolean) {
  if (role === "ADMIN" && isSuperAdmin) return "Super Admin";
  return ROLE_LABELS[role] ?? role;
}

export default function Doctors({ canEditTeams = false }: { canEditTeams?: boolean }) {
  const router = useRouter();
  const { state, actions } = useDoctorsViewModel();
  const [tab, setTab] = useState<"personas" | "equipos">("personas");
  const [group, setGroup] = useState("todos");

  // Pestañas por profesión (todos los kines, todas las psicólogas...) y por rol.
  const groups = useMemo<Group[]>(() => {
    const counts = new Map<string, number>();
    for (const u of state.items) counts.set(groupOf(u), (counts.get(groupOf(u)) ?? 0) + 1);
    const label = (id: string) =>
      id === "prof:" ? "Profesionales sin profesión" : id === "role:SECRETARY" ? "Secretarias" : id === "role:ADMIN" ? "Administradores" : pluralize(id.slice(5));
    const order = (id: string) => (id.startsWith("prof:") && id !== "prof:" ? 0 : id === "prof:" ? 1 : id === "role:SECRETARY" ? 2 : 3);
    return Array.from(counts.entries())
      .map(([id, count]) => ({ id, label: label(id), count }))
      .sort((a, b) => order(a.id) - order(b.id) || a.label.localeCompare(b.label, "es"));
  }, [state.items]);
  const visible = group === "todos" ? state.items : state.items.filter((u) => groupOf(u) === group);
  const openUser = (id: string, newTab = false) => {
    const href = `/equipo/${id}`;
    if (newTab) window.open(href, "_blank", "noopener");
    else router.push(href);
  };

  return (
    <View label="Usuarios" wide>
      <PageHead
        tag="Equipo"
        title="Tu equipo"
        accent="y sus permisos"
        lead="Profesionales, secretarias y administradores de la sede, y cómo se agrupan."
        actions={
          <Segmented
            label="Vista"
            value={tab}
            onChange={setTab}
            items={[
              { id: "personas", label: "Personas", icon: UserCog },
              { id: "equipos", label: "Equipos de trabajo", icon: UsersRound },
            ]}
          />
        }
      />

      {tab === "equipos" ? <TeamsCard canEdit={canEditTeams} /> : (
      <>
      <div className={zs.card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-bold tracking-[-0.3px] text-slate-900">Personas</h2>
            <div className="mt-1 flex items-center gap-2">
              <span className="text-xs text-slate-400">{state.totalLabel}</span>
              {state.headerHint && (
                <span className="text-xs text-slate-400">&middot; {state.headerHint}</span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="relative">
              <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-300" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></svg>
              <input
                value={state.query}
                onChange={(e) => actions.setQuery(e.target.value)}
                placeholder="Buscar"
                className="w-48 rounded-full border border-slate-200 bg-slate-50/60 py-2 pl-9 pr-4 text-sm outline-none transition-all focus:w-64 focus:border-blue-300 focus:bg-white focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>
        </div>

        {groups.length > 1 ? (
          <div role="tablist" aria-label="Ver por profesión" className="-mx-1 mt-4 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {[{ id: "todos", label: "Todos", count: state.items.length }, ...groups].map((g) => {
              const active = group === g.id;
              return (
                <button
                  key={g.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setGroup(g.id)}
                  className={`shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-medium transition ${
                    active ? "border-accent bg-accent-soft text-ink shadow-sm" : "border-slate-200 bg-white text-slate-600 hover:border-accent/60 hover:text-slate-900"
                  }`}
                >
                  {g.label}
                  <span className="ml-1.5 text-xs text-slate-400">{g.count}</span>
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="mt-4 flex items-center gap-2 border-b border-slate-100 pb-3">
          <button
            onClick={actions.openCreateModal}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-500 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-700"
            aria-label="Nuevo usuario"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
          </button>
        </div>

        <div className="mt-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="px-4 py-3 font-medium">Nombre</th>
                <th className="px-4 py-3 font-medium">Correo</th>
                <th className="px-4 py-3 font-medium">Rol y profesión</th>
                <th className="px-4 py-3 font-medium">RUN</th>
                <th className="px-4 py-3 font-medium">Fecha</th>
                <th className="px-4 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              {state.loading && (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-400" colSpan={6}>
                    Cargando usuarios...
                  </td>
                </tr>
              )}
              {!state.loading && state.items.length === 0 && !state.query.trim() && (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-400" colSpan={6}>
                    No hay usuarios registrados.
                  </td>
                </tr>
              )}
              {!state.loading && state.items.length === 0 && state.query.trim() && (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-400" colSpan={6}>
                    No se encontraron usuarios con ese criterio.
                  </td>
                </tr>
              )}
              {!state.loading && state.items.length > 0 && visible.length === 0 && (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-400" colSpan={6}>
                    Nadie en este grupo con esa búsqueda.
                  </td>
                </tr>
              )}
              {visible.map((user, idx) => {
                const firstName = user.profile?.firstName ?? "";
                const lastName = user.profile?.lastName ?? "";
                const initials = `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase() || "?";
                const rut = user.doctorProfile?.rut ?? user.profile?.rut ?? "-";
                return (
                  <tr
                    key={user.id}
                    style={{ animationDelay: `${idx * 25}ms` }}
                    // Toda la fila abre la ficha: clic, Enter o Ctrl/Cmd/rueda para abrir en otra pestaña.
                    role="link"
                    tabIndex={0}
                    aria-label={`Abrir ficha de ${firstName} ${lastName}`.trim()}
                    className="animate-card-in group cursor-pointer border-b border-slate-50 outline-none transition-colors last:border-b-0 hover:bg-slate-50/70 focus-visible:bg-accent-soft"
                    onClick={(e) => openUser(user.id, e.metaKey || e.ctrlKey)}
                    onAuxClick={(e) => {
                      if (e.button === 1) openUser(user.id, true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") openUser(user.id, e.metaKey || e.ctrlKey);
                    }}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-500">
                          {initials}
                        </div>
                        <div className="min-w-0">
                          <span className="block font-medium text-slate-800">
                            {firstName} {lastName}
                          </span>
                          <span className="block truncate text-xs text-slate-400">
                            {user.permissions?.length
                              ? `${user.permissions.length} permiso${user.permissions.length === 1 ? "" : "s"}`
                              : "Mi perfil y Vista General"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{user.email}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${ROLE_COLORS[user.role] ?? "bg-slate-100 text-slate-600"}`}>
                        {getRoleLabel(user.role, user.isSuperAdmin)}
                      </span>
                      {user.role === "DOCTOR" && user.doctorProfile?.profession?.name ? (
                        <span className="mt-0.5 block text-xs text-slate-500">{user.doctorProfile.profession.name}</span>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{rut}</td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span className="text-slate-500">
                        {user.createdAt ? formatRelativeDate(user.createdAt) : "-"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <div className="opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
                          <DeleteIconButton
                            ariaLabel={`Eliminar ${firstName || "usuario"}`}
                            onClick={() => actions.setDeleteTarget(user)}
                          />
                        </div>
                        <ChevronRight className="h-4 w-4 text-slate-300 transition-colors group-hover:text-slate-500" aria-hidden />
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
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-sm transition-opacity" onClick={actions.closeModal} />
          <div className="relative flex max-h-[calc(100vh-3rem)] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white p-6 shadow-2xl shadow-slate-900/10 animate-modal-in">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-slate-100">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-slate-800"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><line x1="19" y1="8" x2="19" y2="14" /><line x1="22" y1="11" x2="16" y2="11" /></svg>
            </div>

            <h2 className="text-lg font-semibold text-slate-900">Nuevo usuario</h2>
            <p className="mt-1 text-xs text-slate-500">La contraseña se genera automáticamente y se envía al correo.</p>

            <form onSubmit={actions.handleSubmit} className="mt-5 grid gap-4 overflow-y-auto pr-1">
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">Rol</label>
                <select
                  value={state.form.role}
                  onChange={(e) => actions.handleFieldChange("role", e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2.5 text-sm transition-colors focus:border-blue-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
                >
                  <option value="ADMIN">Admin</option>
                  <option value="DOCTOR">Profesional</option>
                  <option value="SECRETARY">Secretaria</option>
                </select>
              </div>

              {state.form.role === "ADMIN" && (
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-3 text-sm text-amber-900">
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
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">Nombre</label>
                  <input
                    value={state.form.firstName}
                    onChange={(e) => actions.handleFieldChange("firstName", e.target.value)}
                    placeholder="Nombre"
                    className={`w-full rounded-xl border bg-slate-50/40 px-3 py-2.5 text-sm transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.firstName ? "border-rose-300 focus:border-rose-400 focus:ring-rose-100" : "border-slate-200 focus:border-blue-400"}`}
                  />
                  {state.errors.firstName && <p className="mt-1 text-[11px] text-rose-500">{state.errors.firstName}</p>}
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">Apellido</label>
                  <input
                    value={state.form.lastName}
                    onChange={(e) => actions.handleFieldChange("lastName", e.target.value)}
                    placeholder="Apellido"
                    className={`w-full rounded-xl border bg-slate-50/40 px-3 py-2.5 text-sm transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.lastName ? "border-rose-300 focus:border-rose-400 focus:ring-rose-100" : "border-slate-200 focus:border-blue-400"}`}
                  />
                  {state.errors.lastName && <p className="mt-1 text-[11px] text-rose-500">{state.errors.lastName}</p>}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">Correo</label>
                <input
                  value={state.form.email}
                  onChange={(e) => actions.handleFieldChange("email", e.target.value)}
                  placeholder="correo@ejemplo.com"
                  className={`w-full rounded-xl border bg-slate-50/40 px-3 py-2.5 text-sm transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.email ? "border-rose-300 focus:border-rose-400 focus:ring-rose-100" : "border-slate-200 focus:border-blue-400"}`}
                />
                {state.errors.email && <p className="mt-1 text-[11px] text-rose-500">{state.errors.email}</p>}
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">RUN</label>
                <input
                  value={state.form.rut}
                  onChange={(e) => actions.handleFieldChange("rut", e.target.value)}
                  placeholder="12.345.678-5"
                  className={`w-full rounded-xl border bg-slate-50/40 px-3 py-2.5 text-sm transition-colors focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.rut ? "border-rose-300 focus:border-rose-400 focus:ring-rose-100" : "border-slate-200 focus:border-blue-400"}`}
                />
                {state.errors.rut && <p className="mt-1 text-[11px] text-rose-500">{state.errors.rut}</p>}
              </div>

              {state.form.role === "DOCTOR" && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-slate-400">Profesión</label>
                  <ProfessionSelect
                    value={{ professionId: state.form.professionId, professionName: state.form.professionName }}
                    onChange={(next) => {
                      actions.handleFieldChange("professionId", next.professionId);
                      actions.handleFieldChange("professionName", next.professionName);
                    }}
                  />
                  <label className="mb-1 mt-3 block text-[11px] font-medium uppercase tracking-wider text-slate-400">Especialidad</label>
                  <input
                    value={state.form.specialty}
                    onChange={(e) => actions.handleFieldChange("specialty", e.target.value)}
                    placeholder="Opcional"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50/40 px-3 py-2.5 text-sm transition-colors focus:border-blue-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                </div>
              )}

              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Sedes</p>
                <p className="mt-0.5 text-[11px] text-slate-400">Selecciona una o más sedes para este usuario.</p>
                <div className="mt-2 grid gap-2">
                  {state.clinics.length === 0 && <p className="text-xs text-slate-400">Sin sedes disponibles.</p>}
                  {state.clinics.map((clinic) => {
                    const checked = state.form.clinicIds.includes(clinic.id);
                    return (
                      <label key={clinic.id} className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 transition-colors hover:border-slate-300">
                        <span>{clinic.name} · {clinic.city}</span>
                        <input type="checkbox" checked={checked} onChange={() => actions.toggleClinic(clinic.id)} className="h-4 w-4 accent-slate-900" />
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-400">Permisos</p>
                <p className="mt-0.5 text-[11px] text-slate-400">Por defecto solo tendrá Mi perfil y Vista General.</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {state.availablePermissions.map((permission) => {
                    const checked = state.form.permissions.includes(permission.key);
                    return (
                      <label
                        key={permission.key}
                        className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 transition-colors hover:border-slate-300"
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
                <div className="animate-fade-in rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-600">
                  {state.apiError}
                </div>
              )}

              <div className="mt-2 flex gap-3">
                <button type="button" onClick={actions.closeModal} className="flex-1 rounded-full border border-slate-200 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-800">
                  Cancelar
                </button>
                <button type="submit" disabled={state.isSubmitDisabled} className="flex-1 rounded-full bg-slate-900 py-2.5 text-sm font-semibold text-white transition-all hover:bg-slate-800 hover:shadow-lg hover:shadow-slate-900/20 disabled:cursor-not-allowed disabled:bg-slate-400 disabled:shadow-none">
                  {state.saving ? "Guardando..." : "Guardar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {state.successMessage && (
        <div className="animate-fade-in fixed bottom-6 right-6 z-50 rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/30">
          {state.successMessage}
        </div>
      )}

      {state.deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-sm transition-opacity" onClick={actions.dismissDeleteModal} />
          <div className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl shadow-slate-900/10 animate-modal-in">
            <h3 className="text-lg font-semibold text-slate-900">Eliminar usuario</h3>
            <p className="mt-2 text-sm text-slate-500">
              ¿Estás seguro de eliminar al usuario {state.deleteTarget.profile?.firstName} {state.deleteTarget.profile?.lastName}?
              Esta acción no se puede deshacer.
            </p>
            {state.deleteError && (
              <div className="mt-4 animate-fade-in rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-600">
                {state.deleteError}
              </div>
            )}
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-end">
              <button onClick={actions.dismissDeleteModal} className="rounded-full border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-800">
                Cancelar
              </button>
              <button onClick={actions.handleDelete} disabled={!!state.deletingId} className="rounded-full bg-rose-500 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-rose-600 hover:shadow-lg hover:shadow-rose-500/20 disabled:bg-rose-300">
                {state.deletingId ? "Eliminando..." : "Eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}
      </>
      )}
    </View>
  );
}
