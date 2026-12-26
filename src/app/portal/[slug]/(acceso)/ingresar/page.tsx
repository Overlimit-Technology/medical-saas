import PortalLogin from "@/presentation/portal/PortalLogin";

export default async function PortalIngresar(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  return <PortalLogin slug={params.slug} />;
}
