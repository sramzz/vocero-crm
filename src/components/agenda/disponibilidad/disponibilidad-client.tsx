"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, UserRound } from "lucide-react";
import { Dialogo, pedir } from "@/components/agenda/catalogo-ui";
import { CalendarioMeses, Leyenda, type GestoDelCalendario } from "@/components/agenda/disponibilidad/calendario-meses";
import { aperturaDelDia, camposNuevos, FormularioFechas, RUTA, type Apertura, type Hecho } from "@/components/agenda/disponibilidad/formulario-fechas";
import { Hoja } from "@/components/agenda/disponibilidad/hoja";
import { PanelProfesionales, type ProfesionalDeLaLista } from "@/components/agenda/disponibilidad/panel-profesionales";
import { HorarioProfesional } from "@/components/agenda/horario-profesional";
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
  type Entrada,
} from "@/lib/calendario-disponibilidad";
import { LIMITES_078, type DiaEvaluado, type FestivoDto } from "@/lib/disponibilidad-fechas";
import { cosasDelDia, fraseDeHecho, fraseDeOmitidos, pasosParaDeshacer, type CambioAplicado, type PasoInverso } from "@/lib/formulario-fechas";
import { addMonths, coalesce, startOfMonth } from "@/lib/time/calendar";
import { addDaysISO, eachDateInRange, WEEKDAYS } from "@/lib/time/slots";
import { cn } from "@/lib/utils";
import { enFrase } from "@/lib/vocabulario";

/** Lo que se ve de una vez (L2). */
const MESES = 3;
/** Una ráfaga de eventos se paga con una sola lectura, como en Citas. */
const ESPERA_SSE_MS = 400;
/** Bajo este ancho la vista es la del teléfono (L9), igual que `min-[800px]:` en las clases. */
const ANGOSTA = "(max-width: 799px)";
/** Cuánto se ofrece «Deshacer» (L8). */
const DESHACER_MS = 8000;

type AvisoDeCambio = { texto: string; notas: string[]; deshacer: PasoInverso[] };

const SEMANA_CERRADA = { abierta: false, sucia: false };

/** `GET /api/agenda/disponibilidad` (contrato § 2.2). */
export type Disponibilidad = Omit<DatosDelCalendario, "solicitudes"> & {
  profesional: { id: string; nombre: string; activo: boolean };
  puedo: "directo" | "propio";
  maxDaysAhead: number;
  sedes: { id: string; nombre: string }[];
  editarSemanal: string;
  /** Las que siguen abiertas, con el id para retirarlas. */
  solicitudes: { id: string; tipo: "horario" | "ausencia" | "fechas"; dias: string[] }[];
};

/** 078 — La vista «Disponibilidad»: tres meses de un profesional (spec L1–L9). */
export function DisponibilidadClient({
  hoy,
  profesionalInicial,
  fijo,
  abrirNoAtiende,
  abrirSemana,
}: {
  /** El día de hoy en la zona de la agenda. */
  hoy: string;
  profesionalInicial: string | null;
  /** La cuenta del doctor: sin elegir a otro ni interruptor (su menú ya lleva a «Mis citas»). */
  fijo: boolean;
  /** `?accion=no-atiende`: abre el formulario en «No atiende» (U4). */
  abrirNoAtiende: boolean;
  /** `?accion=semana`: abre la hoja «Horario de la semana» (081 · H7). */
  abrirSemana: boolean;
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
  const [aviso, setAviso] = useState<AvisoDeCambio | null>(null);
  const [deshaciendo, setDeshaciendo] = useState(false);
  /** 081 — La hoja «Horario de la semana»: si está abierta y si tiene cambios sin guardar. */
  const [semana, setSemana] = useState(SEMANA_CERRADA);
  /** 081 · H5 — Lo que se pidió con cambios sin guardar: espera a que se acepte perderlos. */
  const [porConfirmar, setPorConfirmar] = useState<{ accion: () => void } | null>(null);
  const veces = useRef(0);
  const porAbrir = useRef(abrirNoAtiende);
  const semanaPorAbrir = useRef(abrirSemana);
  /** 081 · H9 — El doctor del enlace no está (o no es de quien mira): deja de conservarse. */
  const inicialDescartado = useRef(false);
  /** Con la hoja del horario abierta no se cambia de doctor por su cuenta: se perdería lo escrito. */
  const hojaAbierta = useRef(false);
  hojaAbierta.current = semana.abierta;
  const seq = useRef(0);
  /** Los días que cubre `datos`: al pasar de mes, los nuevos aparecen antes que lo que tienen. */
  const leido = useRef({ from: "", to: "" });
  const rango = useMemo(() => rangoDeMeses(mes, MESES), [mes]);

  const cargarLista = useCallback(async () => {
    const r = await pedir<{ profesionales: ProfesionalDeLaLista[] }>(
      "/api/agenda/disponibilidad/profesionales", "GET", undefined, "No se pudo cargar la disponibilidad"
    );
    if (!r.ok) return setError(r.message);
    const { profesionales } = r.json;
    setLista(profesionales);
    // La lista solo trae activos: uno inactivo que llegó por enlace se conserva (081 · H9).
    setElegido((previo) =>
      profesionales.some((p) => p.id === previo) || hojaAbierta.current || (previo === profesionalInicial && !inicialDescartado.current)
        ? previo
        : (profesionales[0]?.id ?? null)
    );
  }, [profesionalInicial]);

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
    if (!r.ok) {
      if ((r.status === 404 || r.status === 403) && elegido === profesionalInicial && !inicialDescartado.current) {
        inicialDescartado.current = true;
        // La hoja era para ese doctor, no para el primero de la lista.
        semanaPorAbrir.current = false;
        return void cargarLista();
      }
      return setError(r.message);
    }
    setError(null);
    leido.current = rango;
    setDatos(r.json);
  }, [elegido, rango, profesionalInicial, cargarLista]);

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

  const cerrarSemana = useCallback(() => setSemana(SEMANA_CERRADA), []);
  const alEnsuciar = useCallback((sucia: boolean) => setSemana((s) => ({ ...s, sucia })), []);
  /** 081 · H5 — Lo que cerraría la hoja del horario pregunta antes si hay cambios sin guardar. */
  const conCambios = semana.abierta && semana.sucia;
  const intentar = useCallback((accion: () => void) => {
    if (conCambios) setPorConfirmar({ accion });
    else accion();
  }, [conCambios]);
  const seguirEditando = useCallback(() => {
    setPorConfirmar(null);
    // El día que se tocó en el calendario se suelta: su formulario no llegó a abrirse.
    setSeleccion((s) => (s.varios ? s : SIN_SELECCION));
  }, []);

  const abrirDeVerdad = useCallback((apertura: Apertura, dias: string[]) => {
    setAviso(null);
    // Las dos hojas no conviven.
    cerrarSemana();
    setFormulario({ ...apertura, vez: ++veces.current });
    // Al copiar, cada clic en el calendario agrega un día.
    setSeleccion({ dias, ancla: dias.at(-1) ?? null, varios: dias.length > 1 || apertura.modo === "copiar" });
  }, [cerrarSemana]);
  const abrir = useCallback(
    (apertura: Apertura, dias: string[]) => intentar(() => abrirDeVerdad(apertura, dias)),
    [intentar, abrirDeVerdad]
  );
  const cerrar = useCallback(() => {
    setFormulario(null);
    setSeleccion(SIN_SELECCION);
  }, []);
  const abrirLaSemana = useCallback(() => {
    cerrar();
    setAviso(null);
    setSemana((s) => ({ ...s, abierta: true }));
  }, [cerrar]);
  // Un enlace con `?accion=no-atiende` llega con el formulario abierto (078 · U4).
  useEffect(() => {
    if (!datos || !porAbrir.current) return;
    porAbrir.current = false;
    abrir({ modo: "crear", campos: camposNuevos(datos, null, "no_atiende") }, []);
  }, [datos, abrir]);
  // Y uno con `?accion=semana`, con la hoja del horario (081 · H7). Una sola vez.
  useEffect(() => {
    if (!datos || !semanaPorAbrir.current) return;
    semanaPorAbrir.current = false;
    abrirLaSemana();
  }, [datos, abrirLaSemana]);
  // En el teléfono la hoja tapa la mitad de abajo: el día que se abrió sube a la vista (L9).
  const vez = formulario?.vez;
  useEffect(() => {
    if (vez === undefined || !window.matchMedia(ANGOSTA).matches) return;
    document.querySelector('[data-elegido="true"]')?.scrollIntoView({ block: "start" });
  }, [vez]);
  // Escape cierra el formulario y suelta los días (L6), o cierra la hoja del horario (081 · H5).
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      // Un diálogo encima se lleva la tecla: el navegador lo cierra a él.
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      if (!semana.abierta) return cerrar();
      // Sin esto, la misma pulsación podría cerrar la pregunta que está abriendo.
      if (conCambios) e.preventDefault();
      intentar(cerrarSemana);
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [cerrar, semana.abierta, conCambios, intentar, cerrarSemana]);

  // «Deshacer» se ofrece un rato; lo que el aviso explica (días que no entraron) se queda.
  useEffect(() => {
    if (!aviso || aviso.deshacer.length === 0 || deshaciendo) return;
    const espera = window.setTimeout(() => setAviso(aviso.notas.length > 0 ? { ...aviso, deshacer: [] } : null), DESHACER_MS);
    return () => window.clearTimeout(espera);
  }, [aviso, deshaciendo]);

  function alTerminar(hecho: Hecho) {
    cerrar();
    void recargar();
    if (!datos) return;
    if (hecho.estado === "pendiente") {
      const texto = datos.puedo === "directo"
        ? "Quedó en Pendientes: resuelve las citas para aplicar el cambio."
        : "Se envió al supervisor: el cambio se aplica cuando resuelva las citas.";
      return setAviso({ texto, notas: [], deshacer: [] });
    }
    if (hecho.estado === "retirada") {
      return setAviso({ texto: "Solicitud retirada: el día sigue como estaba.", notas: [], deshacer: [] });
    }
    const { cambio, notas } = hecho;
    const deshacer = pasosParaDeshacer({
      profesionalId: datos.profesional.id, cambio, series: datos.series, festivos, hoy: datos.hoy, timezone: datos.timezone,
    });
    setAviso({ texto: fraseDeHecho(cambio, datos.timezone), notas, deshacer });
  }

  /** L8 — La operación inversa por las mismas rutas. Si algo no vuelve, se dice qué. */
  async function deshacer(pasos: PasoInverso[]) {
    setDeshaciendo(true);
    let fallo: string | null = null;
    for (const { tipo, cuerpo } of pasos) {
      const r = await pedir<{ dias: DiaEvaluado[] }>(tipo === "quitar" ? `${RUTA}/quitar` : RUTA, "POST", cuerpo, "no hubo respuesta");
      fallo = !r.ok ? r.message : r.status === 202 ? "Deja citas por fuera, así que quedó en Pendientes." : fraseDeOmitidos(r.json.dias);
      if (fallo) break;
    }
    setDeshaciendo(false);
    setAviso({ texto: fallo ? `No se pudo deshacer todo. ${fallo}` : "Listo: quedó como estaba.", notas: [], deshacer: [] });
    void recargar();
  }

  function elegir(id: string) {
    if (id === elegido) return;
    intentar(() => {
      cerrar();
      cerrarSemana();
      setAviso(null);
      setElegido(id);
      setDatos(null);
      // Recargar o compartir el enlace abre con el mismo profesional.
      window.history.replaceState(null, "", `?${new URLSearchParams({ profesional: id })}`);
    });
  }

  const deElegido = datos && datos.profesional.id === elegido ? datos : null;
  /** 081 · H9 — Un doctor inactivo solo está en la lista mientras se mira. */
  const inactivo = deElegido?.profesional.activo === false ? deElegido : null;
  const listaVisible = useMemo(() => {
    if (!lista || !inactivo || lista.some((p) => p.id === inactivo.profesional.id)) return lista ?? [];
    const { profesional: { id, nombre }, puedo, semanal } = inactivo;
    const diasSemana = WEEKDAYS.filter((dia) => semanal.some((f) => f.dia === dia));
    return [...lista, { id, nombre: `${nombre} · inactivo`, especialidades: "", diasSemana, fechasFuturas: 0, puedo }];
  }, [lista, inactivo]);

  // Todo el año, no solo los meses a la vista: una selección puede empezar en un mes y seguir en otro.
  const elegibles = useMemo(
    () => (datos ? diasElegibles(eachDateInRange(datos.hoy, addDaysISO(datos.hoy, LIMITES_078.diasHaciaAdelante)), datos) : []),
    [datos]
  );
  const alGesto = useCallback((gesto: GestoDelCalendario) => {
    if (!datos || (gesto.tipo !== "arrastre" && !elegibles.includes(gesto.fecha))) return;
    // De un día sin leer no se sabe qué tiene: abrirlo como vacío llevaría a cargarlo encima.
    const { from, to } = leido.current;
    if (gesto.tipo !== "arrastre" && (gesto.fecha < from || gesto.fecha > to)) return;
    const siguiente = seleccionar(seleccion, gesto, elegibles);
    setSeleccion(siguiente);
    // Un día abre su formulario; con varios, primero se terminan de elegir («Seguir»).
    if (siguiente.varios || !siguiente.dias[0]) return;
    // Un formulario nuevo que aún no tiene día espera justo este clic.
    if (formulario?.modo === "crear" && seleccion.dias.length === 0) return;
    const { apertura, dias } = aperturaDelDia(datos, siguiente.dias[0]);
    abrir(apertura, dias);
  }, [datos, formulario, seleccion, elegibles, abrir]);
  /** Los días que cambia el propio formulario. */
  const copiando = formulario?.modo === "copiar";
  const ponerDias = useCallback((dias: string[]) => {
    setSeleccion({ dias, ancla: dias.at(-1) ?? null, varios: dias.length > 1 || copiando });
  }, [copiando]);

  /** Quitar una ausencia nunca deja citas fuera: no hace falta avisar antes. */
  async function quitarAusencia(entrada: Entrada) {
    if (!datos) return;
    const cuerpo = { profesionalId: datos.profesional.id, alcance: "dia", ausenciaIds: entrada.ids };
    const r = await pedir<CambioAplicado>(`${RUTA}/quitar`, "POST", cuerpo, "No se pudo quitar");
    if (r.ok) alTerminar({ estado: "aplicado", cambio: r.json, notas: [] });
    else setAviso({ texto: r.message, notas: [], deshacer: [] });
  }

  /** Desde el panel: un grupo o una serie se abre entero. */
  function abrirEntrada(entrada: Entrada, accion: "editar" | "copiar") {
    if (!datos) return;
    const cosa = cosasDelDia(entrada.dias[0]!, datos).find((c) => [...c.ids, ...c.ausenciaIds].some((id) => entrada.ids.includes(id)));
    if (!cosa) return;
    if (accion === "copiar" && !cosa.soloQuitar) abrir({ modo: "copiar", campos: cosa }, []);
    else abrir({ modo: "editar", campos: cosa, toda: cosa.serie !== null }, cosa.dias);
  }

  function agregar() {
    if (deElegido) abrir({ modo: "crear", campos: camposNuevos(deElegido, null) }, []);
  }
  const eligiendo = seleccion.varios && !formulario;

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
        {!fijo && listaVisible.length > 0 && (
          <select
            aria-label={profesional.uno}
            value={elegido ?? ""}
            onChange={(e) => elegir(e.target.value)}
            className="order-last h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[800px]:hidden"
          >
            {listaVisible.map((p) => (
              <option key={p.id} value={p.id}>{p.nombre}</option>
            ))}
          </select>
        )}
        <p className="text-[17px] font-semibold tracking-tight">{tituloDeMeses(mes, MESES)}</p>
        {cargando && deElegido && (
          <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-border-strong border-t-brand" aria-label="Cargando" />
        )}
        <div className="ml-auto flex items-center gap-2">
          {!fijo && <InterruptorDeCitas activa="disponibilidad" />}
          <Button size="sm" className="hidden min-[800px]:inline-flex" disabled={!deElegido} onClick={agregar}>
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

      {aviso && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-brand-tint px-4 py-2 text-sm text-brand-text sm:px-6">
          <p className="min-w-0">{[aviso.texto, ...aviso.notas].join(" ")}</p>
          {aviso.deshacer.length > 0 && (
            <button
              type="button"
              disabled={deshaciendo}
              onClick={() => void deshacer(aviso.deshacer)}
              className="font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {deshaciendo ? "Deshaciendo…" : "Deshacer"}
            </button>
          )}
          <button
            type="button"
            aria-label="Cerrar aviso"
            onClick={() => setAviso(null)}
            className="ml-auto inline-flex size-6 items-center justify-center rounded-full text-lg hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            ×
          </button>
        </div>
      )}

      {lista?.length === 0 && elegido === null ? (
        <EmptyState
          icon={UserRound}
          className="min-h-0 flex-1 p-8"
          title={`Sin ${enFrase(profesional.varios)}`}
          description={`Agrega ${enFrase(profesional.varios)} en Ajustes para cargar su disponibilidad.`}
        />
      ) : (
        <div
          className={cn(
            "flex min-h-0 flex-1 flex-col overflow-y-auto min-[800px]:flex-row min-[800px]:overflow-hidden",
            // Lo último de la página también se alcanza por encima de la hoja o del botón.
            formulario ? "max-[799px]:pb-[65dvh]" : "max-[799px]:pb-16"
          )}
        >
          <PanelProfesionales
            lista={listaVisible}
            elegido={elegido}
            onElegir={elegir}
            fijo={fijo}
            datos={deElegido}
            rango={rango}
            onEditarSemanal={deElegido ? abrirLaSemana : null}
            onEntrada={abrirEntrada}
            onQuitarAusencia={(entrada) => void quitarAusencia(entrada)}
          />
          <div className="min-w-0 shrink-0 space-y-4 p-4 min-[800px]:flex-1 min-[800px]:shrink min-[800px]:overflow-y-auto sm:px-6">
            {deElegido ? (
              <>
                {inactivo && (
                  <p role="status" className="rounded-lg border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
                    Inactivo: no se ofrece hasta que lo actives.
                  </p>
                )}
                <Leyenda />
                <CalendarioMeses datos={deElegido} mes={mes} cuantos={MESES} cargando={cargando} elegibles={elegibles} seleccion={seleccion} onGesto={alGesto} />
                {eligiendo && (
                  <BarraDeSeleccion
                    cuantos={seleccion.dias.length}
                    onCancelar={cerrar}
                    onSeguir={() => abrir({ modo: "crear", campos: camposNuevos(deElegido, seleccion.dias[0]!) }, seleccion.dias)}
                  />
                )}
                {!eligiendo && !formulario && (
                  <div className="fixed bottom-6 right-6 z-10 flex gap-2 min-[800px]:hidden">
                    {/* Con el dedo no se arrastra: los días se eligen de a uno. */}
                    <Button variant="outline" className="bg-popover shadow-pop" onClick={() => setSeleccion({ dias: [], ancla: null, varios: true })}>
                      Elegir varios
                    </Button>
                    <Button className="shadow-pop" onClick={agregar}>
                      <Plus className="h-4 w-4" aria-hidden />
                      Agregar
                    </Button>
                  </div>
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
              onAbrir={abrir}
              onCerrar={cerrar}
              onHecho={alTerminar}
            />
          )}
          {semana.abierta && deElegido && (
            <Hoja titulo="Horario de la semana" subtitulo={deElegido.profesional.nombre} tamano="amplio" onCerrar={() => intentar(cerrarSemana)}>
              <HorarioProfesional
                key={deElegido.profesional.id}
                profesionalId={deElegido.profesional.id}
                onGuardado={() => void recargar()}
                onSucio={alEnsuciar}
              />
            </Hoja>
          )}
        </div>
      )}

      <Dialogo abierto={porConfirmar !== null} nombre="Cambios sin guardar" onCerrar={() => porConfirmar && seguirEditando()}>
        <div className="space-y-4">
          <p className="text-sm">Tienes cambios sin guardar en el horario de la semana.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={seguirEditando}>
              Seguir editando
            </Button>
            <Button
              type="button"
              onClick={() => {
                porConfirmar?.accion();
                setPorConfirmar(null);
              }}
            >
              Descartar cambios
            </Button>
          </div>
        </div>
      </Dialogo>
    </div>
  );
}

/** «N días elegidos · Cancelar · Seguir» (L6, L9). */
function BarraDeSeleccion({ cuantos, onCancelar, onSeguir }: { cuantos: number; onCancelar: () => void; onSeguir: () => void }) {
  return (
    <div className="sticky bottom-4 z-10 mx-auto flex w-fit items-center gap-2 whitespace-nowrap rounded-full border bg-popover py-1.5 pl-4 pr-1.5 shadow-pop">
      <p role="status" className="text-sm font-semibold">
        {cuantos === 0 ? "Toca los días" : cuantos === 1 ? "1 día elegido" : `${cuantos} días elegidos`}
      </p>
      <Button size="sm" variant="ghost" onClick={onCancelar}>
        Cancelar
      </Button>
      <Button size="sm" disabled={cuantos === 0} onClick={onSeguir}>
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
