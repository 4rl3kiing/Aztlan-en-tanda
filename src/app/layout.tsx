import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AppHeader } from "@/components/AppHeader";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Aztlan en Tanda — tandas y cobros con CoDi",
  description: "La tanda de toda la vida, ahora con CoDi: cada quien paga desde su banco, la rotación se lleva sola y nadie tiene que perseguir a nadie.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <AppHeader />
        <div className="flex-1">{children}</div>
        <footer className="border-t border-stone-200 px-5 py-6 text-center text-xs text-stone-500">
          Aztlan en Tanda · Hackatón México 2026 · Cobros con CoDi a través de Pey
        </footer>
      </body>
    </html>
  );
}
