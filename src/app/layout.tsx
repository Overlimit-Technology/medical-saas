import type { Metadata } from "next";
import localFont from "next/font/local";
import { Lexend, Syne } from "next/font/google";
import "./globals.css";
import { DialogProvider } from "@/presentation/common/dialogs";
import { BRAND_BOOT_SCRIPT } from "@/lib/brandColor";

// Identidad de zensya.cl: Syne para títulos, Lexend para todo lo demás.
const lexend = Lexend({ subsets: ["latin"], variable: "--font-lexend", display: "swap" });
const syne = Syne({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], variable: "--font-syne", display: "swap" });

// Geist se mantiene mientras haya pantallas antiguas que la nombran directo.
const geistSans = localFont({
  src: "./fonts/GeistVF.woff",
  variable: "--font-geist-sans",
  weight: "100 900",
});
const geistMono = localFont({
  src: "./fonts/GeistMonoVF.woff",
  variable: "--font-geist-mono",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "Zensya",
  description: "Software de gestión clínica",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // Las fuentes (Syne + Lexend, las del portal y de zensya.cl) van en <html> para que las
    // variables --zs-font-* de globals.css las encuentren. Se sirven desde la app (next/font).
    <html lang="es" className={`${lexend.variable} ${syne.variable}`}>
      <head>
        {/* Color de la clínica guardado: se aplica antes de pintar para que no parpadee el turquesa. */}
        <script dangerouslySetInnerHTML={{ __html: BRAND_BOOT_SCRIPT }} />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <DialogProvider>{children}</DialogProvider>
      </body>
    </html>
  );
}
