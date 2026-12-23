import ReplacementDecision from "@/presentation/sala-kine/ReplacementDecision";

export default function Page({ params }: { params: { id: string } }) {
  return <ReplacementDecision id={params.id} />;
}
