import { verifySecretCode } from "./auth";
import { uid, withDbLock } from "./db";

/** Revisa el código SMS de un celular y lo consume. Cinco intentos por código;
 * lo usan el acceso de integrantes y el de organizadoras: los dos prueban lo
 * mismo, que la persona tiene ese celular. */
export async function consumeOtp(phone: string, code: string): Promise<boolean> {
  return withDbLock((db) => {
    const challenge = db.otpChallenges.find((c) => c.phone === phone && !c.consumedAt);
    if (!challenge || new Date(challenge.expiresAt).getTime() <= Date.now()) return false;
    challenge.attempts++;
    if (challenge.attempts > 5) { challenge.consumedAt = new Date().toISOString(); return false; }
    if (!verifySecretCode(`otp:${phone}`, code, challenge.codeHash)) return false;
    challenge.consumedAt = new Date().toISOString();
    if (!db.participantAccounts.some((a) => a.phone === phone)) {
      db.participantAccounts.push({ id: uid("acc"), phone, createdAt: new Date().toISOString() });
    }
    return true;
  });
}
