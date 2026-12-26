import ReplacementDecision from "@/presentation/sala-kine/ReplacementDecision";

export default async function Page(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  return <ReplacementDecision id={params.id} />;
}
