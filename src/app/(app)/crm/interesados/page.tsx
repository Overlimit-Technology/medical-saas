import type { Metadata } from "next";
import Interesados from "@/presentation/interesados/Interesados";

export const metadata: Metadata = { title: "Interesados · CRM · Zensya" };

export default function InteresadosPage() {
  return <Interesados />;
}
