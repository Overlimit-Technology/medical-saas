"use client";

import { useEffect } from "react";
import { SkeletonRows, useToast } from "@/presentation/ui";
import { useClinicalRecordsViewModel } from "@/presentation/clinical-records/ClinicalRecordsViewModel";
import ClinicalRecordsList from "@/presentation/clinical-records/ClinicalRecordsList";
import ClinicalRecordForm from "@/presentation/clinical-records/ClinicalRecordForm";
import TemplateSelector from "@/presentation/clinical-records/TemplateSelector";

/**
 * Fichas clínicas del paciente. Solo se muestra a quien puede ver datos clínicos (canSeeClinical);
 * la API registra cada lectura en AuditLog. Los formularios internos se rediseñan en la sesión 6.
 */
export default function HistoriaClinica({ patientId, patientName }: { patientId: string; patientName: string }) {
  const toast = useToast();
  const { state, actions } = useClinicalRecordsViewModel(patientId);

  useEffect(() => {
    if (state.successMessage) toast({ tone: "success", message: state.successMessage });
  }, [state.successMessage, toast]);

  if (state.loading) return <SkeletonRows rows={3} label="Cargando fichas" />;

  if (state.isFormOpen && state.selectedTemplate) {
    return (
      <ClinicalRecordForm
        templateName={state.selectedTemplate.name}
        fields={state.selectedTemplate.fields}
        values={state.values}
        saving={state.saving}
        apiError={state.apiError}
        isEdit={Boolean(state.editingRecord)}
        patientName={patientName}
        doctorName=""
        clinicLogo={state.clinicLogo}
        includeLogo={state.selectedTemplate.includeLogo !== false}
        doctorSignatureUrl={state.doctorSignatureUrl}
        onFieldChange={actions.setFieldValue}
        onSubmit={actions.handleSubmit}
        onCancel={actions.closeForm}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <TemplateSelector templates={state.templates} onSelect={actions.openCreateForm} />
      <ClinicalRecordsList records={state.records} patientName={patientName} clinicLogo={state.clinicLogo} onEdit={actions.openEditForm} />
    </div>
  );
}
