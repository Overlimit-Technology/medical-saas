"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Download } from "lucide-react";
import { btnClass } from "@/presentation/ui/zs";

/** Código QR de una dirección, con descarga en PNG (para imprimir) y SVG (para diseño). */
export default function Qr({ value, fileName, size = 176 }: { value: string; fileName: string; size?: number }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let alive = true;
    QRCode.toString(value, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0d1b2a", light: "#ffffff" } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(""));
    return () => {
      alive = false;
    };
  }, [value]);

  const save = (href: string, ext: string) => {
    const a = document.createElement("a");
    a.href = href;
    a.download = `${fileName}.${ext}`;
    a.click();
  };

  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center sm:gap-5">
      <div
        className="zs-in grid place-items-center rounded-2xl border border-slate-200 bg-white p-2.5 shadow-[0_8px_24px_-18px_rgba(13,27,42,.5)] [&>svg]:h-full [&>svg]:w-full"
        style={{ width: size, height: size }}
        role="img"
        aria-label={`Código QR de ${value}`}
        // SVG generado por la librería qrcode a partir de la dirección (no hay HTML del usuario).
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <div className="flex flex-col gap-1.5">
        <button
          type="button"
          className={btnClass("primary", "sm", "!h-9")}
          onClick={async () => save(await QRCode.toDataURL(value, { margin: 2, width: 1024, color: { dark: "#0d1b2a", light: "#ffffff" } }), "png")}
        >
          <Download className="h-4 w-4" strokeWidth={1.9} /> Descargar PNG
        </button>
        <button type="button" className={btnClass("quiet", "sm", "!h-9")} disabled={!svg} onClick={() => save(URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" })), "svg")}>
          <Download className="h-4 w-4" strokeWidth={1.9} /> Descargar SVG
        </button>
        <p className="max-w-[220px] text-[11.5px] leading-snug text-slate-400">Si cambias el destino, el QR impreso sigue sirviendo.</p>
      </div>
    </div>
  );
}
