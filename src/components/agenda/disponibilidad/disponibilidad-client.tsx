"use client";

import { InterruptorDeCitas } from "@/components/bookings/calendar-toolbar";

/** 078 — La vista «Disponibilidad»: tres meses de un profesional (spec L1–L9). */
export function DisponibilidadClient({
  fijo,
}: {
  /** El día de hoy en la zona de la agenda. */
  hoy: string;
  profesionalInicial: string | null;
  /** La cuenta del doctor: sin elegir a otro ni interruptor (su menú ya lleva a «Mis citas»). */
  fijo: boolean;
  /** `?accion=no-atiende`: abre el formulario en «No atiende» (U4). */
  abrirNoAtiende: boolean;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-3 sm:px-6">
        <h1 className="mr-1 text-[17px] font-bold tracking-tight">Disponibilidad</h1>
        <div className="ml-auto flex items-center gap-2">{!fijo && <InterruptorDeCitas activa="disponibilidad" />}</div>
      </header>
    </div>
  );
}
