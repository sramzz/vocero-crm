"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PendientesPanel } from "@/components/agenda/pendientes-panel";
import { ResolverSolicitud } from "@/components/agenda/resolver-solicitud";
import { useEvents } from "@/components/use-events";
import { useVocabulario } from "@/components/vocabulario";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { opcionesDeBloqueo, type RecursosCalendario } from "@/lib/agenda-profesionales";
import {
  filtrarPorProfesional,
  filtroVigente,
  opcionesDelFiltro,
  FILTRO_TODOS,
  type OpcionDeFiltro,
} from "@/lib/filtro-citas-profesional";
import { enFrase, type Vocabulario } from "@/lib/vocabulario";
import {
  cuentaComoCita,
  esDelFoco,
  filasDelRiel,
  franjasLibres,
  minutosDe,
  ocupacionSemanaSchema,
  textoDeContexto,
  type Foco,
  type OcupacionSemana,
} from "@/lib/time/semana-recursos";
import { huecosDeLaLista, sePuedeAgendar, textoDeHuecos, type Borrador } from "@/lib/agendar-semana";
import { leerJson } from "@/lib/leer-json";
import {
  LIST_DEFAULT_DAYS,
  MAX_RANGE_DAYS,
  blockStartUtc,
  calendarVisible,
  clampListTo,
  coalesce,
  datesOf,
  daysBetween,
  hhmm,
  isCalendarView,
  longDayLabel,
  monthWeeks,
  rangeLabel,
  shiftRange,
  spanLabel,
  tzOffsetLabel,
  visibleRange,
  wallClock,
  workingBands,
  type CalendarView,
  type DateRange,
} from "@/lib/time/calendar";
import { addDaysISO, dayIsoInTz } from "@/lib/time/slots";
import type { WeeklyHours } from "@/server/agenda/settings";
import type { ResultadoEnvio } from "@/server/recordatorios/tipos";
import { cn } from "@/lib/utils";
import { AgendaList } from "./agenda-list";
import { AgendarPanel, useOpcionesDeHora, useTiposDeCita } from "./agendar-panel";
import { BlockDialog } from "./block-dialog";
import { BookingDrawer, type ActResult } from "./booking-drawer";
import type { Booking } from "./booking-look";
import { BuscarHueco, useHuecos, type Busqueda, type Hueco } from "./buscar-hueco";
import { CalendarToolbar } from "./calendar-toolbar";
import { MonthGrid } from "./month-grid";
import { RecursosGrid } from "./recursos-grid";
import { RielRecursos } from "./riel-recursos";
import { SemanaRecursos } from "./semana-recursos";
import { TimeGrid } from "./time-grid";

/**
 * 015 → 215 — Citas: lo agendado por el operador y por la IA, en un
 * calendario como el de Google o Zoom (Día, Semana, Mes y Lista), con sus
 * acciones en un panel lateral.
 *
 * Solo se piden las citas del rango visible (`/api/bookings?from=&to=`), y la
 * vista se mantiene viva por SSE: la IA agenda mientras alguien mira. La
 * disponibilidad NO se pide aquí: solo al abrir «Reprogramar».
 */

/** Preferencias de quien mira, en su navegador: no son datos del negocio. */
const VIEW_KEY = "vocero:citas:vista";
const CANCELLED_KEY = "vocero:citas:canceladas";
const TESTS_KEY = "vocero:citas:pruebas";
/** 075 — «Por doctor» o «Por consultorio» en la vista Día (solo con el modo por profesional). */
const RECURSO_KEY = "vocero:citas:recurso";

/** Una ráfaga de eventos SSE (una cita y su enlace) se paga con UNA consulta. */
const SSE_COALESCE_MS = 250;

type Loaded = { key: string; bookings: Booking[]; truncated: boolean };

function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null; // modo privado o almacenamiento bloqueado
  }
}

function writePref(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // idem: la preferencia es una comodidad, no un requisito
  }
}

/** Cuántas horas enseña «Buscar hueco» (H2). */
const MAX_HUECOS = 8;

const minutoDe = (hora: string) => {
  const [h = 0, m = 0] = hora.split(":").map(Number);
  return h * 60 + m;
};

const keyOf = (r: DateRange) => `${r.from}|${r.to}`;

const SIN_SEDES: string[] = [];

export function BookingsClient({
  initialView,
  initialDate,
  initialListTo,
  timezone: initialTimezone,
  weeklyHours: initialWeeklyHours,
  modoProfesional = false,
  esPropietario = false,
  sedesQueConfigura = SIN_SEDES,
  conDisponibilidad = false,
  abrirPendientes = false,
  moneda,
}: {
  initialView: CalendarView | null;
  initialDate: string;
  initialListTo: string | null;
  timezone: string;
  weeklyHours: WeeklyHours;
  /** 075 — el modo por profesional corre (la bandera y el interruptor): Citas abre en Día. */
  modoProfesional?: boolean;
  /** 075 — quien bloquea «Toda la agenda» (T48b). */
  esPropietario?: boolean;
  /** 075 — las sedes donde puede bloquear una sala (T48b); solo se calcula con el modo encendido. */
  sedesQueConfigura?: "todas" | string[];
  /** 078 — si se ve el interruptor «Citas | Disponibilidad» (L1). */
  conDisponibilidad?: boolean;
  /** 078 — `?pendientes=1`: la vista «Disponibilidad» manda aquí a resolver un cambio. */
  abrirPendientes?: boolean;
  /** 080 — la del negocio: el panel «Agendar cita» dice con ella el precio del tipo de cita. */
  moneda: string;
}) {
  const vocabulario = useVocabulario();
  // La vista se resuelve al montar (URL › última usada › tamaño de pantalla):
  // el servidor no sabe si esto es un celular.
  const [view, setView] = useState<CalendarView | null>(null);
  const [anchor, setAnchor] = useState(initialDate);
  const [listTo, setListTo] = useState<string | null>(initialListTo);
  const [timezone, setTimezone] = useState(initialTimezone);
  const [weeklyHours, setWeeklyHours] = useState(initialWeeklyHours);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [showCancelled, setShowCancelled] = useState(false);
  const [showTests, setShowTests] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<Booking | null>(null);
  const [blockDraft, setBlockDraft] = useState<{ day: string; time: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  // 075 — solo existen con el modo encendido: la respuesta trae `recursos`.
  const [recursos, setRecursos] = useState<RecursosCalendario | null>(null);
  const [agrupar, setAgrupar] = useState<"profesional" | "sala">("profesional");
  const [sedeFiltro, setSedeFiltro] = useState<string | null>(null);
  const [profesionalFiltro, setProfesionalFiltro] = useState(FILTRO_TODOS);
  // 080 — el profesional o la sala elegidos en el riel de la Semana.
  const [foco, setFoco] = useState<Foco | null>(null);
  // 080 — lo libre y lo ocupado de la semana, para quien agenda desde aquí. `datos` es `null` si no se pudo leer.
  const [ocupacionLeida, setOcupacionLeida] = useState<{ key: string; datos: OcupacionSemana | null } | null>(null);
  const [vueltaOcupacion, setVueltaOcupacion] = useState(0);
  /** Lo que se está agendando desde la semana; con él, el panel ocupa el lugar del riel. */
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  /** «Buscar hueco»: sigue puesta debajo del panel cuando se llega a él desde una hora. */
  const [busqueda, setBusqueda] = useState<Busqueda | null>(null);
  const [huecoResaltado, setHuecoResaltado] = useState<string | null>(null);
  const [agendada, setAgendada] = useState<{ bookingId: string; texto: string } | null>(null);
  /** Lo que tenía el foco del teclado al abrir: ahí vuelve al cerrar. */
  const abiertoDesde = useRef<Element | null>(null);
  // 075 (T55) — «Pendientes»: solo con el modo por profesional encendido.
  const [pendientesAbierto, setPendientesAbierto] = useState(abrirPendientes);
  const [pendientesCuenta, setPendientesCuenta] = useState<number | null>(null);
  /** La solicitud que se está resolviendo (T56) y lo que se le dice a Pendientes al cerrarla. */
  const [resolviendo, setResolviendo] = useState<string | null>(null);
  const [avisoPendientes, setAvisoPendientes] = useState<string | null>(null);
  /** Sube con cada evento `agenda.pendientes`: el panel abierto vuelve a pedir su lista. */
  const [revisionPendientes, setRevisionPendientes] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    setShowCancelled(readPref(CANCELLED_KEY) === "1");
    setShowTests(readPref(TESTS_KEY) === "1");
    setAgrupar(readPref(RECURSO_KEY) === "sala" ? "sala" : "profesional");
    const stored = readPref(VIEW_KEY);
    // URL › la última usada › con el modo por profesional, Día › el tamaño de la pantalla.
    setView(
      initialView ??
        (isCalendarView(stored)
          ? stored
          : modoProfesional || window.matchMedia("(max-width: 767px)").matches
            ? "dia"
            : "semana")
    );
    // La línea de "ahora" y el resaltado de hoy se mueven solos.
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, [initialView, modoProfesional]);

  const range = useMemo(
    () => (view ? visibleRange(view, anchor, listTo) : null),
    [view, anchor, listTo]
  );
  const days = useMemo(() => (range ? datesOf(range) : []), [range]);
  const rangeKey = range ? keyOf(range) : null;
  const rangeRef = useRef(rangeKey);
  rangeRef.current = rangeKey;

  const load = useCallback(async (key: string) => {
    const [from, to] = key.split("|") as [string, string];
    const id = ++seq.current;
    setLoading(true);
    const res = await fetch(`/api/bookings?from=${from}&to=${to}`).catch(() => null);
    const data = res?.ok
      ? ((await res.json().catch(() => null)) as {
          bookings: Booking[];
          timezone: string;
          weeklyHours: WeeklyHours;
          truncated?: boolean;
          recursos?: RecursosCalendario;
        } | null)
      : null;
    // Varias navegaciones seguidas: solo se pinta la respuesta del último rango.
    if (id !== seq.current) return;
    setLoading(false);
    if (!data) {
      setLoadError(true);
      return;
    }
    setLoadError(false);
    setTimezone(data.timezone);
    setWeeklyHours(data.weeklyHours);
    setRecursos(data.recursos?.modoProfesional === true ? data.recursos : null);
    setLoaded({ key, bookings: data.bookings, truncated: Boolean(data.truncated) });
  }, []);

  const reload = useCallback(async () => {
    if (rangeRef.current) await load(rangeRef.current);
  }, [load]);

  useEffect(() => {
    if (rangeKey) void load(rangeKey);
  }, [rangeKey, load]);

  // El número del botón «Pendientes»: al montar y con cada evento. Un fallo deja el último número.
  const pedirCuentaPendientes = useCallback(async () => {
    if (!modoProfesional) return;
    const res = await fetch("/api/agenda/pendientes/cuenta").catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as { total?: unknown } | null) : null;
    if (typeof json?.total === "number") setPendientesCuenta(json.total);
  }, [modoProfesional]);
  useEffect(() => {
    void pedirCuentaPendientes();
  }, [pedirCuentaPendientes]);

  // La agenda cambia también cuando agenda la IA. Antes cada evento pedía la
  // lista Y la disponibilidad de toda la ventana; ahora una ráfaga de eventos
  // se paga con UNA consulta del rango visible, y la disponibilidad solo se
  // pide al abrir «Reprogramar».
  const sse = useMemo(() => coalesce(() => void reload(), SSE_COALESCE_MS), [reload]);
  useEffect(() => () => sse.cancel(), [sse]);
  useEvents({
    onBookingUpdated: sse.trigger,
    onAgendaPendientes: () => {
      if (!modoProfesional) return;
      void pedirCuentaPendientes();
      setRevisionPendientes((n) => n + 1);
    },
    onReconnect: () => {
      sse.trigger();
      if (!modoProfesional) return;
      void pedirCuentaPendientes();
      setRevisionPendientes((n) => n + 1);
    },
    onMessageStatus: ({ messageId }) => {
      if (loaded?.bookings.some((cita) => cita.linkDelivery?.messageId === messageId)) sse.trigger();
    },
    onConversationUpdated: ({ conversation }) => {
      if (!conversation || typeof conversation !== "object" || !("id" in conversation)) return;
      if (loaded?.bookings.some((cita) => cita.conversationId === conversation.id &&
        (cita.linkPending || cita.linkNeedsDelivery))) sse.trigger();
    },
  });

  // La URL dice lo que se está viendo: recargar o compartir abre ahí mismo.
  useEffect(() => {
    if (!view) return;
    const params = new URLSearchParams({ vista: view });
    if (view === "lista") {
      params.set("desde", anchor);
      params.set("hasta", clampListTo(anchor, listTo));
    } else {
      params.set("fecha", anchor);
    }
    window.history.replaceState(null, "", `?${params.toString()}`);
  }, [view, anchor, listTo]);

  const today = now === null ? null : dayIsoInTz(new Date(now), timezone);
  const nowMinutes = now === null ? 0 : wallClock(new Date(now), timezone).minutes;

  const all = useMemo(() => loaded?.bookings ?? [], [loaded]);
  // 075 — el filtro por profesional vale en Mes y Lista; en Día mandan las columnas y en Semana, el riel (080).
  const opcionesProfesional = useMemo(
    () => (recursos ? opcionesDelFiltro(all, recursos, vocabulario) : []),
    [all, recursos, vocabulario]
  );
  const filtroProfesional = filtroVigente(profesionalFiltro, opcionesProfesional);
  const filtradas = useMemo(
    () => (recursos && view !== "dia" && view !== "semana" ? filtrarPorProfesional(all, filtroProfesional) : all),
    [all, recursos, view, filtroProfesional]
  );
  const visible = useMemo(
    () => calendarVisible(filtradas, { showCancelled, showTests }),
    [filtradas, showCancelled, showTests]
  );
  const counts = useMemo(() => {
    const inRange = filtradas.filter((b) => {
      const day = dayIsoInTz(new Date(b.scheduledAtUtc), timezone);
      return range !== null && day >= range.from && day <= range.to;
    });
    const shown = showTests ? inRange : inRange.filter((b) => !b.isTest);
    return {
      sessions: shown.filter((b) => b.kind === "session" && b.status !== "cancelada").length,
      blocks: shown.filter((b) => b.kind === "block" && b.status !== "cancelada").length,
      cancelled: shown.filter((b) => b.status === "cancelada").length,
      tests: inRange.filter((b) => b.isTest).length,
      google: inRange.some((b) => b.connector === "google"),
    };
  }, [filtradas, timezone, range, showTests]);

  const selected = selectedId
    ? (all.find((b) => b.id === selectedId) ?? (snapshot?.id === selectedId ? snapshot : null))
    : null;

  function select(b: Booking) {
    setSelectedId(b.id);
    setSnapshot(b);
  }

  const closeDrawer = useCallback(() => setSelectedId(null), []);

  // 080 — la Semana por recurso: el riel, el foco y la franja de contexto.
  const semanaRecursos = view === "semana" ? recursos : null;
  const filas = useMemo(
    () => (semanaRecursos && today ? filasDelRiel({ recursos: semanaRecursos, citas: all, dias: days, hoy: today, timezone }) : null),
    [semanaRecursos, today, all, days, timezone]
  );
  // Se vuelve a pedir cada vez que se recargan las citas (también por un evento):
  // lo que cambió una puede haber cambiado la otra.
  const agendaAqui = semanaRecursos?.puedoAgendar === true;
  const paraOcupacion = agendaAqui && loaded?.key === rangeKey ? loaded : null;
  useEffect(() => {
    if (!paraOcupacion) return;
    const { key } = paraOcupacion;
    const [from, to] = key.split("|") as [string, string];
    const aborto = new AbortController();
    void leerJson(`/api/agenda/ocupacion?from=${from}&to=${to}`, ocupacionSemanaSchema, aborto.signal).then((datos) => {
      if (!aborto.signal.aborted) setOcupacionLeida({ key, datos });
    });
    return () => aborto.abort();
  }, [paraOcupacion, vueltaOcupacion]);
  const deEstaSemana = agendaAqui && ocupacionLeida?.key === rangeKey ? ocupacionLeida : null;
  const ocupacion = deEstaSemana?.datos ?? null;
  const fallaOcupacion = deEstaSemana !== null && ocupacion === null;

  const enFoco = foco && filas
    ? (foco.tipo === "profesional" ? filas.profesionales : filas.salas).find((f) => f.id === foco.id)
    : undefined;
  const minutosLibres = useMemo(
    () => (foco && ocupacion && semanaRecursos
      ? days.reduce((n, dia) => n + minutosDe(franjasLibres({ ocupacion, foco, dia, salas: semanaRecursos.salas, weeklyHours, timezone })), 0)
      : null),
    [foco, ocupacion, semanaRecursos, days, weeklyHours, timezone]
  );
  // Quien ya no está (se dio de baja, o es de otra sede) no puede seguir en el foco.
  useEffect(() => {
    if (foco && filas && !enFoco) setFoco(null);
  }, [foco, filas, enFoco]);

  // Agendar desde la semana: el borrador, y lo que el servidor dice de él.
  const cambiarBorrador = useCallback(
    (cambio: (actual: Borrador) => Borrador) => setBorrador((actual) => actual && cambio(actual)),
    []
  );
  const lateralAbierto = borrador !== null || busqueda !== null;
  const lectura = useOpcionesDeHora(borrador, timezone, cambiarBorrador);
  const lecturaDeTipos = useTiposDeCita(lateralAbierto);
  const { opciones } = lectura;
  const fantasma = borrador && {
    dia: borrador.dia,
    inicioMin: minutoDe(borrador.hora),
    minutos: opciones ? (Date.parse(opciones.hora.endUtc) - Date.parse(opciones.hora.startUtc)) / 60_000 : 30,
    titulo: borrador.persona?.nombre ?? "Nueva cita",
    detalle: [
      borrador.hora,
      opciones?.salas.find((s) => s.id === borrador.salaId)?.nombre,
      lecturaDeTipos.tipos?.find((t) => t.id === borrador.servicioId)?.nombre,
    ].filter(Boolean).join(" · "),
    valido: opciones === null || sePuedeAgendar(borrador, opciones),
  };
  // Fuera de la semana (o sin permiso para agendar) no hay panel que valga.
  useEffect(() => {
    if (agendaAqui) return;
    setBorrador(null);
    setBusqueda(null);
  }, [agendaAqui]);

  // Las horas de «Buscar hueco»: las que quedan de la semana visible, hasta donde se puede agendar.
  const consultaDeHuecos = (() => {
    const [primero, ultimo] = [days[0], days.at(-1)];
    if (!busqueda?.servicio || !today || !primero || !ultimo || !deEstaSemana) return null;
    const from = primero > today ? primero : today;
    const to = ocupacion && ocupacion.hastaDia < ultimo ? ocupacion.hastaDia : ultimo;
    if (from > to) return "";
    return new URLSearchParams({
      from, to, servicioId: busqueda.servicio.id, cualquiera: "1",
      ...(foco && { [foco.tipo === "sala" ? "salaId" : "profesionalId"]: foco.id }),
    }).toString();
  })();
  const busca = useHuecos(consultaDeHuecos);
  const huecos = consultaDeHuecos === ""
    ? []
    : busca.huecos && huecosDeLaLista(busca.huecos, {
        jornada: busqueda?.jornada ?? "todo",
        sedeIds: semanaRecursos?.salas.map((s) => s.sedeId) ?? [],
        max: MAX_HUECOS,
      });
  const conHuecos = busqueda?.servicio && !borrador ? (huecos ?? []) : [];
  // Al cerrar, el teclado vuelve a donde estaba; si eso ya no existe, al riel.
  useEffect(() => {
    if (lateralAbierto || !abiertoDesde.current) return;
    const antes = abiertoDesde.current;
    abiertoDesde.current = null;
    const destino = antes !== document.body && antes.isConnected
      ? antes
      : [...document.querySelectorAll<HTMLElement>("[data-lateral] button, [data-lateral] select")].find((el) => el.offsetParent !== null);
    if (destino instanceof HTMLElement) destino.focus();
  }, [lateralAbierto]);

  // Esc quita el foco, salvo que haya algo abierto encima: eso se cierra primero y con su propia tecla.
  const algoAbierto = lateralAbierto || selected !== null || blockDraft !== null || pendientesAbierto || resolviendo !== null;
  useEffect(() => {
    if (!foco || !semanaRecursos || algoAbierto) return;
    const alPulsar = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      setFoco(null);
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [foco, semanaRecursos, algoAbierto]);

  /** Lleva el calendario a un día si no se ve en pantalla. */
  function reveal(day: string) {
    if (!view || !range) return;
    if (day >= range.from && day <= range.to) return;
    if (view === "lista") {
      const span = daysBetween(range.from, range.to);
      setAnchor(day);
      setListTo(addDaysISO(day, span));
    } else {
      setAnchor(day);
    }
  }

  function changeView(next: CalendarView) {
    if (next === "lista" && view !== "lista") {
      setListTo(addDaysISO(anchor, LIST_DEFAULT_DAYS - 1));
    }
    setNotice(null);
    setView(next);
    writePref(VIEW_KEY, next);
  }

  function goToday() {
    if (!today || !view || !range) return;
    if (view === "lista") setListTo(addDaysISO(today, daysBetween(range.from, range.to)));
    setAnchor(today);
    setNotice(null);
  }

  function shift(dir: 1 | -1) {
    if (!view) return;
    const next = shiftRange(view, anchor, dir, listTo);
    setAnchor(next.anchor);
    if (view === "lista") setListTo(next.listTo);
  }

  function changeListRange(from: string, to: string) {
    const clamped = clampListTo(from, to);
    setNotice(
      daysBetween(from, to) > MAX_RANGE_DAYS - 1
        ? `La lista abarca hasta ${MAX_RANGE_DAYS} días: se muestra del ${spanLabel({ from, to: clamped })}.`
        : null
    );
    setAnchor(from);
    setListTo(clamped);
  }

  function openDay(day: string) {
    setAnchor(day);
    setView("dia");
  }

  /** 080 — Se tocó una hora de la semana: abre el panel ahí o, si ya está abierto, solo cambia el día y la hora. */
  function agendarEn(dia: string, minuto: number) {
    const hora = hhmm(minuto);
    const inicio = blockStartUtc(dia, hora, timezone);
    if (!inicio || Date.parse(inicio) < Date.now()) {
      setNotice("Esa hora ya pasó. Elige una desde ahora.");
      return;
    }
    setNotice(null);
    setSelectedId(null);
    abiertoDesde.current ??= document.activeElement ?? document.body;
    const delFoco = (tipo: Foco["tipo"]) => (foco?.tipo === tipo ? foco.id : null);
    setBorrador((actual) =>
      actual
        ? { ...actual, dia, hora }
        : {
            persona: null, dia, hora, servicioId: busqueda?.servicio?.id ?? null,
            profesionalId: delFoco("profesional"), salaId: delFoco("sala"),
            origen: {
              profesional: foco?.tipo === "profesional" ? "foco" : "sugerencia",
              sala: foco?.tipo === "sala" ? "foco" : "sugerencia",
            },
          }
    );
  }

  /** 080 — Una hora de «Buscar hueco»: el panel llega con todo puesto (H4). */
  function agendarHueco(hueco: Hueco) {
    setNotice(null);
    setSelectedId(null);
    setHuecoResaltado(null);
    setBorrador({
      persona: null, dia: hueco.dayIso, hora: hueco.time, servicioId: busqueda?.servicio?.id ?? null,
      profesionalId: hueco.profesional.id, salaId: hueco.sala.id,
      origen: { profesional: "sugerencia", sala: foco?.tipo === "sala" ? "foco" : "sugerencia" },
    });
  }

  function abrirBusqueda() {
    setNotice(null);
    setSelectedId(null);
    setBorrador(null);
    abiertoDesde.current ??= document.activeElement ?? document.body;
    setBusqueda((actual) => actual ?? { servicio: null, jornada: "todo" });
  }

  function cerrarLateral() {
    setBorrador(null);
    setBusqueda(null);
    setHuecoResaltado(null);
  }

  /**
   * 075 T48b — a qué puede aplicar un bloqueo (solo con el modo encendido y ya
   * cargados los recursos). Sin ninguna, quien mira no puede bloquear nada.
   */
  const opcionesBloqueo = useMemo(
    () =>
      recursos
        ? opcionesDeBloqueo(
            { modoProfesional: true, esPropietario, sedesQueConfigura, salas: recursos.salas },
            vocabulario
          )
        : [],
    [recursos, esPropietario, sedesQueConfigura, vocabulario]
  );
  const puedeBloquear = recursos === null || opcionesBloqueo.length > 0;

  /** Bloquear: en el hueco tocado o, desde la barra, en la próxima media hora. */
  function openBlock(day?: string, time?: string) {
    if (!puedeBloquear) return;
    setSelectedId(null);
    if (day && time) {
      setBlockDraft({ day, time });
      return;
    }
    const base =
      today && range && today >= range.from && today <= range.to ? today : (range?.from ?? anchor);
    let start = workingBands(weeklyHours, base)[0]?.startMin ?? 9 * 60;
    if (base === today) {
      start = Math.min(23 * 60 + 30, Math.max(start, Math.ceil((nowMinutes + 1) / 30) * 30));
    }
    setBlockDraft({ day: base, time: hhmm(start) });
  }

  /**
   * 075 (T55) — «Ver» de una fila fija de Pendientes: cierra el panel y pone la
   * Lista, de hoy al tope de días que cabe, con el filtro «Sin {profesional}» o
   * «Ya no atienden». El filtro se queda aunque aún no haya citas cargadas que lo
   * cumplan: `filtroVigente` lo aplica en cuanto llegan.
   */
  function verCitasPorRevisar(filtro: string) {
    if (!today) return;
    setPendientesAbierto(false);
    setNotice(null);
    setSelectedId(null);
    setProfesionalFiltro(filtro);
    setAnchor(today);
    setListTo(addDaysISO(today, MAX_RANGE_DAYS - 1));
    setView("lista");
  }

  async function act(b: Booking, body: Record<string, unknown>): Promise<ActResult> {
    const res = await fetch(`/api/bookings/${b.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as {
      aviso?: ResultadoEnvio;
      pendienteId?: string | null;
      error?: { message?: string };
    } | null;
    if (!res?.ok) {
      return { ok: false, message: data?.error?.message ?? "No se pudo completar la acción" };
    }
    await reload();
    return { ok: true, aviso: data?.aviso, pendienteId: data?.pendienteId };
  }

  if (!view || !range || !today) {
    return (
      <div className="flex h-full flex-col">
        <header className="border-b px-4 py-3 sm:px-6 sm:py-4">
          <h2 className="text-[17px] font-bold tracking-tight">Citas</h2>
        </header>
        <p className="p-6 text-sm text-text-3">Cargando…</p>
      </div>
    );
  }

  const ready = loaded?.key === rangeKey;
  const citaAgendada = agendada && all.find((b) => b.id === agendada.bookingId);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <CalendarToolbar
        view={view}
        anchor={anchor}
        listTo={clampListTo(anchor, listTo)}
        label={rangeLabel(view, anchor, listTo)}
        loading={loading}
        onToday={goToday}
        onShift={shift}
        onJump={setAnchor}
        onView={changeView}
        onListRange={changeListRange}
        onBlock={puedeBloquear ? () => openBlock() : undefined}
        onBuscarHueco={agendaAqui ? abrirBusqueda : undefined}
        onPendientes={modoProfesional ? () => setPendientesAbierto(true) : undefined}
        pendientes={pendientesCuenta}
        conDisponibilidad={conDisponibilidad}
      />

      {/* En escritorio ancho el panel de la cita EMPUJA el calendario en vez
          de taparlo: la semana entera sigue a la vista con la cita marcada. */}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <StatusBar
            counts={counts}
            timezone={timezone}
            showCancelled={showCancelled}
            showTests={showTests}
            onShowCancelled={(next) => {
              setShowCancelled(next);
              writePref(CANCELLED_KEY, next ? "1" : "0");
            }}
            onShowTests={(next) => {
              setShowTests(next);
              writePref(TESTS_KEY, next ? "1" : "0");
            }}
          />

          {(loadError || loaded?.truncated || notice) && (
            <div className="space-y-1 px-4 pb-2 sm:px-6">
              {loadError && (
                <p role="alert" className="text-sm text-danger-text">
                  No se pudieron cargar las citas.{" "}
                  <button
                    type="button"
                    onClick={() => void reload()}
                    className="font-semibold underline"
                  >
                    Reintentar
                  </button>
                </p>
              )}
              {loaded?.truncated && (
                <p className="text-sm text-warning-text">
                  Este rango tiene demasiadas citas para mostrarlas todas: acórtalo para verlas
                  completas.
                </p>
              )}
              {notice && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <p role="status" className="text-sm text-text-2">{notice}</p>
                  {agendada?.texto === notice && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!citaAgendada}
                      onClick={() => citaAgendada && select(citaAgendada)}
                    >
                      Ver cita
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {recursos && view !== "semana" && (
            <ControlesDeRecursos
              vista={view}
              recursos={recursos}
              vocabulario={vocabulario}
              agrupar={agrupar}
              onAgrupar={(next) => {
                setAgrupar(next);
                writePref(RECURSO_KEY, next);
              }}
              sedeId={sedeFiltro}
              onSede={setSedeFiltro}
              opciones={opcionesProfesional}
              filtro={filtroProfesional}
              onFiltro={setProfesionalFiltro}
            />
          )}

          <div className="flex min-h-0 flex-1 flex-col px-2 pb-2 sm:px-4 sm:pb-4">
            {view === "dia" && !recursos && modoProfesional && !loaded ? (
              // Con el modo encendido la primera pintura es la de columnas: no se
              // enseña una rejilla de «Día» de hoy que un instante después cambia.
              <div className="min-h-0 flex-1 rounded-lg border bg-card" aria-busy />
            ) : view === "dia" && recursos ? (
              <RecursosGrid
                dia={days[0] ?? anchor}
                timezone={timezone}
                weeklyHours={weeklyHours}
                citas={visible}
                recursos={recursos}
                modo={agrupar}
                sedeId={sedeVigente(sedeFiltro, recursos)}
                onAbrir={(id) => {
                  const cita = visible.find((b) => b.id === id);
                  if (cita) select(cita);
                }}
                today={today}
                nowMinutes={nowMinutes}
                tzLabel={tzOffsetLabel(timezone, new Date(now ?? Date.now()))}
                selectedId={selectedId}
                ready={ready}
              />
            ) : semanaRecursos && filas ? (
              <div className="flex min-h-0 flex-1 flex-col gap-2 lg:flex-row lg:gap-3">
                <div data-lateral className="flex min-h-0 shrink-0 flex-col lg:w-[276px]">
                  {/* En pantalla ancha el panel ocupa su lugar; en una angosta es una hoja encima. */}
                  <div className={cn("flex min-h-0 flex-col", lateralAbierto && "lg:hidden")}>
                    <RielRecursos filas={filas} foco={foco} onFoco={setFoco} />
                  </div>
                  {borrador && (
                    <AgendarPanel
                      borrador={borrador}
                      onBorrador={cambiarBorrador}
                      lectura={lectura}
                      lecturaDeTipos={lecturaDeTipos}
                      ocupacion={ocupacion}
                      timezone={timezone}
                      weeklyHours={weeklyHours}
                      dias={days}
                      hoy={today}
                      debajo={selected !== null}
                      moneda={moneda}
                      onProfesional={(id) => {
                        if (foco?.tipo !== "sala") setFoco({ tipo: "profesional", id });
                      }}
                      onVolverAHuecos={busqueda ? () => setBorrador(null) : undefined}
                      onCerrar={cerrarLateral}
                      onAgendada={(cita) => {
                        cerrarLateral();
                        setAgendada(cita);
                        setNotice(cita.texto);
                        void reload();
                      }}
                      onOcupada={() => void reload()}
                    />
                  )}
                  {busqueda && !borrador && (
                    <BuscarHueco
                      busqueda={busqueda}
                      onBusqueda={setBusqueda}
                      lecturaDeTipos={lecturaDeTipos}
                      huecos={huecos}
                      falla={busca.falla}
                      onReintentar={busca.releer}
                      timezone={timezone}
                      resaltado={huecoResaltado}
                      onResaltar={setHuecoResaltado}
                      onElegir={agendarHueco}
                      onSemanaSiguiente={() => shift(1)}
                      debajo={selected !== null}
                      onCerrar={cerrarLateral}
                    />
                  )}
                </div>
                <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
                  <div data-contexto className="flex min-h-9 items-center justify-between gap-3 text-sm text-text-2">
                    <p className="min-w-0">
                      {conHuecos.length > 0 && busqueda?.servicio ? textoDeHuecos(busqueda.servicio.nombre, conHuecos.length) : textoDeContexto({
                        foco: enFoco ? { nombre: enFoco.nombre } : null,
                        citas: visible.filter((b) => cuentaComoCita(b) && esDelFoco(b, enFoco ? foco : null)).length,
                        minutosLibres,
                        conPanel: borrador !== null,
                        v: vocabulario,
                      })}
                    </p>
                    {enFoco && (
                      <Button type="button" size="sm" variant="outline" onClick={() => setFoco(null)}>
                        Ver todo
                      </Button>
                    )}
                  </div>
                  {fallaOcupacion && (
                    <p role="alert" className="text-sm text-danger-text">
                      No se pudieron calcular las horas libres.{" "}
                      <button type="button" onClick={() => setVueltaOcupacion((n) => n + 1)} className="font-semibold underline">
                        Reintentar
                      </button>
                    </p>
                  )}
                  <SemanaRecursos
                    days={days}
                    bookings={visible}
                    timezone={timezone}
                    weeklyHours={weeklyHours}
                    today={today}
                    nowMinutes={nowMinutes}
                    tzLabel={tzOffsetLabel(timezone, new Date(now ?? Date.now()))}
                    recursos={semanaRecursos}
                    foco={enFoco ? foco : null}
                    ocupacion={ocupacion}
                    fantasma={fantasma}
                    huecos={conHuecos.map((h) => ({
                      startUtc: h.startUtc, dia: h.dayIso, inicioMin: minutoDe(h.time),
                      minutos: (Date.parse(h.endUtc) - Date.parse(h.startUtc)) / 60_000,
                      etiqueta: `${h.time} ${h.profesional.nombre}`,
                      nombre: `Agendar ${longDayLabel(h.dayIso)} a las ${h.time}, con ${h.profesional.nombre} en ${h.sala.nombre}`,
                    }))}
                    huecoResaltado={huecoResaltado}
                    onHueco={(startUtc) => {
                      const hueco = conHuecos.find((h) => h.startUtc === startUtc);
                      if (hueco) agendarHueco(hueco);
                    }}
                    onResaltarHueco={setHuecoResaltado}
                    selectedId={selectedId}
                    ready={ready}
                    onSelect={select}
                    onOpenDay={openDay}
                    onAgendar={agendaAqui ? agendarEn : undefined}
                  />
                </div>
              </div>
            ) : view === "dia" || view === "semana" ? (
              <TimeGrid
                days={days}
                bookings={visible}
                timezone={timezone}
                weeklyHours={weeklyHours}
                today={today}
                nowMinutes={nowMinutes}
                tzLabel={tzOffsetLabel(timezone, new Date(now ?? Date.now()))}
                selectedId={selectedId}
                ready={ready}
                onSelect={select}
                onEmptySlot={(day, time) => openBlock(day, time)}
                onOpenDay={openDay}
              />
            ) : view === "mes" ? (
              <MonthGrid
                weeks={monthWeeks(anchor)}
                month={anchor.slice(0, 7)}
                bookings={visible}
                timezone={timezone}
                today={today}
                selectedId={selectedId}
                onSelect={select}
                onOpenDay={openDay}
              />
            ) : (
              <AgendaList
                range={range}
                bookings={visible}
                timezone={timezone}
                today={today}
                selectedId={selectedId}
                onSelect={select}
              />
            )}
          </div>
        </div>

        {selected && (
          <BookingDrawer
            booking={selected}
            timezone={timezone}
            today={today}
            nowMs={now ?? Date.now()}
            onClose={closeDrawer}
            onAct={(body) => act(selected, body)}
            onRescheduled={(startUtc) => reveal(dayIsoInTz(new Date(startUtc), timezone))}
            modoProfesional={recursos !== null}
            avisosAutomaticos={recursos?.avisosAutomaticos ?? false}
          />
        )}
      </div>

      {modoProfesional && pendientesAbierto && (
        <PendientesPanel
          revision={revisionPendientes}
          onCerrar={() => {
            setPendientesAbierto(false);
            setAvisoPendientes(null);
          }}
          onVer={verCitasPorRevisar}
          onResolver={setResolviendo}
          aviso={avisoPendientes}
        />
      )}

      {modoProfesional && resolviendo && (
        <ResolverSolicitud
          solicitudId={resolviendo}
          avisosAutomaticos={recursos?.avisosAutomaticos ?? false}
          timezone={timezone}
          today={today}
          onCerrar={(cierre) => {
            setResolviendo(null);
            setAvisoPendientes(cierre?.aviso ?? null);
            // Lo que se movió o canceló cambió el calendario, y la solicitud ya no está en la lista.
            setRevisionPendientes((n) => n + 1);
            void pedirCuentaPendientes();
            void reload();
          }}
        />
      )}

      {blockDraft && (
        <BlockDialog
          initialDay={blockDraft.day}
          initialTime={blockDraft.time}
          timezone={timezone}
          opciones={opcionesBloqueo}
          etiquetaAplica="Aplica a"
          onCancel={() => setBlockDraft(null)}
          onCreated={(day) => {
            setBlockDraft(null);
            reveal(day);
            void reload();
          }}
        />
      )}
    </div>
  );
}

/**
 * Cuántas hay en el rango, en qué hora se pinta y si se ven las canceladas y
 * las citas de prueba del Laboratorio (ocultas por defecto: nunca ocupan la
 * agenda real).
 */
function StatusBar({
  counts,
  timezone,
  showCancelled,
  showTests,
  onShowCancelled,
  onShowTests,
}: {
  counts: { sessions: number; blocks: number; cancelled: number; tests: number; google: boolean };
  timezone: string;
  showCancelled: boolean;
  showTests: boolean;
  onShowCancelled: (next: boolean) => void;
  onShowTests: (next: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2 text-xs text-text-3 sm:px-6">
      <span>
        <strong className="font-semibold text-text-2">{counts.sessions}</strong>{" "}
        {counts.sessions === 1 ? "cita" : "citas"}
        {counts.blocks > 0 && (
          <>
            {" · "}
            <strong className="font-semibold text-text-2">{counts.blocks}</strong>{" "}
            {counts.blocks === 1 ? "bloqueo" : "bloqueos"}
          </>
        )}
      </span>
      <span className="hidden xl:inline">
        Hora del negocio ({timezone})
        {counts.google && " · Los cambios hechos en Google Calendar no se importan"}
      </span>
      <Legend />
      <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {(counts.tests > 0 || showTests) && (
          <div className="flex items-center gap-2">
            <Switch
              size="sm"
              checked={showTests}
              label="Mostrar pruebas del Laboratorio"
              onCheckedChange={onShowTests}
            />
            <span>Mostrar pruebas{counts.tests > 0 ? ` (${counts.tests})` : ""}</span>
          </div>
        )}
        <div className="flex items-center gap-2">
          <Switch
            size="sm"
            checked={showCancelled}
            label="Mostrar canceladas"
            onCheckedChange={onShowCancelled}
          />
          <span>Mostrar canceladas{counts.cancelled > 0 ? ` (${counts.cancelled})` : ""}</span>
        </div>
      </div>
    </div>
  );
}

/** Qué significa cada color: sin esto, el ámbar de «no asistió» es adivinanza. */
function Legend() {
  const items = [
    { label: "Agendada", dot: "rounded-full bg-brand" },
    { label: "Realizada", dot: "rounded-full bg-success" },
    { label: "No asistió", dot: "rounded-full bg-warning" },
    // El rayado no se lee en un punto de 10 px: un cuadrito con borde sí.
    { label: "Bloqueo", dot: "booking-hatch rounded-[3px] border border-text-3" },
  ];
  return (
    <span className="hidden items-center gap-3 lg:flex">
      {items.map((i) => (
        <span key={i.label} className="flex items-center gap-1.5">
          <span aria-hidden className={cn("h-2.5 w-2.5", i.dot)} />
          {i.label}
        </span>
      ))}
    </span>
  );
}

/** Las sedes que aparecen en las salas que el actor puede ver (en el orden en que llegan). */
function sedesDe(recursos: RecursosCalendario): { id: string; nombre: string }[] {
  const vistas = new Map<string, string>();
  for (const sala of recursos.salas) if (!vistas.has(sala.sedeId)) vistas.set(sala.sedeId, sala.sedeNombre);
  return [...vistas].map(([id, nombre]) => ({ id, nombre }));
}

/** La sede elegida solo vale si sigue entre las que se ven (y si hay más de una). */
function sedeVigente(sedeId: string | null, recursos: RecursosCalendario): string | null {
  const sedes = sedesDe(recursos);
  return sedes.length > 1 && sedeId !== null && sedes.some((s) => s.id === sedeId) ? sedeId : null;
}

const SELECT_CLASS =
  "h-8 rounded-md border border-input bg-background px-2 text-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft";

/**
 * 075 — Con el modo por profesional: en Día, «Por doctor / Por consultorio» y,
 * con más de una sede, el selector «Sede»; en Mes y Lista, el filtro
 * por profesional. Todo se resuelve en el cliente, sobre lo ya cargado.
 */
function ControlesDeRecursos({
  vista,
  recursos,
  vocabulario,
  agrupar,
  onAgrupar,
  sedeId,
  onSede,
  opciones,
  filtro,
  onFiltro,
}: {
  vista: CalendarView;
  recursos: RecursosCalendario;
  vocabulario: Vocabulario;
  agrupar: "profesional" | "sala";
  onAgrupar: (next: "profesional" | "sala") => void;
  sedeId: string | null;
  onSede: (next: string | null) => void;
  opciones: OpcionDeFiltro[];
  filtro: string;
  onFiltro: (next: string) => void;
}) {
  const sedes = sedesDe(recursos);
  const grupos = [
    { value: "profesional" as const, label: `Por ${enFrase(vocabulario.profesional.uno)}` },
    { value: "sala" as const, label: `Por ${enFrase(vocabulario.sala.uno)}` },
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 pb-2 sm:px-6">
      {vista === "dia" ? (
        <>
          <div role="group" aria-label="Agrupar columnas" className="inline-flex rounded-full border bg-secondary p-0.5">
            {grupos.map((g) => (
              <button
                key={g.value}
                type="button"
                aria-pressed={agrupar === g.value}
                onClick={() => onAgrupar(g.value)}
                className={cn(
                  "h-7 rounded-full px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft",
                  agrupar === g.value ? "bg-background text-foreground shadow-sm" : "text-text-3 hover:text-foreground"
                )}
              >
                {g.label}
              </button>
            ))}
          </div>
          {sedes.length > 1 && (
            <label className="flex items-center gap-2 text-sm text-text-2">
              Sede
              <select
                aria-label="Sede"
                value={sedeVigente(sedeId, recursos) ?? ""}
                onChange={(e) => onSede(e.target.value || null)}
                className={SELECT_CLASS}
              >
                <option value="">Todas</option>
                {sedes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      ) : (
        <label className="flex items-center gap-2 text-sm text-text-2">
          {vocabulario.profesional.uno}
          <select
            aria-label={vocabulario.profesional.uno}
            value={filtro}
            onChange={(e) => onFiltro(e.target.value)}
            className={SELECT_CLASS}
          >
            {opciones.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
