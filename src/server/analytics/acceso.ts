import type { SessionContext } from "@/lib/auth/session";
import { apiError } from "@/lib/api";

/** Los cuatro bloques históricos siguen siendo agregados de toda la organización. */
export function exigirPropietarioParaInformeGlobal(
  actor: Pick<SessionContext, "role">
): Response | null {
  return actor.role === "owner"
    ? null
    : apiError(403, "forbidden", "Los informes globales están reservados al propietario");
}
