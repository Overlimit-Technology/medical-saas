import { NextResponse } from "next/server";
import { clearPortalSession } from "@/server/portal/portalSession";

export const dynamic = "force-dynamic";

export async function POST(req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  await clearPortalSession();
  return NextResponse.redirect(new URL(`/portal/${params.slug}/ingresar`, req.url), { status: 303 });
}
