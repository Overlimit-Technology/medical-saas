import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";

export const dynamic = "force-dynamic";
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Píxel de apertura de una campaña de correo (D-178). Siempre responde la imagen. */
export async function GET(_req: Request, { params }: { params: { token: string } }) {
  await EmailCampaignsService.trackOpen(params.token.slice(0, 64)).catch(() => null);
  return new Response(GIF, { headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, max-age=0" } });
}
