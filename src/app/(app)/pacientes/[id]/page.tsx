import FichaPaciente from "@/presentation/pacientes/FichaPaciente";

export default function FichaPacientePage({ params }: { params: { id: string } }) {
  return <FichaPaciente id={params.id} />;
}
