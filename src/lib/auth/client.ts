"use client";

import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";
import { SESION_REVISAR_CADA_S } from "@/lib/sesion";

export const authClient = createAuthClient({
  plugins: [organizationClient()],
  // 077 — Preguntar por la sesión es lo que la renueva (ver `MantenerSesion`).
  sessionOptions: { refetchInterval: SESION_REVISAR_CADA_S, refetchOnWindowFocus: true },
});

export const { signIn, signUp, signOut, useSession } = authClient;
