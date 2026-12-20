/**
 * 1.5 · Nombre visible de un profesional en todo el sistema: nombre y apellido del perfil; si falta,
 * el nombre de la cuenta (`name`) y, al final, el correo. Nunca queda vacío.
 */
export type ProfessionalLike = {
  profile?: { firstName?: string | null; lastName?: string | null } | null;
  name?: string | null;
  email?: string | null;
};

export function professionalName(u: ProfessionalLike | null | undefined, fallback = "Profesional"): string {
  if (!u) return fallback;
  const fromProfile = `${u.profile?.firstName ?? ""} ${u.profile?.lastName ?? ""}`.trim();
  if (fromProfile) return fromProfile;
  const name = u.name?.trim();
  if (name) return name;
  const email = u.email?.trim();
  return email || fallback;
}
