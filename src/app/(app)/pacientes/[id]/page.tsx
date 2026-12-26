import FichaPaciente from "@/presentation/pacientes/FichaPaciente";

export default async function FichaPacientePage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <FichaPaciente id={params.id} />;
}
