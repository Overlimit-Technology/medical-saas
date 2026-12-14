/** F-032 · Reglas puras de los grupos del chat del equipo. */

export const GROUP_NAME_MAX = 60;
export const GROUP_MAX_MEMBERS = 60;

export function cleanGroupName(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim();
  return name && name.length <= GROUP_NAME_MAX ? name : null;
}

/** Quién administra el grupo (nombre, integrantes, archivar): quien lo creó o un administrador de la sede, si está dentro. */
export function canManageGroup(input: { isMember: boolean; isCreator: boolean; role: string }) {
  return input.isMember && (input.isCreator || input.role === "ADMIN");
}

/** Cambios de integrantes pedidos, sin duplicados ni quitar a quien edita (para salir está «Salir del grupo»). */
export function memberDiff(current: string[], wanted: string[], actorId: string) {
  const want = new Set(wanted.filter(Boolean));
  want.add(actorId);
  const cur = new Set(current);
  return {
    add: Array.from(want).filter((id) => !cur.has(id)),
    remove: current.filter((id) => !want.has(id) && id !== actorId),
    total: want.size,
  };
}

/** Adjuntos solo desde el Cloudinary de la app (evita enlaces a sitios externos disfrazados de archivo). */
export function isAllowedAttachmentUrl(url: string, cloudName: string | undefined) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    if (!cloudName) return u.hostname === "res.cloudinary.com";
    return u.hostname === "res.cloudinary.com" && u.pathname.startsWith(`/${cloudName}/`);
  } catch {
    return false;
  }
}

export function systemLine(kind: "created" | "added" | "removed" | "left" | "renamed", actor: string, extra?: string) {
  switch (kind) {
    case "created":
      return `${actor} creó el grupo`;
    case "added":
      return `${actor} agregó a ${extra}`;
    case "removed":
      return `${actor} quitó a ${extra}`;
    case "left":
      return `${actor} salió del grupo`;
    case "renamed":
      return `${actor} cambió el nombre a «${extra}»`;
  }
}
