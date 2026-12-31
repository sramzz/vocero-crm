/**
 * Variables posicionales {{n}} del cuerpo de una plantilla de WhatsApp.
 * Puro y sin dependencias externas: lo usan tanto el servicio de servidor como la UI
 * (que necesita saber cuántos campos pintar antes de enviar).
 */

import { primerNombre } from "@/lib/respuestas-rapidas";

const VARIABLE_REGEX = /\{\{\s*(\d+)\s*\}\}/g;

/** Máximo de parámetros posicionales por cuerpo que acepta Meta. */
export const MAX_TEMPLATE_VARIABLES = 10;

/** Índices distintos de {{n}} presentes en el cuerpo, ordenados. */
function variableIndexes(body: string): number[] {
  const found = new Set<number>();
  for (const m of body.matchAll(VARIABLE_REGEX)) found.add(Number(m[1]));
  return [...found].sort((a, b) => a - b);
}

/**
 * Cuántos parámetros exige el cuerpo = el índice más alto. Con la numeración
 * validada (1..N sin saltos) equivale al número de variables distintas.
 */
export function countVariables(body: string): number {
  const indexes = variableIndexes(body);
  return indexes.length ? indexes[indexes.length - 1]! : 0;
}

/**
 * Meta acepta varias variables por cuerpo, pero exige numeración posicional
 * contigua desde {{1}}: un salto ({{1}} y {{3}}) es rechazo seguro.
 */
export function validateBodyVariables(body: string): string | null {
  const indexes = variableIndexes(body);
  if (indexes.length === 0) return null;
  if (indexes.length > MAX_TEMPLATE_VARIABLES) {
    return `El cuerpo admite hasta ${MAX_TEMPLATE_VARIABLES} variables`;
  }
  for (let i = 0; i < indexes.length; i++) {
    if (indexes[i] !== i + 1) {
      return `Las variables deben ir numeradas {{1}}, {{2}}, … sin saltos (falta {{${i + 1}}})`;
    }
  }
  return null;
}

/**
 * Lo que suele hacer que Meta rechace una plantilla aunque las variables
 * estén bien numeradas. No bloquea el envío —Meta decide—, solo avisa antes
 * de esperar horas por un rechazo previsible.
 */
export function templateWarnings(body: string): string[] {
  const text = body.trim();
  if (!text) return [];
  const warnings: string[] = [];
  if (/^\{\{\s*\d+\s*\}\}/.test(text)) {
    warnings.push("Empieza con una variable: Meta suele rechazarlas. Pon un saludo antes, p. ej. «Hola {{1}}».");
  }
  if (/\{\{\s*\d+\s*\}\}[\s.!?¡¿]*$/.test(text)) {
    warnings.push("Termina con una variable: Meta suele rechazarlas. Añade una frase después.");
  }
  if (/\}\}\s*\{\{/.test(text)) {
    warnings.push("Hay dos variables juntas: sepáralas con texto.");
  }
  const variables = countVariables(text);
  const words = text.replace(VARIABLE_REGEX, " ").split(/\s+/).filter(Boolean).length;
  if (variables > 0 && words < variables * 3) {
    warnings.push("Tiene muchas variables para lo corto del mensaje: Meta pide más texto fijo alrededor.");
  }
  return warnings;
}

/** Sustituye {{n}} por `variables[n-1]` (vacío si no hay valor). */
export function renderBody(body: string, variables: string[] = []): string {
  return body.replace(VARIABLE_REGEX, (_match, index: string) => {
    return variables[Number(index) - 1] ?? "";
  });
}

// ─────────────────────────── 081 · Los huecos, con nombre y vista previa

/** Un hueco del cuerpo tal como se le pide a quien envía la plantilla. */
export type CampoDePlantilla = {
  /** El número del hueco: 1, 2… */
  n: number;
  esNombre: boolean;
  /** «Nombre de la persona» o «Dato 2». */
  etiqueta: string;
  /** «Va después de “…”», «Va antes de “…”» o null. */
  pista: string | null;
};

/** Un pedazo de la vista previa: texto fijo, un valor escrito o uno que falta. */
export type TrozoDeVista =
  | { tipo: "texto"; texto: string }
  | { tipo: "valor"; n: number; texto: string }
  | { tipo: "falta"; n: number; etiqueta: string };

/**
 * Un saludo pegado al hueco (entre los dos solo caben espacios, comas, `¡` y
 * `*`). Se compara sin tildes y en minúsculas: «Doña» llega como «dona».
 */
const SALUDO_AL_FINAL =
  /(?:^|[^\p{L}\p{N}])(?:hola|buenas|buenos +dias|buenas +tardes|buenas +noches|estimad[oa]|apreciad[oa]|querid[oa]|senora?|sra?\.|don|dona|hi|hello|dear)[ \t\u00a0,¡*]*$/u;

/** Hasta dónde llega el tramo de un hueco: un signo de corte o una línea nueva. */
const CORTE = /[.!?:\n\r]/;

const MAX_PALABRAS_DE_PISTA = 4;

function sinTildes(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Quita lo que no sea letra ni número de los dos extremos. */
function sinPuntuacionEnLosExtremos(texto: string): string {
  return texto.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function pistaDelHueco(antes: string, despues: string): string | null {
  const tramoAntes = sinPuntuacionEnLosExtremos(antes.split(CORTE).at(-1) ?? "");
  if (tramoAntes) {
    const palabras = tramoAntes.split(/\s+/).slice(-MAX_PALABRAS_DE_PISTA).join(" ");
    return `Va después de “${sinPuntuacionEnLosExtremos(palabras)}”`;
  }
  const tramoDespues = sinPuntuacionEnLosExtremos(despues.split(CORTE)[0] ?? "");
  if (tramoDespues) {
    const palabras = tramoDespues.split(/\s+/).slice(0, MAX_PALABRAS_DE_PISTA).join(" ");
    return `Va antes de “${sinPuntuacionEnLosExtremos(palabras)}”`;
  }
  return null;
}

/**
 * Pura: un campo por número de hueco, de 1 a `countVariables`. El que sigue a
 * un saludo es el nombre de la persona (uno solo: el de número más bajo); los
 * demás son «Dato N» con las palabras de al lado como pista.
 */
export function camposDePlantilla(body: string): CampoDePlantilla[] {
  const huecos = [...body.matchAll(VARIABLE_REGEX)].map((m) => ({
    n: Number(m[1]),
    inicio: m.index,
    fin: m.index + m[0].length,
  }));
  const trasSaludo = huecos
    .filter((h) => SALUDO_AL_FINAL.test(sinTildes(body.slice(0, h.inicio))))
    .map((h) => h.n);
  const nombre = trasSaludo.length ? Math.min(...trasSaludo) : null;

  return Array.from({ length: countVariables(body) }, (_, i) => {
    const n = i + 1;
    if (n === nombre) {
      return { n, esNombre: true, etiqueta: "Nombre de la persona", pista: null };
    }
    // Un número repetido se explica por la primera vez que sale en el texto.
    const cual = huecos.findIndex((h) => h.n === n);
    const hueco = huecos[cual];
    const pista = hueco
      ? pistaDelHueco(
          body.slice(huecos[cual - 1]?.fin ?? 0, hueco.inicio),
          body.slice(hueco.fin, huecos[cual + 1]?.inicio ?? body.length)
        )
      : null;
    return { n, esNombre: false, etiqueta: `Dato ${n}`, pista };
  });
}

/** Pura: con qué empieza cada campo. Solo el nombre viene puesto. */
export function valoresIniciales(
  campos: CampoDePlantilla[],
  nombreContacto: string | null
): string[] {
  return campos.map((c) => (c.esNombre ? primerNombre(nombreContacto) : ""));
}

/**
 * Pura: el cuerpo en pedazos, con cada hueco como valor escrito o como lo que
 * falta. Es para mirar; lo que sale lo arma `renderBody`.
 */
export function vistaPrevia(
  body: string,
  valores: string[],
  campos: CampoDePlantilla[]
): TrozoDeVista[] {
  const trozos: TrozoDeVista[] = [];
  let desde = 0;
  for (const m of body.matchAll(VARIABLE_REGEX)) {
    if (m.index > desde) trozos.push({ tipo: "texto", texto: body.slice(desde, m.index) });
    const n = Number(m[1]);
    const valor = (valores[n - 1] ?? "").trim();
    trozos.push(
      valor
        ? { tipo: "valor", n, texto: valor }
        : { tipo: "falta", n, etiqueta: campos.find((c) => c.n === n)?.etiqueta ?? `Dato ${n}` }
    );
    desde = m.index + m[0].length;
  }
  if (desde < body.length) trozos.push({ tipo: "texto", texto: body.slice(desde) });
  return trozos;
}

/** Pura: los campos que siguen vacíos (o solo con espacios). */
export function faltantes(campos: CampoDePlantilla[], valores: string[]): CampoDePlantilla[] {
  return campos.filter((c) => !(valores[c.n - 1] ?? "").trim());
}
