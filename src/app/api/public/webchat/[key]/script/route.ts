import { WebChatService } from "@/server/webchat/WebChatService";
import { originAllowed } from "@/lib/webchat/webChatRules";

export const dynamic = "force-dynamic";

const JS = { "Content-Type": "text/javascript; charset=utf-8" };

/**
 * Botón del chat para el sitio de la clínica. Se inserta con
 * <script src="https://app.zensya.cl/api/public/webchat/{clave}/script" async></script>.
 * Agrega un botón flotante que abre la ventana del chat (/chat-sitio/{clave}) en un iframe.
 */
export async function GET(req: Request, props: { params: Promise<{ key: string }> }) {
  const params = await props.params;
  const config = await WebChatService.publicConfig(params.key).catch(() => null);
  if (!config) return new Response("/* Chat no disponible */", { headers: JS });
  if (!originAllowed(config.allowedOrigins, req.headers.get("origin") ?? req.headers.get("referer"))) {
    return new Response("/* Este sitio no está autorizado para el chat */", { headers: JS });
  }
  const origin = new URL(req.url).origin;
  const src = `${origin}/chat-sitio/${encodeURIComponent(params.key)}`;
  const label = config.title;
  const color = config.color;
  const js = `(function(){if(window.__zensyaWebChat)return;window.__zensyaWebChat=1;
var c=${JSON.stringify(color)},src=${JSON.stringify(src)},label=${JSON.stringify(label)};
var b=document.createElement("button");b.type="button";b.setAttribute("aria-haspopup","dialog");b.setAttribute("aria-label",label);
b.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg><span></span>';
b.querySelector("span").textContent=label;
b.style.cssText="position:fixed;right:20px;bottom:20px;z-index:2147483000;display:flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:14px 20px;font:600 15px/1 system-ui,sans-serif;color:#fff;background:"+c+";box-shadow:0 12px 32px rgba(13,27,42,.25);cursor:pointer;transition:transform .2s";
b.onmouseenter=function(){b.style.transform="translateY(-2px)"};b.onmouseleave=function(){b.style.transform=""};
var w=null;function close(){if(!w)return;var x=w;w=null;x.style.opacity="0";x.style.transform="translateY(12px)";setTimeout(function(){x.remove()},220);b.style.display="";b.focus()}
b.onclick=function(){if(w)return close();w=document.createElement("div");w.setAttribute("role","dialog");w.setAttribute("aria-label",label);
w.style.cssText="position:fixed;right:20px;bottom:20px;z-index:2147483001;width:min(380px,calc(100vw - 24px));height:min(600px,calc(100vh - 40px));border-radius:22px;overflow:hidden;background:#fff;box-shadow:0 24px 64px rgba(13,27,42,.3);opacity:0;transform:translateY(12px);transition:opacity .22s,transform .22s";
var x=document.createElement("button");x.type="button";x.setAttribute("aria-label","Cerrar chat");x.textContent="\u00d7";x.style.cssText="position:absolute;top:10px;right:10px;z-index:1;border:0;background:rgba(255,255,255,.92);border-radius:999px;width:32px;height:32px;font:22px/1 system-ui;cursor:pointer;color:#0d1b2a";x.onclick=close;
var f=document.createElement("iframe");f.src=src;f.title=label;f.style.cssText="border:0;width:100%;height:100%";
w.appendChild(x);w.appendChild(f);document.body.appendChild(w);b.style.display="none";requestAnimationFrame(function(){w.style.opacity="1";w.style.transform="none"})};
document.addEventListener("keydown",function(e){if(e.key==="Escape")close()});
(document.body?Promise.resolve():new Promise(function(r){document.addEventListener("DOMContentLoaded",r)})).then(function(){document.body.appendChild(b)});})();`;
  return new Response(js, { headers: { ...JS, "Cache-Control": "public, max-age=300" } });
}
