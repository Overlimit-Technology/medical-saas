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

/** «@todos» menciona a todo el grupo. */
export const MENTION_ALL = "todos";

/**
 * F-032 · A quién menciona un mensaje del grupo: integrantes nombrados con «@Nombre» (o «@todos»), sin quien
 * escribe. Un nombre cuenta solo si después no sigue una letra o un número («@Ana» no menciona a «Ana María»
 * cuando se escribió «@Ana María», y viceversa).
 */
export function mentionedIds(text: string, members: Array<{ id: string; name: string }>, senderId: string): string[] {
  const others = members.filter((m) => m.id !== senderId && m.name.trim());
  // Letras (con tildes y ñ) y números; sin el flag «u», que el compilador no acepta con este target.
  const isWordChar = (ch: string | undefined) => Boolean(ch && (/[0-9a-z]/i.test(ch) || ch.toLowerCase() !== ch.toUpperCase()));
  /** Posición de «@nombre» con borde de palabra a ambos lados, o -1. */
  const find = (hay: string, name: string) => {
    const needle = `@${name.toLowerCase()}`;
    for (let from = 0; ; ) {
      const at = hay.indexOf(needle, from);
      if (at < 0) return -1;
      if (!isWordChar(hay[at - 1]) && !isWordChar(hay[at + needle.length])) return at;
      from = at + 1;
    }
  };
  let rest = text.toLowerCase();
  if (find(rest, MENTION_ALL) >= 0) return others.map((m) => m.id);
  // Primero los nombres largos, y cada mención encontrada se borra del texto: así «@Ana María» no cuenta también
  // como «@Ana» (otra persona).
  const hits: string[] = [];
  for (const m of [...others].sort((a, b) => b.name.length - a.name.length)) {
    let found = false;
    for (let at = find(rest, m.name); at >= 0; at = find(rest, m.name)) {
      found = true;
      rest = `${rest.slice(0, at)} ${rest.slice(at + m.name.length + 1)}`;
    }
    if (found) hits.push(m.id);
  }
  return hits;
}
