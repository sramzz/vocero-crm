"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { pedir } from "@/components/agenda/catalogo-ui";
import type { Disponibilidad } from "@/components/agenda/disponibilidad/disponibilidad-client";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useVocabulario } from "@/components/vocabulario";
import { ETIQUETA_DIA, type AfectadaDto } from "@/lib/agenda-profesionales";
import { diasDeAusencia, loDelDia } from "@/lib/calendario-disponibilidad";
import {
  diaCorto,
  diaLargo,
  LIMITES_078,
  validarRangos,
  type DiaEvaluado,
  type FestivoDto,
  type Rango,
  type SerieFechaDto,
} from "@/lib/disponibilidad-fechas";
import {
  cosasDelDia,
  fraseDeFestivos,
  fraseDeOmitidos,
  fraseDeSalaOcupada,
  type CambioAplicado,
  type CamposDeFechas,
  type CosaDelDia,
} from "@/lib/formulario-fechas";
import { weekdayKeyOfDate } from "@/lib/time/calendar";
import { addDaysISO, WEEKDAYS } from "@/lib/time/slots";
import { cn } from "@/lib/utils";
import type { GuardadoFechas, QuitadoFechas } from "@/server/agenda/profesionales/fechas";

/**
 * 078 — El único formulario de la vista «Disponibilidad» (plan § 9). Cada cambio
 * se simula en el servidor (`?simular=1`): él decide qué día entra, qué
 * consultorio está libre y qué citas quedan por fuera; aquí solo se pinta.
 */

/** Con qué se abre. Los días van aparte: son los elegidos en el calendario. */
export type Apertura =
  | { modo: "crear" | "copiar"; campos: CamposDeFechas }
  /** `toda`: abre en «Toda la serie» / «Los N días» en vez de «Solo este día». */
  | { modo: "editar"; campos: CosaDelDia; toda: boolean };

/** Una repetición semanal, tal como la edita el formulario. */
type Regla = NonNullable<GuardadoFechas["repetir"]>;

/** Lo que responde `?simular=1` (contrato § 2.3). */
type Simulacion = {
  dias: DiaEvaluado[];
  guardables: number;
  salas: { id: string; nombre: string; libres: number; de: number; ocupados: string[]; motivos: string[] }[];
  afectadas: AfectadaDto[];
  frase: string | null;
  nota: string;
};

/** Cómo terminó: aplicado (se puede deshacer) o en Pendientes. `notas`: lo que no entró o cambió. */
export type Hecho =
  | { estado: "aplicado"; cambio: CambioAplicado; notas: string[] }
  | { estado: "pendiente" }
  | { estado: "retirada" };

export const RUTA = "/api/agenda/disponibilidad/fechas";
const ESPERA_DE_SIMULACION_MS = 250;
/** Hasta cuántas fichas de día se ven. */
const FICHAS = 8;

const horaClase =
  "h-9 w-[6.75rem] rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";
/** «Hasta» de una repetición nueva: cuatro semanas, para no cargar un año sin querer. */
const DIAS_DE_REPETICION = 28;

const selectClase =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";

/** Los campos de un formulario nuevo para ese día: la mañana del negocio y cualquiera libre. */
export function camposNuevos(datos: Disponibilidad, dia: string | null, clase: CamposDeFechas["clase"] = "atiende"): CamposDeFechas {
  const abre = (dia ? datos.weeklyHours[weekdayKeyOfDate(dia)] : undefined)?.[0] ?? { start: "08:00", end: "18:00" };
  const cuatroHoras = `${String(Math.min(Number(abre.start.slice(0, 2)) + 4, 23)).padStart(2, "0")}${abre.start.slice(2)}`;
  return {
    clase,
    rangos: [{ inicio: abre.start, fin: cuatroHoras < abre.end ? cuatroHoras : abre.end }],
    todoElDia: clase === "no_atiende",
    motivo: null,
    sedeId: sedeHabitual(datos),
    salaId: null,
  };
}

/** Donde atiende: la de sus fechas, la de su semana o la primera que se puede usar. */
function sedeHabitual({ sedes, fechas, semanal }: Disponibilidad): string | null {
  const suya = [...[...fechas].reverse(), ...semanal].map((f) => f.sedeId)
    .find((id) => sedes.some((s) => s.id === id));
  return suya ?? sedes[0]?.id ?? null;
}

/** Un día: lo único que tiene, para editar; si no tiene nada o tiene varias cosas, un formulario nuevo. */
export function aperturaDelDia(datos: Disponibilidad, dia: string): { apertura: Apertura; dias: string[] } {
  const [cosa, otra] = cosasDelDia(dia, datos);
  if (!cosa || otra) return { apertura: { modo: "crear", campos: camposNuevos(datos, dia) }, dias: [dia] };
  return { apertura: { modo: "editar", campos: cosa, toda: false }, dias: cosa.dias };
}

/** Los días por venir de un grupo sin repetición, también los que no están a la vista. */
async function diasDelGrupo(datos: Disponibilidad, serie: SerieFechaDto): Promise<string[] | null> {
  const dias = new Set<string>();
  for (let desde = [serie.desde, addDaysISO(datos.hoy, 1)].sort().at(-1)!; desde <= serie.hasta;) {
    const hasta = [serie.hasta, addDaysISO(desde, LIMITES_078.diasDeVista - 1)].sort()[0]!;
    const consulta = new URLSearchParams({ profesionalId: datos.profesional.id, from: desde, to: hasta });
    const r = await pedir<Disponibilidad>(`/api/agenda/disponibilidad?${consulta}`);
    if (!r.ok) return null;
    for (const f of r.json.fechas) if (f.serieId === serie.id) dias.add(f.fecha);
    for (const a of r.json.ausencias) if (a.serieId === serie.id) diasDeAusencia(a, datos.timezone).forEach((d) => dias.add(d));
    desde = addDaysISO(hasta, 1);
  }
  return [...dias].sort();
}

export function FormularioFechas({
  datos,
  festivos,
  apertura,
  dias,
  onDias,
  onAbrir,
  onCerrar,
  onHecho,
}: {
  datos: Disponibilidad;
  /** Los del negocio, también los que no están a la vista. */
  festivos: FestivoDto[];
  apertura: Apertura;
  dias: string[];
  onDias: (dias: string[]) => void;
  /** Cambia este formulario por otro: editar lo que el día ya tiene, copiar, agregar algo más. */
  onAbrir: (apertura: Apertura, dias: string[]) => void;
  onCerrar: () => void;
  onHecho: (hecho: Hecho) => void;
}) {
  const { sala } = useVocabulario();
  const id = useId();
  const { campos, modo } = apertura;
  const cosa = apertura.modo === "editar" ? apertura.campos : null;
  const serie = cosa?.serie ?? null;
  const manana = addDaysISO(datos.hoy, 1);
  const [clase, setClase] = useState(campos.clase);
  const [todoElDia, setTodoElDia] = useState(campos.todoElDia);
  const [motivo, setMotivo] = useState(campos.motivo ?? "");
  const [rangos, setRangos] = useState<Rango[]>(() => (campos.rangos.length > 0 ? campos.rangos : camposNuevos(datos, dias[0] ?? null).rangos));
  const [sedeId, setSedeId] = useState(campos.sedeId);
  const [salaId, setSalaId] = useState(campos.salaId);
  const [simulado, setSimulado] = useState<{ llave: string; resultado: Simulacion | null; error: string | null } | null>(null);

  const [toda, setToda] = useState(serie !== null && apertura.modo === "editar" && apertura.toda);
  const [regla, setRegla] = useState<Regla | null>(() => (toda && serie?.repite ? reglaDe(serie, manana) : null));
  const [grupo, setGrupo] = useState<string[] | null>(null);
  const [porConfirmar, setPorConfirmar] = useState<{ accion: "guardar" | "quitar"; afectadas: AfectadaDto[] } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);

  // Un día con un cambio en Pendientes no admite otro (Y4): primero se resuelve o se retira ese.
  const pendiente = dias.length === 1 && !regla ? (datos.solicitudes.find((s) => s.tipo === "fechas" && s.dias.includes(dias[0]!)) ?? null) : null;

  // Un grupo puede seguir en meses que no se ven: sus días se leen enteros antes de ofrecer cambiarlos todos.
  const grupoId = serie && !serie.repite ? serie.id : null;
  const grupoLeido = useRef<string | null>(null);
  useEffect(() => {
    if (!serie || grupoId === null || grupoLeido.current === grupoId) return;
    grupoLeido.current = grupoId;
    void diasDelGrupo(datos, serie).then((leidos) => {
      setGrupo(leidos);
      if (leidos && toda) onDias(leidos);
    });
  }, [grupoId, serie, datos, toda, onDias]);

  function elegirAlcance(siguiente: boolean) {
    if (!cosa || !serie || siguiente === toda) return;
    setToda(siguiente);
    setRegla(siguiente && serie.repite ? reglaDe(serie, manana) : null);
    if (!serie.repite || !siguiente) onDias(siguiente ? (grupo ?? cosa.dias) : cosa.dias);
  }

  const atiende = clase === "atiende";
  const soloQuitar = cosa?.soloQuitar ?? false;
  const conHoras = atiende || !todoElDia;
  const horasIncompletas = conHoras && rangos.some((r) => !r.inicio || !r.fin);
  const problema = !conHoras || horasIncompletas ? null : validarRangos(rangos);

  /** Lo que se guardaría, o `null` mientras falte algo que solo el formulario sabe. */
  const cuerpo = useMemo((): GuardadoFechas | null => {
    if (pendiente || soloQuitar || horasIncompletas || problema !== null) return null;
    if (regla ? regla.dias.length === 0 || !regla.desde || !regla.hasta : dias.length === 0) return null;
    return {
      profesionalId: datos.profesional.id,
      clase,
      dias: regla ? null : dias,
      repetir: regla,
      rangos: conHoras ? rangos : [],
      todoElDia: !conHoras,
      motivo: atiende ? null : motivo.trim() || null,
      sedeId: atiende ? sedeId : null,
      salaId: atiende ? salaId : null,
      reemplaza: !cosa ? null : toda && serie
        ? { alcance: "serie", serieId: serie.id }
        : { alcance: "dia", ids: cosa.ids, ausenciaIds: cosa.ausenciaIds },
    };
  }, [datos.profesional.id, clase, atiende, conHoras, pendiente, soloQuitar, dias, regla, rangos, motivo, sedeId, salaId, horasIncompletas, problema, cosa, toda, serie]);

  const llave = JSON.stringify(cuerpo);
  // Lo que se iba a confirmar ya no es lo que dice el formulario.
  useEffect(() => setPorConfirmar(null), [llave, toda]);
  useEffect(() => {
    if (llave === "null") return;
    let vigente = true;
    const espera = window.setTimeout(async () => {
      const r = await pedir<Simulacion>(`${RUTA}?simular=1`, "POST", JSON.parse(llave) as object, "No se pudo revisar el cambio");
      if (vigente) setSimulado(r.ok ? { llave, resultado: r.json, error: null } : { llave, resultado: null, error: r.message });
    }, ESPERA_DE_SIMULACION_MS);
    return () => {
      vigente = false;
      window.clearTimeout(espera);
    };
    // `datos` cambia al volver a leer la vista: lo que otra persona guardó también cuenta aquí.
  }, [llave, datos]);

  // Mientras llega la respuesta de lo último, se sigue viendo la anterior; pero con ella no se guarda.
  const sim = cuerpo ? (simulado?.resultado ?? null) : null;
  const alDia = cuerpo !== null && simulado?.llave === llave;
  const error = alDia ? simulado.error : null;
  const guardables = alDia && sim ? sim.guardables : 0;
  const salaElegida = sim?.salas.find((s) => s.id === salaId);
  const avisos = sim
    ? [fraseDeOmitidos(sim.dias), salaElegida ? fraseDeSalaOcupada(salaElegida.nombre, sim.dias) : null].filter((x) => x !== null)
    : [];
  const festivo = atiende && !regla ? fraseDeFestivos(dias, festivos) : null;
  const titulo = modo === "copiar"
    ? "Copiar a otros días"
    : modo === "crear" ? (atiende ? "Agregar horario" : "Nueva ausencia") : atiende ? "Editar horario" : "Editar ausencia";
  const dePlural = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;
  const textoGuardar = cosa ? "Guardar cambios" : regla ? "Guardar la serie" : dias.length <= 1 ? "Guardar" : `Guardar ${dePlural(alDia && sim ? guardables : dias.length)}`;
  const textoQuitar = toda ? (serie?.repite ? "Quitar la serie" : `Quitar los ${dePlural(grupo?.length ?? dias.length)}`) : atiende ? "Quitar día" : "Quitar";

  /** Envía el cambio; con citas que quedarían por fuera, primero se confirma (Y2). */
  async function guardar(confirmado = false) {
    if (!cuerpo || !sim) return;
    setErrorGuardar(null);
    if (!confirmado && sim.afectadas.length > 0) return setPorConfirmar({ accion: "guardar", afectadas: sim.afectadas });
    setGuardando(true);
    const r = await pedir<CambioAplicado & { dias: DiaEvaluado[] }>(RUTA, "POST", cuerpo, "No se pudo guardar");
    setGuardando(false);
    if (!r.ok) return setErrorGuardar(r.message);
    if (r.status === 202) return onHecho({ estado: "pendiente" });
    // Otra persona pudo ganar un día entre la última revisión y el guardado: se dice lo que pasó de verdad.
    const notas = [
      r.json.dias.length > 1 ? fraseDeOmitidos(r.json.dias) : null,
      salaElegida ? fraseDeSalaOcupada(salaElegida.nombre, r.json.dias) : null,
    ].filter((x) => x !== null);
    onHecho({ estado: "aplicado", cambio: r.json, notas });
  }

  /** Quien lo pidió, o quien puede aprobarlo, lo anula: el día queda como estaba (Y3). */
  async function retirar(solicitudId: string) {
    setErrorGuardar(null);
    setGuardando(true);
    const r = await pedir(`/api/agenda/solicitudes/${encodeURIComponent(solicitudId)}`, "PATCH", { accion: "retirar" }, "No se pudo retirar la solicitud");
    setGuardando(false);
    if (!r.ok) return setErrorGuardar(r.message);
    onHecho({ estado: "retirada" });
  }

  async function quitar(confirmado = false) {
    if (!cosa) return;
    const que: QuitadoFechas = {
      profesionalId: datos.profesional.id,
      ...(toda && serie
        ? { alcance: "serie", ids: [], ausenciaIds: [], serieId: serie.id }
        : { alcance: "dia", ids: cosa.ids, ausenciaIds: cosa.ausenciaIds, serieId: null }),
    };
    setErrorGuardar(null);
    setGuardando(true);
    try {
      if (!confirmado) {
        const revision = await pedir<{ afectadas: AfectadaDto[] }>(`${RUTA}/quitar?simular=1`, "POST", que, "No se pudo revisar el cambio");
        if (!revision.ok) return setErrorGuardar(revision.message);
        if (revision.json.afectadas.length > 0) return setPorConfirmar({ accion: "quitar", afectadas: revision.json.afectadas });
      }
      const r = await pedir<CambioAplicado>(`${RUTA}/quitar`, "POST", que, "No se pudo quitar");
      if (!r.ok) return setErrorGuardar(r.message);
      onHecho(r.status === 202 ? { estado: "pendiente" } : { estado: "aplicado", cambio: r.json, notas: [] });
    } finally {
      setGuardando(false);
    }
  }

  if (pendiente) {
    return (
      <Marco titulo={titulo} subtitulo={datos.profesional.nombre} onCerrar={onCerrar}>
        <EnPendientes
          dia={dias[0]!}
          puedo={datos.puedo}
          trabajando={guardando}
          error={errorGuardar}
          onRetirar={() => void retirar(pendiente.id)}
        />
      </Marco>
    );
  }
  return (
    <Marco titulo={titulo} subtitulo={datos.profesional.nombre} onCerrar={onCerrar}>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        {modo === "crear" && (
          <Segmentos
            opciones={(["atiende", "no_atiende"] as const).map((c) => ({
              texto: c === "atiende" ? "Atiende" : "No atiende",
              activa: clase === c,
              onClick: () => {
                setClase(c);
                setTodoElDia(c === "no_atiende");
              },
            }))}
          />
        )}
        {serie && (
          <div role="group" aria-label="¿Qué quieres cambiar?" className="space-y-1.5">
            <p className="text-sm font-medium">¿Qué quieres cambiar?</p>
            <Segmentos
              opciones={[
                { texto: "Solo este día", activa: !toda, onClick: () => elegirAlcance(false) },
                {
                  texto: serie.repite ? "Toda la serie" : grupo ? `Los ${dePlural(grupo.length)}` : "Todos los días",
                  activa: toda,
                  // Sin saber cuáles son todos, cambiarlos borraría los que no se ven.
                  inactiva: !serie.repite && grupo === null,
                  onClick: () => elegirAlcance(true),
                },
              ]}
            />
          </div>
        )}
        {!regla && !soloQuitar && <Dias dias={dias} onDias={onDias} hoy={datos.hoy} conCalendario={modo === "copiar"} />}
        {festivo && <Aviso>{festivo}</Aviso>}
        {!regla && dias.length === 1 && (
          <YaTiene
            dia={dias[0]!}
            datos={datos}
            abierta={cosa}
            onEditar={(otra) => onAbrir({ modo: "editar", campos: otra, toda: false }, otra.dias)}
            onAgregar={cosa ? () => onAbrir({ modo: "crear", campos: camposNuevos(datos, dias[0]!) }, dias) : undefined}
          />
        )}

        {soloQuitar && (
          <p className="text-sm text-text-2">Esta ausencia cubre varios días con horas distintas: aquí solo se puede quitar.</p>
        )}
        {!atiende && !soloQuitar && <Casilla marcada={todoElDia} onCambio={setTodoElDia}>Todo el día</Casilla>}
        {conHoras && !soloQuitar && (
          <fieldset className="m-0 min-w-0 space-y-2 border-0 p-0">
            <legend className="mb-1.5 text-sm font-medium">Horas</legend>
            {rangos.map((r, i) => (
              <div key={i} className="flex items-center gap-2">
                <input
                  type="time"
                  step={300}
                  aria-label={`Franja ${i + 1}: inicio`}
                  className={horaClase}
                  value={r.inicio}
                  onChange={(e) => setRangos(rangos.map((x, j) => (j === i ? { ...x, inicio: e.target.value } : x)))}
                />
                <span aria-hidden className="text-text-3">a</span>
                <input
                  type="time"
                  step={300}
                  aria-label={`Franja ${i + 1}: fin`}
                  className={horaClase}
                  value={r.fin}
                  onChange={(e) => setRangos(rangos.map((x, j) => (j === i ? { ...x, fin: e.target.value } : x)))}
                />
                {rangos.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Quitar franja ${i + 1}`}
                    className="inline-flex size-8 items-center justify-center rounded-md text-lg text-text-3 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => setRangos(rangos.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
            {rangos.length < LIMITES_078.rangosPorDia && (
              <BotonDeTexto onClick={() => setRangos([...rangos, franjaSiguiente(rangos)])}>+ otra franja</BotonDeTexto>
            )}
            {problema && <p role="alert" className="text-xs text-danger-text">{problema}</p>}
          </fieldset>
        )}
        {!atiende && !soloQuitar && (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-motivo`}>Motivo</Label>
            <Input id={`${id}-motivo`} maxLength={LIMITES_078.motivo} placeholder="Opcional" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
          </div>
        )}

        {!cosa && (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-repetir`}>Repetir</Label>
            <select
              id={`${id}-repetir`}
              className={selectClase}
              value={regla ? "semana" : "no"}
              onChange={(e) => setRegla(e.target.value === "semana" ? reglaNueva(dias, manana) : null)}
            >
              <option value="no">No se repite</option>
              <option value="semana">Cada semana</option>
            </select>
          </div>
        )}
        {regla && <Repeticion regla={regla} onRegla={setRegla} datos={datos} frase={sim?.frase ?? null} />}

        {atiende && (
          <>
            {(datos.sedes.length > 1 || (sedeId !== null && !datos.sedes.some((s) => s.id === sedeId))) && (
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-sede`}>Sede</Label>
                <select
                  id={`${id}-sede`}
                  className={selectClase}
                  value={sedeId ?? ""}
                  onChange={(e) => {
                    setSedeId(e.target.value);
                    setSalaId(null);
                  }}
                >
                  {sedeId !== null && !datos.sedes.some((s) => s.id === sedeId) && <option value={sedeId}>Otra sede</option>}
                  {datos.sedes.map((s) => (
                    <option key={s.id} value={s.id}>{s.nombre}</option>
                  ))}
                </select>
              </div>
            )}
            <div role="group" aria-label={sala.uno} className="space-y-1.5">
              <p className="text-sm font-medium">{sala.uno}</p>
              <OpcionDeSala nombre="Cualquiera libre" detalle="Se asigna al agendar cada cita" elegida={salaId === null} onClick={() => setSalaId(null)} />
              {datos.salas.filter((s) => s.sedeId === sedeId).map((s) => {
                const estado = sim?.salas.find((x) => x.id === s.id);
                const ocupada = estado !== undefined && estado.de > 0 && estado.libres === 0;
                return (
                  <OpcionDeSala
                    key={s.id}
                    nombre={s.nombre}
                    estado={estado && estado.de > 0 ? textoDeEstado(estado) : null}
                    detalle={estado?.motivos.join(", ") || null}
                    ocupada={ocupada}
                    elegida={salaId === s.id}
                    onClick={() => setSalaId(s.id)}
                  />
                );
              })}
            </div>
          </>
        )}

        {sim && sim.guardables > 0 && <p className="text-xs text-text-2">{sim.nota}</p>}
        {avisos.map((texto) => (
          <Aviso key={texto}>{texto}</Aviso>
        ))}
        {(errorGuardar ?? error) && <p role="alert" className="text-sm text-danger-text">{errorGuardar ?? error}</p>}
      </div>

      {porConfirmar ? (
        <footer role="alert" className="space-y-3 border-t bg-warning-tint px-4 py-3 text-sm">
          <p className="font-medium text-warning-text">{textoDeAfectadas(porConfirmar.afectadas.length, datos.puedo)}</p>
          <ul className="max-h-32 space-y-1 overflow-y-auto text-xs text-text-2">
            {porConfirmar.afectadas.map((a) => (
              <li key={a.bookingId}>{`${a.label} · ${a.contactoNombre}`}</li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" disabled={guardando} onClick={() => setPorConfirmar(null)}>
              Cancelar
            </Button>
            <Button type="button" size="sm" disabled={guardando} onClick={() => void (porConfirmar.accion === "guardar" ? guardar(true) : quitar(true))}>
              Continuar
            </Button>
          </div>
        </footer>
      ) : (
        <footer className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
          {cosa && (
            <>
              {!soloQuitar && (
                <Button type="button" size="sm" variant="ghost" disabled={guardando} onClick={() => onAbrir({ modo: "copiar", campos }, [])}>
                  Copiar
                </Button>
              )}
              <Button type="button" size="sm" variant="ghost" className="text-danger-text" disabled={guardando} onClick={() => void quitar()}>
                {textoQuitar}
              </Button>
            </>
          )}
          {!soloQuitar && (
            <Button type="button" size={cosa ? "sm" : "default"} className="ml-auto" disabled={guardables === 0 || guardando} onClick={() => void guardar()}>
              {guardando ? "Guardando…" : textoGuardar}
            </Button>
          )}
        </footer>
      )}
    </Marco>
  );
}

/** Al lado del calendario en pantallas anchas; encima en las medianas; en el teléfono, una hoja abajo que deja tocar los días (L9). */
function Marco({ titulo, subtitulo, onCerrar, children }: { titulo: string; subtitulo: string; onCerrar: () => void; children: React.ReactNode }) {
  const raiz = useRef<HTMLElement>(null);
  // Al abrirse recibe el foco, para que se lea qué se abrió.
  useEffect(() => raiz.current?.focus(), []);
  return (
    <aside
      ref={raiz}
      role="dialog"
      aria-modal="false"
      aria-label={titulo}
      tabIndex={-1}
      className="fixed inset-x-0 bottom-0 z-50 flex max-h-[65dvh] flex-col rounded-t-lg border-t bg-popover pb-[env(safe-area-inset-bottom)] shadow-pop focus:outline-none min-[800px]:left-auto min-[800px]:top-0 min-[800px]:max-h-none min-[800px]:w-[380px] min-[800px]:rounded-none min-[800px]:border-l min-[800px]:border-t-0 lg:static lg:z-auto lg:w-[360px] lg:shrink-0 lg:shadow-none"
    >
      <header className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold tracking-tight">{titulo}</h2>
          <p className="truncate text-xs text-text-2">{subtitulo}</p>
        </div>
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onCerrar}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-text-2 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-4" aria-hidden />
        </button>
      </header>
      {children}
    </aside>
  );
}

/** El día espera a que se resuelvan sus citas: aquí no se cambia. */
function EnPendientes({
  dia,
  puedo,
  trabajando,
  error,
  onRetirar,
}: {
  dia: string;
  puedo: Disponibilidad["puedo"];
  trabajando: boolean;
  error: string | null;
  onRetirar: () => void;
}) {
  return (
    <div className="space-y-3 p-4 text-sm">
      <p className="font-medium first-letter:uppercase">{diaLargo(dia)}</p>
      <Aviso>Este día tiene un cambio en Pendientes.</Aviso>
      {puedo === "directo" ? (
        <>
          <p className="text-text-2">Resuelve sus citas para aplicarlo, o recházalo, y podrás cambiar este día.</p>
          <Link href="/bookings?pendientes=1" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Ver en Pendientes
          </Link>
        </>
      ) : (
        <>
          <p className="text-text-2">Se aplica cuando el supervisor resuelva las citas. Si lo retiras, el día queda como estaba.</p>
          <Button type="button" size="sm" variant="outline" disabled={trabajando} onClick={onRetirar}>
            {trabajando ? "Retirando…" : "Retirar solicitud"}
          </Button>
        </>
      )}
      {error && <p role="alert" className="text-danger-text">{error}</p>}
    </div>
  );
}

/** Lo que un cambio deja sin horario (Y2). */
function textoDeAfectadas(cuantas: number, puedo: Disponibilidad["puedo"]): string {
  const [quedan, cada] = cuantas === 1 ? ["1 cita queda por fuera.", "la resuelvas"] : [`${cuantas} citas quedan por fuera.`, "resuelvas cada una"];
  return puedo === "directo"
    ? `${quedan} Si continúas, el cambio pasa a Pendientes hasta que ${cada}.`
    : `${quedan} Si continúas, el cambio se envía al supervisor.`;
}

/** Una serie que ya empezó se cambia desde mañana: lo pasado no se toca (E3). */
const reglaDe = (serie: SerieFechaDto, manana: string): Regla => ({
  dias: serie.dias,
  desde: serie.desde > manana ? serie.desde : manana,
  hasta: serie.hasta,
  omitirFestivos: serie.omitirFestivos,
});

/** «Cada semana» parte de los días elegidos: los mismos de la semana, desde el primero. */
function reglaNueva(dias: string[], manana: string): Regla {
  const desde = dias[0] ?? manana;
  const ultimo = dias.at(-1) ?? desde;
  return {
    dias: WEEKDAYS.filter((d) => dias.some((x) => weekdayKeyOfDate(x) === d)),
    desde,
    hasta: ultimo > addDaysISO(desde, 7) ? ultimo : addDaysISO(desde, DIAS_DE_REPETICION),
    omitirFestivos: true,
  };
}

function Repeticion({ regla, onRegla, datos, frase }: { regla: Regla; onRegla: (r: Regla) => void; datos: Disponibilidad; frase: string | null }) {
  const id = useId();
  const [min, max] = [addDaysISO(datos.hoy, 1), addDaysISO(datos.hoy, LIMITES_078.diasHaciaAdelante)];
  const abiertos = WEEKDAYS.filter((d) => (datos.weeklyHours[d] ?? []).length > 0 || regla.dias.includes(d));
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Días de la semana" className="flex flex-wrap gap-1.5">
        {abiertos.map((dia) => {
          const puesto = regla.dias.includes(dia);
          return (
            <button
              key={dia}
              type="button"
              aria-pressed={puesto}
              aria-label={ETIQUETA_DIA[dia]}
              onClick={() => onRegla({ ...regla, dias: WEEKDAYS.filter((d) => (d === dia ? !puesto : regla.dias.includes(d))) })}
              className={cn(
                "h-8 min-w-10 rounded-full border px-2 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                puesto ? "border-brand bg-brand text-brand-fg" : "bg-background text-text-2 hover:bg-accent"
              )}
            >
              {ETIQUETA_DIA[dia].slice(0, 3)}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-desde`}>Desde</Label>
          <Input id={`${id}-desde`} type="date" min={min} max={max} value={regla.desde} onChange={(e) => onRegla({ ...regla, desde: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-hasta`}>Hasta</Label>
          <Input id={`${id}-hasta`} type="date" min={regla.desde || min} max={max} value={regla.hasta} onChange={(e) => onRegla({ ...regla, hasta: e.target.value })} />
        </div>
      </div>
      <Casilla marcada={regla.omitirFestivos} onCambio={(omitirFestivos) => onRegla({ ...regla, omitirFestivos })}>Omitir festivos</Casilla>
      {regla.dias.length === 0 ? <p className="text-xs text-text-2">Elige al menos un día de la semana.</p> : frase && <p className="text-xs text-text-2">{frase}</p>}
    </div>
  );
}

function Casilla({ marcada, onCambio, children }: { marcada: boolean; onCambio: (marcada: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex w-fit items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-[var(--accent)]" checked={marcada} onChange={(e) => onCambio(e.target.checked)} />
      {children}
    </label>
  );
}

/** Dos opciones, una puesta. */
function Segmentos({ opciones }: { opciones: { texto: string; activa: boolean; inactiva?: boolean; onClick: () => void }[] }) {
  return (
    <div className="flex rounded-full border bg-secondary p-0.5">
      {opciones.map((o) => (
        <button
          key={o.texto}
          type="button"
          aria-pressed={o.activa}
          disabled={o.inactiva}
          onClick={o.onClick}
          className={cn(
            "h-7 flex-1 rounded-full px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
            o.activa ? "bg-background text-foreground shadow-sm" : "text-text-3 hover:text-foreground"
          )}
        >
          {o.texto}
        </button>
      ))}
    </div>
  );
}

const textoDeEstado = (e: { libres: number; de: number }) =>
  e.libres === 0 ? "Ocupada" : e.libres === e.de ? "Libre" : `Libre ${e.libres} de ${e.de}`;

/** La franja que sigue a la última, de dos horas y sin pasar de la medianoche. */
function franjaSiguiente(rangos: Rango[]): Rango {
  const inicio = rangos.map((r) => r.fin).sort().at(-1) || "08:00";
  const hora = Number(inicio.slice(0, 2)) + 2;
  return { inicio, fin: hora > 23 ? "23:55" : `${String(hora).padStart(2, "0")}${inicio.slice(2)}` };
}

/** Los días: uno se escribe; varios son fichas que se quitan. */
function Dias({
  dias,
  onDias,
  hoy,
  conCalendario,
}: {
  dias: string[];
  onDias: (dias: string[]) => void;
  hoy: string;
  /** Al copiar: los días se van tocando en el calendario. */
  conCalendario: boolean;
}) {
  const id = useId();
  if (dias.length <= 1) {
    return (
      <div className="space-y-1.5">
        <Label htmlFor={id}>Día</Label>
        <Input
          id={id}
          type="date"
          min={addDaysISO(hoy, 1)}
          max={addDaysISO(hoy, LIMITES_078.diasHaciaAdelante)}
          value={dias[0] ?? ""}
          onChange={(e) => onDias(e.target.value ? [e.target.value] : [])}
        />
        {conCalendario && <p className="text-xs text-text-2">Elige uno o varios días en el calendario.</p>}
      </div>
    );
  }
  return (
    <div role="group" aria-label="Días" className="space-y-1.5">
      <p className="text-sm font-medium">{`${dias.length} días`}</p>
      <ul className="flex flex-wrap gap-1.5">
        {dias.slice(0, FICHAS).map((dia) => (
          <li key={dia} className="inline-flex items-center gap-0.5 rounded-full border bg-chip py-0.5 pl-2.5 pr-0.5 text-xs">
            {diaCorto(dia)}
            <button
              type="button"
              aria-label={`Quitar ${diaLargo(dia)}`}
              onClick={() => onDias(dias.filter((d) => d !== dia))}
              className="inline-flex size-6 items-center justify-center rounded-full text-text-3 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3" aria-hidden />
            </button>
          </li>
        ))}
        {dias.length > FICHAS && <li className="self-center text-xs text-text-2">{`y ${dias.length - FICHAS} más`}</li>}
      </ul>
    </div>
  );
}

/** «Ese día ya tiene»: lo de cada semana y lo ya cargado; un clic lo edita. */
function YaTiene({
  dia,
  datos,
  abierta,
  onEditar,
  onAgregar,
}: {
  dia: string;
  datos: Disponibilidad;
  /** Lo que se está editando: no se repite aquí. */
  abierta: CosaDelDia | null;
  onEditar: (cosa: CosaDelDia) => void;
  onAgregar?: () => void;
}) {
  const { semanales } = loDelDia(dia, datos);
  const llaveDe = (c: CosaDelDia) => [...c.ids, ...c.ausenciaIds].join();
  const cosas = cosasDelDia(dia, datos).filter((c) => !abierta || llaveDe(c) !== llaveDe(abierta));
  if (semanales.length + cosas.length === 0 && !onAgregar) return null;
  return (
    <div role="group" aria-label="Ese día ya tiene" className="space-y-1 rounded-md border bg-card px-3 py-2 text-xs">
      {semanales.length + cosas.length > 0 && <p className="font-semibold">{abierta ? "Ese día también tiene" : "Ese día ya tiene"}</p>}
      {semanales.map((f) => (
        <p key={f.inicio} className="text-text-2">{`Cada semana ${f.inicio}–${f.fin}`}</p>
      ))}
      {cosas.map((c) => (
        <p key={llaveDe(c)}>
          <BotonDeTexto onClick={() => onEditar(c)}>{textoDeCosa(c, datos)}</BotonDeTexto>
        </p>
      ))}
      {onAgregar && <BotonDeTexto onClick={onAgregar}>+ agregar algo más ese día</BotonDeTexto>}
    </div>
  );
}

function textoDeCosa(c: CosaDelDia, datos: Disponibilidad): string {
  const horas = c.todoElDia ? "todo el día" : c.rangos.map((r) => `${r.inicio}–${r.fin}`).join(", ");
  if (c.clase === "no_atiende") return `No atiende ${horas}${c.motivo ? ` (${c.motivo})` : ""}`;
  return `Atiende ${horas} · ${datos.salas.find((s) => s.id === c.salaId)?.nombre ?? "Cualquiera libre"}`;
}

function OpcionDeSala({
  nombre,
  estado = null,
  detalle,
  ocupada = false,
  elegida,
  onClick,
}: {
  nombre: string;
  estado?: string | null;
  detalle: string | null;
  /** En todos los días: no se puede elegir. */
  ocupada?: boolean;
  elegida: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={elegida}
      disabled={ocupada && !elegida}
      onClick={onClick}
      className={cn(
        "w-full rounded-md border px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60",
        elegida ? "border-brand bg-brand-tint text-brand-text" : "bg-background hover:bg-row-hover"
      )}
    >
      <span className="flex items-center justify-between gap-3">
        <span className="font-medium">{nombre}</span>
        {estado && <span className={cn("shrink-0 text-xs", ocupada ? "text-danger-text" : "text-text-2")}>{estado}</span>}
      </span>
      {detalle && <span className="block text-xs text-text-2">{detalle}</span>}
    </button>
  );
}

function Aviso({ children }: { children: React.ReactNode }) {
  return <p role="status" className="rounded-md border border-warning-soft bg-warning-tint px-3 py-2 text-xs text-warning-text">{children}</p>;
}

function BotonDeTexto({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left text-xs font-semibold text-brand-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}
