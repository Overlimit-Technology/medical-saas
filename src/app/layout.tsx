import type { Metadata } from "next";
import localFont from "next/font/local";
import { Lexend, Syne } from "next/font/google";
import "./globals.css";
import { DialogProvider } from "@/presentation/common/dialogs";

// Identidad de zensya.cl: Syne para títulos, Lexend para todo lo demás.
const lexend = Lexend({ subsets: ["latin"], variable: "--font-lexend", display: "swap" });
const syne = Syne({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-syne", display: "swap" });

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
    <html lang="es">
      <body
        className={`${lexend.variable} ${syne.variable} ${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <DialogProvider>{children}</DialogProvider>
      </body>
    </html>
  );
}
