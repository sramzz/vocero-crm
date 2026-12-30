/**
 * 078 — El resultado de guardar o quitar fechas como respuesta HTTP (contrato
 * §§ 2.3 y 2.4): 200 aplicado o simulado, 202 en Pendientes, y cada rechazo con
 * su código.
 */
import { apiError } from "@/lib/api";
import { respuestaDeError } from "@/server/agenda/profesionales/errores";
import type { RechazoFechas } from "@/server/agenda/profesionales/fechas";

const ESTADO_HTTP = { datos_invalidos: 422, sin_dias_validos: 422, ya_hay_solicitud: 409 } as const;

export function respuestaDeFechas(
  resultado: RechazoFechas | { estado: "simulado" | "aplicado" | "pendiente" }
): Response {
  if (resultado.estado === "rechazado") {
    const { codigo, mensaje } = resultado;
    if (codigo === "no_encontrado") return respuestaDeError("not_found");
    if (codigo === "sin_permiso") return apiError(403, "forbidden", mensaje);
    return apiError(ESTADO_HTTP[codigo], codigo, mensaje);
  }
  if (resultado.estado === "simulado") {
    const { estado: _estado, ...cuerpo } = resultado;
    return Response.json(cuerpo);
  }
  return Response.json(resultado, { status: resultado.estado === "pendiente" ? 202 : 200 });
}
