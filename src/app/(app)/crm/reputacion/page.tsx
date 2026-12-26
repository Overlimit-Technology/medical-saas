import { GoogleReputationService } from "@/server/crm/google/GoogleReputationService";
import GoogleReputationCard from "@/presentation/crm/reputacion/GoogleReputationCard";
import { z } from "zod";
import { chileDateString } from "@/lib/chileTime";
import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { assertClinicWritable, requireClinicSession, requireRole } from "@/server/auth/requireSession";
import Reputacion from "@/presentation/crm/reputacion/Reputacion";
import SurveyResults from "@/presentation/crm/SurveyResults";
import { SurveyService } from "@/server/surveys/SurveyService";
import { ReviewGateService } from "@/server/crm/ReviewGateService";

export const metadata = { title: "Reputación · CRM · Zensya" };

function reviewUrl(input: string) {
  const url = new URL(input);
  const googleMaps = url.hostname === "www.google.com" && url.pathname.startsWith("/maps/");
  const googlePlace = url.hostname === "search.google.com" && url.pathname === "/local/writereview";
  const googleShortLink = ["g.page", "maps.app.goo.gl"].includes(url.hostname);
  if (url.protocol !== "https:" || url.username || url.password || url.port || !(googleMaps || googlePlace || googleShortLink)) {
    throw new Error("Enlace de reseñas inválido.");
  }
  return url.href;
}

async function saveReviewUrl(input: string) {
  "use server";
  try {
    const session = await requireClinicSession();
    requireRole(session, ["ADMIN"]);
    await assertClinicWritable(session.clinicId);
    if (typeof input !== "string" || input.length > 2048) return { error: "Revisa el enlace." };
    const url = input.trim() ? reviewUrl(input.trim()) : null;
    await prisma.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, googleReviewUrl: url },
      update: { googleReviewUrl: url },
    });
    return { url };
  } catch {
    return { error: "No pudimos guardar el enlace. Usa el enlace para reseñas de Google de tu sede." };
  }
}

const entry = z.object({ goal: z.number().int().min(1).max(10000), received: z.number().int().min(0).max(10000) });
const record = z.record(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), entry);
const currentMonth = () => chileDateString(new Date()).slice(0, 7);

async function saveGoal(month: string, goal: number, received: number) {
  "use server";
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"]);
  await assertClinicWritable(session.clinicId);
  if (month !== currentMonth()) throw new Error("El mes cambió. Recarga la página.");
  const value = entry.parse({ goal, received });
  await prisma.$transaction(async (tx) => {
    const current = await tx.clinicSettings.findUnique({ where: { clinicId: session.clinicId }, select: { crmReviewMonths: true } });
    const history = record.safeParse(current?.crmReviewMonths);
    const crmReviewMonths = { ...(history.success ? history.data : {}), [month]: value };
    await tx.clinicSettings.upsert({
      where: { clinicId: session.clinicId },
      create: { clinicId: session.clinicId, crmReviewMonths },
      update: { crmReviewMonths },
    });
  }, { isolationLevel: "Serializable" });
}

async function syncReviews(month: string) {
  "use server";
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"]);
  await assertClinicWritable(session.clinicId);
  if (month !== currentMonth()) throw new Error("El mes cambió. Recarga la página.");
  // XC07 · Las nuevas del mes salen de la ficha conectada (o de la configuración anterior).
  const summary = await GoogleReputationService.sync(session.clinicId);
  if (summary.newThisMonth == null) throw new Error("Las reseñas nuevas del mes se cuentan solo con la ficha de Google conectada.");
  return summary.newThisMonth;
}

async function toggleSurvey(enabled: boolean) {
  "use server";
  const session = await requireClinicSession();
  requireRole(session, ["ADMIN"]);
  await SurveyService.setEnabled(session.clinicId, enabled === true, session.userId);
}

const SURVEY_PERIODS = [30, 90, 365];

export default async function ReputacionPage(
  props: { searchParams: Promise<{ dias?: string; ok?: string; error?: string; elegir?: string }> }
) {
  const searchParams = await props.searchParams;
  const session = await requireClinicSession();
  if (!hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  const settings = await prisma.clinicSettings.findUnique({
    where: { clinicId: session.clinicId },
    select: { googleReviewUrl: true, crmReviewMonths: true },
  });

  const history = record.safeParse(settings?.crmReviewMonths);
  const month = currentMonth();
  const canEdit = session.role === "ADMIN";
  const days = SURVEY_PERIODS.includes(Number(searchParams.dias)) ? Number(searchParams.dias) : 30;
  // Comentarios y notas por profesional: solo el Administrador (mínimo acceso; el resto ve cifras).
  const survey = await SurveyService.summary(session.clinicId, { days, withComments: canEdit });
  const gateKey = await ReviewGateService.ensureKey(session.clinicId);
  const feedback = canEdit ? await ReviewGateService.privateFeedback(session.clinicId) : [];
  const google = await GoogleReputationService.overview(session.clinicId);
  const googleCanCount = google.status === "CONNECTED" || google.legacy;
  return (
    <>
      <Reputacion
        month={month}
        history={history.success ? history.data : {}}
        initialUrl={settings?.googleReviewUrl ?? null}
        gateKey={gateKey}
        feedback={feedback.map((f) => ({ id: f.id, score: f.score, comment: f.comment, createdAt: f.createdAt.toISOString() }))}
        canEdit={canEdit}
        saveUrl={saveReviewUrl}
        saveGoal={saveGoal}
        syncReviews={canEdit && googleCanCount ? syncReviews : undefined}
        google={
          <GoogleReputationCard
            initial={google}
            canEdit={canEdit}
            notice={{ ok: searchParams.ok === "google" ? "1" : undefined, error: searchParams.error?.slice(0, 300), choose: searchParams.elegir === "ubicacion" }}
          />
        }
      />
      <SurveyResults data={{ ...survey, professionals: canEdit ? survey.professionals : null }} canEdit={canEdit} toggleAction={toggleSurvey} />
    </>
  );
}
