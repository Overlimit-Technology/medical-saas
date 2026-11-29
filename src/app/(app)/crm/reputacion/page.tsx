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

export default async function ReputacionPage() {
  const session = await requireClinicSession();
  if (!hasPermission(session.role, session.permissions, "LEADS", session.isSuperAdmin)) redirect("/sin-acceso");
  const settings = await prisma.clinicSettings.findUnique({
    where: { clinicId: session.clinicId },
    select: { googleReviewUrl: true },
  });

  return <ReputationPanel initialUrl={settings?.googleReviewUrl ?? null} canEdit={session.role === "ADMIN"} save={saveReviewUrl} />;
}
