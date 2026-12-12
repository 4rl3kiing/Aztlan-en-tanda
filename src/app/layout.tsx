import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import { AppHeader } from "@/components/AppHeader";
import { BottomNav } from "@/components/BottomNav";
import { InstallPrompt } from "@/components/InstallPrompt";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Aztlan en Tanda — tandas y cobros con CoDi",
  description: "La tanda de toda la vida, ahora con CoDi: cada quien paga desde su banco, la rotación se lleva sola y nadie tiene que perseguir a nadie.",
  applicationName: "Aztlan en Tanda",
  appleWebApp: { capable: true, title: "Tanda", statusBarStyle: "default" },
  icons: { apple: "/apple-touch-icon.png" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0a553c",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // La CSP usa un nonce por petición (src/proxy.ts): Next.js solo lo aplica a
  // páginas renderizadas por petición. Sin esto, las páginas estáticas salen
  // sin nonce y la CSP bloquea todo su JavaScript en producción.
  await connection();
  return (
    <html lang="es" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <AppHeader />
        <InstallPrompt />
        <div className="flex-1 pb-20 sm:pb-0">{children}</div>
        <BottomNav />
        <footer className="print:hidden border-t border-stone-200 px-5 py-6 pb-24 text-center text-xs text-stone-500 sm:pb-6">
          Aztlan en Tanda · Hackatón México 2026 · Cobros con CoDi a través de Pey
        </footer>
      </body>
    </html>
  );
}
