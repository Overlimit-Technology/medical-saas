import type { Metadata } from "next";
import { brandCss } from "@/lib/brandColor";
import { CaptureService } from "@/server/crm/CaptureService";
import PublicForm from "@/presentation/crm/captacion/PublicForm";

export const dynamic = "force-dynamic";

export async function generateMetadata(props: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const params = await props.params;
  const form = await CaptureService.publicForm(params.slug).catch(() => null);
  return {
    title: form ? `${form.title} · ${form.clinicName}` : "Formulario",
    description: form?.intro.slice(0, 160) || undefined,
    robots: { index: false, follow: false },
  };
}

/** Formulario de captación público (D-173). Con `?embed=1` se muestra sin fondo, para el botón del sitio. */
export default async function PublicFormPage(
  props: { params: Promise<{ slug: string }>; searchParams: Promise<{ ref?: string; embed?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const embed = searchParams.embed === "1";
  // Las vistas (también las embebidas) las registra el navegador, una por visitante y día (1.1).
  const form = await CaptureService.publicForm(params.slug).catch(() => null);
  const source = typeof searchParams.ref === "string" ? searchParams.ref.slice(0, 40) : null;
  if (!form) {
    return (
      <div className={embed ? "p-4" : "min-h-screen bg-surface-2"}>
        <main className="mx-auto flex min-h-[60vh] max-w-md items-center px-4">
          <p className="w-full rounded-2xl border border-line bg-surface p-6 text-center text-ink">Este formulario ya no está disponible. Pregúntale directamente a la clínica.</p>
        </main>
      </div>
    );
  }
  const css = brandCss(form.brandColor);
  return (
    <div className={embed ? "min-h-screen bg-transparent" : "min-h-screen bg-surface-2"}>
      {css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null}
      <PublicForm slug={params.slug} form={form} source={source ?? (embed ? "sitio" : null)} embed={embed} />
    </div>
  );
}
