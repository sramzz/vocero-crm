import { describe, expect, it } from "vitest";
import {
  planificarRecordatorios,
  type CitaParaPlan,
  type Decision,
  type EntradaPlan,
  type EnvioPrevio,
} from "@/server/recordatorios/planificar";
import type { EstadoEnvio } from "@/server/recordatorios/tipos";

/** 070 — Qué recordatorio toca: función pura, sin BD ni reloj real. */

const AHORA = new Date("2026-12-10T15:00:00Z");
const HORARIO = new Date("2026-12-11T15:00:00Z");

function cita(over: Partial<CitaParaPlan> = {}): CitaParaPlan {
  return {
    id: "bk_1",
    scheduledAt: HORARIO,
    horarioFijadoAt: new Date("2026-12-01T00:00:00Z"),
    sinRecordatorios: false,
    contactoSinRecordatorios: false,
    canal: "whatsapp",
    conversationId: "cv_1",
    ...over,
  };
}

function envio(minutosAntes: number, estado: EstadoEnvio, horario = HORARIO): EnvioPrevio {
  return { bookingId: "bk_1", minutosAntes, horario, estado };
}

/** El orden de las decisiones no importa: se comparan por antelación. */
function planificar(over: Partial<EntradaPlan> = {}): Decision[] {
  return planificarRecordatorios({
    ahora: AHORA,
    minutos: [10080, 1440, 60],
    vigentesDesde: new Date("2026-12-01T00:00:00Z"),
    citas: [cita()],
    envios: [],
    ...over,
  }).sort((a, b) => a.bookingId.localeCompare(b.bookingId) || a.minutosAntes - b.minutosAntes);
}

const enviarUnDia = { bookingId: "bk_1", minutosAntes: 1440, horario: HORARIO, accion: "enviar" };
const semanaEnviada = envio(10080, "enviado");

describe("070 planificador de recordatorios", () => {
  it("tras una caída sale solo el más cercano", () => {
    expect(planificar()).toEqual([
      enviarUnDia,
      {
        bookingId: "bk_1",
        minutosAntes: 10080,
        horario: HORARIO,
        accion: "omitir",
        motivo: "superado",
      },
    ]);
  });

  it("lo ya enviado no se repite", () => {
    expect(planificar({ envios: [semanaEnviada] })).toEqual([enviarUnDia]);
  });

  it("nada vencido", () => {
    const lejana = cita({ scheduledAt: new Date("2026-12-20T15:00:00Z") });
    expect(planificar({ citas: [lejana] })).toEqual([]);
  });

  it("agendada hace poco: sin el de 1 semana", () => {
    const reciente = cita({
      scheduledAt: new Date("2026-12-12T15:00:00Z"),
      horarioFijadoAt: new Date("2026-12-10T14:00:00Z"),
    });
    expect(planificar({ citas: [reciente] })).toEqual([]);
  });

  it("movida: la antelación que ya pasó no sale", () => {
    const movida = cita({
      scheduledAt: new Date("2026-12-11T14:00:00Z"),
      horarioFijadoAt: new Date("2026-12-10T14:30:00Z"),
    });
    const previo = envio(1440, "enviado", new Date("2026-12-12T15:00:00Z"));
    expect(planificar({ citas: [movida], envios: [previo] })).toEqual([]);
  });

  it("movida: la nueva hora genera su recordatorio", () => {
    const movida = cita({ horarioFijadoAt: new Date("2026-12-10T14:30:00Z") });
    const previo = envio(1440, "enviado", new Date("2026-12-12T15:00:00Z"));
    expect(planificar({ citas: [movida], envios: [previo] })).toEqual([enviarUnDia]);
  });

  it("encender no dispara ráfaga", () => {
    expect(planificar({ vigentesDesde: new Date("2026-12-10T14:00:00Z") })).toEqual([enviarUnDia]);
  });

  it("reintentar", () => {
    expect(planificar({ envios: [envio(1440, "reintentar"), semanaEnviada] })).toEqual([
      { ...enviarUnDia, accion: "reintentar" },
    ]);
  });

  it.each(["enviando", "enviado", "omitido", "fallido", "incierto"] as const)(
    "estados finales no se tocan: %s",
    (estado) => {
      expect(planificar({ envios: [envio(1440, estado), semanaEnviada] })).toEqual([]);
    }
  );

  it.each([
    ["cita_sin_recordatorios", { sinRecordatorios: true, canal: "instagram" }],
    ["cita_sin_recordatorios", { sinRecordatorios: true, contactoSinRecordatorios: true }],
    ["contacto_sin_recordatorios", { contactoSinRecordatorios: true }],
    ["sin_conversacion", { conversationId: null }],
    ["sin_whatsapp", { canal: "instagram" }],
  ] as const)("motivos en orden: %s", (motivo, over) => {
    expect(planificar({ citas: [cita(over)], envios: [semanaEnviada] })).toEqual([
      { bookingId: "bk_1", minutosAntes: 1440, horario: HORARIO, accion: "omitir", motivo },
    ]);
  });

  it("motivos en orden: el primero que aplica gana", () => {
    const todo = cita({
      contactoSinRecordatorios: true,
      conversationId: null,
      canal: "messenger",
    });
    expect(planificar({ citas: [todo], envios: [semanaEnviada] })).toMatchObject([
      { motivo: "contacto_sin_recordatorios" },
    ]);
    const sinHilo = cita({ conversationId: null, canal: "tiktok" });
    expect(planificar({ citas: [sinHilo], envios: [semanaEnviada] })).toMatchObject([
      { motivo: "sin_conversacion" },
    ]);
  });

  it("un reintento que ya no puede salir queda omitido con su motivo", () => {
    const sinPermiso = cita({ contactoSinRecordatorios: true });
    expect(
      planificar({ citas: [sinPermiso], envios: [envio(1440, "reintentar"), semanaEnviada] })
    ).toMatchObject([{ minutosAntes: 1440, accion: "omitir", motivo: "contacto_sin_recordatorios" }]);
  });

  it("un reintento que otro más cercano alcanzó queda superado", () => {
    const decisiones = planificar({ envios: [envio(10080, "reintentar")] });
    expect(decisiones).toMatchObject([
      { minutosAntes: 1440, accion: "enviar" },
      { minutosAntes: 10080, accion: "omitir", motivo: "superado" },
    ]);
  });

  it("bordes: la hora de envío debe ser estrictamente posterior al horario fijado", () => {
    const justa = cita({ horarioFijadoAt: new Date("2026-12-10T15:00:00Z") });
    expect(planificar({ citas: [justa] })).toEqual([]);
  });

  it("bordes: también estrictamente posterior a vigentesDesde", () => {
    expect(planificar({ vigentesDesde: new Date("2026-12-10T15:00:00Z") })).toEqual([]);
  });

  it("bordes: una cita que empieza ahora ya no recibe nada", () => {
    expect(planificar({ citas: [cita({ scheduledAt: AHORA })] })).toEqual([]);
  });

  it("cada cita mira solo sus propios envíos", () => {
    const otra = cita({ id: "bk_2" });
    const decisiones = planificar({ citas: [cita(), otra], envios: [semanaEnviada] });
    expect(decisiones).toMatchObject([
      { bookingId: "bk_1", minutosAntes: 1440, accion: "enviar" },
      { bookingId: "bk_2", minutosAntes: 1440, accion: "enviar" },
      { bookingId: "bk_2", minutosAntes: 10080, accion: "omitir", motivo: "superado" },
    ]);
  });
});
