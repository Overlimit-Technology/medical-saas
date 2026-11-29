import { canSyncGoogleReviews, countGoogleReviews } from "@/server/crm/googleReviews";
import { z } from "zod";
import { chileDateString } from "@/lib/chileTime";
import ReviewGoal from "@/presentation/crm/ReviewGoal";
import { redirect } from "next/navigation";
import { hasPermission } from "@/lib/permissions";
import { prisma } from "@/lib/prisma";
import { requireClinicSession, requireRole } from "@/server/auth/requireSession";
import ReputationPanel from "@/presentation/crm/ReputationPanel";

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
  if (month !== currentMonth()) throw new Error("El mes cambió. Recarga la página.");
  return countGoogleReviews(session.clinicId, month);
}

export default async function ReputacionPage() {
  const session = await requireClinicSession();
  if (!hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  const settings = await prisma.clinicSettings.findUnique({
    where: { clinicId: session.clinicId },
    select: { googleReviewUrl: true, crmReviewMonths: true },
  });

  const history = record.safeParse(settings?.crmReviewMonths);
  const month = currentMonth();
  const canEdit = session.role === "ADMIN";
  return (
    <>
      <ReputationPanel initialUrl={settings?.googleReviewUrl ?? null} canEdit={canEdit} save={saveReviewUrl} />
      <ReviewGoal month={month} history={history.success ? history.data : {}} canEdit={canEdit} saveAction={saveGoal} syncAction={canEdit && canSyncGoogleReviews(session.clinicId) ? syncReviews : undefined} />
    </>
  );
}
