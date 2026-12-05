/**
 * 070 — El worker de recordatorios: un barrido al arrancar y otro cada cinco
 * minutos, dentro del proceso, sin colas ni cron externos (ADR-003).
 */
import { barrerRecordatorios } from "./barrido";

export const RECORDATORIOS_INTERVALO_MS = 300_000;

// En globalThis: en dev los módulos se evalúan más de una vez y debe quedar un solo intervalo.
const globalRecordatorios = globalThis as typeof globalThis & {
  __voceroRecordatorios?: { timer: ReturnType<typeof setInterval>; ocupado: boolean };
};

async function barrer() {
  const ciclo = globalRecordatorios.__voceroRecordatorios;
  if (!ciclo || ciclo.ocupado) return;
  ciclo.ocupado = true;
  try {
    await barrerRecordatorios(new Date());
  } catch (error) {
    const nombre = error instanceof Error ? error.name : "error desconocido";
    console.error("[recordatorios] falló el barrido, se reintentará", nombre);
  } finally {
    ciclo.ocupado = false;
  }
}

export function iniciarRecordatorios(): void {
  if (globalRecordatorios.__voceroRecordatorios) return;
  const timer = setInterval(() => void barrer(), RECORDATORIOS_INTERVALO_MS);
  timer.unref();
  globalRecordatorios.__voceroRecordatorios = { timer, ocupado: false };
  void barrer();
}
