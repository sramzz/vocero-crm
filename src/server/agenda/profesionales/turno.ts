/**
 * 075 M5 — El turno de la agenda por profesional.
 *
 * Dentro del proceso, quien va a resolver recursos y escribir una cita de una
 * organización espera a que termine quien llegó antes. Sin esto, varias
 * reservas simultáneas de la misma hora se resuelven todas contra el mismo
 * doctor y la misma sala, y es la base la que las ordena: las dos
 * restricciones de exclusión se esperan entre sí, Postgres aborta a una por
 * segundo (`deadlock_timeout`) y las perdedoras tardan decenas de segundos —
 * y pueden agotar sus reintentos mientras la segunda sala sigue libre.
 *
 * Es ORDEN, no seguridad. La carrera la cierran las restricciones de la base
 * (y los reintentos de `service.ts`), que siguen igual: otro proceso, o un
 * turno vencido, pasan por ellas. Por eso la espera tiene tope: un turno que
 * no se suelta (una consulta colgada) no detiene la agenda de nadie.
 *
 * El estado vive en `globalThis`: en desarrollo Next puede cargar este módulo
 * más de una vez (una por ruta) y todas las copias deben compartir la cola.
 */

/** Lo más que alguien espera su turno antes de seguir sin él. */
export const ESPERA_MAXIMA_MS = 5_000;

type Colas = Map<string, Promise<void>>;
const global = globalThis as typeof globalThis & { __voceroTurnosDeAgenda?: Colas };
const colas: Colas = (global.__voceroTurnosDeAgenda ??= new Map());

/**
 * Espera el turno de esa organización y devuelve cómo soltarlo. Quien lo toma
 * DEBE soltarlo en un `finally`; soltar dos veces no hace nada.
 */
export async function tomarTurnoDeAgenda(
  organizationId: string,
  esperaMaximaMs: number = ESPERA_MAXIMA_MS
): Promise<() => void> {
  const anterior = colas.get(organizationId) ?? Promise.resolve();

  let liberar!: () => void;
  const terminado = new Promise<void>((resolve) => {
    liberar = resolve;
  });

  // Mi turno llega cuando termina el anterior o cuando vence la espera.
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const miTurno = Promise.race([
    anterior,
    new Promise<void>((resolve) => {
      reloj = setTimeout(resolve, esperaMaximaMs);
    }),
  ]).then(() => clearTimeout(reloj));

  // Quien llegue después espera a que YO termine, no a quien yo esperaba: si
  // el de delante se colgó, solo lo paga quien ya estaba en la cola.
  const cola = miTurno.then(() => terminado);
  colas.set(organizationId, cola);

  await miTurno;

  let suelto = false;
  return () => {
    if (suelto) return;
    suelto = true;
    liberar();
    if (colas.get(organizationId) === cola) colas.delete(organizationId);
  };
}

/** ¿Hay alguien con el turno, o esperándolo, en esa organización? */
export function turnosEnCola(organizationId: string): boolean {
  return colas.has(organizationId);
}
