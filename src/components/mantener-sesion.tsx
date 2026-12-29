"use client";

import { useEffect } from "react";
import { useSession } from "@/lib/auth/client";
import { marcarSesionPrevia, salirPorSesionVencida } from "@/lib/sesion";

/**
 * 077 — Mantiene viva la sesión mientras la app está abierta. `useSession`
 * pregunta al cargar, al volver a la ventana y cada hora; si toca renovar, el
 * propio cliente pide la cookie nueva. Si la sesión ya no existe, a iniciar
 * sesión.
 *
 * Un fallo de red deja `error`, no `data === null` a secas: no saca a nadie.
 */
export function MantenerSesion() {
  const { data, isPending, error } = useSession();

  useEffect(() => marcarSesionPrevia(), []);

  useEffect(() => {
    if (!isPending && !error && data === null) salirPorSesionVencida();
  }, [data, isPending, error]);

  return null;
}
