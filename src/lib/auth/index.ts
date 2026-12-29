import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { organization } from "better-auth/plugins";
import { after } from "next/server";
import { and, eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { SESION_DURA_S, SESION_RENUEVA_CADA_S } from "@/lib/sesion";
import { AUTH_RATE_LIMIT, checkRateLimit, clientIp } from "@/lib/rate-limit";
import {
  onUserCreated,
  resolveMembership,
  accesoDeSesion,
} from "@/server/auth/on-signup";
import { isPublicSignupAllowed } from "@/server/auth/registration";
import { correoDeRecuperacionActivo, enviarCorreoDeRecuperacion } from "@/server/auth/correo-recuperacion";
import type { TransaccionEquipo } from "@/server/equipo/bloqueo";

const RATE_LIMITED_PATHS = new Set(["/sign-in/email", "/sign-up/email", "/request-password-reset", "/reset-password"]);

// Los cambios de equipo pasan por el CRM para actualizar roles y ámbitos juntos.
const MUTACIONES_ORGANIZACION = [
  "/organization/create",
  "/organization/delete",
  "/organization/invite-member",
  "/organization/accept-invitation",
  "/organization/add-member",
  "/organization/remove-member",
  "/organization/update-member-role",
  "/organization/leave",
  "/organization/list-members",
  "/organization/get-full-organization",
];

function createAuth(transaccionEquipo?: TransaccionEquipo) {
  const env = getEnv();
  const recuperacion = correoDeRecuperacionActivo();
  return betterAuth({
    baseURL: env.APP_BASE_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(transaccionEquipo ?? getDb(), {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        organization: schema.organization,
        member: schema.member,
        invitation: schema.invitation,
      },
    }),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      autoSignIn: !transaccionEquipo,
      resetPasswordTokenExpiresIn: 1800,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: recuperacion ? async ({ user, token }) => {
        after(async () => {
          try {
            const membresia = await resolveMembership(user.id);
            if (!membresia?.activo || membresia.retiradoAt) return;
            const enlace = new URL("/reset-password", env.APP_BASE_URL);
            enlace.hash = token;
            await enviarCorreoDeRecuperacion(user.email, enlace);
          } catch {
            console.warn("[correo] No se pudo preparar el correo de recuperación");
          }
        });
      } : undefined,
    },
    session: {
      expiresIn: SESION_DURA_S,
      updateAge: SESION_RENUEVA_CADA_S,
      // 077 — Las lecturas del servidor no escriben: la renovación la hace el
      // navegador, que es quien puede recibir la cookie nueva.
      deferSessionRefresh: true,
    },
    verification: { storeIdentifier: "hashed" },
    disabledPaths: recuperacion ? MUTACIONES_ORGANIZACION
      : [...MUTACIONES_ORGANIZACION, "/request-password-reset", "/reset-password", "/reset-password/:token"],
    plugins: [organization({ creatorRole: "owner" })],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Rate limit por IP en login/registro (FR-062): 10 / 10 min → 429.
        if (RATE_LIMITED_PATHS.has(ctx.path)) {
          const ip = clientIp(ctx.headers);
          const result = checkRateLimit(`${ctx.path}:${ip}`, AUTH_RATE_LIMIT);
          if (!result.allowed) {
            throw new APIError("TOO_MANY_REQUESTS", {
              message: "Demasiados intentos; espera unos minutos",
            });
          }
        }
        // Registro público cerrado tras la primera organización (FR-060).
        if (ctx.path === "/sign-up/email") {
          if (!transaccionEquipo && !(await isPublicSignupAllowed())) {
            throw new APIError("FORBIDDEN", {
              message:
                "El registro está cerrado: esta instancia ya tiene su organización",
            });
          }
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            if (!transaccionEquipo) await onUserCreated(user.id, user.name);
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const membresia = await resolveMembership(session.userId, true);
            if (membresia && !accesoDeSesion(membresia, session.createdAt)) {
              throw new APIError("FORBIDDEN", { message: "No se pudo iniciar sesión" });
            }
            return {
              data: { ...session, activeOrganizationId: membresia?.organizationId ?? null },
            };
          },
          after: async (session) => {
            const membresia = await resolveMembership(session.userId, true);
            if (membresia && !accesoDeSesion(membresia, session.createdAt)) {
              await getDb().delete(schema.session).where(and(eq(schema.session.id, session.id),
                eq(schema.session.userId, session.userId)));
              throw new APIError("FORBIDDEN", { message: "No se pudo iniciar sesión" });
            }
          },
        },
      },
    },
  });
}

/** Registra las credenciales dentro de la misma transacción que la membresía. */
export async function crearUsuarioEquipo(
  tx: TransaccionEquipo,
  body: { name: string; email: string; password: string }
) {
  // Better Auth disimula correos duplicados con autoSignIn apagado. El
  // propietario recibe un conflicto explícito en el alta interna.
  const { user } = await createAuth(tx).api.signUpEmail({ body });
  const [cuenta] = await tx.query.user.findMany({
    columns: { id: true },
    where: (usuarios, { eq }) => eq(usuarios.id, user.id),
    limit: 1,
  });
  return cuenta?.id ?? null;
}

type Auth = ReturnType<typeof createAuth>;

const globalForAuth = globalThis as unknown as { __voceroAuth?: Auth };

export function getAuth(): Auth {
  if (!globalForAuth.__voceroAuth) globalForAuth.__voceroAuth = createAuth();
  return globalForAuth.__voceroAuth;
}
