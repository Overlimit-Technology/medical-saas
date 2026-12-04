"use client";

import { useDoctorDetailViewModel } from "./DoctorDetailViewModel";
import { ProfessionSelect } from "./ProfessionSelect";
import AccountSecurityCard from "./AccountSecurityCard";

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3">
      <span className="block text-[11px] text-ink-3">{label}</span>
      <span className="block text-sm font-medium text-ink">{value || "-"}</span>
    </div>
  );
}

function EditableField({
  label,
  value,
  onChange,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
}) {
  return (
    <div className="rounded-xl border border-accent/30 bg-accent-soft px-4 py-3">
      <label className="block text-[11px] text-ink-3">{label}</label>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-0.5 block w-full border-0 bg-transparent p-0 text-sm font-medium text-ink outline-none placeholder:text-ink-3"
        placeholder="-"
      />
    </div>
  );
}

export default function DoctorDetail({ userId }: { userId: string }) {
  const { state, actions } = useDoctorDetailViewModel(userId);
  const {
    doctor,
    loading,
    editing,
    saving,
    form,
    apiError,
    successMessage,
    deleteConfirmChecked,
    deleting,
    deleteError,
  } = state;
  const {
    goBack,
    startEditing,
    cancelEditing,
    handleFieldChange,
    saveChanges,
    handleDelete,
    setDeleteConfirmChecked,
  } = actions;

  if (loading) {
    return (
      <div className="mx-auto w-full max-w-[1400px]">
        <div className="animate-pulse space-y-6">
          <div className="h-8 w-48 rounded-lg bg-surface-2" />
          <div className="rounded-2xl border border-line bg-surface p-6 shadow-sm">
            <div className="grid grid-cols-2 gap-4">
              {Array.from({ length: 6 }).map((_, index) => (
                <div key={index} className="h-16 rounded-xl bg-surface-2" />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!doctor) {
    return (
      <div className="mx-auto w-full max-w-[1400px]">
        <div className="rounded-2xl border border-line bg-surface p-12 text-center shadow-sm">
          <p className="text-sm text-ink-3">Usuario no encontrado.</p>
          <button
            type="button"
            onClick={goBack}
            className="mt-4 rounded-full border border-line px-4 py-2 text-sm text-ink-2 transition-colors hover:border-line"
          >
            Volver a usuarios
          </button>
        </div>
      </div>
    );
  }

  const isDoctor = doctor.role === "DOCTOR";
  const roleLabel = doctor.role === "ADMIN" ? "Administrador" : doctor.role === "SECRETARY" ? "Secretaria" : "Profesional";
  const Field = editing ? EditableField : ReadOnlyField;

  return (
    <div className="mx-auto w-full max-w-[1400px] space-y-6">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={goBack}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-line text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink-2"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6" /></svg>
        </button>
        <span className="text-sm text-ink-3">Usuarios</span>
        <span className="text-sm text-ink-3">/</span>
        <span className="text-sm font-medium text-ink">
          {doctor.profile?.firstName} {doctor.profile?.lastName}
        </span>
      </div>

      <div className="rounded-2xl border border-line bg-surface px-6 pb-6 pt-5 shadow-sm">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold text-ink">Detalles del usuario</h2>
            <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${isDoctor ? "bg-accent-soft text-accent-strong" : "bg-accent-soft text-accent-strong"}`}>
              {isDoctor ? doctor.doctorProfile?.profession?.name ?? "Profesional" : roleLabel}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {!editing && (
              <button
                type="button"
                onClick={startEditing}
                className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line hover:text-ink"
              >
                Editar
              </button>
            )}
            {editing && (
              <>
                <button
                  type="button"
                  onClick={cancelEditing}
                  className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-2 transition-colors hover:border-line"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={saveChanges}
                  disabled={saving}
                  className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-on-accent transition-all hover:bg-accent disabled:bg-ink-3"
                >
                  {saving ? "Guardando..." : "Guardar"}
                </button>
              </>
            )}
          </div>
        </div>

        {apiError && (
          <div className="mt-3 animate-fade-in rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            {apiError}
          </div>
        )}

        <div className="mt-5 grid grid-cols-2 gap-3">
          <Field
            label="Nombre"
            value={editing ? form.firstName : doctor.profile?.firstName ?? ""}
            onChange={(value) => handleFieldChange("firstName", value)}
          />
          <Field
            label="Apellido"
            value={editing ? form.lastName : doctor.profile?.lastName ?? ""}
            onChange={(value) => handleFieldChange("lastName", value)}
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <ReadOnlyField label="Correo electrónico" value={doctor.email} />
          <Field
            label="Teléfono"
            value={editing ? form.phone : doctor.profile?.phone ?? ""}
            onChange={(value) => handleFieldChange("phone", value)}
          />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-3">
          <Field
            label="RUN"
            value={editing ? form.rut : doctor.doctorProfile?.rut ?? doctor.profile?.rut ?? ""}
            onChange={(value) => handleFieldChange("rut", value)}
          />
          {isDoctor ? (
            <div>
              <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-ink-3">Profesión</p>
              {editing ? (
                <ProfessionSelect
                  value={{ professionId: form.professionId, professionName: form.professionName }}
                  onChange={(next) => {
                    handleFieldChange("professionId", next.professionId);
                    handleFieldChange("professionName", next.professionName);
                  }}
                />
              ) : (
                <p className="text-sm text-ink">{doctor.doctorProfile?.profession?.name ?? "Sin definir"}</p>
              )}
            </div>
          ) : (
            <ReadOnlyField label="Rol" value={roleLabel} />
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3">
          {isDoctor ? (
            <Field
              label="Especialidad"
              value={editing ? form.specialty : doctor.doctorProfile?.specialty ?? ""}
              onChange={(value) => handleFieldChange("specialty", value)}
            />
          ) : null}
        </div>
      </div>

      <AccountSecurityCard
        userId={userId}
        name={`${doctor.profile?.firstName ?? ""} ${doctor.profile?.lastName ?? ""}`.trim() || doctor.email}
      />

      <div className="rounded-2xl border border-danger/30 bg-surface px-6 pb-6 pt-5 shadow-sm">
        <h2 className="text-lg font-semibold text-ink">Eliminar usuario</h2>
        <div className="mt-3 flex items-start gap-3 rounded-xl border border-line bg-surface-2 p-4">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 flex-shrink-0 text-ink-3"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
          <div className="flex-1">
            <p className="text-sm font-medium text-ink">Estás a punto de eliminar un usuario</p>
            <p className="mt-0.5 text-xs text-ink-3">
              Si el usuario tiene citas futuras, será desactivado en lugar de eliminado
            </p>
          </div>
          <button
            type="button"
            onClick={handleDelete}
            disabled={!deleteConfirmChecked || deleting}
            className="flex-shrink-0 rounded-full bg-danger px-4 py-2 text-xs font-semibold text-white transition-all hover:bg-danger disabled:cursor-not-allowed disabled:bg-rose-300"
          >
            {deleting ? "Eliminando..." : "Eliminar usuario"}
          </button>
        </div>
        {deleteError && (
          <div className="mt-3 animate-fade-in rounded-xl border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
            {deleteError}
          </div>
        )}
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-sm text-ink-2">
          <input
            type="checkbox"
            checked={deleteConfirmChecked}
            onChange={(event) => setDeleteConfirmChecked(event.target.checked)}
            className="h-4 w-4 rounded border-line text-ink focus:ring-accent"
          />
          Confirmo quiero eliminarlo
        </label>
      </div>

      {successMessage && (
        <div className="animate-fade-in fixed bottom-6 right-6 z-50 rounded-2xl bg-success px-4 py-3 text-sm font-medium text-white shadow-lg shadow-emerald-500/30">
          {successMessage}
        </div>
      )}
    </div>
  );
}
