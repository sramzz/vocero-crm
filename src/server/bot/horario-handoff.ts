import { estaEnHorario, proximaApertura, type ConfiguracionHorario } from "@/server/equipo/horarios";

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
