import { redirect } from "next/navigation";
import { LEGACY_CRM_SECTIONS } from "@/lib/settings/catalog";

/** Enlaces antiguos a una sección de «Ajustes del CRM»: llevan a su lugar en la Configuración única. */
export default async function AjustesCrmSeccionPage(props: { params: Promise<{ seccion: string }> }) {
  const params = await props.params;
  redirect(LEGACY_CRM_SECTIONS[params.seccion] ?? "/configuracion");
}
