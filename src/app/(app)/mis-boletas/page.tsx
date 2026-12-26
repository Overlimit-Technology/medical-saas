import { redirect } from "next/navigation";

// Mi boleta es un apartado personal: ahora vive en Mi perfil. Se conserva ?month= de los correos.
export default async function MisBoletasPage(props: { searchParams: Promise<{ month?: string }> }) {
  const searchParams = await props.searchParams;
  const month = searchParams.month ? `&month=${encodeURIComponent(searchParams.month)}` : "";
  redirect(`/profile?tab=boleta${month}`);
}
