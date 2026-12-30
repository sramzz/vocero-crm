"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialogo, pedir } from "@/components/agenda/catalogo-ui";
import { useVocabulario } from "@/components/vocabulario";
import {
  DIAS,
  ETIQUETA_DIA,
  textoCitasFuera,
  textoDeAusencia,
  type AfectadaDto,
  type FranjaDto,
  type SolicitudDto,
} from "@/lib/agenda-profesionales";
import { copiarDia, copiarHorario } from "@/lib/copiar-horario";
import { resultadoDeSolicitud, textoDeRetirar } from "@/lib/resolver-solicitud";
import { enFrase } from "@/lib/vocabulario";
import { cn } from "@/lib/utils";

/**
 * 075 · D1–D4 — El editor del horario de un profesional (plan § 12, mockup K).
 * Una fila por día; en cada una sus franjas: `[inicio] a [fin]`, sede,
 * «Atiende» (todo o solo algunos tipos de cita) y «×». Un turno partido son
 * dos franjas del mismo día; trabajar en dos sedes, dos franjas con sede
 * distinta. Las ausencias se listan y se quitan aquí; se cargan en la vista
 * «Disponibilidad» (078). Quien configura la agenda puede traer el horario de
 * otro o repetir un día en otros (078 · X1, X2): nada se guarda hasta «Guardar».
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
  /** 079 — Los tipos de cita activos que atiende; un servidor viejo no lo manda. */
  servicioIdsAtendidos?: string[];
  /** Solo con `puedo: "propio"`: la cuenta del doctor no lee Ajustes → Sedes. */
  sedes?: Sede[];
};

/** Lo que el horario nuevo deja fuera, a la espera de que quien edita confirme. */
type Confirmacion = { afectadas: AfectadaDto[]; franjas: FranjaDto[] };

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

const enlaceClase = "text-xs text-brand-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

const sinClaves = (filas: FilaFranja[]): FranjaDto[] => filas.map(({ clave: _clave, ...franja }) => franja);

/** Un tipo de cita desactivado, o que esta persona ya no atiende (079), no se muestra ni se vuelve a enviar. */
function soloDeLaLista(franjas: FranjaDto[], servicios: Servicio[]): FranjaDto[] {
  const deLaLista = new Set(servicios.map((s) => s.id));
  return franjas.map((f) => ({ ...f, servicioIds: f.servicioIds?.filter((id) => deLaLista.has(id)) ?? null }));
}

/** 078 · X2 — «Copiar a…»: las franjas de este día reemplazan las de los días marcados. */
function CopiarDia({ dia, onCopiar }: { dia: FranjaDto["dia"]; onCopiar: (destinos: FranjaDto["dia"][]) => void }) {
  const [destinos, setDestinos] = useState<FranjaDto["dia"][] | null>(null);
  if (destinos === null) {
    return (
      <button type="button" aria-label={`Copiar el ${minuscula(dia)} a…`} className={enlaceClase} onClick={() => setDestinos([])}>
        Copiar a…
      </button>
    );
  }
  return (
    <div role="group" aria-label={`Copiar el ${minuscula(dia)} a…`} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      {DIAS.filter((d) => d !== dia).map((d) => (
        <label key={d} className="flex items-center gap-1.5">
          <input
            type="checkbox"
            className="size-4 accent-[var(--brand)]"
            checked={destinos.includes(d)}
            onChange={(e) => setDestinos(e.target.checked ? [...destinos, d] : destinos.filter((x) => x !== d))}
          />
          {ETIQUETA_DIA[d]}
        </label>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={destinos.length === 0}
        onClick={() => {
          onCopiar(destinos);
          setDestinos(null);
        }}
      >
        Copiar
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setDestinos(null)}>
        Cancelar
      </Button>
    </div>
  );
}

export function HorarioProfesional({ profesionalId }: { profesionalId: string }) {
  const { servicio } = useVocabulario();
  const [horario, setHorario] = useState<Horario | null>(null);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [filas, setFilas] = useState<FilaFranja[]>([]);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null);
  const [errorConfirmar, setErrorConfirmar] = useState<string | null>(null);
  const [errorAusencia, setErrorAusencia] = useState<string | null>(null);
  const [quitando, setQuitando] = useState<string | null>(null);
  /** T53c — «Retirar solicitud»: una sola petición a la vez. */
  const [retirando, setRetirando] = useState(false);
  const retirandoRef = useRef(false);
  const [errorRetiro, setErrorRetiro] = useState<string | null>(null);
  /** De quién se puede copiar el horario (X1); vacío para la cuenta de un doctor, que no lee el de otro. */
  const [otros, setOtros] = useState<{ id: string; nombre: string }[]>([]);
  const [copiando, setCopiando] = useState(false);
  const [resultadoCopia, setResultadoCopia] = useState<{ texto: string; error: boolean } | null>(null);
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
    // 079 — «Solo algunos» lista solo lo que esta persona atiende.
    const atendidos = h.json.servicioIdsAtendidos;
    const suyos = atendidos ? sv.json.servicios.filter((s) => atendidos.includes(s.id)) : sv.json.servicios;
    setServicios(suyos);
    setFilas(conClaves(soloDeLaLista(h.json.franjas, suyos)));
  }, [rutaFranjas, servicio.varios, conClaves]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const puedeCopiar = horario?.puedo === "directo";
  useEffect(() => {
    if (!puedeCopiar) return;
    // Sin la lista, el editor sigue sirviendo: solo no se ofrece copiar.
    void pedir<{ profesionales: { id: string; nombre: string }[] }>("/api/agenda/profesionales").then(
      (r) => r.ok && setOtros(r.json.profesionales.filter((p) => p.id !== profesionalId))
    );
  }, [puedeCopiar, profesionalId]);

  /** X1 — Trae el horario de otro al formulario. Si no se puede leer, se dice y nada cambia. */
  async function copiarDe(otroId: string) {
    setResultadoCopia(null);
    setAviso(null);
    setCopiando(true);
    const r = await pedir<Horario>(
      `/api/agenda/profesionales/${encodeURIComponent(otroId)}/franjas`, "GET", undefined, "No se pudo copiar el horario"
    );
    setCopiando(false);
    if (!r.ok) return setResultadoCopia({ texto: r.message, error: true });
    const { franjas, fuera } = copiarHorario(r.json.franjas, sedes.map((s) => s.id));
    setFilas(conClaves(soloDeLaLista(franjas, servicios)));
    const omitidas =
      fuera === 0 ? "" : ` Se ${fuera === 1 ? "dejó fuera 1 franja" : `dejaron fuera ${fuera} franjas`} de sedes que no configuras.`;
    setResultadoCopia({ texto: `Horario copiado de ${r.json.profesional.nombre}: revísalo y guarda.${omitidas}`, error: false });
  }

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
    return { franjas: ordenar(sinClaves(filas)) };
  }

  /** «Guardar»: primero se mira qué citas deja fuera; si ninguna, se guarda. */
  async function guardar() {
    setErrorGuardar(null);
    setAviso(null);
    setResultadoCopia(null);
    const preparado = franjasParaEnviar();
    if ("error" in preparado) return setErrorGuardar(preparado.error);
    setGuardando(true);
    const simulado = await pedir<{ afectadas: AfectadaDto[] }>(
      `${rutaFranjas}?simular=1`,
      "PUT",
      { franjas: preparado.franjas },
      "No se pudo revisar el horario"
    );
    if (!simulado.ok) {
      setGuardando(false);
      return setErrorGuardar(simulado.message);
    }
    if (simulado.json.afectadas.length > 0) {
      setGuardando(false);
      setErrorConfirmar(null);
      return setConfirmacion({ afectadas: simulado.json.afectadas, franjas: preparado.franjas });
    }
    await enviar(preparado.franjas, false);
  }

  /** El `PUT` de verdad: 200 aplica; 202 lo deja como solicitud. */
  async function enviar(franjas: FranjaDto[], desdeConfirmacion: boolean) {
    setGuardando(true);
    const r = await pedir(rutaFranjas, "PUT", { franjas }, "No se pudo guardar el horario");
    if (!r.ok) {
      setGuardando(false);
      return desdeConfirmacion ? setErrorConfirmar(r.message) : setErrorGuardar(r.message);
    }
    setConfirmacion(null);
    const encolado =
      horario?.puedo === "directo"
        ? "Quedó en Pendientes: resuelve las citas para aplicar el cambio."
        : "Se envió al supervisor: el cambio se aplica cuando resuelva las citas.";
    setAviso(r.status === 202 ? encolado : "Horario guardado.");
    await cargar();
    setGuardando(false);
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
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 id="horario-semana" className="text-sm font-semibold">Horario de la semana</h4>
          {puedeCopiar && !soloLectura && otros.length > 0 && (
            <select
              aria-label="Copiar horario de…"
              className={cn(selectClase, "max-w-full")}
              value=""
              disabled={copiando || guardando}
              onChange={(e) => void copiarDe(e.target.value)}
            >
              <option value="" disabled>{copiando ? "Copiando…" : "Copiar horario de…"}</option>
              {otros.map((p) => (
                <option key={p.id} value={p.id}>{p.nombre}</option>
              ))}
            </select>
          )}
        </div>
        {resultadoCopia && (
          <p role={resultadoCopia.error ? "alert" : "status"} className={cn("text-sm", resultadoCopia.error ? "text-destructive" : "text-text-2")}>
            {resultadoCopia.texto}
          </p>
        )}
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
                              <p className="text-xs text-text-3">{`No atiende ningún ${enFrase(servicio.uno)} todavía.`}</p>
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
                  <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                    <button type="button" aria-label={`+ otra franja del ${minuscula(dia)}`} className={enlaceClase} onClick={() => agregar(dia)}>
                      + otra franja
                    </button>
                    {puedeCopiar && !soloLectura && delDia.length > 0 && (
                      <CopiarDia
                        dia={dia}
                        onCopiar={(destinos) => setFilas((previas) => conClaves(copiarDia(sinClaves(previas), dia, destinos)))}
                      />
                    )}
                  </div>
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
          {guardando && !confirmacion ? "Guardando…" : "Guardar"}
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

        {errorAusencia && (
          <p role="alert" className="text-sm text-destructive">
            {errorAusencia}
          </p>
        )}
        {/* 078 · U4 — Las ausencias se cargan en la vista «Disponibilidad»: un solo formulario. */}
        <div className="flex justify-end">
          <Link
            href={`/bookings/disponibilidad?${new URLSearchParams({ profesional: profesionalId, accion: "no-atiende" })}`}
            className={buttonVariants({ variant: "outline" })}
          >
            Agregar ausencia
          </Link>
        </div>
      </section>

      <Dialogo
        abierto={confirmacion !== null}
        nombre={confirmacion ? textoCitasFuera(confirmacion.afectadas.length) : "Citas fuera del nuevo horario"}
        onCerrar={() => setConfirmacion(null)}
      >
        {confirmacion && (
          <div className="space-y-4">
            <h4 className="font-semibold">{textoCitasFuera(confirmacion.afectadas.length)}</h4>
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
              <Button type="button" disabled={guardando} onClick={() => void enviar(confirmacion.franjas, true)}>
                {guardando ? "Enviando…" : horario.puedo === "directo" ? "Continuar" : "Enviar al supervisor"}
              </Button>
            </div>
          </div>
        )}
      </Dialogo>
    </div>
  );
}
