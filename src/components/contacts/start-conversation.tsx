"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import {
  TEXTO_DE_MOTIVO,
  type DecisionDeInicio,
  type QuienAtiende,
} from "@/lib/iniciar-conversacion";
import type { TemplateDto } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { PlantillaCampos } from "@/components/plantilla-campos";
import { camposDePlantilla, faltantes, valoresIniciales } from "@/lib/templates";

const OPCIONES: { valor: QuienAtiende; nombre: string }[] = [
  { valor: "agente", nombre: "Agente" },
  { valor: "yo", nombre: "Yo" },
];

export type AvisoDeInicio = "no_se_devolvio";

/** El enlace a la Bandeja va por CONTACTO: con la conversación no abriría ninguna. */
export function VerConversacion({ contactId }: { contactId: string }) {
  return (
    <Link href={`/inbox?contact=${contactId}`} className="text-sm font-medium text-primary underline">
      Ver conversación
    </Link>
  );
}

/**
 * Escribir primero: a quien nunca ha escrito, o a quien no escribe hace más
 * de 24 h.
 *
 * WhatsApp obliga a usar una plantilla aprobada para escribir primero; no es
 * una decisión del CRM. Si la ventana de 24 h está abierta, aquí solo se dice
 * que se le puede responder: gastar una plantilla ahí sería tirar dinero.
 *
 * 081 — También pregunta quién atiende la respuesta. Qué se puede elegir lo
 * dice el servidor (`GET …/start-conversation`), y al enviar se le devuelve la
 * situación que se vio: si ya no es esa, no envía.
 */
export function StartConversation({
  contactId,
  nombreContacto,
  onStarted,
}: {
  contactId: string;
  nombreContacto: string | null;
  onStarted: (conversationId: string, atiende?: QuienAtiende, aviso?: AvisoDeInicio) => void;
}) {
  const [templates, setTemplates] = useState<TemplateDto[] | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [valores, setValores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inicio, setInicio] = useState<DecisionDeInicio | null>(null);
  /** Por qué no se pudo leer la situación: sin ella no hay formulario. */
  const [sinLeer, setSinLeer] = useState<string | null>(null);
  const [atiende, setAtiende] = useState<QuienAtiende | null>(null);

  /** Lee qué se puede elegir. Al releer conserva lo elegido, si sigue disponible. */
  async function leerSituacion(cancelado = () => false) {
    const res = await fetch(`/api/contacts/${contactId}/start-conversation`).catch(() => null);
    const data = (await res?.json().catch(() => null)) as
      | (DecisionDeInicio & { error?: { message?: string } })
      | null;
    if (cancelado()) return;
    if (!res?.ok || !data) {
      // Si ya había formulario, se queda con lo escrito: el servidor vuelve a comprobarlo todo al enviar.
      const motivo = res && res.status < 500 ? data?.error?.message : undefined;
      setSinLeer(motivo ?? "No se pudo cargar. Vuelve a abrir el formulario.");
      return;
    }
    setInicio(data);
    setAtiende((antes) => (antes && data.opciones[antes].disponible ? antes : data.predeterminada));
  }

  /** Elegir una plantilla reinicia sus campos: los de otra no le sirven. */
  function elegir(plantilla: TemplateDto | undefined) {
    setTemplateId(plantilla?.id ?? "");
    setValores(
      plantilla ? valoresIniciales(camposDePlantilla(plantilla.body), nombreContacto) : []
    );
  }

  useEffect(() => {
    let cancelado = false;
    void leerSituacion(() => cancelado);
    void (async () => {
      const res = await fetch("/api/templates").catch(() => null);
      if (cancelado) return;
      if (!res?.ok) return setTemplates([]);
      const data = (await res.json()) as { templates: TemplateDto[] };
      if (cancelado) return;
      const aprobadas = data.templates.filter((t) => t.status === "approved");
      setTemplates(aprobadas);
      elegir(aprobadas[0]);
    })();
    // Una lectura que llega tarde no cambia la plantilla ya elegida.
    return () => {
      cancelado = true;
    };
    // Se lee una vez, al abrir: el formulario se monta de nuevo por contacto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const elegida = templates?.find((t) => t.id === templateId) ?? null;
  const campos = elegida ? camposDePlantilla(elegida.body) : [];
  const faltan = faltantes(campos, valores);

  async function enviar() {
    setEnviando(true);
    setError(null);
    const res = await fetch(`/api/contacts/${contactId}/start-conversation`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        templateId,
        variables: campos.length > 0 ? campos.map((_, i) => (valores[i] ?? "").trim()) : undefined,
        atiende: atiende ?? undefined,
        situacion: inicio?.situacion,
      }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as
      | {
          error?: { message?: string };
          conversationId?: string;
          atiende?: QuienAtiende;
          aviso?: AvisoDeInicio;
        }
      | null;
    if (!res?.ok) {
      // El fallo de Meta se explica aquí mismo (plantilla en pausa, número
      // que no la recibe…) en vez de perderse.
      setError(data?.error?.message ?? "No se pudo iniciar la conversación");
      // Se relee tras CUALQUIER fallo, no solo si cambió la atención: el intento
      // pudo crear la conversación (o tomarla), y con la situación vieja el
      // siguiente se rechazaría sin motivo.
      await leerSituacion();
      setEnviando(false);
      return;
    }
    setEnviando(false);
    onStarted(data?.conversationId ?? "", data?.atiende, data?.aviso);
  }

  const aviso = error && <p role="alert" className="text-xs text-danger-text">{error}</p>;

  if (sinLeer && !inicio) return <p className="text-sm">{sinLeer}</p>;

  if (templates === null || inicio === null) {
    return <p className="text-xs text-text-3">Cargando…</p>;
  }

  const { agente, yo } = inicio.opciones;
  // Ninguna de las dos se puede elegir, y por lo mismo: no hay formulario que llenar.
  if (yo.motivo && yo.motivo === agente.motivo) {
    return (
      <div className="space-y-2">
        {aviso}
        <p className="text-sm">{TEXTO_DE_MOTIVO[yo.motivo]}</p>
        {inicio.ventanaAbierta && <VerConversacion contactId={contactId} />}
      </div>
    );
  }

  if (templates.length === 0) {
    return (
      <div className="rounded-md border border-dashed bg-subtle px-3 py-2.5">
        <p className="text-[13px]">
          WhatsApp solo permite escribirle con una <strong>plantilla aprobada</strong>, y todavía
          no tienes ninguna.
        </p>
        <Link href="/settings/templates">
          <Button size="sm" variant="secondary" className="mt-2">
            Ir a plantillas
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-xs text-text-3">
        No te ha escrito en las últimas 24 h: para escribirle hay que usar una plantilla aprobada.
      </p>
      <select
        value={templateId}
        onChange={(e) => elegir(templates.find((t) => t.id === e.target.value))}
        aria-label="Plantilla para iniciar"
        className="h-9 w-full rounded-md border border-input bg-card px-2 text-sm"
      >
        {templates.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} ({t.language})
          </option>
        ))}
      </select>

      {elegida && (
        <PlantillaCampos
          body={elegida.body}
          valores={valores}
          onValores={setValores}
        />
      )}

      <fieldset className="space-y-1.5 rounded-md border px-3 pb-2.5 pt-1.5">
        <legend className="px-1 text-xs font-medium">Quién atiende la respuesta</legend>
        {OPCIONES.map(({ valor, nombre }) => {
          const { disponible, motivo } = inicio.opciones[valor];
          const idMotivo = `atiende-${valor}-motivo`;
          return (
            <div key={valor}>
              <label className={`flex items-center gap-2 text-sm ${disponible ? "" : "text-text-3"}`}>
                <input
                  type="radio"
                  name="atiende"
                  value={valor}
                  checked={atiende === valor}
                  disabled={!disponible || enviando}
                  onChange={() => setAtiende(valor)}
                  aria-describedby={motivo ? idMotivo : undefined}
                  className="accent-primary"
                />
                {nombre}
              </label>
              {motivo && (
                <p id={idMotivo} className="pl-6 text-xs text-text-3">
                  {TEXTO_DE_MOTIVO[motivo]}
                </p>
              )}
            </div>
          );
        })}
      </fieldset>

      {aviso}
      <Button
        size="sm"
        disabled={enviando || !templateId || !atiende || faltan.length > 0}
        onClick={() => void enviar()}
      >
        <Send className="mr-1.5 h-3.5 w-3.5" strokeWidth={1.7} />
        {faltan.length > 0
          ? `Falta: ${faltan.map((c) => c.etiqueta).join(", ")}`
          : enviando
            ? "Enviando…"
            : "Iniciar conversación"}
      </Button>
    </div>
  );
}
