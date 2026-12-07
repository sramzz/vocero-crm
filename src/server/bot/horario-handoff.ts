import { estaEnHorario, proximaApertura, type ConfiguracionHorario } from "@/server/equipo/horarios";

/** Solo letras, números y «:», en minúsculas y con un espacio entre palabras. */
function normalizar(texto: string): string {
  return texto.toLowerCase().replace(/[^\p{L}\p{N}:]+/gu, " ").trim();
}

/**
 * ¿La despedida ya dice cuándo vuelve el equipo? El modelo copia la etiqueta
 * casi siempre, pero a veces sin la coma de Intl («lunes 7 de diciembre») o
 * con otros espacios; eso no es otra hora y no merece un segundo aviso.
 */
export function yaDiceLaApertura(texto: string, etiqueta: string): boolean {
  const buscada = normalizar(etiqueta).replace(/^el /, "");
  return buscada !== "" && ` ${normalizar(texto)} `.includes(` ${buscada} `);
}

export function horarioDeAtencionHumana(ahora: Date, horario: ConfiguracionHorario) {
  if (estaEnHorario(ahora, horario)) {
    return { staffOpen: true, nextOpening: null, nextOpeningLabel: null };
  }

  const apertura = proximaApertura(ahora, horario);
  if (!apertura) {
    return { staffOpen: false, nextOpening: null, nextOpeningLabel: "cuando vuelva a abrir" };
  }

  const fecha = new Intl.DateTimeFormat("es-CO", {
    timeZone: horario.timezone, weekday: "long", day: "numeric", month: "long",
  }).format(apertura);
  const hora = new Intl.DateTimeFormat("es-CO", {
    timeZone: horario.timezone, hour: "numeric", minute: "2-digit", hour12: true,
  }).format(apertura);
  return {
    staffOpen: false,
    nextOpening: apertura.toISOString(),
    nextOpeningLabel: `el ${fecha} a partir de las ${hora}`,
  };
}
