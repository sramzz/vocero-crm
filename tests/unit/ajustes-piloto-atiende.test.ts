import { describe, expect, it } from "vitest";
import {
  decidirInicio,
  SITUACIONES_DE_INICIO,
  TEXTO_DE_MOTIVO,
  type EntradaDeInicio,
  type SituacionDeInicio,
} from "@/lib/iniciar-conversacion";

/** 081 · A — Quién puede atender la respuesta al escribir primero (contrato § 2.1). */

const YO = "mem_yo";
const conIa = { aiEnabled: true, handoffAt: null };
const sinIa = { aiEnabled: false, handoffAt: new Date("2027-01-04T10:00:00Z") };

const CONVERSACION: Record<SituacionDeInicio, EntradaDeInicio["conversacion"]> = {
  nueva: null,
  con_agente: { ...conIa, trabajo: null },
  en_pausa: { ...sinIa, trabajo: { estado: "finalizado", memberId: null } },
  propia: { ...sinIa, trabajo: { estado: "atencion", memberId: YO } },
  en_cola: { ...sinIa, trabajo: { estado: "cola", memberId: null } },
  de_otra_persona: { ...sinIa, trabajo: { estado: "espera", memberId: "mem_otra" } },
};

const LISTO = { despacho: true, encendido: true, contactoEnPausa: false };

function decidir(situacion: SituacionDeInicio, cambios: Partial<EntradaDeInicio> = {}) {
  return decidirInicio({
    ventanaAbierta: false,
    conversacion: CONVERSACION[situacion],
    actorMemberId: YO,
    puedeAsignar: true,
    agente: LISTO,
    ...cambios,
  });
}

const libre = { disponible: true, motivo: null };
const cerrada = (motivo: string) => ({ disponible: false, motivo });

describe("081 — decidirInicio", () => {
  it("081 A1 una persona sin conversación ofrece Agente por defecto", () => {
    expect(decidir("nueva")).toEqual({
      ventanaAbierta: false,
      situacion: "nueva",
      opciones: { agente: libre, yo: libre },
      predeterminada: "agente",
    });
  });

  it("081 A5 sin cerebro, apagado o en pausa el motivo es el suyo", () => {
    const con = (agente: Partial<typeof LISTO>) => decidir("nueva", { agente: { ...LISTO, ...agente } });
    // El primero que aplique: sin cerebro va antes que apagado, y apagado antes que en pausa.
    expect(con({ despacho: false, encendido: false, contactoEnPausa: true }).opciones.agente).toEqual(cerrada("sin_agente"));
    expect(con({ encendido: false, contactoEnPausa: true }).opciones.agente).toEqual(cerrada("agente_apagado"));
    expect(con({ contactoEnPausa: true }).opciones.agente).toEqual(cerrada("contacto_en_pausa"));
    expect(con({ encendido: false })).toMatchObject({ opciones: { yo: libre }, predeterminada: "yo" });
  });

  it("081 A6 la conversación propia ofrece Agente", () => {
    expect(decidir("propia")).toMatchObject({ situacion: "propia", opciones: { agente: libre, yo: libre }, predeterminada: "agente" });
    // Esperando al cliente también es suya.
    expect(decidir("propia", { conversacion: { ...sinIa, trabajo: { estado: "espera", memberId: YO } } }).situacion).toBe("propia");
  });

  it("081 A8 en la cola solo se ofrece Yo", () => {
    expect(decidir("en_cola")).toMatchObject({
      situacion: "en_cola",
      opciones: { agente: cerrada("espera_a_una_persona"), yo: libre },
      predeterminada: "yo",
    });
  });

  it("081 A8 si la lleva otra persona no se ofrece nada", () => {
    const motivo = cerrada("la_lleva_otra_persona");
    const esperado = { situacion: "de_otra_persona", opciones: { agente: motivo, yo: motivo }, predeterminada: null };
    expect(decidir("de_otra_persona")).toMatchObject(esperado);
    // Va antes que el permiso y que el estado del agente.
    expect(decidir("de_otra_persona", { puedeAsignar: false, agente: { ...LISTO, encendido: false } })).toMatchObject(esperado);
  });

  it("081 A10 la ventana abierta cierra las dos opciones", () => {
    for (const situacion of SITUACIONES_DE_INICIO) {
      const motivo = cerrada("ventana_abierta");
      expect(decidir(situacion, { ventanaAbierta: true, puedeAsignar: false })).toEqual({
        ventanaAbierta: true, situacion, opciones: { agente: motivo, yo: motivo }, predeterminada: null,
      });
    }
  });

  it("081 A11 sin permiso no se ofrece nada salvo en la propia", () => {
    const motivo = cerrada("sin_permiso");
    for (const situacion of ["nueva", "con_agente", "en_pausa", "en_cola"] as const) {
      expect(decidir(situacion, { puedeAsignar: false })).toMatchObject({ opciones: { agente: motivo, yo: motivo }, predeterminada: null });
    }
    expect(decidir("propia", { puedeAsignar: false }).opciones).toEqual({ agente: libre, yo: libre });
  });

  it("un trabajo finalizado no cuenta: decide el estado de la IA", () => {
    const finalizado = { estado: "finalizado" as const, memberId: null };
    expect(decidir("nueva", { conversacion: { ...conIa, trabajo: finalizado } }).situacion).toBe("con_agente");
    // Con traspaso pendiente la IA no contesta aunque el flag siga encendido.
    expect(decidir("nueva", { conversacion: { aiEnabled: true, handoffAt: new Date(), trabajo: null } }).situacion).toBe("en_pausa");
  });

  // situación, puede asignar, el agente puede contestar → la opción elegida al abrir.
  it.each<[SituacionDeInicio, boolean, boolean, "agente" | "yo" | null]>([
    ["nueva", true, true, "agente"],
    ["nueva", true, false, "yo"],
    ["nueva", false, true, null],
    ["nueva", false, false, null],
    ["con_agente", true, true, "agente"],
    ["con_agente", true, false, "yo"],
    ["con_agente", false, true, null],
    ["con_agente", false, false, null],
    ["en_pausa", true, true, "agente"],
    ["en_pausa", true, false, "yo"],
    ["en_pausa", false, true, null],
    ["en_pausa", false, false, null],
    ["propia", true, true, "agente"],
    ["propia", true, false, "yo"],
    ["propia", false, true, "agente"],
    ["propia", false, false, "yo"],
    ["en_cola", true, true, "yo"],
    ["en_cola", true, false, "yo"],
    ["en_cola", false, true, null],
    ["en_cola", false, false, null],
    ["de_otra_persona", true, true, null],
    ["de_otra_persona", true, false, null],
    ["de_otra_persona", false, true, null],
    ["de_otra_persona", false, false, null],
  ])("%s, asignar=%s, agente=%s → %s", (situacion, puedeAsignar, disponible, predeterminada) => {
    const decision = decidir(situacion, { puedeAsignar, agente: { ...LISTO, encendido: disponible } });
    expect(decision.situacion).toBe(situacion);
    expect(decision.predeterminada).toBe(predeterminada);
  });

  it("los siete motivos dicen lo del contrato", () => {
    expect(TEXTO_DE_MOTIVO).toEqual({
      ventana_abierta: "Esta persona te escribió hace menos de 24 h: puedes responderle directo desde la Bandeja, sin plantilla",
      la_lleva_otra_persona: "La lleva otra persona del equipo.",
      sin_permiso: "Una persona que pueda asignar debe abrir la conversación",
      sin_agente: "No hay un agente conectado.",
      agente_apagado: "El agente está apagado.",
      contacto_en_pausa: "El agente está en pausa para esta persona.",
      espera_a_una_persona: "Esta conversación espera a una persona: tómala en la Bandeja.",
    });
  });
});
