import { prisma } from "@/lib/prisma";
import bcrypt from "bcryptjs";
import { verifyPassword } from "@/lib/password";
import type { LoginInput } from "@/domain/auth/schemas/login.schema";
import type { User } from "@/domain/auth/entities/User";

/**
 * Servicio de autenticación en el servidor.
 * - Busca el usuario por email.
 * - Verifica el hash de la contraseña.
 * - Realiza validaciones de negocio (status ACTIVE).
 * - Actualiza el último login.
 *
 * Este servicio no sabe nada sobre la capa HTTP, solo se enfoca en la **lógica de negocio**.
 */
let DUMMY_HASH: string | null = null;
function dummyHash() {
  DUMMY_HASH ??= bcrypt.hashSync("zensya-relleno-de-tiempo", 10);
  return DUMMY_HASH;
}

export async function loginWithEmailPassword(input: LoginInput): Promise<User> {
  // Busca el usuario por email (case-insensitive)
  const user = await prisma.user.findFirst({
    where: { email: { equals: input.email, mode: "insensitive" } },
    select: {
      id: true,
      email: true,
      passwordHash: true,
      role: true,
      isSuperAdmin: true,
      permissions: true,
      usesNewPlatform: true,
      status: true,
      name: true,
      mustChangePassword: true,
    },
  });

  // Si el usuario no existe o no tiene contraseña, lanzamos un error genérico.
  // PS07: igual se compara contra un hash de relleno para que el tiempo de respuesta no revele si la cuenta existe.
  if (!user || !user.passwordHash) {
    await verifyPassword(input.password, dummyHash());
    throw new Error("Credenciales inválidas");
  }

  // Verificamos que la contraseña ingresada coincida con el hash almacenado
  const isPasswordValid = await verifyPassword(input.password, user.passwordHash);

  if (!isPasswordValid) {
    throw new Error("Credenciales inválidas");
  }

  // Validación adicional: asegurarnos que el usuario esté activo
  if (user.status !== "ACTIVE") {
    // Puedes personalizar este mensaje, pero mantenlo genérico para seguridad
    throw new Error("Tu cuenta está inactiva. Contacta al administrador.");
  }

  // Actualizamos el último login del usuario
  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  // Devolvemos solo los datos necesarios (sin passwordHash)
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    isSuperAdmin: user.isSuperAdmin,
    permissions: user.permissions,
    usesNewPlatform: user.usesNewPlatform,
    status: user.status,
    name: user.name,
    mustChangePassword: user.mustChangePassword ?? false,
  };
}
