"use client";

import RespuestasAutomaticas from "@/presentation/crm/ajustes/RespuestasAutomaticas";
import QuickRepliesCard from "./QuickRepliesCard";

/** Todo lo que responde por ti: textos que eliges tú y respuestas que salen solas. */
export default function RepliesPanel() {
  return (
    <div className="flex max-w-[960px] flex-col gap-8">
      <QuickRepliesCard />
      <RespuestasAutomaticas />
    </div>
  );
}
