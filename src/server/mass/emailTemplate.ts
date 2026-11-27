/** Correo de un envío masivo: portada, el mensaje, un botón y el enlace de baja. HTML simple para cualquier cliente de correo. */

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

function richText(text: string) {
  return esc(text)
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:inherit;text-decoration:underline">$1</a>')
    .replace(/\n/g, "<br/>");
}

const isHex = (v: string | null | undefined): v is string => Boolean(v && /^#[0-9a-f]{6}$/i.test(v));

export function buildMassEmail(input: {
  clinicName: string;
  brandColor: string | null;
  logoUrl: string | null;
  coverUrl: string | null;
  firstName: string;
  message: string;
  ctaLabel: string;
  ctaUrl: string;
  unsubscribeUrl: string;
}) {
  const accent = isHex(input.brandColor) ? input.brandColor : "#50C9D5";
  const hello = input.firstName ? `Hola ${input.firstName},` : "Hola,";
  const html = `<!doctype html>
<html lang="es"><body style="margin:0;background:#f3f6f8;font-family:Arial,Helvetica,sans-serif;color:#0d1b2a">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f6f8;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:18px;overflow:hidden">
<tr><td style="padding:20px 24px 8px;font-size:15px;font-weight:bold">${
    input.logoUrl ? `<img src="${esc(input.logoUrl)}" alt="" width="32" height="32" style="vertical-align:middle;border-radius:50%;margin-right:8px"/>` : ""
  }${esc(input.clinicName)}</td></tr>
${input.coverUrl ? `<tr><td><img src="${esc(input.coverUrl)}" alt="" width="560" style="display:block;width:100%;height:auto"/></td></tr>` : ""}
<tr><td style="padding:20px 24px 4px;font-size:15px;line-height:1.6">${esc(hello)}</td></tr>
<tr><td style="padding:4px 24px 8px;font-size:15px;line-height:1.6">${richText(input.message)}</td></tr>
<tr><td style="padding:16px 24px 28px"><a href="${esc(input.ctaUrl)}" style="display:inline-block;background:${accent};color:#ffffff;font-weight:bold;font-size:15px;text-decoration:none;padding:13px 26px;border-radius:999px">${esc(input.ctaLabel)}</a></td></tr>
</table>
<p style="max-width:560px;margin:16px auto 0;font-size:12px;line-height:1.5;color:#6b7a89">Recibes este correo porque aceptaste recibir novedades de ${esc(input.clinicName)}.<br/><a href="${esc(input.unsubscribeUrl)}" style="color:#6b7a89">Dejar de recibir estos correos</a></p>
</td></tr></table></body></html>`;

  const text = `${hello}\n\n${input.message}\n\n${input.ctaLabel}: ${input.ctaUrl}\n\n—\nRecibes este correo porque aceptaste recibir novedades de ${input.clinicName}.\nDejar de recibir estos correos: ${input.unsubscribeUrl}`;
  return { html, text };
}
