import type { Metadata } from "next";
import { brandCss } from "@/lib/brandColor";
import { SurveyService } from "@/server/surveys/SurveyService";
import PublicSurvey, { type PublicSurveyData } from "@/presentation/surveys/PublicSurvey";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "¿Cómo fue tu atención?",
  robots: { index: false, follow: false },
  // El token va en la URL: que no viaje como "referer" a otros sitios (p. ej., Google al dejar la reseña).
  referrer: "no-referrer",
};

async function load(token: string): Promise<PublicSurveyData | null> {
  try {
    return await SurveyService.getPublic(token.slice(0, 100));
  } catch {
    return null;
  }
}

export default async function SurveyPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const data = await load(params.token);
  if (!data) {
    return (
      <div className="min-h-screen bg-surface-2">
        <main className="mx-auto flex min-h-screen max-w-md items-center px-4">
          <p className="w-full rounded-2xl border border-line bg-surface p-6 text-center text-ink">
            No encontramos esta encuesta. Revisa que el enlace esté completo o pídele uno nuevo a la clínica.
          </p>
        </main>
      </div>
    );
  }
  const css = brandCss(data.clinic.brandColor);
  return (
    <div className="min-h-screen bg-surface-2">
      {css ? <style dangerouslySetInnerHTML={{ __html: css }} /> : null}
      <PublicSurvey token={params.token} data={data} />
    </div>
  );
}
