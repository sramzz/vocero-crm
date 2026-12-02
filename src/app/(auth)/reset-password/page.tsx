import { RecuperarContrasena } from "@/components/settings/recuperar-contrasena";
import { correoDeRecuperacionActivo } from "@/server/auth/correo-recuperacion";

export const dynamic = "force-dynamic";

export default function RestablecerContrasenaPage() {
  return <RecuperarContrasena modo={correoDeRecuperacionActivo() ? "restablecer" : "ayuda"} />;
}
