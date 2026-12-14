import LandingEditor from "@/presentation/landing/LandingEditor";

export const metadata = { title: "Editar página" };

export default function LandingEditorPage({ params }: { params: { id: string } }) {
  return <LandingEditor id={params.id} />;
}
