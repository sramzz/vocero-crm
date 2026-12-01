export type Capacidad =
  | "equipo.crear"
  | "equipo.editar"
  | "sedes.crear"
  | "sedes.leer"
  | "recepcion.editar"
  | "recepcion.leer";

export type Politica = Readonly<
  Partial<Record<Capacidad, "organizacion" | "sedes" | "numeros">>
>;

const operacion = {
  "sedes.leer": "sedes",
  "recepcion.leer": "numeros",
} satisfies Politica;

const catalogo = new Map<string, Politica>([
  ["owner", {
    "equipo.crear": "organizacion",
    "equipo.editar": "organizacion",
    "sedes.crear": "organizacion",
    "sedes.leer": "organizacion",
    "recepcion.editar": "organizacion",
    "recepcion.leer": "organizacion",
  }],
  ["admin", {}],
  ["member", operacion],
  ["supervisor", operacion],
]);

export function politicaDelRol(rol: string | null | undefined): Politica | undefined {
  return rol ? catalogo.get(rol) : undefined;
}

export function filtroDeAmbito(
  politica: Politica | undefined,
  capacidad: Capacidad,
  ambito: "sedes" | "numeros"
): "organizacion" | "vinculos" | "ninguno" {
  const permiso = politica?.[capacidad];
  if (permiso === "organizacion") return "organizacion";
  return permiso === ambito ? "vinculos" : "ninguno";
}
