import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/(.*)", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      // Solo en producción: los navegadores ignoran HSTS en http, y en local estorbaría.
      ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
      // CSP con nonce la pone src/proxy.ts (sin script-src 'unsafe-inline').
    ] }];
  },
  cacheComponents: false,
  // Sin el indicador flotante de desarrollo: la demo se graba con `npm run dev`.
  devIndicators: false,
  // Demo pública por túnel HTTPS (npm run demo -- --publico https://…): Next.js
  // solo acepta en desarrollo los orígenes que se le indican.
  allowedDevOrigins: process.env.AZTLAN_PUBLIC_DEMO === "1" && process.env.APP_URL ? [new URL(process.env.APP_URL).hostname] : [],
  turbopack: { rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } },
};
export default nextConfig;
