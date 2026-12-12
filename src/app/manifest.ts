import type { MetadataRoute } from "next";

/** App instalable (PWA): desde el navegador del celular se agrega a la
 * pantalla de inicio y abre a pantalla completa, en Android y en iPhone. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Aztlan en Tanda",
    short_name: "Tanda",
    description: "Tandas y cobros con CoDi: paga tu cuota desde tu banco y lleva la rotación sin libreta.",
    lang: "es-MX",
    start_url: "/?fuente=app",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#fbf7ef",
    theme_color: "#0a553c",
    categories: ["finance", "productivity"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Cobrar en el tianguis", short_name: "Cobrar", url: "/cobrar", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
      { name: "Mis tandas", short_name: "Mis tandas", url: "/mis-tandas", icons: [{ src: "/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
