import { logout, requireActor } from "@/lib/auth";
import { handle } from "@/lib/http";
export async function POST(req: Request) {
  return handle(async () => {
    const auth = await requireActor(req);
    if ("denied" in auth) return auth.denied;
    return logout(req);
  });
}
