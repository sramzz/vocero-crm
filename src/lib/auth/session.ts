import { headers } from "next/headers";
import { getAuth } from "@/lib/auth";
import { politicaDelRol, type Politica } from "@/lib/auth/capacidades";
import { accesoDeSesion, resolveMembership } from "@/server/auth/on-signup";

export type SessionContext = {
  userId: string;
  memberId: string;
  organizationId: string;
  role: string;
  politica: Politica;
  sesionId?: string;
};

export class UnauthorizedError extends Error {
  constructor(message = "No autenticado") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

/**
 * 077 — La única lectura de la sesión desde el servidor. No la renueva: aquí la
 * cookie nueva no llegaría a nadie, y con la base ya alargada el navegador
 * tampoco volvería a pedirla (así se cerraban las sesiones en uso).
 */
export async function leerSesion() {
  return getAuth().api.getSession({ headers: await headers(), query: { disableRefresh: true } });
}

/**
 * Sesión + organización activa para route handlers y server components.
 * Lanza UnauthorizedError si no hay sesión u organización.
 */
export async function requireSession(): Promise<SessionContext> {
  const session = await leerSesion();
  if (!session) throw new UnauthorizedError();
  // La sesión puede crearse antes de que la membresía exista (registro
  // inicial) — la membresía en BD es la fuente de verdad de org + rol.
  const membership = await resolveMembership(session.user.id);
  if (!membership || !accesoDeSesion(membership, session.session.createdAt)) {
    throw new UnauthorizedError("Sesión sin organización activa");
  }
  const politica = politicaDelRol(membership.role);
  if (!politica) throw new UnauthorizedError("Rol de equipo desconocido");
  return {
    userId: session.user.id,
    memberId: membership.memberId,
    organizationId: membership.organizationId,
    role: membership.role,
    politica,
    sesionId: session.session.id,
  };
}

/** Igual que requireSession pero devuelve null en vez de lanzar. */
export async function getSessionOrNull(): Promise<SessionContext | null> {
  try {
    return await requireSession();
  } catch {
    return null;
  }
}
