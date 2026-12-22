"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type Habitual = { id: string; nombre: string };
export type OpcionProfesional = { id: string; nombre: string };

type Estado = {
  contactId: string;
  /**
   * `undefined`: la fila no se enseña (el modo por profesional está apagado o
   * todavía no se leyó el contacto). `null`: sin asignar.
   */
  valor: Habitual | null | undefined;
  guardando: boolean;
  error: string | null;
};

const sinLeer = (contactId: string): Estado => ({
  contactId,
  valor: undefined,
  guardando: false,
  error: null,
});

/**
 * 075 — El profesional habitual del contacto a la vista. Misma forma que
 * `useBajaDeRecordatorios`: el valor llega con la lectura del contacto que
 * hace el panel y aquí se decide qué respuesta todavía vale (ninguna de otro
 * contacto, ni una pedida antes de un guardado o durante él). La fila solo
 * existe si el GET trae la llave `profesionalHabitual`, que es lo que hace el
 * servidor con el modo por profesional encendido.
 */
export function useHabitual(contactId: string) {
  const [estado, setEstado] = useState(() => sinLeer(contactId));
  const [opciones, setOpciones] = useState<OpcionProfesional[]>([]);
  const marcas = useRef(new Map<string, number>());
  const marca = (id: string) => marcas.current.get(id) ?? 0;
  const avanzar = (id: string) => marcas.current.set(id, marca(id) + 1);

  const olvidar = useCallback(() => setEstado(sinLeer(contactId)), [contactId]);

  /** Se llama al pedir el contacto; devuelve cómo anotar la respuesta entera. */
  const alPedirContacto = useCallback(() => {
    const alPedir = marcas.current.get(contactId) ?? 0;
    return (detalle: unknown) => {
      if ((marcas.current.get(contactId) ?? 0) !== alPedir) return;
      const d = detalle as { profesionalHabitual?: Habitual | null } | null | undefined;
      const valor: Habitual | null | undefined =
        d && typeof d === "object" && "profesionalHabitual" in d ? (d.profesionalHabitual ?? null) : undefined;
      setEstado((e) => (e.contactId !== contactId || e.guardando ? e : { ...e, valor }));
    };
  }, [contactId]);

  const visible = estado.contactId === contactId && estado.valor !== undefined;

  // Los activos, una sola vez y solo si la fila se va a enseñar.
  useEffect(() => {
    if (!visible || opciones.length > 0) return;
    let vigente = true;
    void fetch("/api/agenda/profesionales")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { profesionales?: OpcionProfesional[] } | null) => {
        if (vigente && d?.profesionales) setOpciones(d.profesionales.map((p) => ({ id: p.id, nombre: p.nombre })));
      })
      .catch(() => null);
    return () => {
      vigente = false;
    };
  }, [visible, opciones.length]);

  /** Mismo permiso que el resto de la ficha: el servidor decide quién puede. */
  async function guardar(profesionalId: string | null) {
    const anterior = estado.contactId === contactId ? estado.valor : undefined;
    if (anterior === undefined) return;
    avanzar(contactId);
    const nombre = opciones.find((o) => o.id === profesionalId)?.nombre ?? "";
    setEstado({
      contactId,
      valor: profesionalId ? { id: profesionalId, nombre } : null,
      guardando: true,
      error: null,
    }); // optimista
    const res = await fetch(`/api/contacts/${contactId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ profesionalHabitualId: profesionalId }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as
      | { profesionalHabitual?: Habitual | null; error?: { message?: string } }
      | null
      | undefined;
    avanzar(contactId);
    setEstado((e) => {
      if (e.contactId !== contactId) return e;
      if (res?.ok) {
        const confirmado = data && "profesionalHabitual" in data ? (data.profesionalHabitual ?? null) : e.valor;
        return { contactId, valor: confirmado, guardando: false, error: null };
      }
      const error = data?.error?.message ?? "No se pudo guardar. Revisa la conexión.";
      return { contactId, valor: anterior, guardando: false, error };
    });
  }

  const actual = estado.contactId === contactId ? estado : sinLeer(contactId);
  return { ...actual, opciones, olvidar, alPedirContacto, guardar };
}
