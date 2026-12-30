"use client";

import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { useRef, useState } from "react";
import { z } from "zod";
import { SelectorHorario, type LecturaProfesional, type OpcionesAgenda } from "@/components/bookings/selector-horario";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useVocabulario } from "@/components/vocabulario";
import {
  armarConsulta,
  mensajeDeAgendar,
  recursosDelPost,
  textoDelDetalleDelTipo,
  textoDelMotivo,
  textoHabitual,
  textoServicioDeLista,
  textoSinHoras,
} from "@/lib/agenda-profesionales";
import type { DaySlot } from "@/lib/time/calendar";
import type { ConversationDto } from "@/lib/types";

const confirmacion = z.object({
  label: z.string(),
  linkPending: z.boolean(),
  calendarSyncPending: z.boolean().optional(),
});
const fallo = z.object({ error: z.object({ message: z.string(), code: z.string().optional() }) });
const SIN_LECTURA: LecturaProfesional = { preferido: null, motivoVacio: null };
const CLASE_SELECT =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:opacity-50";

export function AgendarHilo({ hilo }: { hilo: ConversationDto }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const guardando = useRef(false);
  const [abierto, setAbierto] = useState(false);
  const [seleccion, setSeleccion] = useState<DaySlot | null>(null);
  const [revision, setRevision] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 069: lo que se copia al evento de Calendar. El borrador vive aquí y no en el
  // selector: si el horario se ocupa y se elige otro, los textos siguen.
  const [opciones, setOpciones] = useState<OpcionesAgenda | null>(null);
  const [meet, setMeet] = useState(true);
  const meetInicial = useRef(false);
  const [titulo, setTitulo] = useState("");
  const [ubicacion, setUbicacion] = useState("");
  const [descripcion, setDescripcion] = useState("");
  // 070: vacío es «Automática»: no se envía y la sede la pone el servidor.
  const [sedeId, setSedeId] = useState("");
  const [cita, setCita] = useState<(z.infer<typeof confirmacion> & { dia: string }) | null>(null);
  // 075: con «Agendar por {profesional}» encendido el diálogo pide primero el
  // tipo de cita y, si se quiere, el profesional. Vacío es «El que toque».
  const vocabulario = useVocabulario();
  const [servicioId, setServicioId] = useState("");
  const [profesionalId, setProfesionalId] = useState("");
  const [lectura, setLectura] = useState<LecturaProfesional>(SIN_LECTURA);
  // «Ver con cualquiera»: dejar de ofrecer primero al profesional habitual.
  const [cualquiera, setCualquiera] = useState(false);
  // Con una sola sede no hay nada que elegir. Si la elegida deja de ofrecerse
  // al releer la agenda, el selector vuelve a «Automática».
  const sedes = opciones && opciones.sedes.length > 1 ? opciones.sedes : [];
  const sedeElegida = sedes.find((sede) => sede.id === sedeId);
  const modoProfesional = opciones?.modoProfesional === true;
  const servicios = modoProfesional ? (opciones?.servicios ?? []) : [];
  const servicioElegido = servicios.find((s) => s.id === servicioId) ?? servicios.find((s) => s.predeterminado) ?? servicios[0];
  // 079: solo quien atiende ese tipo de cita. Quien no lo hace sale del selector
  // y, si estaba elegido, se vuelve a «El que toque».
  const quienesLoHacen = servicioElegido?.profesionalIds;
  const profesionales = (modoProfesional ? (opciones?.profesionales ?? []) : [])
    .filter((p) => !quienesLoHacen || quienesLoHacen.includes(p.id));
  const profesionalElegido = profesionales.find((p) => p.id === profesionalId);
  // 079: lo que cuesta y cuántas sesiones lleva. Solo lo ve el equipo.
  const detalle = servicioElegido && opciones?.moneda ? textoDelDetalleDelTipo(servicioElegido, opciones.moneda) : null;
  // Hasta saber el modo (la primera lectura) la consulta es la de siempre.
  const consulta = servicioElegido
    ? armarConsulta({
        servicioId: servicioElegido.id,
        profesionalId: profesionalElegido?.id,
        contactId: hilo.contact.id,
        conversationId: hilo.id,
        sedeId: sedeElegida?.id,
        cualquiera,
      })
    : undefined;
  // 079: por qué se ofrece a ese profesional en la hora elegida.
  const motivo = seleccion ? textoDelMotivo(seleccion, lectura.preferido?.origen) : null;
  const habitual = !profesionalElegido ? textoHabitual(lectura.preferido, cualquiera) : null;

  function recibirOpciones(recibidas: OpcionesAgenda, leida: LecturaProfesional) {
    setOpciones(recibidas);
    setLectura(leida);
    // Cada cita empieza con el valor del propietario; una relectura tras un
    // conflicto de horario no pisa lo que la persona ya decidió.
    if (!meetInicial.current) {
      meetInicial.current = true;
      setMeet(recibidas.googleMeetPorDefecto);
    }
  }

  function abrir() {
    meetInicial.current = false;
    setOpciones(null);
    setTitulo("");
    setUbicacion("");
    setDescripcion("");
    setSedeId("");
    setServicioId("");
    setProfesionalId("");
    setLectura(SIN_LECTURA);
    setCualquiera(false);
    setSeleccion(null);
    setCita(null);
    setError(null);
    setAbierto(true);
    dialogo.current?.showModal();
  }

  /** Otro tipo de cita: el profesional elegido se conserva solo si también lo atiende. */
  function cambiarServicio(id: string) {
    const quienes = servicios.find((s) => s.id === id)?.profesionalIds;
    if (quienes && !quienes.includes(profesionalId)) setProfesionalId("");
    setCualquiera(false);
    cambiarElegido(setServicioId, id);
  }

  /** Otro tipo de cita, profesional o sede cambia las horas: la elegida ya no vale. */
  function cambiarElegido(poner: (valor: string) => void, valor: string) {
    poner(valor);
    setSeleccion(null);
    setError(null);
  }

  async function agendar() {
    if (!seleccion || guardando.current) return;
    guardando.current = true;
    setOcupado(true);
    setError(null);
    try {
      const respuesta = await fetch("/api/bookings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind: "session", contactId: hilo.contact.id,
          conversationId: hilo.id, startUtc: seleccion.startUtc,
          ...(sedeElegida && { sedeId: sedeElegida.id }),
          // Con el modo por profesional, la cita se reserva con quien se mostró en esa hora.
          ...recursosDelPost(modoProfesional, servicioElegido?.id, seleccion),
          ...(opciones?.connector === "google" && {
            includeGoogleMeet: meet,
            ...(titulo.trim() && { title: titulo.trim() }),
            ...(ubicacion.trim() && { location: ubicacion.trim() }),
            ...(descripcion.trim() && { notes: descripcion.trim() }),
          }) }),
      });
      const datos: unknown = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        const detalle = fallo.safeParse(datos);
        setError(mensajeDeAgendar({
          status: respuesta.status,
          codigo: detalle.success ? detalle.data.error.code : undefined,
          mensaje: detalle.success ? detalle.data.error.message : undefined,
          modoProfesional,
        }));
        if (respuesta.status === 409) {
          setSeleccion(null);
          setRevision((actual) => actual + 1);
        }
        return;
      }
      setCita({ ...confirmacion.parse(datos), dia: seleccion.dayIso });
    } catch {
      setError("No se pudo confirmar el resultado. Revisa Citas antes de volver a intentar.");
    } finally {
      guardando.current = false;
      setOcupado(false);
    }
  }

  return (
    <>
      <Button type="button" size="sm" onClick={abrir}
        className="h-9 gap-1.5 duration-150 motion-safe:active:scale-[0.98] motion-reduce:transform-none motion-reduce:transition-none">
        <CalendarPlus className="h-4 w-4" strokeWidth={1.8} aria-hidden />
        Agendar cita
      </Button>
      <dialog ref={dialogo} aria-label="Agendar cita" onClose={() => setAbierto(false)}
        onCancel={(evento) => { if (guardando.current) evento.preventDefault(); }}
        className="max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border bg-card text-foreground shadow-xl backdrop:bg-overlay">
        <header className="border-b p-4">
          <h3 className="font-semibold">Agendar cita</h3>
          <p className="mt-1 text-sm text-muted-foreground">{hilo.contact.name}</p>
        </header>
        {abierto && !cita && modoProfesional && servicios.length > 0 && (
          <div className="grid gap-3 border-b p-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="agendar-servicio">{vocabulario.servicio.uno}</Label>
              <select id="agendar-servicio" value={servicioElegido?.id ?? ""} disabled={ocupado}
                onChange={(e) => cambiarServicio(e.target.value)} className={CLASE_SELECT}>
                {servicios.map((s) => <option key={s.id} value={s.id}>{textoServicioDeLista(s)}</option>)}
              </select>
              {detalle && <p data-testid="agendar-detalle" className="text-xs text-text-2">{detalle}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="agendar-profesional">{vocabulario.profesional.uno}</Label>
              <select id="agendar-profesional" value={profesionalElegido?.id ?? ""} disabled={ocupado}
                onChange={(e) => { setCualquiera(false); cambiarElegido(setProfesionalId, e.target.value); }} className={CLASE_SELECT}>
                <option value="">El que toque</option>
                {profesionales.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </div>
          </div>
        )}
        {abierto && !cita && habitual && (
          <p className="border-b px-4 py-2 text-sm text-text-2">
            {habitual}{" "}
            <button type="button" disabled={ocupado} onClick={() => { setCualquiera(true); setSeleccion(null); }}
              className="font-medium text-brand-ink underline disabled:opacity-50">
              Ver con cualquiera
            </button>
          </p>
        )}
        {abierto && !cita && (
          <SelectorHorario key={revision} titulo="Elige un horario"
            sinHuecos={modoProfesional
              ? textoSinHoras(lectura.motivoVacio, profesionalElegido?.nombre ?? "", vocabulario)
              : "No hay horarios disponibles."}
            elegido={seleccion?.startUtc ?? ""} busy={ocupado} onDayChange={() => setSeleccion(null)} onPick={setSeleccion}
            onOpciones={recibirOpciones} consulta={consulta} />
        )}
        {abierto && !cita && motivo && (
          <p data-testid="agendar-motivo" className="border-b px-4 py-2 text-sm text-text-2">{motivo}</p>
        )}
        {abierto && !cita && sedes.length > 0 && (
          <div className="space-y-1.5 border-b p-4">
            <Label htmlFor="agendar-sede">Sede</Label>
            <select id="agendar-sede" value={sedeElegida?.id ?? ""} disabled={ocupado}
              onChange={(e) => (modoProfesional ? cambiarElegido(setSedeId, e.target.value) : setSedeId(e.target.value))}
              className={CLASE_SELECT}>
              <option value="">Automática (la del chat)</option>
              {sedes.map((sede) => <option key={sede.id} value={sede.id}>{sede.nombre}</option>)}
            </select>
          </div>
        )}
        {abierto && !cita && opciones?.connector === "google" && (
          <section className="space-y-3 border-b p-4" aria-label="Detalles del evento en Google Calendar">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium">Añadir Google Meet</p>
                <p className="text-xs text-text-3">
                  {meet ? "La cita llevará un enlace de videollamada."
                    : "Sin videollamada: el evento se crea sin enlace."}
                </p>
              </div>
              <Switch label="Añadir Google Meet" checked={meet} onCheckedChange={setMeet} disabled={ocupado} />
            </div>
            <p className="text-xs text-text-3">
              Lo que escribas se copia al evento de Google Calendar. No se invita a nadie por correo.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="agendar-titulo">Título del evento</Label>
              <Input id="agendar-titulo" maxLength={200} value={titulo} disabled={ocupado}
                onChange={(e) => setTitulo(e.target.value)}
                placeholder={`Cita — ${hilo.contact.name}${sedeElegida ? ` · ${sedeElegida.nombre}` : ""}`} />
              <p className="text-xs text-text-3">
                Aparece como el título en Calendar. Vacío usa «Cita — nombre{sedes.length > 0 && " · Sede"}».
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="agendar-ubicacion">Ubicación del evento</Label>
              <Input id="agendar-ubicacion" maxLength={200} value={ubicacion} disabled={ocupado}
                onChange={(e) => setUbicacion(e.target.value)} placeholder="Opcional" />
              <p className="text-xs text-text-3">Aparece en el campo «Ubicación» de Calendar.</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="agendar-descripcion">Descripción del evento</Label>
              <Textarea id="agendar-descripcion" rows={3} value={descripcion} disabled={ocupado}
                onChange={(e) => setDescripcion(e.target.value)} placeholder="Opcional" />
              <p className="text-xs text-text-3">Aparece en la descripción del evento en Calendar y en las notas de la cita.</p>
            </div>
          </section>
        )}
        {cita && (
          <div role="status" className="space-y-2 p-4 text-sm">
            <p className="font-medium">Cita agendada · {cita.label}</p>
            {cita.calendarSyncPending && <p>Calendar aún no recibió el evento. Puedes reintentarlo desde Citas.</p>}
            {cita.linkPending && <p>El enlace aún está pendiente. Puedes reintentarlo desde Citas.</p>}
            <Link className="font-medium text-brand-ink underline" href={`/bookings?vista=semana&fecha=${cita.dia}`}>
              Ver en Citas
            </Link>
          </div>
        )}
        {error && <p role="alert" className="px-4 pt-3 text-sm text-destructive">{error}</p>}
        <footer className="flex justify-end gap-2 p-4">
          <Button variant="ghost" disabled={ocupado} onClick={() => dialogo.current?.close()}>
            {cita ? "Cerrar" : "Cancelar"}
          </Button>
          {!cita && <Button disabled={!seleccion || ocupado} onClick={agendar}>
            {ocupado ? "Agendando…" : "Confirmar cita"}
          </Button>}
        </footer>
      </dialog>
    </>
  );
}
