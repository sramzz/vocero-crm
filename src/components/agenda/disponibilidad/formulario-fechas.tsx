"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { pedir } from "@/components/agenda/catalogo-ui";
import type { Disponibilidad } from "@/components/agenda/disponibilidad/disponibilidad-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useVocabulario } from "@/components/vocabulario";
import type { AfectadaDto } from "@/lib/agenda-profesionales";
import { loDelDia } from "@/lib/calendario-disponibilidad";
import {
  diaCorto,
  diaLargo,
  LIMITES_078,
  validarRangos,
  type DiaEvaluado,
  type FestivoDto,
  type Rango,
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
import { addDaysISO } from "@/lib/time/slots";
import { cn } from "@/lib/utils";
import type { GuardadoFechas } from "@/server/agenda/profesionales/fechas";

/**
 * 078 — El único formulario de la vista «Disponibilidad» (plan § 9). Cada cambio
 * se simula en el servidor (`?simular=1`): él decide qué día entra, qué
 * consultorio está libre y qué citas quedan por fuera; aquí solo se pinta.
 */

/** Con qué se abre. Los días van aparte: son los elegidos en el calendario. */
export type Apertura = { modo: "crear"; campos: CamposDeFechas };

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
  | { estado: "pendiente" };

export const RUTA = "/api/agenda/disponibilidad/fechas";
const ESPERA_DE_SIMULACION_MS = 250;
/** Hasta cuántas fichas de día se ven. */
const FICHAS = 8;

const horaClase =
  "h-9 w-[6.75rem] rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";
const selectClase =
  "h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";

/** Los campos de un formulario nuevo para ese día: la mañana del negocio y cualquiera libre. */
export function camposNuevos(datos: Disponibilidad, dia: string | null): CamposDeFechas {
  const abre = (dia ? datos.weeklyHours[weekdayKeyOfDate(dia)] : undefined)?.[0] ?? { start: "08:00", end: "18:00" };
  const cuatroHoras = `${String(Math.min(Number(abre.start.slice(0, 2)) + 4, 23)).padStart(2, "0")}${abre.start.slice(2)}`;
  return {
    clase: "atiende",
    rangos: [{ inicio: abre.start, fin: cuatroHoras < abre.end ? cuatroHoras : abre.end }],
    todoElDia: false,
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

export function FormularioFechas({
  datos,
  festivos,
  apertura,
  dias,
  onDias,
  onCerrar,
  onHecho,
}: {
  datos: Disponibilidad;
  /** Los del negocio, también los que no están a la vista. */
  festivos: FestivoDto[];
  apertura: Apertura;
  dias: string[];
  onDias: (dias: string[]) => void;
  onCerrar: () => void;
  onHecho: (hecho: Hecho) => void;
}) {
  const { sala } = useVocabulario();
  const id = useId();
  const { campos } = apertura;
  const { clase } = campos;
  const [rangos, setRangos] = useState<Rango[]>(campos.rangos);
  const [sedeId, setSedeId] = useState(campos.sedeId);
  const [salaId, setSalaId] = useState(campos.salaId);
  const [simulado, setSimulado] = useState<{ llave: string; resultado: Simulacion | null; error: string | null } | null>(null);

  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState<string | null>(null);

  const raiz = useRef<HTMLElement>(null);
  useEffect(() => raiz.current?.focus(), []);

  const atiende = clase === "atiende";
  const horasIncompletas = rangos.some((r) => !r.inicio || !r.fin);
  const problema = horasIncompletas ? null : validarRangos(rangos);

  /** Lo que se guardaría, o `null` mientras falte algo que solo el formulario sabe. */
  const cuerpo = useMemo((): GuardadoFechas | null => {
    if (dias.length === 0 || horasIncompletas || problema !== null) return null;
    return {
      profesionalId: datos.profesional.id,
      clase,
      dias,
      repetir: null,
      rangos,
      todoElDia: false,
      motivo: null,
      sedeId: atiende ? sedeId : null,
      salaId: atiende ? salaId : null,
      reemplaza: null,
    };
  }, [datos.profesional.id, clase, atiende, dias, rangos, sedeId, salaId, horasIncompletas, problema]);

  const llave = JSON.stringify(cuerpo);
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
  const festivo = atiende ? fraseDeFestivos(dias, festivos) : null;
  const titulo = "Agregar horario";

  async function guardar() {
    if (!cuerpo) return;
    setErrorGuardar(null);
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

  return (
    <aside
      ref={raiz}
      role="dialog"
      aria-modal="false"
      aria-label={titulo}
      tabIndex={-1}
      className="fixed inset-y-0 right-0 z-50 flex w-[min(380px,94vw)] flex-col border-l bg-popover shadow-pop focus:outline-none lg:static lg:z-auto lg:w-[360px] lg:shrink-0 lg:shadow-none"
    >
      <header className="flex items-start justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[15px] font-bold tracking-tight">{titulo}</h2>
          <p className="truncate text-xs text-text-2">{datos.profesional.nombre}</p>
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

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
        <Dias dias={dias} onDias={onDias} hoy={datos.hoy} />
        {festivo && <Aviso>{festivo}</Aviso>}
        {dias.length === 1 && <YaTiene dia={dias[0]!} datos={datos} />}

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

      <footer className="flex flex-wrap items-center justify-end gap-2 border-t px-4 py-3">
        <Button type="button" disabled={guardables === 0 || guardando} onClick={() => void guardar()}>
          {guardando ? "Guardando…" : dias.length <= 1 ? "Guardar" : `Guardar ${guardables} ${guardables === 1 ? "día" : "días"}`}
        </Button>
      </footer>
    </aside>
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
function Dias({ dias, onDias, hoy }: { dias: string[]; onDias: (dias: string[]) => void; hoy: string }) {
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

/** «Ese día ya tiene»: lo de cada semana y lo ya cargado. */
function YaTiene({ dia, datos }: { dia: string; datos: Disponibilidad }) {
  const { semanales } = loDelDia(dia, datos);
  const cosas = cosasDelDia(dia, datos);
  if (semanales.length + cosas.length === 0) return null;
  return (
    <div role="group" aria-label="Ese día ya tiene" className="space-y-1 rounded-md border bg-card px-3 py-2 text-xs">
      <p className="font-semibold">Ese día ya tiene</p>
      {semanales.map((f) => (
        <p key={f.inicio} className="text-text-2">{`Cada semana ${f.inicio}–${f.fin}`}</p>
      ))}
      {cosas.map((c) => (
        <p key={[...c.ids, ...c.ausenciaIds].join()} className="text-text-2">{textoDeCosa(c, datos)}</p>
      ))}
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
      className="text-xs font-semibold text-brand-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}
