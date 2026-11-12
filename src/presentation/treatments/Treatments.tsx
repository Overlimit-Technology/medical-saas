"use client";

import { Button, Input } from "@/presentation/ui";
import { Plus, Search } from "lucide-react";

import { DeleteIconButton } from "@/presentation/common/DeleteIconButton";
import { useTreatmentsViewModel, formatPrice } from "./TreatmentsViewModel";

export default function Treatments() {
  const { state, actions } = useTreatmentsViewModel();

  if (state.roleLoading) {
    return (
      <div className="mx-auto max-w-6xl">
        <div className="animate-pulse space-y-4">
          <div className="h-8 w-48 rounded-lg bg-surface-2" />
          <div className="h-64 rounded-2xl bg-surface-2" />
        </div>
      </div>
    );
  }

  if (!state.hasAccess) {
    return (
      <div className="mx-auto max-w-6xl">
        <div className="rounded-2xl border border-warning/30 bg-warning-soft p-6 text-sm text-warning shadow-sm">
          No tienes acceso a esta sección. Redirigiendo...
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      {/* ── Panel principal ── */}
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold text-ink">Tratamientos</h1>
          <p className="mt-1 text-sm text-ink-2">
            Lo que se cobra en esta sede y su precio. {state.totalLabel}
            {state.headerHint ? <> · {state.headerHint}</> : null}
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
          <div className="min-w-0 sm:w-64">
            <Input icon={Search} type="search" value={state.query} onChange={(e) => actions.setQuery(e.target.value)} placeholder="Buscar tratamiento" aria-label="Buscar tratamiento" />
          </div>
          <Button icon={Plus} onClick={actions.openCreateModal}>Agregar tratamiento</Button>
        </div>
      </header>

      <div className="rounded-2xl border border-line bg-surface px-6 pb-6 pt-2 shadow-card">

        {/* Tabla */}
        <div className="mt-0 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-wider text-ink-3">
                <th className="px-4 py-3 font-medium">Nombre</th>
                <th className="px-4 py-3 font-medium">Precio</th>
                <th className="px-4 py-3 font-medium" />
              </tr>
            </thead>
            <tbody>
              {state.loading && (
                <tr>
                  <td className="px-4 py-8 text-center text-ink-3" colSpan={3}>
                    Cargando tratamientos...
                  </td>
                </tr>
              )}
              {!state.loading && state.filteredItems.length === 0 && !state.query.trim() && (
                <tr>
                  <td className="px-4 py-8 text-center text-ink-3" colSpan={3}>
                    No hay tratamientos registrados.
                  </td>
                </tr>
              )}
              {!state.loading && state.filteredItems.length === 0 && state.query.trim() && (
                <tr>
                  <td className="px-4 py-8 text-center text-ink-3" colSpan={3}>
                    No se encontraron tratamientos con ese criterio.
                  </td>
                </tr>
              )}
              {state.filteredItems.map((item, idx) => {
                const initial = item.name.charAt(0).toUpperCase();
                return (
                  <tr
                    key={item.id}
                    style={{ animationDelay: `${idx * 25}ms` }}
                    className="animate-card-in group cursor-pointer border-b border-line transition-colors last:border-b-0 hover:bg-surface-2"
                    onClick={() => actions.openEditModal(item)}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent-strong">
                          {initial}
                        </div>
                        <span className="font-medium text-ink">{item.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-ink">{formatPrice(item.price)}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                        <button
                          className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
                          onClick={() => actions.openEditModal(item)}
                        >
                          Editar
                        </button>
                        <DeleteIconButton
                          ariaLabel={`Eliminar ${item.name}`}
                          onClick={() => actions.setDeleteTarget(item)}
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

      {/* ── Modal: Crear / Editar tratamiento ── */}
      {state.isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={actions.closeModal} />
          <div className="relative w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl shadow-slate-900/10 animate-modal-in">
            <div className="mb-6 flex h-14 w-14 items-center justify-center rounded-full bg-surface-2">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-ink"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" /><polyline points="17 21 17 13 7 13 7 21" /><polyline points="7 3 7 8 15 8" /></svg>
            </div>

            <h2 className="text-lg font-semibold text-ink">
              {state.selected ? "Editar tratamiento" : "Nuevo tratamiento"}
            </h2>
            <p className="mt-1 text-xs text-ink-2">
              {state.selected
                ? "Modifica el nombre o precio del tratamiento."
                : "Registra un nuevo tratamiento en el catálogo."}
            </p>

            <form onSubmit={actions.handleSubmit} className="mt-5 grid gap-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Nombre</label>
                <input
                  value={state.form.name}
                  onChange={(e) => actions.handleFieldChange("name", e.target.value)}
                  placeholder="Ej: Limpieza dental"
                  className={`w-full rounded-xl border bg-surface-2 px-3 py-2.5 text-sm transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.name ? "border-danger/30 focus:border-danger focus:ring-rose-100" : "border-line focus:border-accent"}`}
                />
                {state.errors.name && <p className="mt-1 text-[11px] text-danger">{state.errors.name}</p>}
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium uppercase tracking-wider text-ink-3">Precio</label>
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-3">$</span>
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={state.form.price}
                    onChange={(e) => actions.handleFieldChange("price", e.target.value)}
                    placeholder="0"
                    className={`w-full rounded-xl border bg-surface-2 py-2.5 pl-7 pr-3 text-sm transition-colors focus:bg-surface focus:outline-none focus:ring-2 focus:ring-blue-100 ${state.errors.price ? "border-danger/30 focus:border-danger focus:ring-rose-100" : "border-line focus:border-accent"}`}
                  />
                </div>
                {state.errors.price && <p className="mt-1 text-[11px] text-danger">{state.errors.price}</p>}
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
                  {state.saving ? "Guardando..." : state.selected ? "Actualizar" : "Guardar"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── Toast de éxito ── */}
      {state.successMessage && (
        <div className="animate-fade-in fixed bottom-6 right-6 z-50 rounded-2xl bg-success px-4 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/30">
          {state.successMessage}
        </div>
      )}

      {/* ── Modal: Eliminar tratamiento ── */}
      {state.deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={actions.dismissDeleteModal} />
          <div className="relative w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl shadow-slate-900/10 animate-modal-in">
            <h3 className="text-lg font-semibold text-ink">Eliminar tratamiento</h3>
            <p className="mt-2 text-sm text-ink-2">
              ¿Estás seguro de eliminar el tratamiento <span className="font-medium text-ink">{state.deleteTarget.name}</span>?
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
              <button onClick={actions.handleDelete} className="rounded-full bg-danger px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-danger hover:shadow-lg hover:shadow-rose-500/20">
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
