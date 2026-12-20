export const rolesDeEquipo = ["owner", "supervisor", "member", "profesional"] as const;
export type RolDeEquipo = (typeof rolesDeEquipo)[number];

export const etiquetasDeRol: Record<RolDeEquipo | "admin", string> = {
  owner: "Propietario",
  supervisor: "Supervisor",
  member: "Operador",
  // 075 — la cuenta del doctor; solo se ofrece con la bandera PROFESIONALES.
  profesional: "Profesional",
  admin: "Administrador heredado",
};

/**
 * 075 — Los roles que el selector de Equipo ofrece. «Profesional» solo con la
 * bandera PROFESIONALES; una cuenta que ya lo tiene conserva su opción aunque
 * se apague (si no, su selector quedaría sin valor).
 */
export function rolesOfrecidos(profesionales: boolean, actual?: string): readonly RolDeEquipo[] {
  return rolesDeEquipo.filter((rol) => rol !== "profesional" || profesionales || actual === "profesional");
}

/**
 * 075 — Las sedes que quedan al cambiar de rol en el formulario: el
 * propietario y el profesional no llevan (las del doctor salen de su horario),
 * el operador una sola y el supervisor las que tenía. Sin sedes elegidas, las
 * predeterminadas.
 */
export function sedesAlCambiarDeRol(
  nuevoRol: RolDeEquipo,
  sedeIds: string[],
  predeterminadas: string[]
): string[] {
  if (nuevoRol === "owner" || nuevoRol === "profesional") return [];
  const actuales = sedeIds.length ? sedeIds : predeterminadas;
  return nuevoRol === "member" ? actuales.slice(0, 1) : actuales;
}

/** 075 — La etiqueta de un rol en Equipo: «Profesional» usa la palabra del negocio («Doctor»). */
export function etiquetaDeRolEnEquipo(role: string, palabraProfesional: string): string {
  if (role === "profesional") return palabraProfesional;
  const conocido = rolesDeEquipo.find((rol) => rol === role);
  if (conocido) return etiquetasDeRol[conocido];
  return role === "admin" ? etiquetasDeRol.admin : "Rol desconocido";
}

export type Sede = {
  id: string;
  nombre: string;
  predeterminada: boolean;
  /** 075 — dirección y enlace de Google Maps (https). */
  direccion?: string | null;
  mapsUrl?: string | null;
};

export type NumeroRecepcion = {
  phoneNumberId: string;
  displayPhoneNumber: string | null;
};

export type MiembroEquipo = {
  id: string;
  role: string;
  name: string;
  email?: string;
  createdAt?: string;
  activo?: boolean;
  presencia?: "online" | "offline" | "por_confirmar";
  sedeIds?: string[];
  tieneRecepcion?: boolean;
};
