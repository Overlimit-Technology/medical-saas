"use client";

import { btnClass } from "@/presentation/ui/zs";

export default function PrintButton() {
  return (
    <button type="button" className={`${btnClass("quiet", "sm")} print:hidden`} onClick={() => window.print()}>
      Imprimir o guardar PDF
    </button>
  );
}
