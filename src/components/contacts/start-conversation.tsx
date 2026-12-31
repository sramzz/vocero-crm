"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Send } from "lucide-react";
import type { TemplateDto } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { PlantillaCampos } from "@/components/plantilla-campos";
import { camposDePlantilla, faltantes, valoresIniciales } from "@/lib/templates";

/**
 * Escribir primero: a quien nunca ha escrito, o a quien no escribe hace más
 * de 24 h.
 *
 * WhatsApp obliga a usar una plantilla aprobada para escribir primero; no es
 * una decisión del CRM. Si la ventana de 24 h está abierta, este panel ni se
 * muestra: gastar una plantilla ahí sería tirar dinero.
 */
export function StartConversation({
  contactId,
  nombreContacto,
  onStarted,
}: {
  contactId: string;
  nombreContacto: string | null;
  onStarted: (conversationId: string) => void;
}) {
  const [templates, setTemplates] = useState<TemplateDto[] | null>(null);
  const [templateId, setTemplateId] = useState("");
  const [valores, setValores] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Elegir una plantilla reinicia sus campos: los de otra no le sirven. */
  function elegir(plantilla: TemplateDto | undefined) {
    setTemplateId(plantilla?.id ?? "");
    setValores(
      plantilla ? valoresIniciales(camposDePlantilla(plantilla.body), nombreContacto) : []
    );
  }

  useEffect(() => {
    let cancelado = false;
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
      }),
    }).catch(() => null);
    setEnviando(false);
    const data = (await res?.json().catch(() => null)) as
      | { error?: { message?: string }; conversationId?: string }
      | null;
    if (!res?.ok) {
      // El fallo de Meta se explica aquí mismo (plantilla en pausa, número
      // que no la recibe…) en vez de perderse.
      setError(data?.error?.message ?? "No se pudo iniciar la conversación");
      return;
    }
    onStarted(data?.conversationId ?? "");
  }

  if (templates === null) {
    return <p className="text-xs text-text-3">Cargando plantillas…</p>;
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

      {/* 081 · Entrega 2: «Quién atiende la respuesta» va aquí */}

      {error && <p className="text-xs text-danger-text">{error}</p>}
      <Button
        size="sm"
        disabled={enviando || !templateId || faltan.length > 0}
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
