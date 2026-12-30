import { getSessionOrNull } from "@/lib/auth/session";
import { isPublicSignupAllowed } from "@/server/auth/registration";
import LoginForm from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const [registroAbierto, sesion] = await Promise.all([
    isPublicSignupAllowed().catch(() => false),
    // 077 — Con la sesión viva no se dice que expiró.
    getSessionOrNull().catch(() => null),
  ]);
  return <LoginForm registroAbierto={registroAbierto} haySesion={Boolean(sesion)} />;
}
