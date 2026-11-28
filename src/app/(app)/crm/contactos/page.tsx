import type { Metadata } from "next";
import Contactos from "@/presentation/crm/contactos/Contactos";

export const metadata: Metadata = { title: "Contactos · CRM · Zensya" };

export default function ContactosPage() {
  return <Contactos />;
}
