import { describe, expect, it } from "vitest";
import { DIAS, claveEquipamiento, textoCitasFuera } from "@/lib/agenda-profesionales";
import { newId } from "@/lib/db/ids";

/**
 * 075 — Tipos compartidos y prefijos de id de la agenda por profesional.
 */

describe("claveEquipamiento", () => {
  it("recorta, junta los espacios y pasa a minúsculas", () => {
    expect(claveEquipamiento("  Rayos  X Panorámico ")).toBe("rayos x panorámico");
  });

  it("deja igual dos etiquetas que solo difieren en mayúsculas y espacios", () => {
    expect(claveEquipamiento("RAYOS X")).toBe(claveEquipamiento(" rayos   x "));
  });
});

describe("DIAS", () => {
  it("tiene siete días y empieza en lunes", () => {
    expect(DIAS).toHaveLength(7);
    expect(DIAS[0]).toBe("mon");
    expect(DIAS[6]).toBe("sun");
  });
});

describe("prefijos de id", () => {
  it("newId(\"profesional\") empieza por prof_", () => {
    expect(newId("profesional").startsWith("prof_")).toBe(true);
  });

  it("los siete prefijos nuevos", () => {
    expect(newId("especialidad").startsWith("esp_")).toBe(true);
    expect(newId("sala").startsWith("sala_")).toBe(true);
    expect(newId("servicio").startsWith("srv_")).toBe(true);
    expect(newId("franjaProfesional").startsWith("fr_")).toBe(true);
    expect(newId("solicitudCambio").startsWith("sol_")).toBe(true);
    expect(newId("pendienteAgenda").startsWith("pend_")).toBe(true);
  });
});

describe("textoCitasFuera", () => {
  it("075 S2 el aviso dice 1 cita o n citas", () => {
    expect(textoCitasFuera(1)).toBe("1 cita queda fuera del nuevo horario");
    expect(textoCitasFuera(2)).toBe("2 citas quedan fuera del nuevo horario");
    expect(textoCitasFuera(14)).toBe("14 citas quedan fuera del nuevo horario");
  });
});
