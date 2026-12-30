"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, UserRound } from "lucide-react";
import { pedir } from "@/components/agenda/catalogo-ui";
import { CalendarioMeses, Leyenda, type GestoDelCalendario } from "@/components/agenda/disponibilidad/calendario-meses";
import { camposNuevos, FormularioFechas, type Apertura } from "@/components/agenda/disponibilidad/formulario-fechas";
import { PanelProfesionales, type ProfesionalDeLaLista } from "@/components/agenda/disponibilidad/panel-profesionales";
import { InterruptorDeCitas } from "@/components/bookings/calendar-toolbar";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useEvents } from "@/components/use-events";
import { useVocabulario } from "@/components/vocabulario";
import {
  diasElegibles,
  rangoDeMeses,
  seleccionar,
  SIN_SELECCION,
  tituloDeMeses,
  type DatosDelCalendario,
} from "@/lib/calendario-disponibilidad";
import { LIMITES_078, type FestivoDto } from "@/lib/disponibilidad-fechas";
import { addMonths, coalesce, startOfMonth } from "@/lib/time/calendar";
import { addDaysISO, eachDateInRange } from "@/lib/time/slots";
import { enFrase } from "@/lib/vocabulario";

/** Lo que se ve de una vez (L2). */
const MESES = 3;
/** Una ráfaga de eventos se paga con una sola lectura, como en Citas. */
const ESPERA_SSE_MS = 400;

/** `GET /api/agenda/disponibilidad` (contrato § 2.2). */
export type Disponibilidad = DatosDelCalendario & {
  profesional: { id: string; nombre: string };
  puedo: "directo" | "propio";
  maxDaysAhead: number;
  sedes: { id: string; nombre: string }[];
  editarSemanal: string;
};

/** 078 — La vista «Disponibilidad»: tres meses de un profesional (spec L1–L9). */
export function DisponibilidadClient({
  hoy,
  profesionalInicial,
  fijo,
}: {
  /** El día de hoy en la zona de la agenda. */
  hoy: string;
  profesionalInicial: string | null;
  /** La cuenta del doctor: sin elegir a otro ni interruptor (su menú ya lleva a «Mis citas»). */
  fijo: boolean;
  /** `?accion=no-atiende`: abre el formulario en «No atiende» (U4). */
  abrirNoAtiende: boolean;
}) {
  const { profesional } = useVocabulario();
  const [lista, setLista] = useState<ProfesionalDeLaLista[] | null>(null);
  const [elegido, setElegido] = useState<string | null>(profesionalInicial);
  const [mes, setMes] = useState(() => startOfMonth(hoy));
  const [datos, setDatos] = useState<Disponibilidad | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState(SIN_SELECCION);
  /** El formulario abierto. `vez` lo monta de nuevo: cada apertura parte de sus propios campos. */
  const [formulario, setFormulario] = useState<(Apertura & { vez: number }) | null>(null);
  const [festivos, setFestivos] = useState<FestivoDto[]>([]);
  const veces = useRef(0);
  const seq = useRef(0);
  const rango = useMemo(() => rangoDeMeses(mes, MESES), [mes]);

  const cargarLista = useCallback(async () => {
    const r = await pedir<{ profesionales: ProfesionalDeLaLista[] }>(
      "/api/agenda/disponibilidad/profesionales", "GET", undefined, "No se pudo cargar la disponibilidad"
    );
    if (!r.ok) return setError(r.message);
    const { profesionales } = r.json;
    setLista(profesionales);
    setElegido((previo) => (profesionales.some((p) => p.id === previo) ? previo : (profesionales[0]?.id ?? null)));
  }, []);

  const cargarDatos = useCallback(async () => {
    if (!elegido) return;
    const id = ++seq.current;
    setCargando(true);
    const consulta = new URLSearchParams({ profesionalId: elegido, ...rango });
    const r = await pedir<Disponibilidad>(
      `/api/agenda/disponibilidad?${consulta}`, "GET", undefined, "No se pudo cargar la disponibilidad"
    );
    // Varios clics seguidos: solo se pinta la respuesta de lo último que se pidió.
    if (id !== seq.current) return;
    setCargando(false);
    if (!r.ok) return setError(r.message);
    setError(null);
    setDatos(r.json);
  }, [elegido, rango]);

  const recargar = useCallback(async () => {
    await Promise.all([cargarLista(), cargarDatos()]);
  }, [cargarLista, cargarDatos]);

  useEffect(() => void cargarLista(), [cargarLista]);
  // Los de todo el año: el formulario avisa de un festivo aunque su mes no esté a la vista (G2).
  useEffect(() => {
    void pedir<{ festivos: FestivoDto[] }>("/api/agenda/festivos").then((r) => r.ok && setFestivos(r.json.festivos));
  }, []);
  useEffect(() => {
    // La lista dice a quién se puede ver: hasta tenerla no se pide nada de nadie.
    if (lista) void cargarDatos();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- volver a leer la lista no es motivo para volver a leer el calendario.
  }, [lista === null, cargarDatos]);

  const alCambiar = useMemo(() => coalesce(() => void recargar(), ESPERA_SSE_MS), [recargar]);
  useEffect(() => () => alCambiar.cancel(), [alCambiar]);
  useEvents({
    onAgendaPendientes: alCambiar.trigger,
    onBookingUpdated: alCambiar.trigger,
    onReconnect: alCambiar.trigger,
  });

  const abrir = useCallback((apertura: Apertura) => setFormulario({ ...apertura, vez: ++veces.current }), []);
  const cerrar = useCallback(() => {
    setFormulario(null);
    setSeleccion(SIN_SELECCION);
  }, []);
  // Escape cierra el formulario y suelta los días (L6).
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => e.key === "Escape" && cerrar();
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [cerrar]);

  function elegir(id: string) {
    if (id === elegido) return;
    cerrar();
    setElegido(id);
    setDatos(null);
    // Recargar o compartir el enlace abre con el mismo profesional.
    window.history.replaceState(null, "", `?${new URLSearchParams({ profesional: id })}`);
  }

  const deElegido = datos && datos.profesional.id === elegido ? datos : null;

  // Todo el año, no solo los meses a la vista: una selección puede empezar en un mes y seguir en otro.
  const elegibles = useMemo(
    () => (datos ? diasElegibles(eachDateInRange(datos.hoy, addDaysISO(datos.hoy, LIMITES_078.diasHaciaAdelante)), datos) : []),
    [datos]
  );
  const alGesto = useCallback((gesto: GestoDelCalendario) => {
    if (!datos || (gesto.tipo !== "arrastre" && !elegibles.includes(gesto.fecha))) return;
    const siguiente = seleccionar(seleccion, gesto, elegibles);
    setSeleccion(siguiente);
    // Un día abre su formulario; con varios, primero se terminan de elegir («Seguir»).
    if (!siguiente.varios && siguiente.dias[0]) abrir({ modo: "crear", campos: camposNuevos(datos, siguiente.dias[0]) });
  }, [datos, seleccion, elegibles, abrir]);
  /** Los días que cambia el propio formulario. */
  const ponerDias = useCallback((dias: string[]) => {
    setSeleccion({ dias, ancla: dias.at(-1) ?? null, varios: dias.length > 1 });
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3 sm:px-6">
        <h1 className="mr-1 text-[17px] font-bold tracking-tight">Disponibilidad</h1>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="sm" onClick={() => setMes(startOfMonth(hoy))}>
            Hoy
          </Button>
          <BotonDeMes nombre="Mes anterior" onClick={() => setMes((m) => addMonths(m, -1))}>
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </BotonDeMes>
          <BotonDeMes nombre="Mes siguiente" onClick={() => setMes((m) => addMonths(m, 1))}>
            <ChevronRight className="h-4 w-4" aria-hidden />
          </BotonDeMes>
        </div>
        <p className="text-[17px] font-semibold tracking-tight">{tituloDeMeses(mes, MESES)}</p>
        {cargando && deElegido && (
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-border-strong border-t-brand" aria-label="Cargando" />
        )}
        <div className="ml-auto flex items-center gap-2">
          {!fijo && <InterruptorDeCitas activa="disponibilidad" />}
          <Button
            size="sm"
            disabled={!deElegido}
            onClick={() => {
              if (!deElegido) return;
              setSeleccion(SIN_SELECCION);
              abrir({ modo: "crear", campos: camposNuevos(deElegido, null) });
            }}
          >
            <Plus className="h-4 w-4" aria-hidden />
            Agregar
          </Button>
        </div>
      </header>

      {error && (
        <p role="alert" className="px-4 pt-3 text-sm text-danger-text sm:px-6">
          {error}{" "}
          <button type="button" onClick={() => void recargar()} className="font-semibold underline">
            Reintentar
          </button>
        </p>
      )}

      {lista?.length === 0 ? (
        <EmptyState
          icon={UserRound}
          className="min-h-0 flex-1 p-8"
          title={`Sin ${enFrase(profesional.varios)}`}
          description={`Agrega ${enFrase(profesional.varios)} en Ajustes para cargar su disponibilidad.`}
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto min-[800px]:flex-row min-[800px]:overflow-hidden">
          <PanelProfesionales
            lista={lista ?? []}
            elegido={elegido}
            onElegir={elegir}
            fijo={fijo}
            datos={deElegido}
            rango={rango}
            editarSemanal={deElegido?.editarSemanal ?? null}
          />
          <div className="min-w-0 flex-1 space-y-4 p-4 min-[800px]:overflow-y-auto sm:px-6">
            {deElegido ? (
              <>
                <Leyenda />
                <CalendarioMeses datos={deElegido} mes={mes} cuantos={MESES} cargando={cargando} elegibles={elegibles} seleccion={seleccion} onGesto={alGesto} />
                {seleccion.varios && !formulario && seleccion.dias.length > 0 && (
                  <BarraDeSeleccion
                    cuantos={seleccion.dias.length}
                    onCancelar={cerrar}
                    onSeguir={() => abrir({ modo: "crear", campos: camposNuevos(deElegido, seleccion.dias[0]!) })}
                  />
                )}
              </>
            ) : (
              !error && <p className="text-sm text-text-3">Cargando…</p>
            )}
          </div>
          {formulario && deElegido && (
            <FormularioFechas
              key={formulario.vez}
              datos={deElegido}
              festivos={festivos}
              apertura={formulario}
              dias={seleccion.dias}
              onDias={ponerDias}
              onCerrar={cerrar}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** «N días elegidos · Cancelar · Seguir» (L6, L9). */
function BarraDeSeleccion({ cuantos, onCancelar, onSeguir }: { cuantos: number; onCancelar: () => void; onSeguir: () => void }) {
  return (
    <div className="sticky bottom-4 z-10 mx-auto flex w-fit items-center gap-2 rounded-full border bg-popover py-1.5 pl-4 pr-1.5 shadow-pop">
      <p role="status" className="text-sm font-semibold">{cuantos === 1 ? "1 día elegido" : `${cuantos} días elegidos`}</p>
      <Button size="sm" variant="ghost" onClick={onCancelar}>
        Cancelar
      </Button>
      <Button size="sm" onClick={onSeguir}>
        Seguir
      </Button>
    </div>
  );
}

function BotonDeMes({ nombre, onClick, children }: { nombre: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={nombre}
      title={nombre}
      className="flex h-8 w-8 items-center justify-center rounded-full text-text-2 transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft"
    >
      {children}
    </button>
  );
}
