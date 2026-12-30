"use client";

import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { pedir } from "@/components/agenda/catalogo-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useVocabulario } from "@/components/vocabulario";
import { textoDelDetalleDelTipo, textoServicioDeLista } from "@/lib/agenda-profesionales";
import {
  avisoDeMensajes,
  conLoQuePuede,
  consultaDelBorrador,
  consultaDePersonas,
  cuerpoDeAgendar,
  diasParaAgendar,
  estadoDe,
  horasDelDia,
  opcionesDeHoraSchema,
  sePuedeAgendar,
  telefonoLimpio,
  telefonoValido,
  textoDeCitaAgendada,
  textoDeLaSugerencia,
  textoDelMotivoProfesional,
  textoDelMotivoSala,
  textoDelProblema,
  type Borrador,
  type OpcionesDeHora,
} from "@/lib/agendar-semana";
import { leerJson } from "@/lib/leer-json";
import { longDayLabel } from "@/lib/time/calendar";
import type { OcupacionSemana } from "@/lib/time/semana-recursos";
import { cn } from "@/lib/utils";
import type { WeeklyHours } from "@/server/agenda/settings";
import { DialogoLateral } from "./dialogo-lateral";

/**
 * 080 — El panel «Agendar cita» de la semana: a quién, cuándo, qué, con quién y
 * dónde, con el motivo de lo que no se puede. Ocupa el lugar del riel; la rejilla
 * no se mueve y pinta el bloque de lo elegido, por eso el borrador vive en
 * `BookingsClient`.
 *
 * Qué se puede lo dice el servidor (`GET /api/agenda/opciones-de-hora`); los
 * textos, `agendar-semana.ts`. Es otro diálogo que el del chat
 * (`agendar-hilo.tsx`), que no cambia.
 */

type CambiarBorrador = (cambio: (actual: Borrador) => Borrador) => void;

const serviciosSchema = z.object({
  servicios: z.array(z.object({
    id: z.string(),
    nombre: z.string(),
    duracionMinutos: z.number(),
    predeterminado: z.boolean(),
    precioCentavos: z.number().nullish(),
    sesiones: z.number().nullish(),
  })),
});
export type TipoDeCita = z.infer<typeof serviciosSchema>["servicios"][number];

export type LecturaDeTipos = { tipos: TipoDeCita[] | null; falla: boolean; releer: () => void };

/** Los tipos de cita activos, leídos cada vez que se abre algo que los usa. `null` mientras llegan. */
export function useTiposDeCita(activo: boolean): LecturaDeTipos {
  const [tipos, setTipos] = useState<TipoDeCita[] | null>(null);
  const [falla, setFalla] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  useEffect(() => {
    if (!activo) return;
    const aborto = new AbortController();
    setFalla(false);
    void leerJson("/api/agenda/servicios", serviciosSchema, aborto.signal).then((leido) => {
      if (aborto.signal.aborted) return;
      setTipos(leido?.servicios ?? null);
      setFalla(leido === null);
    });
    return () => aborto.abort();
  }, [activo, vuelta]);
  return { tipos, falla, releer: () => setVuelta((n) => n + 1) };
}

export type LecturaDeOpciones = {
  /** Lo último que respondió el servidor; mientras llega lo nuevo, lo anterior sigue en pantalla. */
  opciones: OpcionesDeHora | null;
  /** Si `opciones` responde a lo que hay puesto ahora mismo. */
  alDia: boolean;
  falla: boolean;
  releer: () => void;
};

/**
 * Quién y dónde puede, para lo que hay puesto en el borrador (G10): se pregunta
 * cada vez que cambia algo y la respuesta vieja se descarta. Al llegar, lo que ya
 * no se puede cede su lugar a la sugerencia.
 */
export function useOpcionesDeHora(borrador: Borrador | null, timezone: string, onBorrador: CambiarBorrador): LecturaDeOpciones {
  const consulta = borrador ? consultaDelBorrador(borrador, timezone) : null;
  const [lectura, setLectura] = useState<{ consulta: string; opciones: OpcionesDeHora } | null>(null);
  const [falla, setFalla] = useState(false);
  const [vuelta, setVuelta] = useState(0);
  const alCambiar = useRef(onBorrador);
  alCambiar.current = onBorrador;

  useEffect(() => {
    setFalla(false);
    if (!consulta) {
      setLectura(null);
      return;
    }
    const aborto = new AbortController();
    void leerJson(`/api/agenda/opciones-de-hora?${consulta}`, opcionesDeHoraSchema, aborto.signal).then((opciones) => {
      if (aborto.signal.aborted) return;
      setLectura(opciones && { consulta, opciones });
      setFalla(opciones === null);
      if (opciones) alCambiar.current((actual) => conLoQuePuede(actual, opciones));
    });
    return () => aborto.abort();
  }, [consulta, vuelta]);

  return {
    opciones: lectura?.opciones ?? null,
    alDia: lectura !== null && lectura.consulta === consulta,
    falla,
    releer: () => setVuelta((n) => n + 1),
  };
}

const CLASE_SELECT =
  "flex h-9 w-full rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:opacity-50";

export function AgendarPanel({
  borrador,
  onBorrador,
  lectura,
  lecturaDeTipos,
  ocupacion,
  timezone,
  weeklyHours,
  dias,
  hoy,
  debajo,
  moneda,
  onProfesional,
  onVolverAHuecos,
  onCerrar,
  onAgendada,
  onOcupada,
}: {
  borrador: Borrador;
  onBorrador: CambiarBorrador;
  lectura: LecturaDeOpciones;
  lecturaDeTipos: LecturaDeTipos;
  /** `null` si no se pudo calcular: el panel sigue, y el servidor dice lo que no se puede. */
  ocupacion: OcupacionSemana | null;
  timezone: string;
  weeklyHours: WeeklyHours;
  /** Los días de la semana visible. */
  dias: string[];
  hoy: string;
  /** Hay algo encima (el detalle de una cita): Esc lo cierra a él, no al panel. */
  debajo: boolean;
  /** La del negocio, para la línea de precio. */
  moneda: string;
  /** Se eligió a alguien a mano: la rejilla mueve el foco. */
  onProfesional: (id: string) => void;
  /** Con él, se llegó desde «Buscar hueco». */
  onVolverAHuecos?: () => void;
  onCerrar: () => void;
  onAgendada: (cita: { bookingId: string; texto: string }) => void;
  /** Alguien ocupó la hora entre tanto: hay que volver a leer la semana. */
  onOcupada: () => void;
}) {
  const v = useVocabulario();
  const id = useId();
  const { tipos, falla: fallanTipos, releer: releerTipos } = lecturaDeTipos;
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { opciones, alDia } = lectura;

  // Llega puesto el tipo por defecto, salvo que el borrador ya traiga uno.
  const porDefecto = tipos?.find((t) => t.predeterminado) ?? tipos?.[0];
  useEffect(() => {
    if (porDefecto && !borrador.servicioId) onBorrador((b) => (b.servicioId ? b : { ...b, servicioId: porDefecto.id }));
  }, [porDefecto, borrador.servicioId, onBorrador]);

  /** Cambiar algo vuelve a empezar: el error del intento anterior ya no aplica. */
  const cambiar: CambiarBorrador = (cambio) => {
    setError(null);
    onBorrador(cambio);
  };

  const paso = ocupacion?.pasoMinutos ?? 30;
  // El día o la hora que se tocó siguen en la lista aunque queden fuera de ella: el problema lo dice la alerta.
  const conElElegido = (lista: string[], elegido: string) => (lista.includes(elegido) ? lista : [...lista, elegido].sort());
  const losDias = conElElegido(diasParaAgendar(dias, hoy, ocupacion?.hastaDia ?? dias.at(-1) ?? hoy), borrador.dia);
  const lasHoras = conElElegido(horasDelDia({ dia: borrador.dia, weeklyHours, pasoMinutos: paso }), borrador.hora);
  const diaLargo = longDayLabel(borrador.dia);
  const diaDeLaSemana = diaLargo.split(",")[0] ?? diaLargo;

  const tipo = tipos?.find((t) => t.id === borrador.servicioId);
  const detalle = tipo ? textoDelDetalleDelTipo(tipo, moneda) : null;
  const sugerencia = opciones ? textoDeLaSugerencia(opciones, borrador.profesionalId) : null;
  const { persona } = borrador;
  const impedimento = persona?.nueva ? "sin_conversacion" : alDia ? (opciones?.mensajes?.impedimento ?? null) : null;
  const aviso = persona ? avisoDeMensajes(impedimento, persona.nombre) : null;
  const problema = opciones?.hora.problema ?? null;

  const cuerpo = cuerpoDeAgendar(estadoDe(borrador), timezone);
  const listo = cuerpo !== null && alDia && !guardando && sePuedeAgendar(borrador, opciones);

  async function agendar() {
    if (!listo || !persona || !opciones) return;
    setGuardando(true);
    setError(null);
    const respuesta = await pedir("/api/bookings", "POST", cuerpo ?? undefined,
      "No se pudo confirmar el resultado. Revisa Citas antes de volver a intentar.");
    setGuardando(false);
    if (respuesta.ok) {
      const creada = citaCreadaSchema.safeParse(respuesta.json);
      if (!creada.success) {
        setError("No se pudo confirmar el resultado. Revisa Citas antes de volver a intentar.");
        return;
      }
      onAgendada({
        bookingId: creada.data.booking.id,
        texto: textoDeCitaAgendada({
          persona: persona.nombre, diaLargo, hora: borrador.hora,
          profesional: opciones.profesionales.find((p) => p.id === borrador.profesionalId)?.nombre ?? "",
          sala: opciones.salas.find((s) => s.id === borrador.salaId)?.nombre ?? "",
        }),
      });
      return;
    }
    setError(respuesta.status === 404 ? "No se encontró a esa persona." : respuesta.message);
    if (respuesta.status === 409 || respuesta.status === 422) lectura.releer();
    if (respuesta.status === 409) onOcupada();
  }

  return (
    <DialogoLateral titulo="Agendar cita" panel="agendar" debajo={debajo} onCerrar={onCerrar}>
      <div className="space-y-4 p-3">
        {onVolverAHuecos && (
          <Button type="button" size="sm" variant="outline" onClick={onVolverAHuecos}>
            Volver a los huecos
          </Button>
        )}

        <Persona elegida={persona} onElegir={(nueva) => cambiar((b) => ({ ...b, persona: nueva }))} />
        {/* La región existe siempre: un lector de pantalla solo anuncia lo que cambia dentro. */}
        <p role="status" className={aviso ? "rounded-md bg-warning-tint px-3 py-2 text-sm text-warning-text" : "sr-only"}>
          {aviso}
        </p>

        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-dia`}>Día</Label>
            <select id={`${id}-dia`} value={borrador.dia} className={CLASE_SELECT}
              onChange={(e) => { const dia = e.target.value; cambiar((b) => ({ ...b, dia })); }}>
              {losDias.map((dia) => <option key={dia} value={dia}>{longDayLabel(dia)}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-hora`}>Hora</Label>
            <select id={`${id}-hora`} value={borrador.hora} className={CLASE_SELECT}
              onChange={(e) => { const hora = e.target.value; cambiar((b) => ({ ...b, hora })); }}>
              {lasHoras.map((hora) => <option key={hora} value={hora}>{hora}</option>)}
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${id}-tipo`}>{v.servicio.uno}</Label>
          <select id={`${id}-tipo`} value={borrador.servicioId ?? ""} disabled={!tipos} className={CLASE_SELECT}
            onChange={(e) => { const servicioId = e.target.value; cambiar((b) => ({ ...b, servicioId })); }}>
            {!tipos && <option value="">Cargando…</option>}
            {tipos?.map((t) => <option key={t.id} value={t.id}>{textoServicioDeLista(t)}</option>)}
          </select>
          {detalle && <p data-detalle-tipo className="text-sm text-text-2">{detalle}</p>}
          {opciones && <p className="text-sm text-text-2">Termina a las {opciones.hora.termina}.</p>}
        </div>

        {problema && <p role="alert" className="text-sm text-danger-text">{textoDelProblema(problema)}</p>}
        {(lectura.falla || fallanTipos) && (
          <p role="alert" className="text-sm text-danger-text">
            No se pudieron leer las opciones.{" "}
            <button type="button" className="font-semibold underline" onClick={fallanTipos ? releerTipos : lectura.releer}>
              Reintentar
            </button>
          </p>
        )}

        {opciones && (
          <>
            <Grupo
              nombre={v.profesional.uno}
              elegido={borrador.profesionalId}
              opciones={opciones.profesionales.map((p) => ({
                id: p.id, nombre: p.nombre, puede: p.puede, sugerida: p.sugerido,
                motivo: p.motivo && textoDelMotivoProfesional(p.motivo, v, diaDeLaSemana),
              }))}
              onElegir={(profesionalId) => {
                cambiar((b) => ({ ...b, profesionalId, origen: { ...b.origen, profesional: "mano" } }));
                onProfesional(profesionalId);
              }}
            >
              {sugerencia && <p data-motivo-sugerencia className="text-sm text-text-2">{sugerencia}</p>}
            </Grupo>
            <Grupo
              nombre={v.sala.uno}
              elegido={borrador.salaId}
              opciones={opciones.salas.map((s) => ({
                id: s.id, nombre: s.nombre, puede: s.puede, sugerida: s.sugerida,
                motivo: s.motivo && textoDelMotivoSala(s.motivo),
              }))}
              onElegir={(salaId) =>
                // Volver a la sugerida es soltar la elección: deja de limitar a quién se puede elegir.
                cambiar((b) => ({
                  ...b, salaId,
                  origen: { ...b.origen, sala: opciones.salas.some((s) => s.id === salaId && s.sugerida) ? "sugerencia" : "mano" },
                }))}
            />
          </>
        )}
      </div>

      <footer className="sticky bottom-0 space-y-2 border-t bg-card p-3">
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        {!persona && <p className="text-sm text-text-2">Elige a la persona.</p>}
        <p className="text-xs text-text-3">Agendar aquí no le envía ningún mensaje a la persona.</p>
        <Button type="button" className="w-full" disabled={!listo} onClick={() => void agendar()}>
          {guardando ? "Agendando…" : "Agendar cita"}
        </Button>
      </footer>
    </DialogoLateral>
  );
}

const citaCreadaSchema = z.object({ booking: z.object({ id: z.string() }) });

/* ---------------------------------------------------- con quién y en dónde */

type OpcionDeGrupo = { id: string; nombre: string; puede: boolean; sugerida: boolean; motivo: string | null };

/**
 * Un grupo de opciones donde lo que no se puede también se ve, con su motivo.
 * Un solo elemento es tabulable; las flechas saltan de una que se puede a otra.
 */
function Grupo({
  nombre,
  opciones,
  elegido,
  onElegir,
  children,
}: {
  nombre: string;
  opciones: OpcionDeGrupo[];
  elegido: string | null;
  onElegir: (id: string) => void;
  children?: React.ReactNode;
}) {
  const id = useId();
  const botones = useRef(new Map<string, HTMLButtonElement>());
  const posibles = opciones.filter((o) => o.puede);
  const tabulable = opciones.some((o) => o.id === elegido) ? elegido : (posibles[0] ?? opciones[0])?.id;

  function alPulsar(e: React.KeyboardEvent, desde: string) {
    const paso = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (paso === 0) return;
    e.preventDefault();
    const orden = opciones.map((o) => o.id);
    const inicio = orden.indexOf(desde);
    for (let n = 1; n < orden.length; n++) {
      const siguiente = opciones[(inicio + paso * n + orden.length * n) % orden.length];
      if (!siguiente?.puede) continue;
      botones.current.get(siguiente.id)?.focus();
      onElegir(siguiente.id);
      return;
    }
  }

  return (
    <div className="space-y-1.5">
      <p id={`${id}-nombre`} className="text-sm font-medium">{nombre}</p>
      <div role="radiogroup" aria-labelledby={`${id}-nombre`} className="space-y-1">
        {opciones.map((o) => {
          const marcada = o.id === elegido;
          const detalle = o.motivo ?? (o.puede ? (o.sugerida ? "Sugerencia" : "Libre") : null);
          return (
            <button
              key={o.id}
              ref={(el) => {
                if (el) botones.current.set(o.id, el);
                else botones.current.delete(o.id);
              }}
              type="button"
              role="radio"
              data-opcion={o.id}
              aria-checked={marcada}
              aria-disabled={!o.puede}
              aria-labelledby={`${id}-${o.id}-nombre`}
              aria-describedby={detalle ? `${id}-${o.id}-detalle` : undefined}
              tabIndex={o.id === tabulable ? 0 : -1}
              onClick={() => { if (o.puede && !marcada) onElegir(o.id); }}
              onKeyDown={(e) => alPulsar(e, o.id)}
              className={cn(
                "flex min-h-10 w-full items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand",
                marcada ? "border-brand bg-brand-tint" : "border-border",
                o.puede ? !marcada && "hover:bg-row-hover" : "cursor-not-allowed"
              )}
            >
              <span
                aria-hidden
                className={cn("h-3.5 w-3.5 shrink-0 rounded-full border", marcada ? "border-[4px] border-brand" : "border-border-strong")}
              />
              <span className="min-w-0 flex-1">
                <span id={`${id}-${o.id}-nombre`} className={cn("block truncate text-sm font-medium", !o.puede && "text-text-3")}>
                  {o.nombre}
                </span>
                {detalle && (
                  <span
                    id={`${id}-${o.id}-detalle`}
                    className={cn("block text-xs", o.motivo ? "text-text-2" : o.sugerida ? "font-semibold text-brand-text" : "text-success-text")}
                  >
                    {detalle}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------- la persona */

const personasSchema = z.object({
  contacts: z.array(z.object({ id: z.string(), name: z.string(), phone: z.string().nullable() })),
});
type PersonaLeida = z.infer<typeof personasSchema>["contacts"][number];
const creadaSchema = z.object({ contact: z.object({ id: z.string(), name: z.string() }) });

const ESPERA_AL_ESCRIBIR_MS = 250;
const MAX_PERSONAS = 8;
const OTRA_SEDE = "Ya hay un contacto con ese teléfono en otra sede. Pídele a un supervisor que lo agende.";
const NO_SE_PUDO_BUSCAR = "No se pudo buscar. Inténtalo de nuevo.";

/**
 * El contacto que ya tiene ese teléfono, si el actor lo ve. Se busca por los
 * últimos 10 dígitos porque el servidor guarda los de México sin el «1» que va
 * tras el «52».
 */
async function quienTieneEse(telefono: string): Promise<PersonaLeida | null> {
  const final = telefono.slice(-10);
  const leido = await leerJson(`/api/contacts?${new URLSearchParams({ q: final })}`, personasSchema);
  const suyos = leido?.contacts.filter((c) => c.phone?.endsWith(final)) ?? [];
  return suyos.length === 1 ? suyos[0]! : null;
}

function Persona({ elegida, onElegir }: { elegida: Borrador["persona"]; onElegir: (persona: Borrador["persona"]) => void }) {
  const id = useId();
  const [texto, setTexto] = useState("");
  const [encontradas, setEncontradas] = useState<PersonaLeida[]>([]);
  const [falla, setFalla] = useState(false);
  const [creando, setCreando] = useState(false);
  /** Ya se eligió o se quitó a alguien: el foco sigue al control que quedó en su lugar. */
  const cambiada = useRef(false);
  const consulta = elegida || creando ? null : consultaDePersonas(texto);

  useEffect(() => {
    setFalla(false);
    if (!consulta) {
      setEncontradas([]);
      return;
    }
    const aborto = new AbortController();
    const espera = window.setTimeout(async () => {
      const leido = await leerJson(`/api/contacts?${new URLSearchParams({ q: consulta })}`, personasSchema, aborto.signal);
      if (aborto.signal.aborted) return;
      setEncontradas(leido?.contacts.slice(0, MAX_PERSONAS) ?? []);
      setFalla(leido === null);
    }, ESPERA_AL_ESCRIBIR_MS);
    return () => {
      window.clearTimeout(espera);
      aborto.abort();
    };
  }, [consulta]);

  function elegir(persona: Borrador["persona"]) {
    cambiada.current = true;
    setTexto("");
    setCreando(false);
    onElegir(persona);
  }

  if (elegida) {
    return (
      <div role="group" aria-label="Persona" className="space-y-1.5">
        <p className="text-sm font-medium" aria-hidden>Persona</p>
        <div className="flex min-h-9 items-center justify-between gap-2 rounded-md border px-3">
          <span className="min-w-0 truncate text-sm font-semibold">{elegida.nombre}</span>
          <Button type="button" size="sm" variant="ghost" data-foco-inicial autoFocus={cambiada.current} onClick={() => elegir(null)}>
            Cambiar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={`${id}-persona`}>Persona</Label>
      <Input
        id={`${id}-persona`}
        data-foco-inicial
        autoFocus={cambiada.current}
        autoComplete="off"
        placeholder="Nombre o teléfono"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setCreando(false);
        }}
      />
      {encontradas.length > 0 && (
        <ul aria-label="Personas encontradas" className="overflow-hidden rounded-md border">
          {encontradas.map((c) => (
            <li key={c.id} className="border-b last:border-b-0">
              <button
                type="button"
                data-persona={c.id}
                onClick={() => elegir({ id: c.id, nombre: c.name })}
                className="flex min-h-10 w-full flex-col justify-center px-3 py-1.5 text-left hover:bg-row-hover focus-visible:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
              >
                <span className="w-full truncate text-sm font-medium">{c.name}</span>
                {c.phone && <span className="font-mono text-[11px] text-text-3">{c.phone}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {falla && <p role="alert" className="text-sm text-danger-text">{NO_SE_PUDO_BUSCAR}</p>}
      {texto.trim() !== "" && !creando && (
        <Button type="button" size="sm" variant="outline" className="max-w-full" onClick={() => setCreando(true)}>
          <span className="truncate">Crear a “{texto.trim()}”</span>
        </Button>
      )}
      {creando && <CrearPersona nombreInicial={texto.trim()} onElegir={elegir} />}
    </div>
  );
}

function CrearPersona({ nombreInicial, onElegir }: { nombreInicial: string; onElegir: (persona: Borrador["persona"]) => void }) {
  const id = useId();
  const [nombre, setNombre] = useState(nombreInicial);
  const [telefono, setTelefono] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);

  async function crear() {
    setCreando(true);
    setError(null);
    const phone = telefonoLimpio(telefono);
    const respuesta = await pedir("/api/contacts", "POST", { name: nombre.trim(), phone }, "No se pudo crear el contacto.");
    if (!respuesta.ok && respuesta.code === "duplicate") {
      const existente = await quienTieneEse(phone);
      setCreando(false);
      if (existente) onElegir({ id: existente.id, nombre: existente.name });
      else setError(OTRA_SEDE);
      return;
    }
    setCreando(false);
    const creada = respuesta.ok ? creadaSchema.safeParse(respuesta.json) : null;
    if (creada?.success) onElegir({ id: creada.data.contact.id, nombre: creada.data.contact.name, nueva: true });
    else setError(respuesta.ok ? "No se pudo crear el contacto." : respuesta.message);
  }

  return (
    <form
      aria-label="Crear a la persona"
      className="space-y-3 rounded-md border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!creando && nombre.trim() && telefonoValido(telefono)) void crear();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-nombre`}>Nombre</Label>
        <Input id={`${id}-nombre`} maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-telefono`}>Teléfono con indicativo</Label>
        <Input
          id={`${id}-telefono`}
          type="tel"
          inputMode="tel"
          autoFocus
          autoComplete="off"
          aria-describedby={error ? `${id}-error` : undefined}
          value={telefono}
          onChange={(e) => setTelefono(e.target.value)}
        />
        {error && <p id={`${id}-error`} role="alert" className="text-sm text-danger-text">{error}</p>}
      </div>
      <Button type="submit" size="sm" disabled={creando || !nombre.trim() || !telefonoValido(telefono)}>
        {creando ? "Creando…" : "Crear y elegir"}
      </Button>
    </form>
  );
}
