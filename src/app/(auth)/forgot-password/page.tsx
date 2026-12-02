import { RecuperarContrasena } from "@/components/settings/recuperar-contrasena";
import { correoDeRecuperacionActivo } from "@/server/auth/correo-recuperacion";

export const dynamic = "force-dynamic";

export default function SolicitarRecuperacionPage() {
  return <RecuperarContrasena modo={correoDeRecuperacionActivo() ? "solicitar" : "ayuda"} />;
}
