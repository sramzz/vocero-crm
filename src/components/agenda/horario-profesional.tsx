"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialogo, pedir } from "@/components/agenda/catalogo-ui";
import { useVocabulario } from "@/components/vocabulario";
import {
  DIAS,
  ETIQUETA_DIA,
  rangoDeAusencia,
  textoCitasEnAusencia,
  textoCitasFuera,
  textoDeAusencia,
  type AfectadaDto,
  type FranjaDto,
  type SolicitudDto,
} from "@/lib/agenda-profesionales";
import { resultadoDeSolicitud, textoDeRetirar } from "@/lib/resolver-solicitud";
import { zonedWallClockToUtc } from "@/lib/time/slots";
import { enFrase } from "@/lib/vocabulario";
import { cn } from "@/lib/utils";

/**
 * 075 · D1–D4 — El editor del horario de un profesional (plan § 12, mockup K).
 * Una fila por día; en cada una sus franjas: `[inicio] a [fin]`, sede,
 * «Atiende» (todo o solo algunos tipos de cita) y «×». Un turno partido son
 * dos franjas del mismo día; trabajar en dos sedes, dos franjas con sede
 * distinta.
 */

type Sede = { id: string; nombre: string };
type Servicio = { id: string; nombre: string };
type FueraDelHorario = { dia: FranjaDto["dia"]; inicio: string; fin: string };

/** Una ausencia por venir (contrato § 2.3): un rango de instantes UTC. */
type Ausencia = { id: string; desdeUtc: string; hastaUtc: string; motivo: string | null };

/** Lo que devuelve `GET /api/agenda/profesionales/{id}/franjas` (contrato § 2.3). */
type Horario = {
  profesional: { id: string; nombre: string };
  franjas: FranjaDto[];
  ausencias: Ausencia[];
  solicitud: SolicitudDto | null;
  fueraDelHorarioDelNegocio: FueraDelHorario[];
  timezone: string;
  puedo: "directo" | "propio";
  /** Solo con `puedo: "propio"`: la cuenta del doctor no lee Ajustes → Sedes. */
  sedes?: Sede[];
};

/** Lo que se va a enviar al servidor: el horario entero o una ausencia. */
type Envio =
  | { tipo: "horario"; franjas: FranjaDto[] }
  | { tipo: "ausencia"; cuerpo: { profesionalId: string; desdeUtc: string; hastaUtc: string; motivo: string | null } };

/** Lo que el cambio deja sin horario, a la espera de que quien edita confirme. */
type Confirmacion = { afectadas: AfectadaDto[]; envio: Envio };

/** Una franja en pantalla: lleva una clave propia para que quitar una no mueva los campos de las demás. */
type FilaFranja = FranjaDto & { clave: number };

const minuscula = (dia: FranjaDto["dia"]) => enFrase(ETIQUETA_DIA[dia]);

/** Por día y, dentro del día, por hora de inicio. */
function ordenar(franjas: FranjaDto[]): FranjaDto[] {
  return [...franjas].sort(
    (a, b) => DIAS.indexOf(a.dia) - DIAS.indexOf(b.dia) || a.inicio.localeCompare(b.inicio)
  );
}

/** «HH:mm» + horas, sin pasar de 23:55. */
function sumarHoras(hhmm: string, horas: number): string {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  const total = Math.min(h * 60 + m + horas * 60, 23 * 60 + 55);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

const selectClase =
  "h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:cursor-not-allowed disabled:opacity-50";
const horaClase =
  "h-9 w-[6.5rem] rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:cursor-not-allowed disabled:opacity-50";

export function HorarioProfesional({ profesionalId }: { profesionalId: string }) {
  const { servicio } = useVocabulario();
  const [horario, setHorario] = useState<Horario | null>(null);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [filas, setFilas] = useState<FilaFranja[]>([]);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [enCurso, setEnCurso] = useState<Envio["tipo"] | null>(null);
  const guardando = enCurso !== null;
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null);
  const [errorConfirmar, setErrorConfirmar] = useState<string | null>(null);
  const [fecha, setFecha] = useState("");
  const [hastaDia, setHastaDia] = useState("");
  const [todoElDia, setTodoElDia] = useState(false);
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [motivo, setMotivo] = useState("");
  const [errorAusencia, setErrorAusencia] = useState<string | null>(null);
  const [avisoAusencia, setAvisoAusencia] = useState<string | null>(null);
  const [quitando, setQuitando] = useState<string | null>(null);
  /** T53c — «Retirar solicitud»: una sola petición a la vez. */
  const [retirando, setRetirando] = useState(false);
  const retirandoRef = useRef(false);
  const [errorRetiro, setErrorRetiro] = useState<string | null>(null);
  const clave = useRef(0);
  const rutaFranjas = `/api/agenda/profesionales/${encodeURIComponent(profesionalId)}/franjas`;

  const conClaves = useCallback((franjas: FranjaDto[]): FilaFranja[] => {
    return ordenar(franjas).map((f) => ({ ...f, clave: clave.current++ }));
  }, []);

  const cargar = useCallback(async () => {
    const [h, sv] = await Promise.all([
      pedir<Horario>(rutaFranjas, "GET", undefined, "No se pudo cargar el horario"),
      pedir<{ servicios: Servicio[] }>("/api/agenda/servicios", "GET", undefined, `No se pudieron cargar los ${enFrase(servicio.varios)}`),
    ]);
    if (!h.ok) return setErrorCarga(h.message);
    if (!sv.ok) return setErrorCarga(sv.message);
    // Quien edita lo suyo recibe las sedes con el horario; quien configura las lee de Ajustes → Sedes.
    const s = h.json.sedes
      ? { ok: true as const, json: { sedes: h.json.sedes } }
      : await pedir<{ sedes: Sede[] }>("/api/settings/sedes", "GET", undefined, "No se pudieron cargar las sedes");
    if (!s.ok) return setErrorCarga(s.message);
    setErrorCarga(null);
    setHorario(h.json);
    setSedes(s.json.sedes);
    setServicios(sv.json.servicios);
    // Un tipo de cita desactivado ya no se ofrece: no se muestra ni se vuelve a enviar.
    const activos = new Set(sv.json.servicios.map((x) => x.id));
    setFilas(
      conClaves(
        h.json.franjas.map((f) => ({
          ...f,
          servicioIds: f.servicioIds === null ? null : f.servicioIds.filter((id) => activos.has(id)),
        }))
      )
    );
  }, [rutaFranjas, servicio.varios, conClaves]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function cambiar(claveFila: number, cambio: Partial<FranjaDto>) {
    setFilas((previas) => previas.map((f) => (f.clave === claveFila ? { ...f, ...cambio } : f)));
  }

  function quitar(claveFila: number) {
    setFilas((previas) => previas.filter((f) => f.clave !== claveFila));
  }

  function agregar(dia: FranjaDto["dia"]) {
    setFilas((previas) => {
      const delDia = previas.filter((f) => f.dia === dia);
      const ultima = delDia[delDia.length - 1];
      const inicio = ultima ? ultima.fin : "08:00";
      const nueva: FilaFranja = {
        clave: clave.current++,
        dia,
        inicio,
        fin: sumarHoras(inicio, 4),
        sedeId: ultima?.sedeId ?? previas[previas.length - 1]?.sedeId ?? sedes[0]?.id ?? "",
        servicioIds: null,
      };
      return [...previas, nueva];
    });
  }

  function marcarServicio(claveFila: number, servicioId: string, marcado: boolean) {
    setFilas((previas) =>
      previas.map((f) => {
        if (f.clave !== claveFila) return f;
        const actuales = new Set(f.servicioIds ?? []);
        if (marcado) actuales.add(servicioId);
        else actuales.delete(servicioId);
        return { ...f, servicioIds: [...actuales] };
      })
    );
  }

  /** Las franjas en pantalla como las espera el servidor, o la frase de lo que falta. */
  function franjasParaEnviar(): { franjas: FranjaDto[] } | { error: string } {
    for (const dia of DIAS) {
      const delDia = filas.filter((f) => f.dia === dia);
      for (const [i, f] of delDia.entries()) {
        if (f.servicioIds !== null && f.servicioIds.length === 0) {
          return {
            error: `Elige al menos un ${enFrase(servicio.uno)} en ${enFrase(ETIQUETA_DIA[dia])}, franja ${i + 1}, o deja «Todo».`,
          };
        }
      }
    }
    return { franjas: ordenar(filas.map(({ clave: _clave, ...franja }) => franja)) };
  }

  /** «Guardar»: primero se mira qué citas deja fuera; si ninguna, se guarda. */
  async function guardar() {
    setErrorGuardar(null);
    setAviso(null);
    const preparado = franjasParaEnviar();
    if ("error" in preparado) return setErrorGuardar(preparado.error);
    setEnCurso("horario");
    const simulado = await pedir<{ afectadas: AfectadaDto[] }>(
      `${rutaFranjas}?simular=1`,
      "PUT",
      { franjas: preparado.franjas },
      "No se pudo revisar el horario"
    );
    if (!simulado.ok) {
      setEnCurso(null);
      return setErrorGuardar(simulado.message);
    }
    if (simulado.json.afectadas.length > 0) {
      setEnCurso(null);
      setErrorConfirmar(null);
      return setConfirmacion({
        afectadas: simulado.json.afectadas,
        envio: { tipo: "horario", franjas: preparado.franjas },
      });
    }
    await enviar({ tipo: "horario", franjas: preparado.franjas }, false);
  }

  /** El `PUT` (horario) o el `POST` (ausencia) de verdad: 200 aplica; 202 lo deja como solicitud. */
  async function enviar(envio: Envio, desdeConfirmacion: boolean) {
    const esHorario = envio.tipo === "horario";
    setEnCurso(envio.tipo);
    const r = esHorario
      ? await pedir(rutaFranjas, "PUT", { franjas: envio.franjas }, "No se pudo guardar el horario")
      : await pedir("/api/agenda/ausencias", "POST", envio.cuerpo, "No se pudo guardar la ausencia");
    if (!r.ok) {
      setEnCurso(null);
      if (desdeConfirmacion) return setErrorConfirmar(r.message);
      return esHorario ? setErrorGuardar(r.message) : setErrorAusencia(r.message);
    }
    setConfirmacion(null);
    const encolado =
      horario?.puedo === "directo"
        ? "Quedó en Pendientes: resuelve las citas para aplicar el cambio."
        : "Se envió al supervisor: el cambio se aplica cuando resuelva las citas.";
    if (esHorario) {
      setAviso(r.status === 202 ? encolado : "Horario guardado.");
    } else {
      setAvisoAusencia(r.status === 202 ? encolado : "Ausencia guardada.");
      setFecha("");
      setHastaDia("");
      setTodoElDia(false);
      setDesde("");
      setHasta("");
      setMotivo("");
    }
    await cargar();
    setEnCurso(null);
  }

  /** «Guardar ausencia»: convierte la fecha y las horas a UTC y revisa antes qué citas toca. */
  async function guardarAusencia() {
    if (!horario) return;
    setErrorAusencia(null);
    setAvisoAusencia(null);
    const rango = rangoDeAusencia({ fecha, hastaDia, todoElDia, desde, hasta });
    if (!rango.ok) return setErrorAusencia(rango.error);
    const inicio = zonedWallClockToUtc(rango.desde.dia, rango.desde.hora, horario.timezone);
    const fin = zonedWallClockToUtc(rango.hasta.dia, rango.hasta.hora, horario.timezone);
    if (!inicio || !fin) return setErrorAusencia("La fecha o la hora no es válida.");
    const cuerpo = {
      profesionalId,
      desdeUtc: inicio.toISOString(),
      hastaUtc: fin.toISOString(),
      motivo: motivo.trim() || null,
    };
    setEnCurso("ausencia");
    const simulado = await pedir<{ afectadas: AfectadaDto[] }>(
      "/api/agenda/ausencias?simular=1",
      "POST",
      cuerpo,
      "No se pudo revisar la ausencia"
    );
    if (!simulado.ok) {
      setEnCurso(null);
      return setErrorAusencia(simulado.message);
    }
    if (simulado.json.afectadas.length > 0) {
      setEnCurso(null);
      setErrorConfirmar(null);
      return setConfirmacion({ afectadas: simulado.json.afectadas, envio: { tipo: "ausencia", cuerpo } });
    }
    await enviar({ tipo: "ausencia", cuerpo }, false);
  }

  /**
   * T53c — «Retirar solicitud»: anula la solicitud pendiente (el horario no cambia). Si otra persona
   * ya la resolvió, o el servidor dice que no, se dice y se vuelve a leer el horario.
   */
  async function retirarSolicitud(id: string) {
    if (retirandoRef.current) return;
    retirandoRef.current = true;
    setRetirando(true);
    setErrorRetiro(null);
    try {
      const r = await pedir(
        `/api/agenda/solicitudes/${encodeURIComponent(id)}`,
        "PATCH",
        { accion: "retirar" },
        "No se pudo retirar la solicitud"
      );
      const resultado = resultadoDeSolicitud(r.status === 0 ? null : r.status, r.json, "retirar");
      if (resultado.tipo === "hecho") {
        setAviso("Solicitud retirada: el horario sigue como estaba.");
        await cargar();
        return;
      }
      setErrorRetiro(resultado.mensaje);
      // Otra persona la resolvió: lo que se ve debe ser lo que hay.
      if (resultado.tipo === "ya_resuelta") await cargar();
    } finally {
      retirandoRef.current = false;
      setRetirando(false);
    }
  }

  async function quitarAusencia(id: string) {
    setErrorAusencia(null);
    setAvisoAusencia(null);
    setQuitando(id);
    const r = await pedir(`/api/agenda/ausencias/${encodeURIComponent(id)}`, "DELETE", undefined, "No se pudo quitar la ausencia");
    if (!r.ok) setErrorAusencia(r.message);
    else await cargar();
    setQuitando(null);
  }

  if (errorCarga && !horario) {
    return (
      <div role="alert" className="space-y-3 rounded-lg border bg-card p-4 text-sm">
        <p className="text-destructive">{errorCarga}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>
          Reintentar
        </Button>
      </div>
    );
  }
  if (!horario) return <p className="text-sm text-text-3">Cargando…</p>;

  // Con una sola sede el campo sobra; si una franja ya está en otra que quien edita no ve, se muestra.
  const solicitud = horario.solicitud;
  const soloLectura = solicitud !== null;
  // El aviso de una ausencia cuenta citas que caen en ella; el de un horario, citas que quedan fuera.
  const avisoDeCitas = (c: Confirmacion) =>
    c.envio.tipo === "ausencia" ? textoCitasEnAusencia(c.afectadas.length) : textoCitasFuera(c.afectadas.length);
  const mostrarSede = sedes.length > 1 || filas.some((f) => !sedes.some((s) => s.id === f.sedeId));

  return (
    <div className="space-y-4">
      {errorCarga && (
        <p role="alert" className="text-sm text-destructive">
          {errorCarga}
        </p>
      )}

      {solicitud && (
        <div role="status" className="space-y-2 rounded-lg border border-brand-soft bg-brand-tint p-3 text-sm text-brand-text">
          <p className="font-medium">Cambio pendiente del supervisor</p>
          <p>{solicitud.resumen}</p>
          {solicitud.puedoRetirar && (
            <>
              <p className="text-xs">{textoDeRetirar()}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={retirando}
                onClick={() => void retirarSolicitud(solicitud.id)}
              >
                {retirando ? "Retirando…" : "Retirar solicitud"}
              </Button>
            </>
          )}
          {errorRetiro && (
            <p role="alert" className="rounded-sm bg-danger-tint px-3 py-2 text-danger-text">
              {errorRetiro}
            </p>
          )}
        </div>
      )}

      {horario.fueraDelHorarioDelNegocio.length > 0 && (
        <div role="status" className="rounded-lg border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
          <p className="font-medium">Hay horas fuera del horario de atención: no se ofrecerán.</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {horario.fueraDelHorarioDelNegocio.map((t) => (
              <li key={`${t.dia}-${t.inicio}-${t.fin}`}>
                {`${ETIQUETA_DIA[t.dia]} de ${t.inicio} a ${t.fin}`}
              </li>
            ))}
          </ul>
        </div>
      )}

      <section className="space-y-1 rounded-lg border bg-card p-4">
        <h4 id="horario-semana" className="mb-2 text-sm font-semibold">Horario de la semana</h4>
        <fieldset
          aria-labelledby="horario-semana"
          disabled={soloLectura || guardando}
          className="m-0 min-w-0 divide-y border-0 p-0"
        >
          {DIAS.map((dia) => {
            const delDia = filas.filter((f) => f.dia === dia);
            return (
              <div
                key={dia}
                role="group"
                aria-label={ETIQUETA_DIA[dia]}
                className="grid gap-2 py-3 sm:grid-cols-[7rem_minmax(0,1fr)]"
              >
                <p className="text-sm font-medium sm:pt-2">{ETIQUETA_DIA[dia]}</p>
                <div className="min-w-0 space-y-2">
                  {delDia.length === 0 && <p className="text-sm text-text-3 sm:pt-2">No atiende</p>}
                  {delDia.map((f, i) => {
                    const nombre = `${ETIQUETA_DIA[dia]}, franja ${i + 1}`;
                    const soloAlgunos = f.servicioIds !== null;
                    return (
                      <div key={f.clave} role="group" aria-label={nombre} className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="time"
                            step={300}
                            aria-label={`${nombre}: inicio`}
                            className={horaClase}
                            value={f.inicio}
                            onChange={(e) => cambiar(f.clave, { inicio: e.target.value })}
                          />
                          <span aria-hidden className="text-text-3">a</span>
                          <input
                            type="time"
                            step={300}
                            aria-label={`${nombre}: fin`}
                            className={horaClase}
                            value={f.fin}
                            onChange={(e) => cambiar(f.clave, { fin: e.target.value })}
                          />
                          {mostrarSede && (
                            <select
                              aria-label={`${nombre}: sede`}
                              className={cn(selectClase, "max-w-[11rem]")}
                              value={f.sedeId}
                              onChange={(e) => cambiar(f.clave, { sedeId: e.target.value })}
                            >
                              {!sedes.some((s) => s.id === f.sedeId) && <option value={f.sedeId}>Otra sede</option>}
                              {sedes.map((s) => (
                                <option key={s.id} value={s.id}>{s.nombre}</option>
                              ))}
                            </select>
                          )}
                          <span className="flex items-center gap-1.5">
                            <span aria-hidden className="text-xs text-text-3">Atiende</span>
                            <select
                              aria-label={`${nombre}: Atiende`}
                              className={selectClase}
                              value={soloAlgunos ? "algunos" : "todo"}
                              onChange={(e) =>
                                cambiar(f.clave, { servicioIds: e.target.value === "algunos" ? [] : null })
                              }
                            >
                              <option value="todo">Todo</option>
                              <option value="algunos">Solo algunos…</option>
                            </select>
                          </span>
                          <button
                            type="button"
                            aria-label={`Quitar franja ${i + 1} del ${minuscula(dia)}`}
                            className="inline-flex size-9 items-center justify-center rounded-md text-lg text-text-3 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => quitar(f.clave)}
                          >
                            ×
                          </button>
                        </div>
                        {soloAlgunos && (
                          <div className="flex flex-wrap gap-x-4 gap-y-1 pl-0.5">
                            {servicios.length === 0 && (
                              <p className="text-xs text-text-3">{`Todavía no hay ${enFrase(servicio.varios)}.`}</p>
                            )}
                            {servicios.map((s) => (
                              <label key={s.id} className="flex items-center gap-1.5 text-sm">
                                <input
                                  type="checkbox"
                                  className="size-4 accent-[var(--brand)]"
                                  checked={(f.servicioIds ?? []).includes(s.id)}
                                  onChange={(e) => marcarServicio(f.clave, s.id, e.target.checked)}
                                />
                                {s.nombre}
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    aria-label={`+ otra franja del ${minuscula(dia)}`}
                    className="text-xs text-brand-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => agregar(dia)}
                  >
                    + otra franja
                  </button>
                </div>
              </div>
            );
          })}
        </fieldset>
      </section>

      {errorGuardar && (
        <p role="alert" className="text-sm text-destructive">
          {errorGuardar}
        </p>
      )}
      {aviso && (
        <p role="status" className="text-sm text-text-2">
          {aviso}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="button" disabled={soloLectura || guardando} onClick={() => void guardar()}>
          {enCurso === "horario" && !confirmacion ? "Guardando…" : "Guardar"}
        </Button>
      </div>

      <section aria-labelledby="no-atiende" className="space-y-3 rounded-lg border bg-card p-4">
        <h4 id="no-atiende" className="text-sm font-semibold">No atiende</h4>
        {horario.ausencias.length === 0 ? (
          <p className="text-sm text-text-3">No hay ausencias por venir.</p>
        ) : (
          <ul aria-label="Ausencias por venir" className="space-y-1.5">
            {horario.ausencias.map((a) => {
              const cuando = textoDeAusencia(a.desdeUtc, a.hastaUtc, horario.timezone);
              return (
                <li
                  key={a.id}
                  aria-label={`Ausencia: ${cuando}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
                >
                  <span className="min-w-0">
                    <span className="font-medium">{cuando}</span>
                    {a.motivo && <span className="text-text-2">{` · ${a.motivo}`}</span>}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={quitando !== null || guardando}
                    onClick={() => void quitarAusencia(a.id)}
                  >
                    Quitar
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        <fieldset disabled={soloLectura || guardando} className="m-0 min-w-0 space-y-3 border-0 p-0">
          <legend className="sr-only">Nueva ausencia</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ausencia-fecha">Fecha</Label>
              <Input id="ausencia-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm sm:self-end sm:pb-2">
              <input
                type="checkbox"
                className="size-4 accent-[var(--brand)]"
                checked={todoElDia}
                onChange={(e) => setTodoElDia(e.target.checked)}
              />
              Todo el día
            </label>
            <div className="space-y-1.5">
              <Label htmlFor="ausencia-hasta-dia">Hasta el día</Label>
              <Input id="ausencia-hasta-dia" type="date" value={hastaDia} onChange={(e) => setHastaDia(e.target.value)} />
            </div>
            <p className="text-xs text-text-3 sm:self-end sm:pb-2">Opcional: vacío es solo ese día.</p>
            <div className="space-y-1.5">
              <Label htmlFor="ausencia-desde">Desde</Label>
              <Input
                id="ausencia-desde"
                type="time"
                step={300}
                disabled={todoElDia}
                value={desde}
                onChange={(e) => setDesde(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ausencia-hasta">Hasta</Label>
              <Input
                id="ausencia-hasta"
                type="time"
                step={300}
                disabled={todoElDia}
                value={hasta}
                onChange={(e) => setHasta(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ausencia-motivo">Motivo</Label>
            <Input id="ausencia-motivo" maxLength={200} value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </div>
        </fieldset>
        {errorAusencia && (
          <p role="alert" className="text-sm text-destructive">
            {errorAusencia}
          </p>
        )}
        {avisoAusencia && (
          <p role="status" className="text-sm text-text-2">
            {avisoAusencia}
          </p>
        )}
        <div className="flex justify-end">
          <Button type="button" variant="outline" disabled={soloLectura || guardando} onClick={() => void guardarAusencia()}>
            {enCurso === "ausencia" && !confirmacion ? "Guardando…" : "Guardar ausencia"}
          </Button>
        </div>
      </section>

      <Dialogo
        abierto={confirmacion !== null}
        nombre={confirmacion ? avisoDeCitas(confirmacion) : "Citas fuera del nuevo horario"}
        onCerrar={() => setConfirmacion(null)}
      >
        {confirmacion && (
          <div className="space-y-4">
            <h4 className="font-semibold">{avisoDeCitas(confirmacion)}</h4>
            <ul className="max-h-60 space-y-1.5 overflow-y-auto text-sm">
              {confirmacion.afectadas.map((a) => (
                <li key={a.bookingId} className="rounded-md border px-3 py-2">
                  <span className="font-medium">{a.label}</span>
                  <span className="text-text-2">{` · ${a.contactoNombre}${a.servicioNombre ? ` · ${a.servicioNombre}` : ""}`}</span>
                </li>
              ))}
            </ul>
            <p className="text-sm text-text-2">
              {horario.puedo === "directo"
                ? "Si continúas, el cambio queda en Pendientes hasta que resuelvas cada cita."
                : "Si lo envías, el supervisor decide qué hacer con cada cita."}
            </p>
            {errorConfirmar && (
              <p role="alert" className="text-sm text-destructive">
                {errorConfirmar}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" disabled={guardando} onClick={() => setConfirmacion(null)}>
                Cancelar
              </Button>
              <Button type="button" disabled={guardando} onClick={() => void enviar(confirmacion.envio, true)}>
                {guardando ? "Enviando…" : horario.puedo === "directo" ? "Continuar" : "Enviar al supervisor"}
              </Button>
            </div>
          </div>
        )}
      </Dialogo>
    </div>
  );
}
