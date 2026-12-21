"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useVocabulario } from "@/components/vocabulario";
import {
  consultaDeReprogramar,
  reprogramacionDeHueco,
  type AfectadaDto,
  type SolicitudDto,
} from "@/lib/agenda-profesionales";
import {
  cuerpoDeAplicar,
  estadoDeAprobar,
  opcionesDeCita,
  puedeAplicar,
  resultadoDeSolicitud,
  TEXTO_DE_RECHAZO,
  textoDeAprobar,
  textoDeLoQuePasara,
  tipoDeAvisoDe,
  vistaDeSolicitud,
  type QueHacer,
} from "@/lib/resolver-solicitud";
import { dayHeading, hora12, longDayLabel, wallClock, type DaySlot } from "@/lib/time/calendar";
import { enFrase } from "@/lib/vocabulario";
import type { DisponibilidadAviso } from "@/server/recordatorios/avisos";
import type { ModoDeAviso } from "@/server/recordatorios/tipos";
import {
  avisoDeEntrada,
  avisoInicial,
  leerDisponibilidadDeAviso,
  OpcionesDeAviso,
  textoDeCambio,
  type CambioDeCita,
} from "@/components/bookings/confirmar-cambio-cita";
import { SelectorHorario } from "@/components/bookings/selector-horario";

/**
 * 075 (T56) — «Resolver solicitud» (mockup F): lo que ve quien supervisa cuando
 * un doctor pide cambiar su horario. Una tarjeta por cita que el cambio deja
 * fuera, con «Qué hacer» (mover, pasar a otro {profesional} a la misma hora o
 * cancelar) y «Cómo se avisa»; al aplicar una, la tarjeta pasa a «Resuelta» y
 * se vuelve a pedir la solicitud. Aprobar el cambio solo se habilita cuando no
 * queda ninguna.
 *
 * Reutiliza lo del cajón de la cita: `selector-horario` para mover, las
 * opciones de `GET /api/bookings/{id}/opciones` para pasar a otro, y las tres
 * opciones de aviso con la misma preselección. Las reglas están en
 * `src/lib/resolver-solicitud.ts`.
 *
 * Un `<dialog>` nativo. Cada botón que cambia algo dice antes qué va a pasar y
 * se apaga mientras trabaja; si el servidor dice que no, lo cuenta y la
 * pantalla queda como estaba.
 */

export type CierreDeResolver = { aviso?: string };

type Cargada = { fase: "cargando" } | { fase: "fallo"; mensaje: string; reintentar: boolean } | { fase: "lista"; solicitud: SolicitudDto };

type Resuelta = { bookingId: string; contactoNombre: string; label: string; texto: string; nota: string | null };

export function ResolverSolicitud({
  solicitudId,
  avisosAutomaticos,
  timezone,
  today,
  onCerrar,
}: {
  solicitudId: string;
  /** El negocio dejó los avisos automáticos: el CRM empieza elegido cuando se puede. */
  avisosAutomaticos: boolean;
  timezone: string;
  today: string;
  /** Se cerró el diálogo (por la persona, o porque la solicitud ya quedó resuelta). */
  onCerrar: (cierre?: CierreDeResolver) => void;
}) {
  const vocabulario = useVocabulario();
  const dialogo = useRef<HTMLDialogElement>(null);
  const [estado, setEstado] = useState<Cargada>({ fase: "cargando" });
  const [resueltas, setResueltas] = useState<Resuelta[]>([]);
  /** Lo que se le dice a una cita que se movió pero sigue fuera del nuevo horario. */
  const [notas, setNotas] = useState<Record<string, string>>({});
  const secuencia = useRef(0);
  // El pie: aprobar y rechazar.
  const [trabajando, setTrabajando] = useState(false);
  const trabajandoRef = useRef(false);
  const [confirmandoRechazo, setConfirmandoRechazo] = useState(false);
  const [errorDelPie, setErrorDelPie] = useState<string | null>(null);
  /** Lo que se le dice a Pendientes cuando este diálogo se cierra por haber resuelto (o por estar ya resuelta). */
  const cierre = useRef<CierreDeResolver | undefined>(undefined);

  const cargar = useCallback(async (): Promise<SolicitudDto | null> => {
    const id = ++secuencia.current;
    const res = await fetch(`/api/agenda/solicitudes/${encodeURIComponent(solicitudId)}`).catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as { solicitud?: SolicitudDto } | null) : null;
    if (id !== secuencia.current) return null;
    if (json?.solicitud) {
      setEstado({ fase: "lista", solicitud: json.solicitud });
      return json.solicitud;
    }
    if (res?.status === 404 || res?.status === 403) {
      setEstado({ fase: "fallo", mensaje: "Esta solicitud ya no existe o no la puedes ver.", reintentar: false });
    } else {
      setEstado((previo) =>
        previo.fase === "lista" ? previo : { fase: "fallo", mensaje: "No se pudo cargar la solicitud.", reintentar: true }
      );
    }
    return null;
  }, [solicitudId]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    const d = dialogo.current;
    if (d && !d.open) d.showModal();
  }, []);

  /** Cierra el diálogo y le deja dicho a Pendientes qué pasó. */
  function cerrarConAviso(aviso: string) {
    cierre.current = { aviso };
    dialogo.current?.close();
  }

  /** «Aprobar cambio» o «Rechazar»: un solo intento a la vez; lo que el servidor diga se muestra. */
  async function resolver(accion: "aprobar" | "rechazar") {
    if (trabajandoRef.current) return;
    trabajandoRef.current = true;
    setTrabajando(true);
    setErrorDelPie(null);
    try {
      const res = await fetch(`/api/agenda/solicitudes/${encodeURIComponent(solicitudId)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accion }),
      }).catch(() => null);
      const json: unknown = await res?.json().catch(() => null);
      const resultado = resultadoDeSolicitud(res ? res.status : null, json);
      switch (resultado.tipo) {
        case "hecho":
          cerrarConAviso(accion === "aprobar" ? "Cambio aprobado." : "Solicitud rechazada: el horario queda como estaba.");
          return;
        case "ya_resuelta":
          cerrarConAviso(resultado.mensaje);
          return;
        case "faltan":
          // Otra pestaña añadió una cita: se vuelve a pedir la solicitud y se dice.
          setErrorDelPie(resultado.mensaje);
          setConfirmandoRechazo(false);
          await cargar();
          return;
        case "error":
          setErrorDelPie(resultado.mensaje);
          return;
      }
    } finally {
      trabajandoRef.current = false;
      setTrabajando(false);
    }
  }

  /** Una cita quedó resuelta: se vuelve a pedir la solicitud (ya no está entre las afectadas). */
  async function alResolver(afectada: AfectadaDto, hecho: { texto: string; nota: string | null }) {
    setNotas(({ [afectada.bookingId]: _vieja, ...resto }) => resto);
    setResueltas((previas) => [
      ...previas.filter((r) => r.bookingId !== afectada.bookingId),
      { bookingId: afectada.bookingId, contactoNombre: afectada.contactoNombre, label: afectada.label, ...hecho },
    ]);
    const nueva = await cargar();
    // Se movió, pero a una hora que el nuevo horario tampoco cubre: sigue por resolver.
    if (nueva?.afectadas.some((a) => a.bookingId === afectada.bookingId)) {
      setResueltas((previas) => previas.filter((r) => r.bookingId !== afectada.bookingId));
      setNotas((previas) => ({
        ...previas,
        [afectada.bookingId]: "La cita se movió, pero esa hora sigue fuera del nuevo horario. Elige otra.",
      }));
    }
  }

  const solicitud = estado.fase === "lista" ? estado.solicitud : null;
  const vista = solicitud ? vistaDeSolicitud(solicitud) : null;

  return (
    <dialog
      ref={dialogo}
      aria-label="Resolver solicitud"
      onClose={() => onCerrar(cierre.current)}
      // Esc no cierra mientras se aprueba o rechaza: la respuesta del servidor aún no llegó.
      onCancel={(evento) => {
        if (trabajandoRef.current) evento.preventDefault();
      }}
      className="w-[calc(100%-2rem)] max-w-2xl rounded-lg border bg-card p-0 text-foreground shadow-xl backdrop:bg-overlay"
    >
      <div className="flex max-h-[88dvh] flex-col">
        <header className="flex items-start justify-between gap-3 border-b px-5 py-4">
          <div className="min-w-0">
            {solicitud ? (
              <>
                <h3 className="text-[16px] font-bold leading-snug tracking-tight">
                  {solicitud.profesional.nombre} pide: {solicitud.resumen}
                </h3>
                <p className="mt-0.5 text-xs text-text-3">{quienYCuando(solicitud, timezone)}</p>
              </>
            ) : (
              <h3 className="text-[16px] font-bold tracking-tight">Resolver solicitud</h3>
            )}
          </div>
          <Button type="button" variant="ghost" size="sm" disabled={trabajando} onClick={() => dialogo.current?.close()}>
            Cerrar
          </Button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {estado.fase === "cargando" && <p className="text-sm text-text-3">Cargando…</p>}
          {estado.fase === "fallo" && (
            <p role="alert" className="rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
              {estado.mensaje}{" "}
              {estado.reintentar && (
                <button type="button" onClick={() => void cargar()} className="font-semibold underline">
                  Reintentar
                </button>
              )}
            </p>
          )}

          {solicitud && vista && (
            <>
              {vista.nota && <p className="rounded-sm bg-subtle px-3 py-2 text-sm text-text-2">{vista.nota}</p>}

              {solicitud.afectadas.length === 0 && resueltas.length === 0 && (
                <p className="text-sm text-text-2">Ninguna cita queda fuera del nuevo horario.</p>
              )}

              <ul className="space-y-3" aria-label="Citas afectadas">
                {solicitud.afectadas.map((afectada) => (
                  <li key={`${afectada.bookingId}-${afectada.startUtc}`} data-afectada={afectada.bookingId}>
                    <TarjetaDeCita
                      afectada={afectada}
                      profesionalId={solicitud.profesional.id}
                      editable={vista.editable}
                      nota={notas[afectada.bookingId] ?? null}
                      avisosAutomaticos={avisosAutomaticos}
                      palabraProfesional={enFrase(vocabulario.profesional.uno)}
                      today={today}
                      onResuelta={(hecho) => alResolver(afectada, hecho)}
                    />
                  </li>
                ))}
                {resueltas.map((r) => (
                  <li key={r.bookingId} data-resuelta={r.bookingId} className="space-y-1 rounded-md border bg-subtle px-3 py-2.5">
                    <p className="text-sm font-semibold">
                      {r.contactoNombre} · {r.label}{" "}
                      <span className="ml-1 rounded-full bg-success-tint px-2 py-0.5 text-[11px] font-bold text-success-text">Resuelta</span>
                    </p>
                    <p className="text-sm text-text-2">{r.texto}</p>
                    {r.nota && <p className="text-sm text-warning-text">{r.nota}</p>}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {solicitud && vista?.editable && (
          <PieDeSolicitud
            profesionalNombre={solicitud.profesional.nombre}
            afectadas={solicitud.afectadas.length}
            trabajando={trabajando}
            confirmandoRechazo={confirmandoRechazo}
            error={errorDelPie}
            onConfirmarRechazo={setConfirmandoRechazo}
            onResolver={(accion) => void resolver(accion)}
          />
        )}
      </div>
    </dialog>
  );
}

/** El pie: «Aprobar cambio» (apagado hasta resolver todas) y «Rechazar» (pide confirmación). */
function PieDeSolicitud({
  profesionalNombre,
  afectadas,
  trabajando,
  confirmandoRechazo,
  error,
  onConfirmarRechazo,
  onResolver,
}: {
  profesionalNombre: string;
  afectadas: number;
  trabajando: boolean;
  confirmandoRechazo: boolean;
  error: string | null;
  onConfirmarRechazo: (confirmando: boolean) => void;
  onResolver: (accion: "aprobar" | "rechazar") => void;
}) {
  const aprobar = estadoDeAprobar({ afectadas, trabajando });
  return (
    <footer className="space-y-3 border-t px-5 py-4">
      {error && (
        <p role="alert" className="rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
          {error}
        </p>
      )}
      {confirmandoRechazo ? (
        <>
          <p className="text-sm text-text-2">{TEXTO_DE_RECHAZO}</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" disabled={trabajando} onClick={() => onConfirmarRechazo(false)}>
              Volver
            </Button>
            <Button type="button" variant="destructive" disabled={trabajando} onClick={() => onResolver("rechazar")}>
              {trabajando ? "Rechazando…" : "Rechazar solicitud"}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="text-xs text-text-3">{textoDeAprobar(profesionalNombre)}</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={trabajando} onClick={() => onConfirmarRechazo(true)}>
              Rechazar
            </Button>
            <Button type="button" disabled={!aprobar.habilitado} onClick={() => onResolver("aprobar")}>
              {aprobar.texto}
            </Button>
          </div>
        </>
      )}
    </footer>
  );
}

/** «Pedido por Dra. Ruiz el lun 21 de diciembre a las 10:30 a. m.» (en la zona del negocio). */
function quienYCuando(s: SolicitudDto, timezone: string): string {
  const { day, minutes } = wallClock(s.createdAt, timezone);
  const cuando = `${longDayLabel(day)} a las ${hora12(minutes)}`;
  return s.autorNombre ? `Pedido por ${s.autorNombre} el ${cuando}` : `Pedido el ${cuando}`;
}

type OpcionDePasar = { id: string; nombre: string };

/** Una cita que el cambio deja fuera: qué hacer con ella, cómo se avisa y «Aplicar». */
function TarjetaDeCita({
  afectada,
  profesionalId,
  editable,
  nota,
  avisosAutomaticos,
  palabraProfesional,
  today,
  onResuelta,
}: {
  afectada: AfectadaDto;
  /** El profesional que pide el cambio (sus horas se ofrecen primero al mover). */
  profesionalId: string;
  editable: boolean;
  nota: string | null;
  avisosAutomaticos: boolean;
  palabraProfesional: string;
  today: string;
  onResuelta: (hecho: { texto: string; nota: string | null }) => Promise<void>;
}) {
  const [que, setQue] = useState<QueHacer | null>(null);
  const [hueco, setHueco] = useState<DaySlot | null>(null);
  const [destinoId, setDestinoId] = useState<string | null>(null);
  const [conCualquiera, setConCualquiera] = useState(false);
  const [libres, setLibres] = useState<OpcionDePasar[] | null>(null);
  const [falloOpciones, setFalloOpciones] = useState(false);
  const [aviso, setAviso] = useState<DisponibilidadAviso | null>(null);
  const [avisoElegido, setAvisoElegido] = useState<ModoDeAviso | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const enCurso = useRef(false);
  const [error, setError] = useState<string | null>(null);
  /** Sube tras un choque: se vuelven a pedir las horas y quién puede. */
  const [version, setVersion] = useState(0);

  // Quién puede atender esta cita a esta hora (habilita o apaga «Pasar a otro»).
  useEffect(() => {
    const abort = new AbortController();
    setFalloOpciones(false);
    void fetch(`/api/bookings/${afectada.bookingId}/opciones`, { signal: abort.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("opciones");
        const datos = (await res.json()) as { profesionales?: OpcionDePasar[] };
        if (!abort.signal.aborted) setLibres(datos.profesionales ?? []);
      })
      .catch(() => {
        if (abort.signal.aborted) return;
        setFalloOpciones(true);
        setLibres([]);
      });
    return () => abort.abort();
  }, [afectada.bookingId, version]);

  // Si se le puede avisar por el CRM de ESTE tipo de cambio.
  useEffect(() => {
    setAviso(null);
    setAvisoElegido(null);
    if (!que) return;
    let vigente = true;
    void leerDisponibilidadDeAviso(afectada.bookingId, tipoDeAvisoDe(que)).then((leido) => {
      if (vigente) setAviso(leido);
    });
    return () => {
      vigente = false;
    };
  }, [afectada.bookingId, que]);

  const opciones = opcionesDeCita({ profesionalesLibres: libres === null ? null : libres.length, fallo: falloOpciones }, palabraProfesional);
  const reprogramacion = hueco ? reprogramacionDeHueco(hueco, profesionalId) : null;

  // La misma preselección del cajón de la cita (avisoDeEntrada / avisoInicial).
  const disponible = aviso?.disponible === true;
  const cambio: CambioDeCita =
    que === "cancelar" ? { tipo: "cancelacion" } : { tipo: "reprogramacion", startUtc: hueco?.startUtc ?? afectada.startUtc };
  const preeligido: ModoDeAviso =
    que === "pasar"
      ? avisoDeEntrada({ disponible, automaticos: avisosAutomaticos })
      : avisoInicial({ cambio, citaUtc: afectada.startUtc, disponible, automaticos: avisosAutomaticos });
  const modoDeAviso = avisoElegido ?? preeligido;

  const destino = libres?.find((o) => o.id === destinoId) ?? null;
  const nuevaHora = hueco ? textoDeHueco(hueco) : null;
  const profesionalNombre = que === "pasar" ? (destino?.nombre ?? null) : (reprogramacion?.profesionalNombre ?? null);
  const listoParaAplicar = puedeAplicar({
    que,
    startUtc: hueco?.startUtc ?? null,
    profesionalId: que === "pasar" ? destinoId : null,
    avisoListo: aviso !== null,
    trabajando,
  });

  async function aplicar() {
    if (enCurso.current || !que || !listoParaAplicar) return;
    enCurso.current = true;
    setTrabajando(true);
    setError(null);
    try {
      const cuerpo = cuerpoDeAplicar({
        que,
        startUtc: hueco?.startUtc ?? null,
        profesionalId: que === "pasar" ? destinoId : (reprogramacion?.profesionalId ?? null),
        aviso: modoDeAviso,
      });
      const res = await fetch(`/api/bookings/${afectada.bookingId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cuerpo),
      }).catch(() => null);
      const json = (await res?.json().catch(() => null)) as
        | { aviso?: Parameters<typeof textoDeCambio>[1]["aviso"]; pendienteId?: string | null; error?: { message?: string } }
        | null;
      if (!res?.ok) {
        // Quien estaba libre, o esa hora, ya no lo está: se vuelve a pedir y se elige de nuevo.
        setError(json?.error?.message ?? "No se pudo aplicar el cambio. Intenta de nuevo.");
        setHueco(null);
        setDestinoId(null);
        setVersion((v) => v + 1);
        return;
      }
      const texto = textoDeLoQueSePaso({ que, contactoNombre: afectada.contactoNombre, nuevaHora, profesionalNombre });
      await onResuelta({ texto, nota: textoDeCambio(tipoDeAvisoDe(que), json ?? {}) });
    } finally {
      enCurso.current = false;
      setTrabajando(false);
    }
  }

  return (
    <div className="space-y-3 rounded-md border px-3 py-3">
      <div>
        <p className="text-sm font-semibold">{afectada.contactoNombre}</p>
        <p className="text-xs text-text-3">
          {[afectada.servicioNombre, afectada.label].filter(Boolean).join(" · ")}
        </p>
      </div>

      {nota && <p role="status" className="rounded-sm bg-warning-tint px-3 py-2 text-sm text-warning-text">{nota}</p>}

      {editable && (
        <>
          <fieldset className="space-y-1.5" disabled={trabajando}>
            <legend className="text-xs font-semibold text-text-2">Qué hacer con la cita</legend>
            {opciones.map((opcion) => (
              <label key={opcion.valor} className="flex items-start gap-2.5">
                <input
                  type="radio"
                  name={`que-${afectada.bookingId}`}
                  value={opcion.valor}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                  checked={que === opcion.valor}
                  disabled={!opcion.habilitada}
                  onChange={() => {
                    setQue(opcion.valor);
                    setError(null);
                  }}
                />
                <span className="text-sm font-medium">
                  {opcion.texto}
                  {opcion.nota && <span className="ml-1.5 text-xs font-normal text-text-3">— {opcion.nota}</span>}
                </span>
              </label>
            ))}
          </fieldset>

          {que === "mover" && (
            <div className="rounded-md border">
              <SelectorHorario
                key={`${version}-${conCualquiera}`}
                titulo="Mover a"
                sinHuecos="No hay huecos libres para mover esta cita."
                today={today}
                busy={trabajando}
                elegido={hueco?.startUtc}
                consulta={consultaDeReprogramar({
                  modoProfesional: true,
                  citaId: afectada.bookingId,
                  profesionalId,
                  cualquiera: conCualquiera,
                })}
                onPick={setHueco}
              />
              <p className="px-4 pb-3 text-sm">
                <button
                  type="button"
                  onClick={() => {
                    setConCualquiera((v) => !v);
                    setHueco(null);
                  }}
                  className="rounded font-semibold text-brand-text underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft"
                >
                  {conCualquiera ? "Ver solo las horas de quien la atiende" : `Ver con cualquier ${palabraProfesional}`}
                </button>
              </p>
            </div>
          )}

          {que === "pasar" && libres && libres.length > 0 && (
            <ul className="space-y-1.5" aria-label={`Quién puede atenderla a esa hora`}>
              {libres.map((opcion) => (
                <li key={opcion.id}>
                  <button
                    type="button"
                    data-opcion={opcion.id}
                    aria-pressed={destinoId === opcion.id}
                    disabled={trabajando}
                    onClick={() => setDestinoId(opcion.id)}
                    className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm font-medium transition-colors hover:border-brand hover:bg-brand-tint hover:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft aria-pressed:border-brand aria-pressed:bg-brand-tint aria-pressed:text-brand-text disabled:opacity-50"
                  >
                    {opcion.nombre}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {que && (
            <>
              <OpcionesDeAviso
                nombre={`aviso-${afectada.bookingId}`}
                valor={modoDeAviso}
                aviso={aviso}
                disabled={trabajando}
                onCambio={setAvisoElegido}
              />
              <p data-que-pasara className="text-sm text-text-2">
                {textoDeLoQuePasara({
                  que,
                  contactoNombre: afectada.contactoNombre,
                  label: afectada.label,
                  aviso: modoDeAviso,
                  nuevaHora,
                  profesionalNombre,
                })}
              </p>
            </>
          )}

          {error && (
            <p role="alert" className="rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
              {error}
            </p>
          )}

          <div className="flex justify-end">
            <Button type="button" size="sm" disabled={!listoParaAplicar} onClick={() => void aplicar()}>
              {trabajando ? "Aplicando…" : "Aplicar"}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/** «mar 22 dic, 10:00» */
function textoDeHueco(h: DaySlot): string {
  const d = dayHeading(h.dayIso);
  return `${d.weekday} ${d.day} ${d.month}, ${h.time}`;
}

/** Lo que se muestra en la tarjeta «Resuelta». */
function textoDeLoQueSePaso(c: {
  que: QueHacer;
  contactoNombre: string;
  nuevaHora: string | null;
  profesionalNombre: string | null;
}): string {
  if (c.que === "cancelar") return `Cancelada la cita de ${c.contactoNombre}.`;
  if (c.que === "mover") {
    return `Movida al ${c.nuevaHora ?? "otro horario"}${c.profesionalNombre ? `, con ${c.profesionalNombre}` : ""}.`;
  }
  return `Pasó a ${c.profesionalNombre ?? "otro profesional"}, a la misma hora.`;
}
