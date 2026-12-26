import { CaptureService } from "@/server/crm/CaptureService";

export const dynamic = "force-dynamic";

/**
 * Botón de contacto para el sitio de la clínica (D-175): un script que agrega un botón flotante y abre
 * el formulario en una ventana. Se inserta con <script src=".../api/public/widget/{slug}" async></script>.
 */
export async function GET(req: Request, props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const slug = params.slug.replace(/[^a-z0-9-]/gi, "").slice(0, 80);
  const url = new URL(req.url);
  const label = (url.searchParams.get("texto") || "Escríbenos").replace(/[<>"'`\\]/g, "").slice(0, 30);
  const color = /^#[0-9a-f]{6}$/i.test(url.searchParams.get("color") ?? "") ? url.searchParams.get("color")! : "#0f8f9c";
  const form = await CaptureService.publicForm(slug).catch(() => null);
  if (!form) return new Response("/* Formulario no disponible */", { headers: { "Content-Type": "text/javascript; charset=utf-8" } });
  const src = `${url.origin}/f/${slug}?embed=1&ref=sitio`;
  const js = `(function(){if(window.__zensyaWidget)return;window.__zensyaWidget=1;
var b=document.createElement("button");b.type="button";b.textContent=${JSON.stringify(label)};b.setAttribute("aria-haspopup","dialog");
b.style.cssText="position:fixed;right:20px;bottom:20px;z-index:2147483000;border:0;border-radius:999px;padding:14px 22px;font:600 15px/1 system-ui,sans-serif;color:#fff;background:${color};box-shadow:0 12px 32px rgba(13,27,42,.25);cursor:pointer;transition:transform .2s";
b.onmouseenter=function(){b.style.transform="translateY(-2px)"};b.onmouseleave=function(){b.style.transform=""};
var w=null;function close(){if(w){w.remove();w=null;b.style.display=""}}
b.onclick=function(){if(w)return close();w=document.createElement("div");w.setAttribute("role","dialog");w.setAttribute("aria-label",${JSON.stringify(form.title)});
w.style.cssText="position:fixed;right:20px;bottom:20px;z-index:2147483001;width:min(400px,calc(100vw - 24px));height:min(620px,calc(100vh - 40px));border-radius:22px;overflow:hidden;background:#fff;box-shadow:0 24px 64px rgba(13,27,42,.3);opacity:0;transform:translateY(12px);transition:opacity .25s,transform .25s";
var x=document.createElement("button");x.type="button";x.setAttribute("aria-label","Cerrar");x.textContent="\u00d7";x.style.cssText="position:absolute;top:8px;right:10px;z-index:1;border:0;background:rgba(255,255,255,.9);border-radius:999px;width:32px;height:32px;font:22px/1 system-ui;cursor:pointer;color:#0d1b2a";x.onclick=close;
var f=document.createElement("iframe");f.src=${JSON.stringify(src)};f.title=${JSON.stringify(form.title)};f.style.cssText="border:0;width:100%;height:100%";
w.appendChild(x);w.appendChild(f);document.body.appendChild(w);b.style.display="none";requestAnimationFrame(function(){w.style.opacity="1";w.style.transform="none"})};
document.addEventListener("keydown",function(e){if(e.key==="Escape")close()});
(document.body?Promise.resolve():new Promise(function(r){document.addEventListener("DOMContentLoaded",r)})).then(function(){document.body.appendChild(b)});})();`;
  return new Response(js, { headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=300" } });
}
