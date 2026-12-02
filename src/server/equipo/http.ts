import { apiError } from "@/lib/api";

const errores = {
  sin_permiso: [403, "forbidden", "No tienes permiso para hacer este cambio"],
  sede_duplicada: [409, "duplicate", "Ya existe una sede con ese nombre"],
  sede_inexistente: [404, "not_found", "Sede no encontrada"],
  cuenta_duplicada: [409, "duplicate", "Ya existe una cuenta con ese correo"],
  cuenta_invalida: [422, "invalid", "No se pudo crear la cuenta"],
  miembro_inexistente: [404, "not_found", "Miembro no encontrado"],
  ultimo_propietario: [409, "ultimo_propietario", "La organización debe conservar al menos un propietario activo"],
  numero_inexistente: [404, "not_found", "Número de recepción no encontrado"],
  recepcion_invalida: [422, "invalid", "El permiso de recepción se concede a operadores y supervisores"],
} as const;

export function respuestaEquipo(resultado: "ok" | keyof typeof errores, status = 200) {
  if (resultado === "ok") return Response.json({ ok: true }, { status });
  const [estado, codigo, mensaje] = errores[resultado];
  return apiError(estado, codigo, mensaje);
}
