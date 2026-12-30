export type Capacidad =
  | "equipo.crear"
  | "equipo.editar"
  | "equipo.retirar"
  | "sedes.crear"
  | "sedes.retirar"
  | "sedes.leer"
  | "tramo.leer"
  | "tramo.trasladar"
  | "trabajo.asignar"
  | "contacto.editar"
  | "recepcion.enrutar"
  | "recepcion.editar"
  | "recepcion.leer"
  | "ia.configurar"
  | "agente.perfil.editar"
  | "agente.conocimiento.editar"
  | "lab.configurar"
  | "canales.leer"
  | "canales.editar"
  | "marca.editar"
  | "negocio.configurar"
  | "operacion.configurar"
  | "respuestas.editar"
  | "agenda.configurar"
  | "agenda.operar"
  | "agenda.agendar";

export type Politica = Readonly<
  Partial<Record<Capacidad, "organizacion" | "sedes" | "numeros">>
>;

const operacion = {
  "sedes.leer": "sedes",
  "tramo.leer": "sedes",
  "recepcion.enrutar": "numeros",
  "recepcion.leer": "numeros",
  // 080 — agendar desde Citas en sus sedes, sin llevar el chat.
  "agenda.agendar": "sedes",
} satisfies Politica;

const configuracionHeredada = {
  "ia.configurar": "organizacion",
  "agente.perfil.editar": "organizacion",
  "agente.conocimiento.editar": "organizacion",
  "lab.configurar": "organizacion",
  "canales.leer": "organizacion",
  "negocio.configurar": "organizacion",
  "respuestas.editar": "organizacion",
} satisfies Politica;

const catalogo = new Map<string, Politica>([
  ["owner", {
    ...configuracionHeredada,
    "canales.editar": "organizacion",
    "marca.editar": "organizacion",
    "operacion.configurar": "organizacion",
    "equipo.crear": "organizacion",
    "equipo.editar": "organizacion",
    "equipo.retirar": "organizacion",
    "sedes.crear": "organizacion",
    "sedes.retirar": "organizacion",
    "sedes.leer": "organizacion",
    "tramo.leer": "organizacion",
    "tramo.trasladar": "organizacion",
    "trabajo.asignar": "organizacion",
    "contacto.editar": "organizacion",
    "recepcion.enrutar": "organizacion",
    "recepcion.editar": "organizacion",
    "recepcion.leer": "organizacion",
    "agenda.configurar": "organizacion",
    "agenda.operar": "organizacion",
    "agenda.agendar": "organizacion",
  }],
  ["admin", {
    ...configuracionHeredada,
    "sedes.leer": "organizacion",
    "tramo.leer": "organizacion",
    "trabajo.asignar": "organizacion",
    "recepcion.leer": "organizacion",
  }],
  ["member", operacion],
  ["supervisor", {
    ...operacion, "tramo.trasladar": "sedes", "trabajo.asignar": "sedes", "contacto.editar": "sedes",
    "agenda.configurar": "sedes", "agenda.operar": "sedes",
  }],
  // 075 — sin capacidades: lo que ve y toca un profesional lo decide el módulo
  // de agenda (`profesionales/acceso.ts`), no este catálogo.
  ["profesional", {}],
]);

export function politicaDelRol(rol: string | null | undefined): Politica | undefined {
  return rol ? catalogo.get(rol) : undefined;
}

export function tieneCapacidad(rol: string | null | undefined, capacidad: Capacidad): boolean {
  return politicaDelRol(rol)?.[capacidad] === "organizacion";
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
