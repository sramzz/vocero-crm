"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useVocabulario } from "@/components/vocabulario";
import { enFrase } from "@/lib/vocabulario";
import type { DisponibilidadAviso } from "@/server/recordatorios/avisos";
import type { ModoDeAviso } from "@/server/recordatorios/tipos";
import type { Booking } from "./booking-look";
import { avisoDeEntrada, leerDisponibilidadDeAviso, OpcionesDeAviso } from "./confirmar-cambio-cita";

/**
 * 075 T46b — «Cambiar» el profesional o la sala de una cita, a la misma hora.
 *
 * Pide `GET /api/bookings/{id}/opciones` (quién y dónde puede atenderla a esa
 * hora, sin contar lo que ya tiene) y lista solo eso. Al elegir un profesional
 * pasa al paso de aviso (cómo se le dice al cliente); al elegir una sala
 * guarda directo, porque la sala es interna y no se avisa.
 */

type Opcion = { id: string; nombre: string };
type Respuesta = { ok: true } | { ok: false; message: string };

export function CambiarRecurso({
  booking: b,
  que,
  avisosAutomaticos,
  busy,
  onCerrar,
  onConfirmar,
}: {
  booking: Booking;
  que: "profesional" | "sala";
  /** El negocio dejó los avisos automáticos: el CRM empieza elegido. */
  avisosAutomaticos: boolean;
  busy: boolean;
  onCerrar: () => void;
  /** Hace el `reassign`; devuelve el error del servidor si lo hay. */
  onConfirmar: (cambio: { profesionalId?: string; salaId?: string; aviso?: ModoDeAviso }) => Promise<Respuesta>;
}) {
  const vocabulario = useVocabulario();
  const palabra = (que === "profesional" ? vocabulario.profesional : vocabulario.sala).uno;
  const [opciones, setOpciones] = useState<Opcion[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** El profesional elegido: el paso de aviso. */
  const [elegido, setElegido] = useState<Opcion | null>(null);
  const [aviso, setAviso] = useState<DisponibilidadAviso | null>(null);
  const [modo, setModo] = useState<ModoDeAviso | null>(null);
  /** Cambia al volver a pedir las opciones tras un choque. */
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setFallo(false);
    void fetch(`/api/bookings/${b.id}/opciones`, { signal: abort.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("opciones");
        const datos = (await res.json()) as { profesionales: Opcion[]; salas: Opcion[] };
        if (abort.signal.aborted) return;
        setOpciones(que === "profesional" ? datos.profesionales : datos.salas);
      })
      .catch(() => {
        if (abort.signal.aborted) return;
        setFallo(true);
        setOpciones([]);
      });
    return () => abort.abort();
  }, [b.id, que, version]);

  // El paso de aviso pregunta si se le puede avisar por el CRM de este tipo de cambio.
  useEffect(() => {
    if (!elegido) return;
    let vigente = true;
    void leerDisponibilidadDeAviso(b.id, "cambio_profesional").then((leido) => {
      if (vigente) setAviso(leido);
    });
    return () => {
      vigente = false;
    };
  }, [b.id, elegido]);

  const modoFinal: ModoDeAviso = modo ?? avisoDeEntrada({ disponible: aviso?.disponible === true, automaticos: avisosAutomaticos });

  async function guardar(cambio: Parameters<typeof onConfirmar>[0]) {
    setError(null);
    const resultado = await onConfirmar(cambio);
    if (resultado.ok) return;
    setError(resultado.message);
    // Quien estaba libre ya no lo está: se vuelve a la lista, con lo que queda.
    setElegido(null);
    setAviso(null);
    setModo(null);
    setOpciones(null);
    setVersion((v) => v + 1);
  }

  const titulo = `Cambiar ${enFrase(palabra)}`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-overlay p-4" onClick={busy ? undefined : onCerrar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cambiar-recurso-titulo"
        data-detalle={`dialogo-cambiar-${que}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm space-y-4 rounded-lg border bg-popover p-5 shadow-pop"
      >
        <h3 id="cambiar-recurso-titulo" className="text-[16px] font-bold leading-snug">
          {elegido ? `¿Pasar la cita a ${elegido.nombre}?` : titulo}
        </h3>

        {elegido ? (
          <>
            <OpcionesDeAviso nombre="cambiar-aviso" valor={modoFinal} aviso={aviso} disabled={busy} onCambio={setModo} />
            {error && (
              <p role="alert" className="rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setElegido(null)}>
                Volver
              </Button>
              <Button
                type="button"
                disabled={busy || aviso === null}
                onClick={() => void guardar({ profesionalId: elegido.id, aviso: modoFinal })}
              >
                {busy ? "Cambiando…" : "Cambiar"}
              </Button>
            </div>
          </>
        ) : (
          <>
            {opciones === null && <p className="text-sm text-text-3">Buscando quién puede a esa hora…</p>}
            {opciones !== null && opciones.length === 0 && (
              <p className="text-sm text-text-3">
                {fallo
                  ? "No se pudo comprobar. Intenta de nuevo."
                  : que === "profesional"
                    ? "Nadie más puede atender a esa hora. Mueve la cita."
                    : "No hay otra opción libre a esa hora."}
              </p>
            )}
            {opciones !== null && opciones.length > 0 && (
              <ul className="space-y-1.5" aria-label={`${vocabulario[que].varios} que pueden a esa hora`}>
                {opciones.map((opcion) => (
                  <li key={opcion.id}>
                    <button
                      type="button"
                      data-opcion={opcion.id}
                      disabled={busy}
                      onClick={() => {
                        if (que === "profesional") setElegido(opcion);
                        else void guardar({ salaId: opcion.id });
                      }}
                      className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm font-medium transition-colors hover:border-brand hover:bg-brand-tint hover:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft disabled:opacity-50"
                    >
                      {opcion.nombre}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {error && (
              <p role="alert" className="rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
                {error}
              </p>
            )}
            <div className="flex justify-end">
              <Button type="button" variant="ghost" autoFocus disabled={busy} onClick={onCerrar}>
                Volver
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
