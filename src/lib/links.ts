import QRCode from "qrcode";
import { appUrl } from "./config";
/** URL pública de la app (APP_URL); en desarrollo sin APP_URL, el origen de la petición. */
export function publicUrl(req: Request, path: string): string {
  const base = appUrl()?.origin ?? new URL(req.url).origin;
  return `${base}${path}`;
}
export function qrFor(url: string): Promise<string> {
  return QRCode.toDataURL(url, { margin: 1, width: 320, errorCorrectionLevel: "M", color: { dark: "#083f2d", light: "#ffffff" } });
}
