/**
 * 074 — Revisar la conexión con Meta: lo puro y compartido.
 *
 * Tipos del diagnóstico, lectura de las respuestas de Meta, los tres
 * veredictos (en el orden de los pasos: el orden ES la regla), los textos y el
 * informe copiable. Sin imports de servidor, de `node:*`, de la base ni del
 * entorno: la pantalla lo usa igual que la ruta.
 *
 * Nada de lo que sale de aquí lleva una URL de webhook: puede llevar el verify
 * token en la ruta (spec D2). `clasificarRuta` la reduce a «este CRM», «otro
 * servicio» (solo el host) o «ninguna».
 */

// ───────────────────────── Tipos ─────────────────────────

/** A dónde manda Meta una URL de webhook. Nunca la URL: puede llevar un secreto (spec D2). */
export type Ruta =
  | { tipo: "este_crm" }
  | { tipo: "otro"; host: string }
  | { tipo: "ninguna" };

/** Lo que se pudo leer, o por qué no. */
export type Lectura<T> = { ok: true; valor: T } | { ok: false; error: string };

export type AppSuscrita = { id: string | null; nombre: string | null; ruta: Ruta };

export type EstadoEnvio = "AVAILABLE" | "LIMITED" | "BLOCKED";

export type ErrorDeMeta = {
  codigo: number | null;
  /** `entity_type` de Meta: PHONE_NUMBER, WABA, BUSINESS, APP. */
  entidad: string | null;
  descripcion: string;
  solucion: string | null;
  /** Nuestra explicación en español, si el código está en EXPLICACIONES. */
  explicacion: string | null;
};

export type Salud = {
  puedeEnviar: EstadoEnvio | null;
  errores: ErrorDeMeta[];
  /** Los de CODIGOS_DE_LLAMADAS, aparte (spec D5). */
  llamadas: ErrorDeMeta[];
  /** `additional_info` de las entidades, sin repetir. */
  avisos: string[];
};

export type PlantillaClave = { name: string; language: string };

export type PlantillasDeCuenta =
  | { tipo: "lista"; aprobadas: number; faltan: PlantillaClave[] }
  | { tipo: "no_guarda" }; // #100/2388339

export type Papel = "whatsapp" | "mensajes" | "extra";

export type CuentaRevisada = {
  id: string;
  papel: Papel;
  info: Lectura<{ nombre: string | null; moneda: string | null }>;
  suscripciones: Lectura<AppSuscrita[]>;
  salud: Lectura<Salud>;
  plantillas: Lectura<PlantillasDeCuenta>;
};

export type NombreParaMostrar = {
  verificado: string | null;
  estado: string | null; // name_status tal cual (APPROVED, DECLINED…)
  nuevoEstado: string | null; // new_name_status, o null
  nuevoNombre: string | null; // new_display_name, o null
  calidad: string | null; // quality_rating
  modo: string | null; // account_mode
};

export type VeredictoEntrantes =
  | { tipo: "ok" }
  | { tipo: "otro_destino"; host: string }
  | { tipo: "sin_suscripcion" }
  | { tipo: "sin_ruta" }
  | { tipo: "desconocido" };

export type VeredictoEnvios = "ok" | "limitado" | "bloqueado" | "desconocido";
export type VeredictoPlantillas = "ok" | "faltan" | "desconocido";

export type Diagnostico = {
  revisadoEn: string; // ISO
  numero: {
    id: string;
    mostrado: string | null; // creds.displayPhoneNumber
    override: Lectura<Ruta>;
    salud: Lectura<Salud>;
    nombre: Lectura<NombreParaMostrar>;
  };
  cuentas: CuentaRevisada[];
  /** Cuántas plantillas aprobadas tiene el CRM. Sale de la base: si falla, la ruta da 500 (spec D6). */
  plantillasDelCrm: number;
  veredicto: {
    entrantes: VeredictoEntrantes;
    envios: VeredictoEnvios;
    plantillas: VeredictoPlantillas;
  };
};

// ───────────────────────── Códigos de Meta ─────────────────────────

/** Errores de llamadas por SIP: no afectan a los mensajes (spec D5). */
export const CODIGOS_DE_LLAMADAS = new Set([138024, 138025]);

/** Explicaciones en español de los códigos que ya vimos. No se inventan más. */
export const EXPLICACIONES: Record<number, string> = {
  141006:
    "Hay un problema con el método de pago de esta cuenta: agrégalo o cámbialo en el Administrador de WhatsApp → Configuración de pago.",
};

// ───────────────────────── Lectura de respuestas ─────────────────────────

function esObjeto(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/**
 * Reduce una URL de webhook a lo que se puede enseñar. `mismaRuta` y `host` se
 * inyectan para no importar `connect.ts` en la pantalla: el servidor pasa
 * `sameWebhookPath` y `hostOf`.
 */
export function clasificarRuta(
  url: unknown,
  rutaPropia: string,
  mismaRuta: (url: string, ruta: string) => boolean,
  host: (url: string) => string
): Ruta {
  if (typeof url !== "string" || !url.trim()) return { tipo: "ninguna" };
  if (mismaRuta(url, rutaPropia)) return { tipo: "este_crm" };
  return { tipo: "otro", host: host(url) };
}

const ESTADOS_ENVIO: readonly string[] = ["AVAILABLE", "LIMITED", "BLOCKED"];

/** La respuesta de `?fields=health_status`. Tolera cualquier forma rara sin lanzar. */
export function leerSalud(raw: unknown): Salud {
  const salud: Salud = { puedeEnviar: null, errores: [], llamadas: [], avisos: [] };
  const hs = esObjeto(raw) ? raw.health_status : null;
  if (!esObjeto(hs)) return salud;

  if (typeof hs.can_send_message === "string" && ESTADOS_ENVIO.includes(hs.can_send_message)) {
    salud.puedeEnviar = hs.can_send_message as EstadoEnvio;
  }

  const vistos = new Set<string>();
  const entidades = Array.isArray(hs.entities) ? hs.entities : [];
  for (const entidad of entidades) {
    if (!esObjeto(entidad)) continue;
    const tipo = typeof entidad.entity_type === "string" ? entidad.entity_type : null;

    if (Array.isArray(entidad.errors)) {
      for (const e of entidad.errors) {
        if (!esObjeto(e)) continue;
        const codigo = Number(e.error_code) || null;
        const descripcion = typeof e.error_description === "string" ? e.error_description : "";
        const clave =
          codigo !== null ? `${codigo}|${tipo}` : `null|${tipo}|${descripcion}`;
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        const error: ErrorDeMeta = {
          codigo,
          entidad: tipo,
          descripcion,
          solucion: typeof e.possible_solution === "string" ? e.possible_solution : null,
          explicacion: codigo !== null ? (EXPLICACIONES[codigo] ?? null) : null,
        };
        if (codigo !== null && CODIGOS_DE_LLAMADAS.has(codigo)) salud.llamadas.push(error);
        else salud.errores.push(error);
      }
    }

    const info = entidad.additional_info;
    const textos = typeof info === "string" ? [info] : Array.isArray(info) ? info : [];
    for (const t of textos) {
      if (typeof t === "string" && t && !salud.avisos.includes(t)) salud.avisos.push(t);
    }
  }
  return salud;
}

/**
 * Las plantillas del CRM que no están en Meta con el mismo `name` y el mismo
 * `language`, comparando exacto. Conserva el orden del CRM.
 */
export function plantillasFaltantes(
  delCrm: PlantillaClave[],
  aprobadasEnMeta: PlantillaClave[]
): PlantillaClave[] {
  const enMeta = new Set(aprobadasEnMeta.map((p) => `${p.name}\u0000${p.language}`));
  return delCrm.filter((p) => !enMeta.has(`${p.name}\u0000${p.language}`));
}

// ───────────────────────── Los veredictos ─────────────────────────
// Cada uno aplica su tabla de la spec D4 EN ORDEN: la primera fila que se
// cumple decide. La cuenta `extra` se muestra pero no cuenta para ninguno.

function lasQueCuentan(cuentas: CuentaRevisada[]): CuentaRevisada[] {
  return cuentas.filter((c) => c.papel !== "extra");
}

export function veredictoEntrantes(
  override: Lectura<Ruta>,
  cuentas: CuentaRevisada[]
): VeredictoEntrantes {
  const cuentan = lasQueCuentan(cuentas);

  // 1.
  if (!override.ok) return { tipo: "desconocido" };

  // 2.
  const sinApps = cuentan.every((c) => c.suscripciones.ok && c.suscripciones.valor.length === 0);
  if (sinApps) return { tipo: "sin_suscripcion" };

  // 3.
  if (override.valor.tipo === "este_crm") return { tipo: "ok" };

  // 4.
  if (override.valor.tipo === "otro") return { tipo: "otro_destino", host: override.valor.host };

  // 5. y 6. Sin override de número: lo que digan las suscripciones legibles.
  const apps = cuentan.flatMap((c) => (c.suscripciones.ok ? c.suscripciones.valor : []));
  if (apps.some((a) => a.ruta.tipo === "este_crm")) return { tipo: "ok" };
  const otra = apps.find((a) => a.ruta.tipo === "otro");
  if (otra && otra.ruta.tipo === "otro") return { tipo: "otro_destino", host: otra.ruta.host };

  // 7.
  if (cuentan.some((c) => !c.suscripciones.ok)) return { tipo: "desconocido" };

  // 8.
  return { tipo: "sin_ruta" };
}

export function veredictoEnvios(
  numero: Lectura<Salud>,
  cuentas: CuentaRevisada[]
): VeredictoEnvios {
  const lecturas = [numero, ...lasQueCuentan(cuentas).map((c) => c.salud)];
  const estados = lecturas.flatMap((l) => (l.ok ? [l.valor.puedeEnviar] : []));

  // 1.
  if (estados.includes("BLOCKED")) return "bloqueado";

  // 2.
  if (estados.includes("LIMITED")) return "limitado";

  // 3.
  if (lecturas.some((l) => !l.ok) || estados.some((e) => e === null)) return "desconocido";

  // 4.
  return "ok";
}

export function veredictoPlantillas(cuentas: CuentaRevisada[]): VeredictoPlantillas {
  const cuentan = lasQueCuentan(cuentas);

  // 1.
  if (cuentan.some((c) => !c.plantillas.ok)) return "desconocido";

  const listas = cuentan.flatMap((c) =>
    c.plantillas.ok && c.plantillas.valor.tipo === "lista" ? [c.plantillas.valor] : []
  );

  // 2.
  if (listas.some((l) => l.faltan.length > 0)) return "faltan";

  // 3. `no_guarda` no es un error: esa cuenta no entra en la comparación.
  if (listas.length === 0) return "desconocido";

  // 4.
  return "ok";
}

// ───────────────────────── Textos ─────────────────────────

export type Tono = "exito" | "aviso" | "peligro" | "apagado";

/** Todos los textos de veredicto. `{host}` se reemplaza al usarlos (`textoDe`). */
export const TEXTOS = {
  "entrantes.ok": "Los mensajes de este número llegan a este CRM.",
  "entrantes.otro_destino":
    "Los mensajes de este número van a otro servicio ({host}), no a este CRM.",
  "entrantes.sin_suscripcion":
    "Ninguna app está suscrita a estas cuentas: Meta no avisa a nadie de los mensajes nuevos. Pulsa «Registrar en Meta» en la tarjeta del webhook.",
  "entrantes.sin_ruta":
    "No hay override hacia este CRM: los mensajes van a la URL del panel de la app. Pulsa «Registrar en Meta» en la tarjeta del webhook.",
  "entrantes.desconocido": "No se pudo saber por dónde llegan los mensajes.",
  "envios.ok": "El número y las cuentas pueden enviar.",
  "envios.limitado": "Se puede enviar, con límites. Mira los avisos.",
  "envios.bloqueado":
    "Meta bloquea los mensajes que inicia el negocio (plantillas, recordatorios, avisos). Mira el error.",
  "envios.desconocido": "No se pudo leer si se puede enviar.",
  "plantillas.ok": "Las plantillas aprobadas del CRM están en Meta.",
  "plantillas.faltan":
    "A una cuenta le faltan plantillas del CRM. Si Meta las busca ahí, esos envíos fallan con #132001.",
  "plantillas.desconocido": "No se pudieron comparar las plantillas.",
  llamadas: "Llamadas por SIP sin configurar (no afecta los mensajes).",
  "nombre.arreglo":
    "Cámbialo en el Administrador de WhatsApp → Números de teléfono → Perfil. Debe coincidir exactamente con tu marca tal como aparece en tu web.",
} as const;

export type ClaveDeTexto = keyof typeof TEXTOS;

export function textoDe(clave: ClaveDeTexto, vars?: { host?: string }): string {
  return TEXTOS[clave].replace("{host}", vars?.host ?? "");
}

export const TONO_ENTRANTES: Record<VeredictoEntrantes["tipo"], Tono> = {
  ok: "exito",
  otro_destino: "aviso",
  sin_suscripcion: "peligro",
  sin_ruta: "aviso",
  desconocido: "aviso",
};
export const TONO_ENVIOS: Record<VeredictoEnvios, Tono> = {
  ok: "exito",
  limitado: "aviso",
  bloqueado: "peligro",
  desconocido: "aviso",
};
export const TONO_PLANTILLAS: Record<VeredictoPlantillas, Tono> = {
  ok: "exito",
  faltan: "aviso",
  desconocido: "aviso",
};

export function fraseEntrantes(v: VeredictoEntrantes): string {
  return v.tipo === "otro_destino"
    ? textoDe("entrantes.otro_destino", { host: v.host })
    : textoDe(`entrantes.${v.tipo}`);
}
export function fraseEnvios(v: VeredictoEnvios): string {
  return textoDe(`envios.${v}`);
}
export function frasePlantillas(v: VeredictoPlantillas): string {
  return textoDe(`plantillas.${v}`);
}

// ───────────────────────── Etiquetas ─────────────────────────

/** `can_send_message`. `null`: «Sin dato». */
export function etiquetaEnvio(estado: EstadoEnvio | null): string {
  if (estado === "AVAILABLE") return "Puede enviar";
  if (estado === "LIMITED") return "Limitado";
  if (estado === "BLOCKED") return "Bloqueado";
  return "Sin dato";
}

export type EtiquetaDeNombre = { etiqueta: string; tono: Tono; arreglo: boolean };

/** `name_status` del nombre para mostrar. */
export function etiquetaNombre(estado: string | null): EtiquetaDeNombre {
  switch (estado) {
    case "APPROVED":
      return { etiqueta: "Aprobado", tono: "exito", arreglo: false };
    case "AVAILABLE_WITHOUT_REVIEW":
      return { etiqueta: "Disponible sin revisión", tono: "exito", arreglo: false };
    case "PENDING_REVIEW":
      return { etiqueta: "En revisión", tono: "aviso", arreglo: false };
    case "DECLINED":
      return { etiqueta: "Rechazado", tono: "peligro", arreglo: true };
    case "EXPIRED":
      return { etiqueta: "Vencido", tono: "aviso", arreglo: true };
    case "NONE":
      return { etiqueta: "Sin nombre", tono: "aviso", arreglo: true };
    case null:
      return { etiqueta: "Sin dato", tono: "apagado", arreglo: false };
    default:
      return { etiqueta: estado, tono: "apagado", arreglo: false };
  }
}

/** `quality_rating`. Otro valor, tal cual. */
export function etiquetaCalidad(calidad: string): string {
  if (calidad === "GREEN") return "Alta";
  if (calidad === "YELLOW") return "Media";
  if (calidad === "RED") return "Baja";
  return calidad;
}

export const ETIQUETA_PAPEL: Record<Papel, string> = {
  whatsapp: "Cuenta del WABA ID",
  mensajes: "Cuenta de mensajes",
  extra: "Otra cuenta",
};

export function etiquetaRuta(r: Ruta): string {
  if (r.tipo === "este_crm") return "Este CRM";
  if (r.tipo === "otro") return `Otro servicio: ${r.host}`;
  return "Sin override (usa la URL del panel de la app)";
}

export function etiquetaSuscripciones(apps: AppSuscrita[]): string {
  if (apps.length === 0) return "Ninguna app suscrita";
  return apps
    .map((a) => {
      const id = a.id ? ` (${a.id})` : "";
      return `App «${a.nombre ?? "sin nombre"}»${id} → ${etiquetaRuta(a.ruta)}`;
    })
    .join("; ");
}

/** Cuántas faltantes se nombran; las demás se cuentan («y N más»). */
export const MAX_FALTANTES_NOMBRADAS = 10;

export function etiquetaPlantillas(p: PlantillasDeCuenta): string {
  if (p.tipo === "no_guarda") return "No guarda plantillas";
  const base = `${p.aprobadas} aprobadas`;
  if (p.faltan.length === 0) return base;
  const nombradas = p.faltan
    .slice(0, MAX_FALTANTES_NOMBRADAS)
    .map((f) => `${f.name} (${f.language})`)
    .join(", ");
  const resto = p.faltan.length - MAX_FALTANTES_NOMBRADAS;
  return `${base}; faltan: ${nombradas}${resto > 0 ? ` y ${resto} más` : ""}`;
}

// ───────────────────────── Bloques e informe ─────────────────────────

/** Un trozo de una fila. `meta`: texto de Meta, tal cual (en inglés). */
export type Parte = { texto: string; meta?: boolean };
export type Fila = Parte[];

export type Bloque = {
  clave: "entrantes" | "envios" | "plantillas" | "nombre";
  titulo: string;
  tono: Tono;
  frase: string;
  /** Solo «Nombre para mostrar»: la etiqueta del estado, aparte de la frase. */
  etiqueta: string | null;
  /** Solo «Nombre para mostrar»: el nombre nuevo en trámite, si hay. */
  nuevo: string | null;
  /** Solo «Plantillas»: cuántas aprobadas tiene el CRM. */
  nota: string | null;
  filas: Fila[];
};

function rotulo(c: CuentaRevisada): string {
  const nombre = c.info.ok && c.info.valor.nombre ? ` «${c.info.valor.nombre}»` : "";
  return `${ETIQUETA_PAPEL[c.papel]} ${c.id}${nombre}`;
}

/** Un error de Meta como fila. En pantalla, la explicación en español va primero. */
function partesDeError(e: ErrorDeMeta, orden: "informe" | "pantalla"): Parte[] {
  const codigo = e.codigo !== null ? `${e.codigo}: ` : "";
  const meta = [e.descripcion, e.solucion].filter(Boolean).join(" ");
  if (orden === "pantalla") {
    const partes: Parte[] = [{ texto: codigo }];
    if (e.explicacion) partes.push({ texto: `${e.explicacion} ` });
    if (meta) partes.push({ texto: meta, meta: true });
    return partes;
  }
  const partes: Parte[] = [{ texto: codigo }];
  if (meta) partes.push({ texto: meta, meta: true });
  if (e.explicacion) partes.push({ texto: ` (${e.explicacion})` });
  return partes;
}

function filaDeSalud(
  quien: string,
  lectura: Lectura<Salud>,
  orden: "informe" | "pantalla"
): Fila {
  if (!lectura.ok) return [{ texto: `${quien}: No se pudo leer: ${lectura.error}` }];
  const s = lectura.valor;
  const fila: Fila = [{ texto: `${quien}: ${etiquetaEnvio(s.puedeEnviar)}` }];
  let primero = true;
  const separar = () => {
    fila.push({ texto: primero ? " — " : "; " });
    primero = false;
  };
  for (const e of s.errores) {
    separar();
    fila.push(...partesDeError(e, orden));
  }
  for (const a of s.avisos) {
    separar();
    fila.push({ texto: a, meta: true });
  }
  return fila;
}

/**
 * Los cuatro bloques del diagnóstico, ya con textos. La pantalla los pinta y
 * `informeEnTexto` los escribe: una sola fuente, así no se contradicen.
 */
export function armarBloques(d: Diagnostico, orden: "informe" | "pantalla"): Bloque[] {
  const vacio = { etiqueta: null, nuevo: null, nota: null };

  // Mensajes que entran
  const filasEntrantes: Fila[] = [
    d.numero.override.ok
      ? [{ texto: `Número (override): ${etiquetaRuta(d.numero.override.valor)}` }]
      : [{ texto: `Número (override): No se pudo leer: ${d.numero.override.error}` }],
  ];
  for (const c of d.cuentas) {
    filasEntrantes.push(
      c.suscripciones.ok
        ? [{ texto: `${rotulo(c)}: ${etiquetaSuscripciones(c.suscripciones.valor)}` }]
        : [{ texto: `${rotulo(c)}: No se pudo leer: ${c.suscripciones.error}` }]
    );
  }

  // Envíos
  const filasEnvios: Fila[] = [filaDeSalud("Número", d.numero.salud, orden)];
  for (const c of d.cuentas) filasEnvios.push(filaDeSalud(rotulo(c), c.salud, orden));
  const hayLlamadas =
    (d.numero.salud.ok && d.numero.salud.valor.llamadas.length > 0) ||
    d.cuentas.some((c) => c.salud.ok && c.salud.valor.llamadas.length > 0);
  if (hayLlamadas) filasEnvios.push([{ texto: `Llamadas: ${TEXTOS.llamadas}` }]);

  // Plantillas
  const filasPlantillas: Fila[] = d.cuentas.map((c) =>
    c.plantillas.ok
      ? [{ texto: `${rotulo(c)}: ${etiquetaPlantillas(c.plantillas.valor)}` }]
      : [{ texto: `${rotulo(c)}: No se pudo leer: ${c.plantillas.error}` }]
  );

  // Nombre para mostrar
  let nombre: Bloque;
  if (!d.numero.nombre.ok) {
    nombre = {
      clave: "nombre",
      titulo: "Nombre para mostrar",
      tono: "aviso",
      frase: `No se pudo leer: ${d.numero.nombre.error}`,
      ...vacio,
      filas: [],
    };
  } else {
    const n = d.numero.nombre.valor;
    const est = etiquetaNombre(n.estado);
    const filas: Fila[] = [];
    if (est.arreglo) filas.push([{ texto: TEXTOS["nombre.arreglo"] }]);
    if (n.calidad) filas.push([{ texto: `Calidad del número: ${etiquetaCalidad(n.calidad)}` }]);
    const nuevo =
      n.nuevoEstado || n.nuevoNombre
        ? `nuevo: «${n.nuevoNombre ?? "sin nombre"}» — ${etiquetaNombre(n.nuevoEstado).etiqueta}`
        : null;
    nombre = {
      clave: "nombre",
      titulo: "Nombre para mostrar",
      tono: est.tono,
      frase: `«${n.verificado ?? "sin nombre"}»`,
      etiqueta: est.etiqueta,
      nuevo,
      nota: null,
      filas,
    };
  }

  return [
    {
      clave: "entrantes",
      titulo: "Mensajes que entran",
      tono: TONO_ENTRANTES[d.veredicto.entrantes.tipo],
      frase: fraseEntrantes(d.veredicto.entrantes),
      ...vacio,
      filas: filasEntrantes,
    },
    {
      clave: "envios",
      titulo: "Envíos",
      tono: TONO_ENVIOS[d.veredicto.envios],
      frase: fraseEnvios(d.veredicto.envios),
      ...vacio,
      filas: filasEnvios,
    },
    {
      clave: "plantillas",
      titulo: "Plantillas",
      tono: TONO_PLANTILLAS[d.veredicto.plantillas],
      frase: frasePlantillas(d.veredicto.plantillas),
      etiqueta: null,
      nuevo: null,
      nota: `${d.plantillasDelCrm} aprobadas en el CRM`,
      filas: filasPlantillas,
    },
    nombre,
  ];
}

const texto = (f: Fila) => f.map((p) => p.texto).join("");

/**
 * El informe para pegar en un chat de soporte: texto plano, sin URLs ni
 * tokens (la respuesta tampoco los trae, spec D2). `hora` ya viene formateada.
 */
export function informeEnTexto(d: Diagnostico, hora: string): string {
  const lineas: string[] = [
    `Revisión de la conexión con Meta — ${hora}`,
    `Número: ${d.numero.mostrado ?? "sin número visible"} (${d.numero.id})`,
  ];
  for (const b of armarBloques(d, "informe")) {
    lineas.push("");
    let cabeza = `${b.titulo}: ${b.frase}`;
    if (b.etiqueta) cabeza += ` — ${b.etiqueta}`;
    if (b.nuevo) cabeza += `; ${b.nuevo}`;
    if (b.nota) cabeza += ` (${b.nota})`;
    lineas.push(cabeza);
    for (const f of b.filas) lineas.push(`  · ${texto(f)}`);
  }
  return lineas.join("\n");
}
