import { redirect } from "next/navigation";
import { isPublicSignupAllowed } from "@/server/auth/registration";
import RegisterForm from "./register-form";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  if (!await isPublicSignupAllowed().catch(() => false)) redirect("/login");
  return <RegisterForm />;
}
