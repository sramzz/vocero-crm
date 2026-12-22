import type { schema } from "@/lib/db";
import { renderKb } from "@/server/ai/prompts";
import { herramientasEfectivas, rolDe } from "@/lib/agent-roles";
import { textoAntelacion } from "@/lib/recordatorios";
import { agendaEnabled } from "@/server/agenda/flag";
import type { BotImagenes } from "@/server/imagenes/perfil";
import { leerAjustesRecordatorios, plantillaLista } from "@/server/recordatorios/ajustes";

type AgentProfile = typeof schema.agentProfile.$inferSelect;
type KbEntry = typeof schema.kbEntry.$inferSelect;

/**
 * Payload del perfil del agente para un cerebro externo.
 *
 * `enabled` NO viaja: ese flag gobierna la IA in-process de Vocero; el bot
 * externo se pausa por conversación (`aiEnabled` del contexto y los handoffs),
 * no por este endpoint. `resources` nace vacío para que el shape del consumidor
 * no cambie cuando existan recursos alternativos reales.
 *
 * 034 — `role` y `tools`: qué hace el agente y con qué herramientas (las
 * claves de `src/lib/agent-roles.ts`; `escalar` siempre). Aditivas: un cerebro
 * que no las conozca las ignora y enciende todo, como antes.
 *
 * 036 — `llm`: con qué piensa el cerebro sin llave propia. `path` es el proxy
 * (`/api/bot/llm`, que le pone la llave de Ajustes → IA) y `model`, el que
 * eligió el negocio. `null` sin proveedor de IA configurado o con la llave
 * pausada: el cerebro no tiene con qué pensar por el CRM.
 *
 * 070 — `agenda`: si al paciente le llegarán recordatorios de su cita y con
 * cuánta antelación, para que el cerebro se lo pueda decir. Aditiva: FALTA con
 * la agenda apagada.
 *
 * 076 — `imagenes`: los álbumes del banco que puede enviar (`id`, `nombre`,
 * `cuando` enviarlos y cuántas imágenes tiene cada uno) y cuántas por envío
 * (`maxPorEnvio`). Aditiva: FALTA con la herramienta `imagenes` apagada, sin
 * álbumes activos con imágenes, o si no se pudieron leer. Nunca lleva el
 * archivo ni un enlace: se envían con `POST /api/bot/images`.
 */
export type BotLlm = { path: string; model: string } | null;

export type BotAgenda = {
  recordatorios: {
    /**
     * Si salen de verdad: el interruptor «Enviar recordatorios» encendido Y la
     * plantilla de recordatorio lista (aprobada). Sin ella el barrido queda en
     * pausa, así que el cerebro no debe prometer ninguno.
     */
    activos: boolean;
    /** Las antelaciones configuradas («1 semana», «1 día»), estén o no encendidos. */
    antes: string[];
  };
};

/**
 * El bloque `agenda` del perfil, o `null` cuando no debe ir: con la agenda
 * apagada (ni se toca la base) o si los ajustes no se pueden leer — el perfil
 * es lo que deja al cerebro contestar y la agenda es opcional.
 */
export async function agendaParaPerfil(organizationId: string): Promise<BotAgenda | null> {
  if (!agendaEnabled()) return null;
  try {
    const ajustes = await leerAjustesRecordatorios(organizationId);
    // La misma condición con la que el barrido decide si manda algo.
    const salen =
      ajustes.activos &&
      ajustes.vigentesDesde !== null &&
      (
        await plantillaLista(
          organizationId,
          ajustes.plantillaRecordatorioId,
          ajustes.variablesRecordatorio,
          "recordatorio"
        )
      ).ok;
    return { recordatorios: { activos: salen, antes: ajustes.minutos.map(textoAntelacion) } };
  } catch (err) {
    console.error("[agenda] no pude leer los recordatorios para el perfil:", err);
    return null;
  }
}

export function serializeBotProfile(
  profile: AgentProfile,
  kb: KbEntry[],
  llm: BotLlm = null,
  agenda: BotAgenda | null = null,
  imagenes: BotImagenes | null = null
) {
  return {
    profile: {
      name: profile.name,
      tone: profile.tone ?? null,
      instructions: profile.instructions ?? null,
      escalationRules: profile.escalationRules ?? null,
      greeting: profile.greeting ?? null,
      role: rolDe(profile.role).clave,
      tools: herramientasEfectivas(profile.tools),
    },
    kb: renderKb(kb),
    resources: [] as { label: string; url: string }[],
    llm,
    ...(agenda ? { agenda } : {}),
    ...(imagenes ? { imagenes } : {}),
  };
}
