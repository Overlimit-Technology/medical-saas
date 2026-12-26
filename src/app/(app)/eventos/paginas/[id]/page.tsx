import LandingEditor from "@/presentation/landing/LandingEditor";

export const metadata = { title: "Editar página" };

export default async function LandingEditorPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <LandingEditor id={params.id} />;
}
