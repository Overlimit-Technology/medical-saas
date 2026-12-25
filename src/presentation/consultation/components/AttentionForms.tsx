"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Plus } from "lucide-react";
import ClinicalRecordForm from "@/presentation/clinical-records/ClinicalRecordForm";
import ClinicalRecordsList from "@/presentation/clinical-records/ClinicalRecordsList";
import { useClinicalRecordsViewModel } from "@/presentation/clinical-records/ClinicalRecordsViewModel";
import { SidePanel, useToast } from "@/presentation/ui";
import type { VisitProps } from "../ConsultationViewModel";
import { ui } from "../consultation.ui";

/** Los formularios propios de la clínica (informes, pautas). Se llenan al lado, sin salir de la consulta. */
export default function AttentionForms({ appointmentId, state: { bootstrap }, readOnly }: VisitProps) {
  const { patient, appointment } = bootstrap;
  const { state, actions } = useClinicalRecordsViewModel(patient.id, appointmentId);
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const { successMessage } = state;

  useEffect(() => {
    if (successMessage) toast({ tone: "success", message: successMessage });
  }, [successMessage, toast]);

  const count = state.records.length;
  // Sin formularios en la clínica no hay nada que mostrar: la nota de hoy basta.
  if (state.loading || (!count && (readOnly || !state.templates.length) && !state.loadError)) return null;
  const template = state.isFormOpen ? state.selectedTemplate : null;
  const close = () => {
    actions.closeForm();
    setOpen(false);
  };

  return (
    <section aria-labelledby="forms-title" className={`${ui.card} !p-4`}>
      <div className="flex min-h-9 items-center justify-between gap-2">
        <h2 id="forms-title" className={ui.cardTitle}>Formularios</h2>
        <button type="button" onClick={() => setOpen(true)} className={ui.soft}>
          {readOnly ? null : <Plus size={14} aria-hidden />} {readOnly ? `Ver (${count})` : "Llenar"}
        </button>
      </div>
      {count ? (
        <button type="button" onClick={() => setOpen(true)} className="mt-1 min-h-8 text-[13px] font-semibold text-accent-deep hover:underline">
          {count === 1 ? "1 lleno en esta cita" : `${count} llenos en esta cita`}
        </button>
      ) : null}

      <SidePanel open={open} onClose={close} width={760} title={template?.name ?? "Formularios"}>
        {template ? (
          <ClinicalRecordForm
            templateName={template.name}
            fields={template.fields}
            values={state.values}
            saving={state.saving}
            apiError={state.apiError}
            isEdit={Boolean(state.editingRecord)}
            patientName={patient.fullName}
            doctorName={appointment.doctorName}
            clinicLogo={state.clinicLogo}
            includeLogo={template.includeLogo !== false}
            doctorSignatureUrl={state.doctorSignatureUrl}
            onFieldChange={actions.setFieldValue}
            onSubmit={actions.handleSubmit}
            onCancel={actions.closeForm}
          />
        ) : (
          <div className="flex flex-col gap-6">
            {readOnly ? null : (
              <ul className="flex flex-col gap-2">
                {state.templates.map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => actions.openCreateForm(t.id)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl border border-line px-4 py-2 text-left text-[14.5px] font-medium text-ink transition-colors hover:border-accent hover:bg-accent-mist">
                      {t.name} <ChevronRight size={16} className="shrink-0 text-ink-3" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {count || state.loadError ? (
              <div>
                <h3 className="mb-2 text-[13.5px] font-semibold text-ink">Llenos en esta cita</h3>
                <ClinicalRecordsList records={state.records} patientName={patient.fullName} clinicLogo={state.clinicLogo} error={state.loadError} onRetry={actions.reload} onEdit={actions.openEditForm} />
              </div>
            ) : null}
          </div>
        )}
      </SidePanel>
    </section>
  );
}
