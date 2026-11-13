import "dotenv/config";
import { hashPassword } from "../src/lib/password";
import { prisma } from "../src/lib/prisma";

type FieldErrors = Partial<Record<"email" | "password", string>>;
type UserRole = "ADMIN" | "DOCTOR" | "SECRETARY";
type UserStatus = "ACTIVE" | "SUSPENDED" | "PENDING";

const DEFAULT_ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  ADMIN: [],
  DOCTOR: ["AGENDA", "CLINICAL_VISITS", "CHAT", "TREATMENTS", "TAREAS"],
  SECRETARY: ["AGENDA", "CHAT", "CHAT_META", "PATIENTS", "CAJA", "TAREAS"],
};

/**
 * Seeder MVP:
 * - Crea usuarios base (admin/doctor/secretary)
 * - Crea doctores extra (multi-clinic)
 * - Con perfiles asociados (UserProfile)
 * - Password hasheada
 */

async function upsertUser(params: {
  email: string;
  password: string;
  role: UserRole;
  isSuperAdmin?: boolean;
  status?: UserStatus;
  firstName: string;
  lastName: string;
  phone?: string;
  rut?: string;
  name?: string;
}) {
  const passwordHash = await hashPassword(params.password);
  const isSuperAdmin = params.isSuperAdmin === true;

  const user = await prisma.user.upsert({
    where: { email: params.email },
    update: {
      role: params.role,
      isSuperAdmin,
      permissions: DEFAULT_ROLE_PERMISSIONS[params.role],
      status: params.status ?? "ACTIVE",
      mustChangePassword: false,
      passwordHash,
      name: params.name ?? `${params.firstName} ${params.lastName}`,
      profile: {
        upsert: {
          create: {
            firstName: params.firstName,
            lastName: params.lastName,
            phone: params.phone,
            rut: params.rut,
          },
          update: {
            firstName: params.firstName,
            lastName: params.lastName,
            phone: params.phone,
            rut: params.rut,
          },
        },
      },
    },
    create: {
      email: params.email,
      passwordHash,
      role: params.role,
      isSuperAdmin,
      permissions: DEFAULT_ROLE_PERMISSIONS[params.role],
      status: params.status ?? "ACTIVE",
      mustChangePassword: false,
      name: params.name ?? `${params.firstName} ${params.lastName}`,
      profile: {
        create: {
          firstName: params.firstName,
          lastName: params.lastName,
          phone: params.phone,
          rut: params.rut,
        },
      },
    },
    select: { id: true, email: true, role: true, isSuperAdmin: true, status: true },
  });

  return user;
}

async function migrateEmailIfNeeded(legacyEmail: string, newEmail: string) {
  if (legacyEmail === newEmail) return;

  const existingNew = await prisma.user.findUnique({
    where: { email: newEmail },
    select: { id: true },
  });
  if (existingNew) return;

  const existingLegacy = await prisma.user.findUnique({
    where: { email: legacyEmail },
    select: { id: true },
  });
  if (!existingLegacy) return;

  await prisma.user.update({
    where: { id: existingLegacy.id },
    data: { email: newEmail },
  });
}

// Tratamientos sin sede: clinic-seed.ts los reparte a cada sede con zensya_assign_treatments_to_clinics().
async function upsertTreatment(name: string, price: number) {
  // Si ya existe (en cualquier sede), solo se actualiza el precio: no se crean duplicados al volver a sembrar.
  const existing = await prisma.treatment.findFirst({ where: { name }, select: { id: true } });
  if (existing) {
    await prisma.treatment.updateMany({ where: { name }, data: { price } });
    return prisma.treatment.findUniqueOrThrow({ where: { id: existing.id }, select: { id: true, name: true, price: true } });
  }
  return prisma.treatment.create({ data: { name, price }, select: { id: true, name: true, price: true } });
}

async function main() {
  console.log("▶ Running prisma/seed.ts ...");

  const admin = await upsertUser({
    email: "admin@medigest.cl",
    password: "Admin123!",
    role: "ADMIN",
    isSuperAdmin: false,
    firstName: "Admin",
    lastName: "MediGest",
    phone: "+56911111111",
  });
  const superAdminJean = await upsertUser({
    email: "jeancarlosgarnicaflores@gmail.com",
    password: "Jean1234x",
    role: "ADMIN",
    isSuperAdmin: true,
    firstName: "Jean Carlos",
    lastName: "Garnica Flores",
    phone: "+56900000000",
  });

  const doctor = await upsertUser({
    email: "doctor@medigest.cl",
    password: "Doctor123!",
    role: "DOCTOR",
    firstName: "Dra.",
    lastName: "Paz",
    phone: "+56922222222",
  });

  const secretary = await upsertUser({
    email: "secretaria@medigest.cl",
    password: "Secre123!",
    role: "SECRETARY",
    firstName: "Sofía",
    lastName: "Rojas",
    phone: "+56933333333",
  });

  await migrateEmailIfNeeded("doctor.multi.a@medigest.cl", "doctor.A.multi.a@medigest.cl");
  await migrateEmailIfNeeded("doctor.multi.b@medigest.cl", "doctor.B.multi.b@medigest.cl");

  const doctorMultiA = await upsertUser({
    email: "doctor.A.multi.a@medigest.cl",
    password: "Doctor123!",
    role: "DOCTOR",
    firstName: "Dr.",
    lastName: "MultiA",
    phone: "+56944444444",
  });

  const doctorMultiB = await upsertUser({
    email: "doctor.B.multi.b@medigest.cl",
    password: "Doctor123!",
    role: "DOCTOR",
    firstName: "Dra.",
    lastName: "MultiB",
    phone: "+56955555555",
  });

  const treatmentA = await upsertTreatment("Desparunizamiento Sesion 1", 25000);
  const treatmentB = await upsertTreatment("Desparunizamiento Sesion 2", 25000);

  console.log("✅ Seed listo. Usuarios creados/actualizados:");
  console.table([admin, superAdminJean, doctor, secretary, doctorMultiA, doctorMultiB]);
  console.log("Tratamientos base:");
  console.table([treatmentA, treatmentB]);

  console.log("\nCredenciales:");
  console.log("ADMIN      admin@medigest.cl           / Admin123!");
  console.log("SUPERADMIN jeancarlosgarnicaflores@gmail.com / Jean1234x");
  console.log("DOCTOR     doctor@medigest.cl          / Doctor123!");
  console.log("SECRETARY  secretaria@medigest.cl      / Secre123!");
  console.log("DOCTOR A   doctor.A.multi.a@medigest.cl  / Doctor123!");
  console.log("DOCTOR B   doctor.B.multi.b@medigest.cl  / Doctor123!");
}

main()
  .catch((e) => {
    console.error("❌ Seed falló:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
