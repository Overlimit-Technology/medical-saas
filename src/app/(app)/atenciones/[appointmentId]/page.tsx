import ClinicalLock from "@/presentation/clinical/ClinicalLock";
import ConsultationConsole from "@/presentation/consultation/ConsultationConsole";

export default async function ConsultationPage(props: { params: Promise<{ appointmentId: string }> }) {
  const params = await props.params;
  return (
    <ClinicalLock>
      <ConsultationConsole appointmentId={params.appointmentId} />
    </ClinicalLock>
  );
}
