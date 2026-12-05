"use client";

import { useCallback, useRef, useState } from "react";

export type Notas = {
  contactId: string;
  /** `null` mientras no se hayan leído bien: sin saber qué hay guardado no se escribe encima. */
  texto: string | null;
  /** La lectura del contacto falló y todavía no llega una buena. */
  fallo: boolean;
};

const sinLeer = (contactId: string): Notas => ({ contactId, texto: null, fallo: false });

/**
 * Qué queda después de leer el contacto (`contacto` ausente = la lectura falló).
 * Solo cuenta lo del contacto a la vista y mientras no haya notas leídas:
 * después, releer pisaría lo que se esté escribiendo.
 */
export function trasLeerNotas(
  estado: Notas,
  contactId: string,
  contacto: { notes?: string | null } | null | undefined
): Notas {
  if (estado.contactId !== contactId || estado.texto !== null) return estado;
  return contacto
    ? { contactId, texto: contacto.notes ?? "", fallo: false }
    : { contactId, texto: null, fallo: true };
}

/**
 * 070 — Las notas del contacto a la vista. Llegan con la lectura del contacto que
 * hace el panel; hasta que una salga bien no se pueden escribir ni guardar.
 */
export function useNotasDelContacto(contactId: string) {
  const [estado, setEstado] = useState(() => sinLeer(contactId));
  /** Sube cada vez que se vuelve a empezar: lo pedido antes ya no vale. */
  const vuelta = useRef(0);

  /** Al cambiar de contacto: lo del anterior no puede asomarse. */
  const olvidar = useCallback(() => {
    vuelta.current += 1;
    setEstado(sinLeer(contactId));
  }, [contactId]);

  /** Se llama al pedir el contacto; devuelve cómo anotar lo que llegue. */
  const alPedirContacto = useCallback(() => {
    const alPedir = vuelta.current;
    return (contacto: { notes?: string | null } | null | undefined) => {
      if (vuelta.current !== alPedir) return;
      setEstado((e) => trasLeerNotas(e, contactId, contacto));
    };
  }, [contactId]);

  function escribir(texto: string) {
    setEstado((e) => (e.contactId === contactId && e.texto !== null ? { ...e, texto } : e));
  }

  // Entre el cambio de contacto y `olvidar` hay un dibujo con el estado del anterior.
  const actual = estado.contactId === contactId ? estado : sinLeer(contactId);
  return { ...actual, olvidar, alPedirContacto, escribir };
}
