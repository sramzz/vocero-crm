"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarCheck2, ChevronLeft, PanelRight } from "lucide-react";
import { guardarCambio } from "@/lib/guardar-cambio";
import { cn, formatPhone } from "@/lib/utils";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { NotaDto } from "@/lib/notas";
import type { EventoHiloDto } from "@/lib/eventos-hilo";
import type {
  ConversationDto,
  MessageDto,
  QuotedMessageDto,
} from "@/lib/types";
import { CHANNEL_LABEL, type Channel } from "@/lib/channels";
import { ChannelBadge } from "@/components/channel-badge";
import { useEvents } from "@/components/use-events";
import { ConversationList } from "./conversation-list";
import { MessageThread } from "./message-thread";
import { Composer } from "./composer";
import {
  EVENTO_ABRIR_CONVERSACION,
  setConversacionAbierta,
} from "@/components/avisos-de-mensajes";
import { citaDe } from "./helpers";
import { marcarBandejaMontada, publicarLista, unaALaVez } from "@/lib/lista-compartida";
import { ContactPanel } from "./contact-panel";
import { guardarBorrador, limpiarBorradores } from "@/lib/borradores";
import { salirPorSesionVencida } from "@/lib/sesion";
import { MoverSede } from "./mover-sede";
import { EsperasHilo } from "./esperas-hilo";
import { TrabajoHilo } from "./trabajo-hilo";
import { cabecerasDelHilo } from "@/lib/cabeceras-hilo";

/**
 * Texto que ya salió del compositor pero cuyo POST todavía viaja. Existe solo
 * en el cliente: se pinta como burbuja "enviando" para que escribir el
 * siguiente renglón no espere a Meta (~1,5 s de ida y vuelta).
 */
type PendingOut = {
  id: string;
  conversationId: string;
  text: string;
  /** 039: la cita viaja también en la burbuja provisional. */
  replyTo: QuotedMessageDto | null;
  createdAt: string;
};

/**
 * `xl` es el umbral donde caben las tres columnas (lista + hilo + detalles).
 * Debajo, el panel de detalles flota sobre el hilo. Debe coincidir con el
 * breakpoint `xl:` que usan las clases de la sección de detalles.
 */
const PANEL_MEDIA_QUERY = "(min-width: 1280px)";
const isWideEnoughForPanel = () =>
  typeof window !== "undefined" && window.matchMedia(PANEL_MEDIA_QUERY).matches;

export function InboxClient({
  channels,
  sedes,
  todasLasSedes,
  agendaActiva,
  canDelete = false,
  puedeTrasladar = false,
  puedeEnrutar = false,
  puedeAsignar = false,
}: {
  channels: readonly Channel[];
  sedes: readonly { id: string; nombre: string }[];
  todasLasSedes: boolean;
  agendaActiva: boolean;
  /** 026 — Eliminar es irreversible: solo quien administra ve la opción. */
  canDelete?: boolean;
  puedeTrasladar?: boolean;
  puedeEnrutar?: boolean;
  puedeAsignar?: boolean;
}) {
  const multiChannel = channels.length > 1;
  const router = useRouter();
  const [conversations, setConversations] = useState<ConversationDto[] | null>(
    null
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  // 050 — Las notas internas de la conversación abierta.
  const [notas, setNotas] = useState<NotaDto[]>([]);
  // 054 — Cambios de etapa y traspaso, para pintarlos en el hilo.
  const [eventos, setEventos] = useState<EventoHiloDto[]>([]);
  const [pending, setPending] = useState<PendingOut[]>([]);
  // 039: el mensaje al que se está respondiendo citando.
  const [replyTo, setReplyTo] = useState<MessageDto | null>(null);
  // Arranca cerrado: en pantallas angostas el panel de detalles es un cajón
  // ENCIMA del hilo, así que abrirlo por defecto taparía la conversación. El
  // efecto de abajo lo abre solo si de veras hay tres columnas de ancho.
  const [panelOpen, setPanelOpen] = useState(false);
  // Se incrementa con cada evento SSE que puede cambiar la etapa/lead o el
  // estado del agente: el panel de detalles lo observa y refetch en vivo.
  const [detailRev, setDetailRev] = useState(0);

  useEffect(() => {
    if (!isWideEnoughForPanel()) return;
    setPanelOpen(localStorage.getItem("vocero.panelOpen") !== "false");
  }, []);
  const togglePanel = useCallback((open: boolean) => {
    setPanelOpen(open);
    // La preferencia es de escritorio: abrir el cajón en el teléfono no debe
    // reescribir cómo queda la Bandeja en la computadora.
    if (isWideEnoughForPanel()) {
      localStorage.setItem("vocero.panelOpen", String(open));
    }
  }, []);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const revisionAcceso = useRef(0);
  const reabrirTrasCambio = useRef<string | null>(null);
  const ultimaLista = useRef<ConversationDto[]>([]);
  const limpiarLectura = useCallback(() => {
    selectedIdRef.current = null;
    setSelectedId(null);
    setMessages([]);
    setNotas([]);
    setEventos([]);
    setReplyTo(null);
  }, []);
  // 045 — El aviso sonoro no suena por la conversación que ya estás mirando.
  useEffect(() => {
    setConversacionAbierta(selectedId);
    return () => setConversacionAbierta(null);
  }, [selectedId]);
  const lastFetchRef = useRef<string | null>(null);
  const tmpSeq = useRef(0);
  // Los envíos salen en fila: el compositor ya no espera, pero WhatsApp debe
  // recibir "hola" antes que el renglón siguiente. Sin esta cadena, dos POST
  // simultáneos pueden llegar a Meta en desorden.
  const sendQueue = useRef<Promise<unknown>>(Promise.resolve());

  const refetchConversations = useCallback(async () => {
    const revision = revisionAcceso.current;
    const res = await fetch("/api/conversations").catch(() => null);
    if (res?.status === 401 && revision === revisionAcceso.current) {
      limpiarLectura();
      limpiarBorradores();
      ultimaLista.current = [];
      setConversations([]);
      setPending([]);
      publicarLista([]);
      salirPorSesionVencida();
    }
    if (!res?.ok) return;
    const data = (await res.json()) as { conversations: ConversationDto[] };
    if (revision !== revisionAcceso.current) return;
    const actuales = new Map(data.conversations.map((hilo) => [hilo.id, hilo]));
    const cambios = new Set(ultimaLista.current.filter((anterior) => {
      const siguiente = actuales.get(anterior.id);
      return !siguiente || anterior.tramo?.id !== siguiente.tramo?.id;
    }).map((hilo) => hilo.id));
    if (cambios.size) {
      for (const id of cambios) {
        guardarBorrador("responder", id, "");
        guardarBorrador("nota", id, "");
      }
      if (selectedIdRef.current && cambios.has(selectedIdRef.current)) limpiarLectura();
      setPending((previos) => previos.filter((pendiente) => !cambios.has(pendiente.conversationId)));
    }
    ultimaLista.current = data.conversations;
    setConversations(data.conversations);
    lastFetchRef.current = new Date().toISOString();
    // 064 — El menú y Ctrl+K toman la lista de aquí en vez de pedir otra.
    publicarLista(data.conversations);
  }, [limpiarLectura]);

  // 064 — Los eventos en vivo recargan la lista juntos: una ráfaga de
  // mensajes es una petición, no una por evento, y nunca dos a la vez.
  const refetchJunta = useMemo(() => unaALaVez(refetchConversations), [refetchConversations]);
  useEffect(() => marcarBandejaMontada(), []);

  const refetchMessages = useCallback(async (conversationId: string) => {
    const revision = revisionAcceso.current;
    const res = await fetch(
      `/api/conversations/${conversationId}/messages`
    ).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { messages: MessageDto[] };
    if (selectedIdRef.current === conversationId && revision === revisionAcceso.current) setMessages(data.messages);
  }, []);

  const refetchNotas = useCallback(async (conversationId: string) => {
    const revision = revisionAcceso.current;
    const res = await fetch(`/api/conversations/${conversationId}/notes`).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { notas: NotaDto[] };
    if (selectedIdRef.current === conversationId && revision === revisionAcceso.current) setNotas(data.notas);
  }, []);

  const refetchEventos = useCallback(async (conversationId: string) => {
    const revision = revisionAcceso.current;
    const res = await fetch(`/api/conversations/${conversationId}/eventos`).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { eventos: EventoHiloDto[] };
    if (selectedIdRef.current === conversationId && revision === revisionAcceso.current) setEventos(data.eventos);
  }, []);

  useEffect(() => {
    void refetchConversations();
  }, [refetchConversations]);

  const select = useCallback(
    (id: string) => {
      reabrirTrasCambio.current = null;
      selectedIdRef.current = id;
      setSelectedId(id);
      setMessages([]);
      setNotas([]);
      setEventos([]);
      setReplyTo(null);
      void refetchMessages(id);
      void refetchNotas(id);
      void refetchEventos(id);
      void fetch(`/api/conversations/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ markRead: true }),
      });
    },
    [refetchMessages, refetchNotas, refetchEventos]
  );

  /** 026 — Saca una conversación eliminada de todo lo que esta pestaña recuerda. */
  const quitarConversacion = useCallback((id: string) => {
    setConversations((prev) => prev?.filter((c) => c.id !== id) ?? prev);
    setPending((prev) => prev.filter((p) => p.conversationId !== id));
    if (selectedIdRef.current === id) limpiarLectura();
  }, [limpiarLectura]);

  // Enlace directo desde Contactos/Pipeline: /inbox?contact=<id>
  const searchParams = useSearchParams();
  const contactParam = searchParams.get("contact");
  // 056 — Al tocar un aviso del sistema: /inbox?conversation=<id>. Se aplica
  // una vez por aviso; si no, cada refresco de la lista volvería a saltar ahí.
  const conversationParam = searchParams.get("conversation");
  const [pedida, setPedida] = useState<string | null>(null);
  useEffect(() => setPedida(conversationParam), [conversationParam]);
  useEffect(() => {
    const alPedir = (e: Event) => setPedida((e as CustomEvent<string>).detail);
    window.addEventListener(EVENTO_ABRIR_CONVERSACION, alPedir);
    return () => window.removeEventListener(EVENTO_ABRIR_CONVERSACION, alPedir);
  }, []);
  useEffect(() => {
    if (!pedida || !conversations?.some((c) => c.id === pedida)) return;
    setPedida(null);
    if (selectedIdRef.current !== pedida) select(pedida);
  }, [pedida, conversations, select]);
  useEffect(() => {
    if (!contactParam || selectedIdRef.current) return;
    const match = conversations?.find((c) => c.contact.id === contactParam);
    if (match) select(match.id);
  }, [contactParam, conversations, select]);

  function actualizarAmbito(id: string) {
    if (selectedIdRef.current === id) reabrirTrasCambio.current = id;
    const revision = ++revisionAcceso.current;
    guardarBorrador("responder", id, "");
    guardarBorrador("nota", id, "");
    quitarConversacion(id);
    publicarLista([]);
    void refetchJunta().then(() => {
      if (revision !== revisionAcceso.current || reabrirTrasCambio.current !== id) return;
      reabrirTrasCambio.current = null;
      if (!selectedIdRef.current && ultimaLista.current.some((hilo) => hilo.id === id && hilo.tramo)) select(id);
    });
  }

  useEvents({
    // 050 — Se relee la lista: `puedeBorrar` depende de quién mira.
    onNoteNew: ({ conversationId }) => {
      if (selectedIdRef.current === conversationId) void refetchNotas(conversationId);
    },
    onNoteDeleted: ({ conversationId, noteId }) => {
      if (selectedIdRef.current === conversationId) {
        setNotas((prev) => prev.filter((n) => n.id !== noteId));
      }
    },
    onMessageNew: ({ conversationId, message }) => {
      if (selectedIdRef.current === conversationId) {
        const m = message as MessageDto;
        setMessages((prev) =>
          prev.some((x) => x.id === m.id) ? prev : [...prev, m]
        );
        void fetch(`/api/conversations/${conversationId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ markRead: true }),
        });
      }
      void refetchJunta();
      // Un entrante nuevo puede crear/mover el lead: refresca el panel.
      setDetailRev((v) => v + 1);
    },
    onMessageMedia: ({ conversationId, messageId, media }) => {
      if (selectedIdRef.current !== conversationId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, media: media as MessageDto["media"] } : m
        )
      );
    },
    onMessageStatus: ({ conversationId, messageId, status, error }) => {
      if (selectedIdRef.current !== conversationId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === messageId
            ? {
                ...m,
                status: status as MessageDto["status"],
                error: error ?? null,
              }
            : m
        )
      );
    },
    onConversationUpdated: () => {
      void refetchJunta();
      // 054 — Cambió la etapa o la IA: el hilo pinta el evento en vivo.
      if (selectedIdRef.current) void refetchEventos(selectedIdRef.current);
      // El agente movió de etapa o cambió el handoff: refresca el panel en vivo.
      setDetailRev((v) => v + 1);
    },
    onConversationDeleted: ({ conversationId }) => {
      // 026: la eliminó alguien del equipo (o esta misma pestaña). Se quita
      // ya, sin esperar al refetch, para que nadie le escriba a un hilo que
      // no existe.
      quitarConversacion(conversationId);
      void refetchJunta();
    },
    onConversationScope: ({ conversationId }) => actualizarAmbito(conversationId),
    onBookingUpdated: () => {
      if (agendaActiva) void refetchJunta();
    },
    onAccessChanged: () => {
      revisionAcceso.current++;
      reabrirTrasCambio.current = null;
      limpiarBorradores();
      if (selectedIdRef.current) quitarConversacion(selectedIdRef.current);
      setConversations([]);
      ultimaLista.current = [];
      setPending([]);
      publicarLista([]);
      router.refresh();
      void refetchJunta();
    },
    onReconnect: () => {
      // Catch-up tras reconexión (contrato sse.md): refetch completo.
      void refetchJunta();
      if (selectedIdRef.current) {
        void refetchMessages(selectedIdRef.current);
        void refetchEventos(selectedIdRef.current);
      }
      setDetailRev((v) => v + 1);
    },
  });

  const selected = conversations?.find((c) => c.id === selectedId) ?? null;
  const tramoSeleccionado = selected?.tramo ?? null;
  const trabajoSeleccionado = selected?.trabajo ?? null;

  /**
   * Hilo visible = lo confirmado + lo que aún viaja. El mensaje real puede
   * llegar por refetch o por SSE antes de que retiremos el provisional, así
   * que cada pendiente se empareja con UN mensaje real (no por texto suelto:
   * mandar "hola" dos veces seguidas no debe borrar la segunda burbuja).
   */
  const thread = useMemo(() => {
    const propios = pending.filter((p) => p.conversationId === selectedId);
    if (propios.length === 0) return messages;
    const emparejados = new Set<string>();
    const visibles = propios.filter((p) => {
      const real = messages.find(
        (m) =>
          !emparejados.has(m.id) &&
          m.direction === "out" &&
          m.text === p.text &&
          Date.parse(m.createdAt) >= Date.parse(p.createdAt) - 60_000
      );
      if (real) emparejados.add(real.id);
      return !real;
    });
    if (visibles.length === 0) return messages;
    return [
      ...messages,
      ...visibles.map<MessageDto>((p) => ({
        id: p.id,
        conversationId: p.conversationId,
        direction: "out",
        type: "text",
        text: p.text,
        status: "pending",
        error: null,
        aiGenerated: false,
        origin: "operator",
        media: null,
        quotable: false,
        replyTo: p.replyTo,
        createdAt: p.createdAt,
      })),
    ];
  }, [messages, pending, selectedId]);

  /**
   * El compositor NO espera a que esto termine: limpia su campo al instante y
   * aquí se pinta la burbuja "enviando". Si el envío falla, la burbuja se
   * retira y el error vuelve al compositor, que devuelve el texto — un mensaje
   * jamás se pierde en silencio.
   */
  const sendText = useCallback(
    async (text: string, cita: MessageDto | null = null): Promise<string | null> => {
      const conversationId = selectedIdRef.current;
      if (!conversationId) return "Sin conversación seleccionada";
      const cabeceras = cabecerasDelHilo({ tramo: tramoSeleccionado, trabajo: trabajoSeleccionado });

      const tmpId = `tmp_${++tmpSeq.current}`;
      setPending((prev) => [
        ...prev,
        {
          id: tmpId,
          conversationId,
          text,
          replyTo: cita ? citaDe(cita) : null,
          createdAt: new Date().toISOString(),
        },
      ]);
      const drop = () => setPending((prev) => prev.filter((p) => p.id !== tmpId));

      const run = async (): Promise<string | null> => {
        const res = await fetch(`/api/conversations/${conversationId}/messages`, {
          method: "POST",
          headers: { "content-type": "application/json", ...cabeceras },
          body: JSON.stringify(
            cita ? { text, replyToMessageId: cita.id } : { text }
          ),
        }).catch(() => null);
        if (!res) {
          drop();
          return "Sin conexión con el servidor";
        }
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          drop();
          return data?.error?.message ?? "No se pudo enviar el mensaje";
        }
        // Primero traer el mensaje real, después quitar el provisional: al
        // revés, la burbuja parpadearía.
        await refetchMessages(conversationId);
        drop();
        void refetchConversations();
        return null;
      };

      const queued = sendQueue.current.then(run, run);
      sendQueue.current = queued.catch(() => null);
      return queued;
    },
    [refetchMessages, refetchConversations, tramoSeleccionado, trabajoSeleccionado]
  );

  const patchConversation = useCallback(
    async (patch: { aiEnabled?: boolean; reactivate?: boolean }) => {
      if (!selectedIdRef.current) return null;
      const motivo = await guardarCambio(`/api/conversations/${selectedIdRef.current}`, patch);
      void refetchConversations();
      return motivo;
    },
    [refetchConversations]
  );

  /** 026 — Devuelve el mensaje de error, o null si la conversación ya no existe. */
  const deleteConversation = useCallback(
    async (alsoContact: boolean): Promise<string | null> => {
      const id = selectedIdRef.current;
      if (!id) return "Sin conversación seleccionada";
      const res = await fetch(
        `/api/conversations/${id}${alsoContact ? "?contacto=1" : ""}`,
        { method: "DELETE" }
      ).catch(() => null);
      if (!res) return "Sin conexión con el servidor";
      // 404 = otra persona la eliminó primero: para quien lo pidió, ya está.
      if (!res.ok && res.status !== 404) {
        const data = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        return data?.error?.message ?? "No se pudo eliminar la conversación";
      }
      quitarConversacion(id);
      void refetchConversations();
      return null;
    },
    [quitarConversacion, refetchConversations]
  );

  const trabajoEnEncabezado = Boolean(selected?.trabajo?.propio);
  const controlesDeAtencion = selected && (
    <TrabajoHilo key={`${selected.id}:${selected.tramo?.id ?? "historial"}`} hilo={selected}
      enEncabezado={trabajoEnEncabezado} puedeAsignar={puedeAsignar} agendaActiva={agendaActiva}
      mensajes={messages} puedeRecepcion={puedeEnrutar} actualizar={() => { void refetchJunta(); }} />
  );

  return (
    // 061 · D3 — En escritorio, la lista, el hilo y el panel son tarjetas
    // separadas sobre el marco.
    <div className="flex h-full lg:gap-[var(--hueco)]">
      {/* Móvil: una columna a la vez. La lista cede la pantalla completa al
          hilo en cuanto hay conversación elegida (patrón maestro-detalle). */}
      <section
        className={cn(
          "w-full shrink-0 overflow-hidden md:w-[300px] md:border-r lg:w-[340px] lg:overflow-visible lg:border-r-0",
          selected && "max-md:hidden"
        )}
      >
        <ConversationList
          puedeAsignar={puedeAsignar}
          puedeRecepcion={puedeEnrutar}
          conversations={conversations}
          sedes={sedes}
          todasLasSedes={todasLasSedes}
          channels={channels}
          selectedId={selectedId}
          onSelect={select}
          onSeeded={() => void refetchConversations()}
        />
      </section>

      <section
        className={cn(
          "flex min-w-0 flex-1 flex-col lg:gap-[var(--hueco)]",
          !selected && "max-md:hidden"
        )}
      >
        {selected ? (
          <>
            <header className="shrink-0 border-b bg-background px-3 py-3 md:px-4 lg:tarjeta lg:border-b-0 lg:px-5">
              <div className="flex items-center gap-2">
                {/* Volver a la lista: en móvil el hilo ocupa toda la pantalla. */}
                <button
                  onClick={() => setSelectedId(null)}
                  aria-label="Volver a las conversaciones"
                  className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg text-text-2 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:hidden"
                >
                  <ChevronLeft className="h-5 w-5" strokeWidth={1.8} />
                </button>
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <ContactAvatar
                    name={selected.contact.name}
                    seed={selected.contact.id}
                    size="md"
                  />
                  <div className="min-w-0">
                    <h1 className="flex min-w-0 items-center gap-1.5 text-lg font-bold leading-tight tracking-tight md:text-xl">
                      {multiChannel && <ChannelBadge channel={selected.channel} />}
                      <span title={selected.contact.name} className="truncate">{selected.contact.name}</span>
                    </h1>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      {selected.tramo && (
                        <span aria-label="Sede de la conversación" className="min-w-0 truncate font-medium text-text-2">
                          {selected.tramo.phoneNumberId ? "Recepción"
                            : sedes.find((sede) => sede.id === selected.tramo?.sedeId)?.nombre}
                        </span>
                      )}
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 whitespace-nowrap",
                          selected.windowOpen
                            ? "font-medium text-success-text"
                            : selected.humanWindow?.open
                              ? "font-medium text-info-text"
                              : "text-text-3"
                        )}
                      >
                        {(selected.windowOpen || selected.humanWindow?.open) && (
                          <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />
                        )}
                        {selected.windowOpen
                          ? "ventana abierta"
                          : selected.humanWindow?.open
                            ? // 024: pasadas 24 h en Instagram o Messenger solo
                              // contesta una persona. No se llama «atención
                              // humana»: eso ya es el traspaso, con la IA en pausa.
                              "ventana humana"
                            : selected.contact.phone
                            ? formatPhone(selected.contact.phone)
                            : // Instagram no tiene teléfono: decir "Sin teléfono"
                              // sería contestar una pregunta que nadie hizo.
                              CHANNEL_LABEL[selected.channel]}
                      </span>
                      {agendaActiva && selected.tieneCitaAgendada && (
                        <Badge variant="success" className="gap-1 whitespace-nowrap px-1.5 py-0">
                          <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden />
                          Cita agendada
                        </Badge>
                      )}
                    </div>
                  </div>
                </div>
                {selected.tramo && (selected.tramo.phoneNumberId ? puedeEnrutar : puedeTrasladar) && (
                  <MoverSede
                    key={selected.tramo.id}
                    conversacion={selected}
                    alMover={() => actualizarAmbito(selected.id)}
                  />
                )}
                {!panelOpen && (
                  <Button
                    type="button"
                    size="icon"
                    variant="outline"
                    onClick={() => togglePanel(true)}
                    aria-label="Mostrar detalles"
                    className="shrink-0 text-text-2"
                  >
                    <PanelRight className="h-4 w-4" strokeWidth={1.7} />
                  </Button>
                )}
              </div>
              {trabajoEnEncabezado && controlesDeAtencion}
            </header>
            {selected.tramo && <EsperasHilo key={selected.tramo.id} id={selected.id} revision={detailRev} />}
            <Composer
              // 028: uno por conversación. Sin la llave, el borrador, el adjunto
              // elegido y el panel abierto pasaban a la siguiente conversación.
              // 043: el hilo va dentro (la zona donde se suelta una imagen es
              // la conversación entera), así que la llave también lo reinicia
              // a él: el aviso «Imagen reenviada a…» no pasa a otra.
              key={`${selected.id}:${selected.tramo?.id ?? "historial"}:${selected.trabajo?.propio ?? false}`}
              conversation={selected}
              atencion={trabajoEnEncabezado ? null : controlesDeAtencion}
              onSend={sendText}
              replyTo={replyTo?.conversationId === selected.id ? replyTo : null}
              onReplyChange={setReplyTo}
              onSent={() => {
                if (selectedIdRef.current)
                  void refetchMessages(selectedIdRef.current);
                void refetchConversations();
              }}
              onNota={async (texto) => {
                const id = selected.id;
                const res = await fetch(`/api/conversations/${id}/notes`, {
                  method: "POST",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({ texto }),
                }).catch(() => null);
                if (!res?.ok) {
                  const d = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
                  return d?.error?.message ?? "No se pudo guardar la nota. Revisa la conexión.";
                }
                const { nota } = (await res.json()) as { nota: NotaDto };
                if (selectedIdRef.current === id) {
                  setNotas((prev) => (prev.some((n) => n.id === nota.id) ? prev : [...prev, nota]));
                }
                return null;
              }}
            >
              <MessageThread
                messages={thread}
                notas={notas}
                eventos={eventos}
                onBorrarNota={!selected.trabajo?.propio ? undefined : async (n) => {
                  if (!window.confirm("¿Borrar esta nota interna?")) return;
                  const res = await fetch(`/api/conversations/${n.conversationId}/notes/${n.id}`, {
                    method: "DELETE",
                  }).catch(() => null);
                  if (res?.ok) setNotas((prev) => prev.filter((x) => x.id !== n.id));
                }}
                contactName={selected.contact.name}
                // 039: citar solo donde el canal lo permite y se puede escribir
                // texto libre (con la ventana cerrada solo salen plantillas).
                onReply={
                  selected.trabajo?.propio && selected.composer.quoteReply && selected.windowOpen
                    ? setReplyTo
                    : undefined
                }
                conversations={conversations ?? []}
                onForwarded={!selected.trabajo?.propio ? undefined : () => {
                  if (selectedIdRef.current) void refetchMessages(selectedIdRef.current);
                  void refetchConversations();
                }}
              />
            </Composer>
          </>
        ) : (
          <div className="thread-bg flex flex-1 flex-col items-center justify-center gap-2 bg-chat px-6 text-center lg:tarjeta">
            <p className="font-serif text-[24px] italic leading-tight text-text-2">
              Elige una conversación para ver el hilo
            </p>
            <p className="kicker">Bandeja · tiempo real</p>
          </div>
        )}
      </section>

      {/* Velo del cajón de detalles (solo donde no caben tres columnas). */}
      {panelOpen && selected && (
        <button
          aria-label="Cerrar los detalles"
          tabIndex={-1}
          onClick={() => togglePanel(false)}
          className="fixed inset-0 z-30 bg-overlay xl:hidden"
        />
      )}

      <section
        className={cn(
          "shrink-0 overflow-hidden border-l transition-[width] duration-200 xl:tarjeta xl:border-l-0",
          // Debajo de xl no hay ancho para una tercera columna: el panel se
          // vuelve un cajón que entra desde la derecha, encima del hilo.
          "max-xl:fixed max-xl:inset-y-0 max-xl:right-0 max-xl:z-40 max-xl:w-auto max-xl:bg-popover max-xl:transition-transform",
          panelOpen && selected
            ? "w-[320px] max-xl:translate-x-0 max-xl:shadow-pop"
            : "w-0 border-l-0 max-xl:translate-x-full xl:hidden"
        )}
      >
        {selected && !selected.soloHistorial && (
          <div className="h-full w-[320px] max-xl:w-[min(320px,88vw)]">
            <ContactPanel
              key={selected.contact.id}
              conversation={selected}
              agendaActiva={agendaActiva}
              refreshKey={detailRev}
              onPatchConversation={patchConversation}
              onDeleteConversation={canDelete ? deleteConversation : undefined}
              onClose={() => togglePanel(false)}
            />
          </div>
        )}
      </section>
    </div>
  );
}
