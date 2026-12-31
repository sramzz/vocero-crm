/**
 * 081 — Escribir primero: quién puede atender la respuesta. Puro: lo usan el
 * servidor (que decide y envía) y el formulario de Contactos (que pregunta).
 */

export const SITUACIONES_DE_INICIO = [
  "nueva",
  "propia",
  "de_otra_persona",
  "en_cola",
  "con_agente",
  "en_pausa",
] as const;

/** Cómo está hoy la conversación real de la persona, vista por quien escribe. */
export type SituacionDeInicio = (typeof SITUACIONES_DE_INICIO)[number];

export type MotivoDeInicio =
  | "ventana_abierta"
  | "la_lleva_otra_persona"
  | "sin_permiso"
  | "sin_agente"
  | "agente_apagado"
  | "contacto_en_pausa"
  | "espera_a_una_persona";

export type QuienAtiende = "agente" | "yo";

export type EntradaDeInicio = {
  ventanaAbierta: boolean;
  conversacion: null | {
    aiEnabled: boolean;
    handoffAt: Date | null;
    trabajo: null | {
      estado: "cola" | "atencion" | "espera" | "finalizado";
      memberId: string | null;
    };
  };
  actorMemberId: string;
  puedeAsignar: boolean;
  agente: { despacho: boolean; encendido: boolean; contactoEnPausa: boolean };
};

export type OpcionDeInicio = { disponible: boolean; motivo: MotivoDeInicio | null };

export type DecisionDeInicio = {
  ventanaAbierta: boolean;
  situacion: SituacionDeInicio;
  opciones: Record<QuienAtiende, OpcionDeInicio>;
  predeterminada: QuienAtiende | null;
};

export const TEXTO_DE_MOTIVO: Record<MotivoDeInicio, string> = {
  ventana_abierta:
    "Esta persona te escribió hace menos de 24 h: puedes responderle directo desde la Bandeja, sin plantilla",
  la_lleva_otra_persona: "La lleva otra persona del equipo.",
  sin_permiso: "Una persona que pueda asignar debe abrir la conversación",
  sin_agente: "No hay un agente conectado.",
  agente_apagado: "El agente está apagado.",
  contacto_en_pausa: "El agente está en pausa para esta persona.",
  espera_a_una_persona: "Esta conversación espera a una persona: tómala en la Bandeja.",
};

function situacionDe({ conversacion, actorMemberId }: EntradaDeInicio): SituacionDeInicio {
  if (!conversacion) return "nueva";
  const { trabajo, aiEnabled, handoffAt } = conversacion;
  if (trabajo && trabajo.estado !== "finalizado") {
    if (!trabajo.memberId) return "en_cola";
    return trabajo.memberId === actorMemberId ? "propia" : "de_otra_persona";
  }
  return aiEnabled && !handoffAt ? "con_agente" : "en_pausa";
}

const opcion = (motivo: MotivoDeInicio | null): OpcionDeInicio => ({
  disponible: motivo === null,
  motivo,
});

/** Qué se puede elegir y por qué no. El orden de los motivos es el del contrato § 2.1. */
export function decidirInicio(entrada: EntradaDeInicio): DecisionDeInicio {
  const { ventanaAbierta, puedeAsignar, agente } = entrada;
  const situacion = situacionDe(entrada);

  // Lo que cierra las dos opciones por igual.
  const comun: MotivoDeInicio | null = ventanaAbierta
    ? "ventana_abierta"
    : situacion === "de_otra_persona"
      ? "la_lleva_otra_persona"
      : situacion !== "propia" && !puedeAsignar
        ? "sin_permiso"
        : null;
  const delAgente: MotivoDeInicio | null = !agente.despacho
    ? "sin_agente"
    : !agente.encendido
      ? "agente_apagado"
      : agente.contactoEnPausa
        ? "contacto_en_pausa"
        : situacion === "en_cola"
          ? "espera_a_una_persona"
          : null;

  const opciones = { agente: opcion(comun ?? delAgente), yo: opcion(comun) };
  return {
    ventanaAbierta,
    situacion,
    opciones,
    predeterminada: opciones.agente.disponible ? "agente" : opciones.yo.disponible ? "yo" : null,
  };
}
