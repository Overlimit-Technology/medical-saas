import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";

/**
 * Puerta de reseñas (D-186, idea de Seedly «filtro inteligente»): el paciente califica primero en
 * /opinion/{clave}. De 4 a 5 estrellas se le manda a la reseña de Google; de 1 a 3 deja un comentario
 * privado que solo ve la administración. Nada clínico: se pide que no escriba datos de salud.
 */
export const REVIEW_GATE_MIN_PUBLIC = 4;

export class ReviewGateService {
  /** Clave pública de la sede; se crea la primera vez que se muestra Reputación. */
  static async ensureKey(clinicId: string): Promise<string> {
    const current = await prisma.clinicSettings.findUnique({ where: { clinicId }, select: { reviewGateKey: true } });
    if (current?.reviewGateKey) return current.reviewGateKey;
    const key = randomBytes(9).toString("base64url");
    await prisma.clinicSettings.upsert({
      where: { clinicId },
      create: { clinicId, reviewGateKey: key },
      update: { reviewGateKey: key },
    });
    return key;
  }

  static async publicInfo(key: string) {
    const settings = await prisma.clinicSettings.findUnique({
      where: { reviewGateKey: key },
      select: { clinicId: true, googleReviewUrl: true },
    });
    if (!settings) return null;
    const clinic = await prisma.clinic.findUnique({ where: { id: settings.clinicId }, select: { name: true } });
    return { clinicId: settings.clinicId, clinicName: clinic?.name ?? "Clínica", googleUrl: settings.googleReviewUrl };
  }

  /** 4–5: no se guarda nada, solo se devuelve el enlace de Google. 1–3: queda como opinión privada. */
  static async submit(key: string, score: number, comment: string) {
    const info = await this.publicInfo(key);
    if (!info) return null;
    if (score >= REVIEW_GATE_MIN_PUBLIC) return { googleUrl: info.googleUrl, stored: false };
    await prisma.reviewFeedback.create({
      data: { clinicId: info.clinicId, score, comment: comment.trim().slice(0, 1000) },
    });
    return { googleUrl: null, stored: true };
  }

  static async privateFeedback(clinicId: string, limit = 20) {
    return prisma.reviewFeedback.findMany({
      where: { clinicId },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { id: true, score: true, comment: true, createdAt: true, readAt: true },
    });
  }
}
