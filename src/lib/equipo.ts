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
