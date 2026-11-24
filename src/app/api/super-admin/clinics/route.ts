import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { generatePassword, hashPassword } from "@/lib/password";
import { jsonError, requireSuperAdmin } from "@/server/super-admin/guard";
import { recordSuperAdminAction } from "@/server/super-admin/gestion/audit";
import { billingDayFromDate } from "@/server/super-admin/gestion/billingCalc";
import { sendClientWelcomeEmail } from "@/server/super-admin/gestion/billingEmails";
import type { EmailDeliveryStatus } from "@/server/super-admin/gestion/dto";
import { parseEs, firstIssueMessage } from "@/server/super-admin/gestion/errors";
import { emailLinkBaseUrl } from "@/lib/appBaseUrl";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;

export async function GET() {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;

  try {
    const clinics = await prisma.clinic.findMany({
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        city: true,
        isActive: true,
        memberships: {
          where: { status: "ACTIVE" },
          select: {
            user: {
              select: {
                status: true,
              },
            },
          },
        },
      },
    });

    const items = clinics.map((clinic) => {
      const activeUsers = clinic.memberships.filter((membership) => membership.user.status === "ACTIVE").length;
      const inactiveUsers = clinic.memberships.filter((membership) => membership.user.status !== "ACTIVE").length;

      return {
        id: clinic.id,
        name: clinic.name,
        city: clinic.city,
        isActive: clinic.isActive,
        totalUsers: clinic.memberships.length,
        activeUsers,
        inactiveUsers,
      };
    });

    return NextResponse.json({ ok: true, items });
  } catch (error) {
    console.error("super-admin/clinics GET", error);
    return jsonError("No se pudieron cargar las sedes.", 400);
  }
}

const createSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    city: z.string().trim().min(1).max(80),
    planName: z.string().trim().min(1).max(60).nullable().optional(),
    monthlyPrice: z.number().int().min(0).max(100_000_000).nullable().optional(),
    billingStatus: z.enum(["TRIAL", "ACTIVE"]),
    trialDays: z.number().int().min(1).max(90).default(14),
    admin: z.object({
      email: z.string().trim().toLowerCase().email().max(160),
      firstName: z.string().trim().min(1).max(80),
      lastName: z.string().trim().min(1).max(80),
    }),
    // Campos de la gestion de clientes (opcionales: los clientes antiguos siguen funcionando).
    planId: z.string().trim().min(1).max(64).nullable().optional(),
    taxId: z.string().trim().max(20).nullable().optional(),
    phone: z.string().trim().max(30).nullable().optional(),
    email: z.string().trim().toLowerCase().email().max(160).nullable().optional(),
    billingMethod: z.enum(["TRANSFER", "CARD", "CASH", "OTHER"]).nullable().optional(),
    aiTokenQuotaOverride: z.number().int().min(0).max(2_000_000_000).nullable().optional(),
    clinicalAiEnabled: z.boolean().optional(),
    sendWelcomeEmail: z.boolean().default(false),
  })
  .strict();

// Crea un cliente (sede) con su primer usuario ADMIN. La clave temporal se devuelve una sola vez en la respuesta y,
// si se pide (sendWelcomeEmail), tambien va en el correo de bienvenida (plantilla USER_WELCOME); el usuario queda
// obligado a cambiarla en su primer inicio de sesion.
export async function POST(req: Request) {
  const g = await requireSuperAdmin();
  if (!g.ok) return g.response;

  const body = await req.json().catch(() => null);
  const parsed = parseEs(createSchema, body);
  if (!parsed.success) {
    return jsonError(firstIssueMessage(parsed.error), 400);
  }
  const d = parsed.data;

  let plan: { id: string; name: string; monthlyPrice: number } | null = null;
  if (d.planId) {
    const row = await prisma.plan.findUnique({ where: { id: d.planId }, select: { id: true, name: true, monthlyPrice: true, isActive: true } });
    if (!row) return jsonError("Plan no encontrado.", 404);
    if (!row.isActive) return jsonError("El plan esta desactivado: no se puede asignar.", 409);
    plan = { id: row.id, name: row.name, monthlyPrice: Number(row.monthlyPrice) };
  }
  // Con plan, el nombre y el precio salen del plan; el precio enviado lo sobrescribe si viene.
  const planName = d.planName ?? plan?.name ?? null;
  const monthlyPrice = d.monthlyPrice ?? plan?.monthlyPrice ?? null;
  if (d.billingStatus === "ACTIVE" && !(monthlyPrice && monthlyPrice > 0)) {
    return jsonError("Una sede activa necesita precio mensual.", 400);
  }

  const [emailTaken, nameTaken] = await Promise.all([
    prisma.user.findUnique({ where: { email: d.admin.email }, select: { id: true } }),
    prisma.clinic.findFirst({ where: { name: { equals: d.name, mode: "insensitive" } }, select: { id: true } }),
  ]);
  if (emailTaken) return jsonError("Ya existe un usuario con ese correo.", 409);
  if (nameTaken) return jsonError("Ya existe una sede con ese nombre.", 409);

  const now = new Date();
  const trialEndsAt = d.billingStatus === "TRIAL" ? new Date(now.getTime() + d.trialDays * DAY_MS) : null;
  const tempPassword = generatePassword();
  const passwordHash = await hashPassword(tempPassword);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const clinic = await tx.clinic.create({
        data: {
          name: d.name,
          city: d.city,
          isActive: true,
          billingStatus: d.billingStatus,
          planId: plan?.id ?? null,
          planName,
          monthlyPrice,
          trialEndsAt,
          subscriptionStartedAt: d.billingStatus === "ACTIVE" ? now : null,
          // Dia de cobro: hoy si parte activa; el dia de termino de la prueba si parte en prueba.
          billingDay: billingDayFromDate(trialEndsAt ?? now),
          taxId: d.taxId || null,
          phone: d.phone || null,
          email: d.email || null,
          billingMethod: d.billingMethod ?? null,
          aiTokenQuotaOverride: d.aiTokenQuotaOverride ?? null,
          ...(d.clinicalAiEnabled !== undefined ? { settings: { create: { clinicalAiEnabled: d.clinicalAiEnabled } } } : {}),
        },
        select: { id: true, name: true },
      });
      const user = await tx.user.create({
        data: {
          email: d.admin.email,
          passwordHash,
          mustChangePassword: true,
          role: "ADMIN",
          isSuperAdmin: false,
          status: "ACTIVE",
          profile: { create: { firstName: d.admin.firstName, lastName: d.admin.lastName } },
          clinicMemberships: { create: { clinicId: clinic.id, status: "ACTIVE" } },
        },
        select: { id: true, email: true },
      });
      await recordSuperAdminAction(tx, {
        actor: g.actor,
        clinicId: clinic.id,
        action: "CLINIC_CREATE",
        summary: `Se creó el cliente ${clinic.name} ${d.billingStatus === "TRIAL" ? `en prueba por ${d.trialDays} días` : "con suscripción activa"}.`,
        after: {
          clinicId: clinic.id,
          clinicName: clinic.name,
          billingStatus: d.billingStatus,
          planId: plan?.id ?? null,
          planName,
          monthlyPrice,
          trialEndsAt,
          adminEmail: user.email,
        },
      });
      return { clinic, user };
    });

    let welcomeEmail: EmailDeliveryStatus | null = null;
    if (d.sendWelcomeEmail) {
      const outcome = await sendClientWelcomeEmail({
        origin: emailLinkBaseUrl(req),
        clinicId: result.clinic.id,
        clinicName: result.clinic.name,
        adminEmail: result.user.email,
        adminName: `${d.admin.firstName} ${d.admin.lastName}`,
        temporaryPassword: tempPassword,
      });
      welcomeEmail = outcome.status;
    }

    return NextResponse.json(
      {
        ok: true,
        clinic: result.clinic,
        admin: { id: result.user.id, email: result.user.email },
        // Se muestra una sola vez; el usuario debe cambiarla al entrar.
        temporaryPassword: tempPassword,
        welcomeEmail,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return jsonError("Ya existe un usuario con ese correo.", 409);
    }
    console.error("super-admin/clinics POST", error);
    return jsonError("No se pudo crear la sede.", 500);
  }
}
