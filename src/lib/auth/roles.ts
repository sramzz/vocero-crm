import { tieneCapacidad } from "@/lib/auth/capacidades";

/**
 * Quién puede CONFIGURAR la instancia: conectar el número, pegar la llave de
 * IA, escribir el agente, encenderlo. En la raíz son dos roles: el `owner`
 * que crea la organización en el primer registro y el `admin` que Better Auth
 * conoce (hoy nadie lo asigna, pero es un rol de configuración y no de
 * operación). Un `member` del equipo atiende la Bandeja: no puede hacer
 * ninguno de los pasos de la guía de inicio, así que no se le enseña.
 *
 * Vive en `lib/` porque lo consultan los dos lados: el menú (cliente) y la
 * redirección de la raíz (servidor).
 */
export function canConfigure(role: string | null | undefined): boolean {
  return tieneCapacidad(role, "negocio.configurar");
}

/**
 * 075 — El rol `profesional` solo ve su propia agenda: ni Bandeja ni
 * configuración. Vive aquí, junto a `canConfigure`, porque lo consultan el
 * menú (cliente) y las rutas (servidor).
 */
export function esSoloProfesional(role: string | null | undefined): boolean {
  return role === "profesional";
}

/**
 * 075 — A dónde entra la cuenta del doctor desde la raíz. Con la bandera, a su
 * agenda; sin ella no hay agenda propia a la que mandarla (una cuenta que ya
 * tuviera el rol antes de apagarla) y entra a su cuenta, la única pantalla que
 * le queda.
 */
export function destinoDeEntradaProfesional(
  profesionales: boolean
): "/bookings" | "/settings/account" {
  return profesionales ? "/bookings" : "/settings/account";
}
