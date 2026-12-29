import { z } from "zod";

/**
 * F-047 · Calendario de publicaciones para las redes de la clínica. Zensya no publica por su cuenta: guarda el texto y
 * la imagen, avisa cuando toca y deja todo listo para copiar.
 */
export const NETWORKS = ["instagram", "facebook", "tiktok", "linkedin", "google"] as const;
export type Network = (typeof NETWORKS)[number];
export const NETWORK: Record<Network, { label: string; /** Largo máximo del texto. */ max: number; url: string }> = {
  instagram: { label: "Instagram", max: 2200, url: "https://www.instagram.com/" },
  facebook: { label: "Facebook", max: 5000, url: "https://www.facebook.com/" },
  tiktok: { label: "TikTok", max: 2200, url: "https://www.tiktok.com/" },
  linkedin: { label: "LinkedIn", max: 3000, url: "https://www.linkedin.com/feed/" },
  google: { label: "Google", max: 1500, url: "https://business.google.com/" },
};
const isNetwork = (v: string): v is Network => (NETWORKS as readonly string[]).includes(v);
export const readNetworks = (values: readonly string[]) => NETWORKS.filter((n) => values.includes(n));

/** «Instagram», «Instagram y Facebook», «Instagram, Facebook y TikTok». */
export function networkNames(values: readonly string[]): string {
  const names = values.filter(isNetwork).map((n) => NETWORK[n].label);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
}

/** El texto tiene que caber en todas las redes elegidas: manda la más corta. */
export function textLimit(values: readonly string[]): { max: number; network: Network } | null {
  const shortest = readNetworks(values).sort((a, b) => NETWORK[a].max - NETWORK[b].max)[0];
  return shortest ? { max: NETWORK[shortest].max, network: shortest } : null;
}

export type SocialPostDto = {
  id: string;
  text: string;
  networks: Network[];
  imageUrl: string | null;
  /** null = idea sin fecha. */
  scheduledAt: string | null;
  publishedAt: string | null;
  createdBy: string | null;
};

export type PostState = "idea" | "planned" | "late" | "published";
export function postState(p: Pick<SocialPostDto, "scheduledAt" | "publishedAt">, now = new Date()): PostState {
  if (p.publishedAt) return "published";
  if (!p.scheduledAt) return "idea";
  return new Date(p.scheduledAt) <= now ? "late" : "planned";
}

/** Las primeras palabras, para reconocerla en el calendario y en las tareas. */
export function postTitle(text: string, max = 48): string {
  const line = text.trim().split("\n")[0].replace(/\s+/g, " ");
  if (!line) return "Imagen sin texto";
  if (line.length <= max) return line;
  const cut = line.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max / 2 ? cut.lastIndexOf(" ") : max).trimEnd()}…`;
}

export const socialPostInput = z
  .object({
    text: z.string().trim().max(5000, "El texto es muy largo.").default(""),
    networks: z.array(z.enum(NETWORKS)).max(NETWORKS.length),
    imageUrl: z.string().trim().max(1000).regex(/^https:\/\/\S+$/, "La dirección de la imagen tiene que empezar con https://.").nullable().optional(),
    /** Hora de Chile, «AAAA-MM-DDTHH:mm». null = idea sin fecha. */
    when: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "La fecha no es válida.").nullable().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!v.networks.length) ctx.addIssue({ code: "custom", message: "Elige en qué red va." });
    else if (!v.text && !v.imageUrl) ctx.addIssue({ code: "custom", message: "Escribe el texto o elige una imagen." });
    const limit = textLimit(v.networks);
    if (limit && v.text.length > limit.max) ctx.addIssue({ code: "custom", message: `Para ${NETWORK[limit.network].label} el texto puede tener hasta ${limit.max.toLocaleString("es-CL")} letras (tiene ${v.text.length.toLocaleString("es-CL")}).` });
  });
