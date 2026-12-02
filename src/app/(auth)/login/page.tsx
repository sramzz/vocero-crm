import { isPublicSignupAllowed } from "@/server/auth/registration";
import LoginForm from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const registroAbierto = await isPublicSignupAllowed().catch(() => false);
  return <LoginForm registroAbierto={registroAbierto} />;
}
