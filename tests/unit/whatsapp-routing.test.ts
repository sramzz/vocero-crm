import { describe, expect, it } from "vitest";
import {
  normalizarRespuestaTerritorial,
  normalizarRespuestasTerritoriales,
  resolverDestinoWhatsapp,
  type EnrutamientoWhatsapp,
} from "@/server/equipo/ruteo-whatsapp";
import { configuracionWhatsappSchema } from "@/server/equipo/validacion";

describe("configuración territorial del número", () => {
  it("normaliza acentos, mayúsculas, puntuación y espacios", () => {
    expect(normalizarRespuestaTerritorial("  BOGOTÁ!! ")).toBe("bogota");
    expect(normalizarRespuestaTerritorial(" Palmira   ")).toBe("palmira");
  });

  it("rechaza dos respuestas equivalentes aunque apunten a sedes distintas", () => {
    expect(normalizarRespuestasTerritoriales([
      { respuesta: "Bogotá", sedeId: "centro" },
      { respuesta: " bogota! ", sedeId: "norte" },
    ])).toBeNull();
    expect(normalizarRespuestasTerritoriales([
      { respuesta: "Cali", sedeId: "norte" },
      { respuesta: "Palmira", sedeId: "norte" },
    ])).toEqual([
      { respuesta: "Cali", sedeId: "norte", normalizada: "cali" },
      { respuesta: "Palmira", sedeId: "norte", normalizada: "palmira" },
    ]);
  });

  it("reconoce las ciudades asignadas y permite varias respuestas para la misma sede", () => {
    const config: EnrutamientoWhatsapp = {
      mode: "shared",
      pregunta: "¿En qué ciudad te encuentras?",
      respuestas: [
        { respuesta: "Cali", normalizada: "cali", sedeId: "norte", sede: "Norte" },
        { respuesta: "Palmira", normalizada: "palmira", sedeId: "norte", sede: "Norte" },
        { respuesta: "Bogotá", normalizada: "bogota", sedeId: "centro", sede: "Centro" },
      ],
    };

    expect(resolverDestinoWhatsapp(config, "PALMIRA")).toEqual({
      kind: "routed",
      sedeId: "norte",
      source: "rule",
    });
    expect(resolverDestinoWhatsapp(config, "¡Bógota!")).toEqual({
      kind: "routed",
      sedeId: "centro",
      source: "rule",
    });
    expect(resolverDestinoWhatsapp(config, "otra ciudad")).toEqual({
      kind: "reception",
      question: "¿En qué ciudad te encuentras?",
      options: [
        { sedeId: "norte", sede: "Norte" },
        { sedeId: "centro", sede: "Centro" },
      ],
    });
  });

  it("resuelve el modo dedicado sin considerar el texto y deja nulo cuando aún no existe configuración", () => {
    expect(resolverDestinoWhatsapp({ mode: "dedicated", sedeId: "centro" }, "Cali")).toEqual({
      kind: "routed",
      sedeId: "centro",
      source: "dedicated",
    });
    expect(resolverDestinoWhatsapp(null, null)).toBeNull();
  });

  it("valida la forma discriminada y exige al menos una respuesta compartida", () => {
    expect(configuracionWhatsappSchema.safeParse({
      mode: "dedicated",
      sedeId: "centro",
    }).success).toBe(true);
    expect(configuracionWhatsappSchema.safeParse({
      mode: "shared",
      pregunta: "¿En qué ciudad?",
      respuestas: [{ respuesta: "Cali", sedeId: "norte" }],
    }).success).toBe(true);
    expect(configuracionWhatsappSchema.safeParse({
      mode: "shared",
      pregunta: "",
      respuestas: [],
    }).success).toBe(false);
    expect(configuracionWhatsappSchema.safeParse({
      mode: "shared",
      pregunta: "¿En qué ciudad?",
      respuestas: [],
      admin: true,
    }).success).toBe(false);
  });
});
