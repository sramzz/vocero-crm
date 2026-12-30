/**
 * 077 — La sesión vista desde el navegador: cuánto dura, si en este navegador
 * hubo una, y cómo se sale cuando venció.
 *
 * «Hubo una sesión» vive en `localStorage` porque el servidor no lo puede
 * saber: cuando la cookie vence, ya no llega. Es un `"1"`, nunca un token. Lo
 * borra «Cerrar sesión».
 *
 * Las funciones `…En` reciben el almacén para probarlas sin navegador; las
 * demás usan `window.localStorage`. Ninguna lanza (modo privado estricto: sin
 * aviso, y todo lo demás igual).
 */
import { limpiarBorradores } from "@/lib/borradores";

/** 30 días. */
export const SESION_DURA_S = 30 * 24 * 3600;
/** La cookie se renueva, como mucho, una vez al día. */
export const SESION_RENUEVA_CADA_S = 24 * 3600;
/** El navegador pregunta por la sesión cada hora (y al volver a la ventana). */
export const SESION_REVISAR_CADA_S = 3600;

export const CLAVE_SESION_PREVIA = "vocero.sesion.previa";
export const TEXTO_SESION_EXPIRADA = "Tu sesión expiró, vuelve a iniciar sesión.";

export type AlmacenSesion = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function marcarEn(a: AlmacenSesion): void {
  try {
    a.setItem(CLAVE_SESION_PREVIA, "1");
  } catch {
    // Sin almacenamiento: sin aviso.
  }
}

export function olvidarEn(a: AlmacenSesion): void {
  try {
    a.removeItem(CLAVE_SESION_PREVIA);
  } catch {
    // Nada que olvidar.
  }
}

export function huboEn(a: AlmacenSesion): boolean {
  try {
    return a.getItem(CLAVE_SESION_PREVIA) !== null;
  } catch {
    return false;
  }
}

function almacen(): AlmacenSesion | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function marcarSesionPrevia(): void {
  const a = almacen();
  if (a) marcarEn(a);
}

export function olvidarSesionPrevia(): void {
  const a = almacen();
  if (a) olvidarEn(a);
}

export function huboSesionPrevia(): boolean {
  const a = almacen();
  return a ? huboEn(a) : false;
}

/** PURA: el mensaje sale solo si hubo una sesión y el servidor dice que ya no hay. */
export function debeAvisarExpirada(c: { hubo: boolean; haySesion: boolean }): boolean {
  return c.hubo && !c.haySesion;
}

let saliendo = false;

/**
 * La sesión venció: a iniciar sesión, una sola vez por página. Borra los
 * borradores (051, D2) y navega completo: no queda en memoria nada de la sesión
 * anterior.
 */
export function salirPorSesionVencida(): void {
  if (saliendo || typeof window === "undefined" || window.location.pathname === "/login") return;
  saliendo = true;
  limpiarBorradores();
  window.location.assign("/login");
}
