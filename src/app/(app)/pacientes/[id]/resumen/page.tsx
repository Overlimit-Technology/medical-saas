import ClinicalLock from "@/presentation/clinical/ClinicalLock";
import CareGate from "@/presentation/clinical/CareGate";
import PatientClinicalSummary from "@/presentation/patients/summary/PatientClinicalSummary";

export default async function PatientSummaryPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return (
    <ClinicalLock>
      <CareGate patientId={params.id} what="su resumen">
        <PatientClinicalSummary patientId={params.id} />
      </CareGate>
    </ClinicalLock>
  );
}
