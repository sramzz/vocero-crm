"use client";

import { useCallback, useRef, useState } from "react";

type Baja = {
  contactId: string;
  /** `null` mientras no se haya leído bien: lo que no se sabe no se muestra como apagado. */
  valor: boolean | null;
  guardando: boolean;
  error: string | null;
};

const sinLeer = (contactId: string): Baja => ({ contactId, valor: null, guardando: false, error: null });

/**
 * 070 — «No enviar recordatorios» del contacto a la vista. El valor llega con la
 * lectura del contacto que hace el panel; aquí se decide qué respuesta todavía
 * vale: ninguna de un contacto que ya no se mira, ni una lectura pedida antes de
 * un guardado o durante él.
 */
export function useBajaDeRecordatorios(contactId: string) {
  const [estado, setEstado] = useState(() => sinLeer(contactId));
  /** Por contacto, sube al empezar y al terminar cada guardado. */
  const marcas = useRef(new Map<string, number>());
  const marca = (id: string) => marcas.current.get(id) ?? 0;
  const avanzar = (id: string) => marcas.current.set(id, marca(id) + 1);

  /** Al cambiar de contacto: lo del anterior no puede asomarse. */
  const olvidar = useCallback(() => setEstado(sinLeer(contactId)), [contactId]);

  /** Se llama al pedir el contacto; devuelve cómo anotar lo que llegue. */
  const alPedirContacto = useCallback(() => {
    const alPedir = marcas.current.get(contactId) ?? 0;
    return (valor: unknown) => {
      if ((marcas.current.get(contactId) ?? 0) !== alPedir) return;
      setEstado((e) =>
        e.contactId !== contactId || e.guardando ? e : { ...e, valor: Boolean(valor) }
      );
    };
  }, [contactId]);

  /** Mismo permiso que el resto de la ficha: el servidor decide quién puede. */
  async function guardar(valor: boolean) {
    avanzar(contactId);
    setEstado({ contactId, valor, guardando: true, error: null }); // optimista
    const res = await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sinRecordatorios: valor }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as
      | { contact?: { sinRecordatorios?: boolean }; error?: { message?: string } }
      | null
      | undefined;
    avanzar(contactId);
    setEstado((e) => {
      if (e.contactId !== contactId) return e;
      if (res?.ok) {
        return { contactId, valor: data?.contact?.sinRecordatorios ?? valor, guardando: false, error: null };
      }
      const error = data?.error?.message ?? "No se pudo guardar. Revisa la conexión.";
      return { contactId, valor: !valor, guardando: false, error };
    });
  }

  // Entre el cambio de contacto y `olvidar` hay un dibujo con el estado del anterior.
  const actual = estado.contactId === contactId ? estado : sinLeer(contactId);
  return { ...actual, olvidar, alPedirContacto, guardar };
}
