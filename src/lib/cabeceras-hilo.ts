import type { ConversationDto } from "@/lib/types";

export function cabecerasDelHilo(hilo: Pick<ConversationDto, "tramo" | "trabajo">): Record<string, string> {
  return {
    ...(hilo.tramo ? { "x-vocero-tramo": hilo.tramo.id } : {}),
    ...(hilo.trabajo ? { "x-vocero-version-trabajo": String(hilo.trabajo.version) } : {}),
  };
}
