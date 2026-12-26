import { NextResponse } from "next/server";
import { EmailCampaignsService } from "@/server/crm/EmailCampaignsService";

export const dynamic = "force-dynamic";

/** Clic en un correo de campaña (D-178): cuenta y redirige solo a direcciones del diseño. */
export async function GET(req: Request, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const url = new URL(req.url).searchParams.get("u") ?? "";
  const to = await EmailCampaignsService.trackClick(params.token.slice(0, 64), url).catch(() => null);
  if (!to) return new NextResponse("Este enlace no es válido.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return NextResponse.redirect(to, 302);
}
