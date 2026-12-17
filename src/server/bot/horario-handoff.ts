import { addDaysISO, dayIsoInTz } from "@/lib/time/slots";
import { estaEnHorario, proximaApertura, type ConfiguracionHorario } from "@/server/equipo/horarios";

/** Solo letras, números y «:», en minúsculas y con un espacio entre palabras. */
function normalizar(texto: string): string {
  return texto.toLowerCase().replace(/[^\p{L}\p{N}:]+/gu, " ").trim();
}

/**
 * ¿La despedida ya dice cuándo vuelve el equipo? El modelo copia la etiqueta
 * casi siempre, pero a veces sin la coma de Intl («lunes 7 de diciembre») o
 * con otros espacios; eso no es otra hora y no merece un segundo aviso. Con
 * «mañana, jueves 17…» basta cualquiera de los dos: «mañana» o la fecha.
 */
export function yaDiceLaApertura(texto: string, etiqueta: string): boolean {
  const buscada = normalizar(etiqueta).replace(/^el /, "");
  if (buscada === "") return false;
  const [, cercano, fecha, hora] = /^(hoy|mañana) (.+) (a partir de las .+)$/.exec(buscada) ?? [];
  const dicho = ` ${normalizar(texto)} `;
  return (cercano ? [`${cercano} ${hora}`, `${fecha} ${hora}`] : [buscada])
    .some((forma) => dicho.includes(` ${forma} `));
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
  const hoy = dayIsoInTz(ahora, horario.timezone);
  const dia = dayIsoInTz(apertura, horario.timezone);
  const cercano = dia === hoy ? "hoy" : dia === addDaysISO(hoy, 1) ? "mañana" : null;
  return {
    staffOpen: false,
    nextOpening: apertura.toISOString(),
    nextOpeningLabel: cercano
      ? `${cercano}, ${fecha.replace(",", "")}, a partir de las ${hora}`
      : `el ${fecha} a partir de las ${hora}`,
  };
}
