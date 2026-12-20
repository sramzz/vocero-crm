"use client";

import { HANDOFF_LABELS } from "@/lib/eventos-hilo";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Cable,
  Check,
  ChevronRight,
  Inbox,
  Power,
  Trash2,
  UserRound,
} from "lucide-react";
import {
  externalAnswerLabel,
  externalAnswering,
  externalDown,
  type BrainStatusDto,
} from "@/lib/brain-status";
import type {
  AnuncioDto,
  ConversationDto,
  FichaDto,
  FichaValue,
  LossReason,
  StageDto,
} from "@/lib/types";
import { conParche, estadoDeFicha } from "@/lib/ficha";
import { guardarCambio } from "@/lib/guardar-cambio";
import { cn, formatPhone } from "@/lib/utils";
import { AnuncioOrigen } from "@/components/anuncio-origen";
import { ContactAvatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useVocabulario } from "@/components/vocabulario";
import { FichaPanel } from "@/components/ficha-panel";
import { LossReasonDialog } from "@/components/pipeline/loss-reason-dialog";
import { DeleteConversationDialog } from "./delete-conversation-dialog";
import { useBajaDeRecordatorios } from "./use-baja-recordatorios";
import { useHabitual } from "./use-habitual";
import { useNotasDelContacto } from "./use-notas-contacto";


export function ContactPanel({
  conversation,
  agendaActiva,
  refreshKey = 0,
  onPatchConversation,
  onDeleteConversation,
  onClose,
}: {
  conversation: ConversationDto;
  /** 070 — Sin agenda no hay citas que recordar: la baja ni se muestra. */
  agendaActiva: boolean;
  /** Aumenta con cada evento SSE relevante: dispara un refetch en vivo. */
  refreshKey?: number;
  onPatchConversation: (patch: {
    aiEnabled?: boolean;
    reactivate?: boolean;
  }) => Promise<string | null>;
  /** 026 — Ausente = quien mira no puede eliminar: no se le ofrece. */
  onDeleteConversation?: (alsoContact: boolean) => Promise<string | null>;
  onClose: () => void;
}) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // 072 — `null` hasta leer el contacto a la vista: sin leer no se enseña ni se escribe.
  const [ficha, setFicha] = useState<FichaDto | null>(null);
  const [fichaFallo, setFichaFallo] = useState(false);
  /** La primera lectura del contacto ya terminó, bien o mal. */
  const [cargaTerminada, setCargaTerminada] = useState(false);
  const [savingNotes, setSavingNotes] = useState(false);
  const [stages, setStages] = useState<StageDto[]>([]);
  const [currentStageId, setCurrentStageId] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  // 018: de qué anuncio llegó; null si escribió por su cuenta.
  const [anuncio, setAnuncio] = useState<AnuncioDto | null>(null);
  // Quién responde: el agente conectado (036: el CRM no trae uno), conectado
  // pero apagado, o nadie (bandeja manual). Sin esto, el toggle diría
  // «Respondiendo» cuando no contesta nadie.
  const [brain, setBrain] = useState<BrainStatusDto | null>(null);

  /** Etapa perdida elegida, esperando el motivo: sin él no se guarda. */
  const [porPerder, setPorPerder] = useState<string | null>(null);
  /** Por qué no se guardó un cambio, dicho junto a lo que se tocó. */
  const [fallo, setFallo] = useState<{ donde: "ia" | "etapa" | "ficha" | "notas"; motivo: string } | null>(null);

  const contactId = conversation.contact.id;
  /** 070: el contacto a la vista. La lectura de otro que llegue tarde no se aplica. */
  const aLaVista = useRef(contactId);
  // 070: «No enviar recordatorios».
  const baja = useBajaDeRecordatorios(contactId);
  const { alPedirContacto, olvidar: olvidarBaja } = baja;
  // 075: el profesional habitual; solo existe con el modo por profesional.
  const habitual = useHabitual(contactId);
  const { alPedirContacto: alPedirHabitual, olvidar: olvidarHabitual } = habitual;
  const vocabulario = useVocabulario();
  const notas = useNotasDelContacto(contactId);
  const { alPedirContacto: alPedirNotas, olvidar: olvidarNotas } = notas;

  // Hasta donde se sabe, contesta: el CRM le despacha (agente conectado e
  // interruptor encendido) y, si hay /health, está en línea.
  const externalActive = brain ? externalAnswering(brain) : false;
  // El control es la FUENTE DE VERDAD de la conversación: el agente conectado
  // (por despacho o por /api/bot/*) respeta este flag, así que el toggle opera
  // siempre — `externalActive` solo matiza el texto.
  const aiActive = conversation.aiEnabled && !conversation.handoffAt;

  // Aparte del resto: consultar el /health del cerebro externo puede tardar
  // hasta 2 s, y eso no debe demorar la etapa ni la ficha.
  const loadBrain = useCallback(async () => {
    const b = await fetch("/api/agent/brain-status")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (b) setBrain(b);
  }, []);

  // Carga inicial (incluye notas): se re-ejecuta al cambiar de contacto.
  const refetch = useCallback(async () => {
    void loadBrain();
    const anotarBaja = alPedirContacto();
    const anotarHabitual = alPedirHabitual();
    const anotarNotas = alPedirNotas();
    const [detail, stagesRes] = await Promise.all([
      fetch(`/api/contacts/${contactId}`).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/pipeline/stages").then((r) => (r.ok ? r.json() : null)),
    ]).catch(() => [null, null]);
    if (aLaVista.current !== contactId) return;
    anotarNotas(detail?.contact);
    if (detail) {
      setFicha(detail.contact?.ficha ?? {});
      setFichaFallo(false);
      setCurrentStageId(detail.stage?.id ?? null);
      setLeadId(detail.lead?.id ?? null);
      setAnuncio(detail.anuncio ?? null);
      anotarBaja(detail.contact?.sinRecordatorios);
      anotarHabitual(detail);
    }
    if (!detail) setFichaFallo(true);
    if (stagesRes) setStages(stagesRes.stages);
    setCargaTerminada(true);
  }, [contactId, loadBrain, alPedirContacto, alPedirHabitual, alPedirNotas]);

  // Refetch en vivo (etapa/lead + quién responde) sin pisar las notas ya
  // leídas: el operador puede estar escribiendo. Lo dispara el SSE.
  const refreshLive = useCallback(async () => {
    void loadBrain();
    const anotarBaja = alPedirContacto();
    const anotarHabitual = alPedirHabitual();
    const anotarNotas = alPedirNotas();
    const detail = await fetch(`/api/contacts/${contactId}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    if (aLaVista.current !== contactId) return;
    // Si la primera lectura falló, la primera buena es la que las trae.
    anotarNotas(detail?.contact);
    if (detail) {
      // La ficha SÍ se refresca en vivo: el agente la va llenando mientras la
      // conversación ocurre, y verla aparecer sola es justo para lo que sirve.
      // No pisa una edición a medias — el borrador vive dentro del panel.
      setFicha(detail.contact?.ficha ?? {});
      setFichaFallo(false);
      setCurrentStageId(detail.stage?.id ?? null);
      setLeadId(detail.lead?.id ?? null);
      // La imagen del creativo se copia después de que entra el mensaje: este
      // refetch en vivo es lo que la hace aparecer sin recargar.
      setAnuncio(detail.anuncio ?? null);
      anotarBaja(detail.contact?.sinRecordatorios);
      anotarHabitual(detail);
    }
  }, [contactId, loadBrain, alPedirContacto, alPedirHabitual, alPedirNotas]);

  useEffect(() => {
    aLaVista.current = contactId;
    setCargaTerminada(false);
    // Al cambiar de contacto no puede asomarse el anuncio del anterior, ni
    // quedar a mano la etapa de su lead.
    setAnuncio(null);
    setFicha(null);
    setFichaFallo(false);
    setLeadId(null);
    setCurrentStageId(null);
    setPorPerder(null);
    setFallo(null);
    olvidarBaja();
    olvidarHabitual();
    olvidarNotas();
    void refetch();
  }, [contactId, refetch, olvidarBaja, olvidarHabitual, olvidarNotas]);

  useEffect(() => {
    if (!cargaTerminada) return; // la carga inicial ya trae el estado fresco
    void refreshLive();
  }, [refreshKey, cargaTerminada, refreshLive]);

  /** Hace el cambio y, si no se guardó, deja dicho por qué (salvo que ya se mire a otra persona). */
  async function decirSiFalla(
    donde: NonNullable<typeof fallo>["donde"],
    cambio: Promise<string | null>
  ) {
    setFallo(null);
    const motivo = await cambio;
    if (motivo && aLaVista.current === contactId) setFallo({ donde, motivo });
  }

  async function moveToStage(stageId: string, perdida?: { reason: LossReason; note: string }) {
    if (!leadId || stageId === currentStageId) return;
    // Perder exige motivo, igual que en el tablero: se pregunta antes de mover.
    if (!perdida && stages.find((s) => s.id === stageId)?.kind === "lost") {
      setPorPerder(stageId);
      return;
    }
    setCurrentStageId(stageId); // optimista
    await decirSiFalla("etapa", guardarCambio(`/api/pipeline/leads/${leadId}`, {
      stageId,
      position: 0,
      ...(perdida && { lossReason: perdida.reason, ...(perdida.note && { lossNote: perdida.note }) }),
    }));
    void refreshLive();
  }

  /** Manda SOLO lo que cambió: el servidor hace merge (ver `server/bot/ficha`). */
  async function saveFicha(patch: Record<string, FichaValue | null>) {
    if (ficha === null) return; // sin leer no se escribe
    // Optimista: el refetch de abajo confirma.
    setFicha((prev) => (prev === null ? prev : conParche(prev, patch)));
    await decirSiFalla("ficha", guardarCambio(`/api/contacts/${contactId}`, { ficha: patch }));
    void refreshLive();
  }

  async function saveNotes() {
    if (notas.texto === null) return;
    setSavingNotes(true);
    await decirSiFalla("notas", guardarCambio(`/api/contacts/${contactId}`, { notes: notas.texto }));
    setSavingNotes(false);
  }

  const avisoDe = (donde: NonNullable<typeof fallo>["donde"]) =>
    fallo?.donde === donde && (
      <p role="alert" className="mt-2 text-[11px] leading-relaxed text-danger-text">
        {fallo.motivo}
      </p>
    );

  const currentIndex = stages.findIndex((s) => s.id === currentStageId);

  return (
    <div className="flex h-full flex-col">
      {/* Por debajo de xl el panel flota (bg-popover, ver InboxClient): su
          cabecera va del mismo tono para no dejar una franja más oscura. */}
      <header className="sticky top-0 flex items-center justify-between border-b bg-background px-4 py-3 max-xl:bg-popover">
        <h3 className="kicker text-text-2">Detalles</h3>
        <button
          onClick={onClose}
          aria-label="Ocultar panel"
          className="rounded p-1 text-text-3 hover:bg-accent hover:text-foreground"
        >
          <ChevronRight className="h-4 w-4" strokeWidth={1.7} />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto">
        {/* Contacto */}
        <section className="border-b p-4">
          <div className="flex items-center gap-3">
            <ContactAvatar
              name={conversation.contact.name}
              seed={conversation.contact.id}
              size="md"
            />
            <div className="min-w-0">
              <p className="truncate text-sm font-bold tracking-tight">
                {conversation.contact.name}
              </p>
              <p className="text-xs text-text-3">
                {formatPhone(conversation.contact.phone)}
              </p>
            </div>
          </div>

          {conversation.handoffAt && (
            <div className="mt-3 rounded-md border border-warning-soft bg-warning-tint p-3">
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-warning-text">
                <UserRound className="h-4 w-4" strokeWidth={1.7} /> Atención humana
              </p>
              <p className="mt-1 text-xs text-warning-text opacity-80">
                {HANDOFF_LABELS[conversation.handoffReason ?? ""] ??
                  "La IA está en pausa en esta conversación."}
              </p>
              <Button
                size="sm"
                variant="outline"
                className="mt-2 w-full"
                onClick={() => void decirSiFalla("ia", onPatchConversation({ reactivate: true }))}
              >
                Reactivar IA
              </Button>
            </div>
          )}

          <div className="mt-3 rounded-md border bg-subtle px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] font-medium">IA en esta conversación</p>
                <p className="text-[11px] text-text-3">
                  {conversation.handoffAt
                    ? "En pausa · atención humana"
                    : !conversation.aiEnabled
                      ? "En pausa"
                      : externalActive
                        ? "Respondiendo"
                        : "Activada"}
                </p>
              </div>
              <Switch
                size="sm"
                checked={aiActive}
                label="IA en esta conversación"
                onCheckedChange={() => {
                  void decirSiFalla("ia", onPatchConversation({
                    aiEnabled: !conversation.aiEnabled,
                  }));
                }}
              />
            </div>
            {avisoDe("ia")}

            {brain && externalActive ? (
              <p className="mt-2 flex items-center gap-1.5 text-[11px] text-text-3">
                <Cable className="h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                {externalAnswerLabel(brain)}
              </p>
            ) : brain && brain.dispatch.active && externalDown(brain) ? (
              <div className="mt-2.5 flex items-start gap-2 rounded-md border border-warning-soft bg-warning-tint p-2.5">
                <Cable
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-text"
                  strokeWidth={1.7}
                />
                <p className="text-[11px] leading-relaxed text-warning-text">
                  Tu agente no está en línea: nadie contesta en automático hasta
                  que vuelva.
                  <Link
                    href="/agent"
                    className="ml-1 whitespace-nowrap font-medium text-brand-text underline underline-offset-2 hover:text-brand"
                  >
                    Ver en Agente →
                  </Link>
                </p>
              </div>
            ) : brain && brain.dispatch.active ? (
              <div className="mt-2.5 flex items-start gap-2 rounded-md border border-warning-soft bg-warning-tint p-2.5">
                <Power
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning-text"
                  strokeWidth={1.7}
                />
                <p className="text-[11px] leading-relaxed text-warning-text">
                  Tu agente está conectado pero apagado: contestas tú.
                  <Link
                    href="/agent"
                    className="ml-1 whitespace-nowrap font-medium text-brand-text underline underline-offset-2 hover:text-brand"
                  >
                    Encenderlo →
                  </Link>
                </p>
              </div>
            ) : brain ? (
              <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-text-3">
                <Inbox className="mt-px h-3.5 w-3.5 shrink-0" strokeWidth={1.7} />
                <span>
                  Bandeja manual: sin agente conectado, contestas tú.{" "}
                  <Link
                    href="/agent"
                    className="whitespace-nowrap font-medium text-brand-text underline underline-offset-2 hover:text-brand"
                  >
                    Ver en Agente →
                  </Link>
                </span>
              </p>
            ) : null}
          </div>

          {agendaActiva && (
            <div className="mt-2 rounded-md border bg-subtle px-3 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium">No enviar recordatorios</p>
                  <p className="text-[11px] text-text-3">
                    {baja.valor === null
                      ? cargaTerminada
                        ? "No pudimos leer este dato"
                        : "Cargando…"
                      : baja.valor
                        ? "Sus citas quedan sin recordatorios"
                        : "Recibe los que tengas configurados"}
                  </p>
                </div>
                <Switch
                  size="sm"
                  checked={baja.valor === true}
                  disabled={baja.valor === null || baja.guardando}
                  label="No enviar recordatorios"
                  onCheckedChange={(valor) => void baja.guardar(valor)}
                />
              </div>
              {baja.error && (
                <p role="alert" className="mt-2 text-[11px] leading-relaxed text-danger-text">
                  {baja.error}
                </p>
              )}
            </div>
          )}

          {habitual.valor !== undefined && (
            <div className="mt-2 rounded-md border bg-subtle px-3 py-2.5">
              <label htmlFor="contacto-habitual" className="text-[13px] font-medium">
                {vocabulario.profesional.uno} habitual
              </label>
              <select
                id="contacto-habitual"
                aria-label={`${vocabulario.profesional.uno} habitual`}
                value={habitual.valor?.id ?? ""}
                disabled={habitual.guardando}
                onChange={(e) => void habitual.guardar(e.target.value || null)}
                className="mt-1.5 h-9 w-full rounded-md border bg-background px-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                <option value="">Sin asignar</option>
                {habitual.valor && !habitual.opciones.some((o) => o.id === habitual.valor?.id) && (
                  <option value={habitual.valor.id}>{habitual.valor.nombre}</option>
                )}
                {habitual.opciones.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nombre}
                  </option>
                ))}
              </select>
              {habitual.error && (
                <p role="alert" className="mt-2 text-[11px] leading-relaxed text-danger-text">
                  {habitual.error}
                </p>
              )}
            </div>
          )}

          {anuncio && (
            <div className="mt-3">
              <AnuncioOrigen anuncio={anuncio} />
            </div>
          )}
        </section>

        {/* Stepper de etapa */}
        {stages.length > 0 && leadId && (
          <section className="border-b p-4">
            <p className="kicker mb-3">Etapa del pipeline</p>
            <ol>
              {stages.map((s, i) => {
                const done = currentIndex >= 0 && i < currentIndex;
                const current = s.id === currentStageId;
                return (
                  <li key={s.id} className="relative flex gap-3 pb-4 last:pb-0">
                    {i < stages.length - 1 && (
                      <span
                        className={cn(
                          "absolute left-[7px] top-4 h-full w-px",
                          done ? "bg-brand" : "bg-border-strong"
                        )}
                      />
                    )}
                    <button
                      onClick={() => void moveToStage(s.id)}
                      aria-label={`Mover a ${s.name}`}
                      className={cn(
                        "relative z-10 mt-0.5 flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-full transition-colors",
                        done && "bg-brand text-brand-fg",
                        current && "bg-brand ring-4 ring-brand-soft",
                        !done && !current && "border border-border-strong bg-background hover:border-brand"
                      )}
                    >
                      {done && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                    </button>
                    <button
                      onClick={() => void moveToStage(s.id)}
                      className={cn(
                        "text-left text-[13px]",
                        current ? "font-[650] text-brand-text" : "text-text-2 hover:text-foreground"
                      )}
                    >
                      {s.name}
                    </button>
                  </li>
                );
              })}
            </ol>
            {avisoDe("etapa")}
          </section>
        )}

        {/* Ficha: lo que se SABE del lead. Va antes de Notas —lo que alguien
            OPINA— porque es lo que se consulta a mitad de una conversación. */}
        <FichaPanel
          ficha={ficha ?? {}}
          estado={estadoDeFicha(ficha, fichaFallo)}
          onSave={saveFicha}
          aviso={avisoDe("ficha")}
        />

        {/* Notas */}
        <section className={cn("p-4", onDeleteConversation && "border-b")}>
          <p className="kicker mb-2">Notas del contacto</p>
          {notas.fallo && (
            <p role="status" className="mb-2 text-[11px] leading-relaxed text-warning-text">
              No pudimos cargar el contacto. Recarga la página para ver y editar sus notas.
            </p>
          )}
          <Textarea
            rows={5}
            placeholder="Lo fijo del cliente: dirección, cómo prefiere pagar… (lo de esta conversación va en Nota interna)"
            value={notas.texto ?? ""}
            disabled={notas.texto === null}
            onChange={(e) => notas.escribir(e.target.value)}
          />
          <Button
            size="sm"
            variant="secondary"
            className="mt-2"
            disabled={savingNotes || notas.texto === null}
            onClick={() => void saveNotes()}
          >
            {savingNotes ? "Guardando…" : "Guardar notas del contacto"}
          </Button>
          {avisoDe("notas")}
        </section>

        {/* 026 — Al fondo y sin color de alarma: está a la mano de quien la
            busca, no en el camino de quien solo vino a leer la ficha. */}
        {onDeleteConversation && (
          <section className="p-4">
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="flex items-center gap-1.5 rounded text-[13px] text-text-3 transition-colors hover:text-danger-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.7} />
              Eliminar conversación…
            </button>
          </section>
        )}
      </div>

      {porPerder && (
        <LossReasonDialog
          leadName={conversation.contact.name}
          onCancel={() => setPorPerder(null)}
          onConfirm={(reason, note) => {
            setPorPerder(null);
            void moveToStage(porPerder, { reason, note });
          }}
        />
      )}

      {confirmingDelete && onDeleteConversation && (
        <DeleteConversationDialog
          contactName={conversation.contact.name}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={onDeleteConversation}
        />
      )}
    </div>
  );
}
