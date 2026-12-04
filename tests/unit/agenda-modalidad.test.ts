import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  camposCitaShape,
  eventoIdDeCita,
  pideVideollamada,
  resolverModalidad,
} from "@/server/agenda/modalidad";

/**
 * 069 (C02a/C02b/C07) — Resolución de la modalidad y validación de los campos
 * aditivos del contrato de reservas. La resolución vive en un solo sitio:
 * el alta manual y la del cerebro pasan por aquí.
 */

describe("resolverModalidad (predeterminado × petición → guardado)", () => {
  const casos: [boolean, boolean | null | undefined, boolean][] = [
    [true, undefined, true], // sí, omitido → sí
    [false, undefined, false], // no, omitido → no
    [true, false, false], // sí, false → no
    [false, true, true], // no, true → sí
    [true, true, true],
    [false, false, false],
    [true, null, true], // null se lee como «omitido»
    [false, null, false],
  ];
  it.each(casos)("Google: predeterminado %s, petición %s → %s", (porDefecto, pedido, esperado) => {
    expect(
      resolverModalidad({ connector: "google", explicita: pedido, predeterminadaOrg: porDefecto })
    ).toEqual({ incluyeGoogleMeet: esperado });
  });

  it("un conector distinto de Google no tiene modalidad (null)", () => {
    for (const connector of ["zoom", "enlace-fijo"] as const) {
      expect(
        resolverModalidad({ connector, explicita: undefined, predeterminadaOrg: true })
      ).toEqual({ incluyeGoogleMeet: null });
    }
  });

  it("una opción Meet explícita con un conector no Google es inválida, incluso false", () => {
    expect(resolverModalidad({ connector: "zoom", explicita: true, predeterminadaOrg: true })).toBeNull();
    expect(resolverModalidad({ connector: "zoom", explicita: false, predeterminadaOrg: true })).toBeNull();
    expect(resolverModalidad({ connector: "enlace-fijo", explicita: false, predeterminadaOrg: true })).toBeNull();
  });
});

describe("pideVideollamada", () => {
  it("Google: false ⇒ sin videollamada; true o fila anterior (null) ⇒ con Meet", () => {
    expect(pideVideollamada({ connector: "google", incluyeGoogleMeet: false }, "google")).toBe(false);
    expect(pideVideollamada({ connector: "google", incluyeGoogleMeet: true }, "google")).toBe(true);
    expect(pideVideollamada({ connector: "google", incluyeGoogleMeet: null }, "google")).toBe(true);
  });
  it("Zoom promete enlace por cita; el enlace fijo no", () => {
    expect(pideVideollamada({ connector: "zoom", incluyeGoogleMeet: null }, "google")).toBe(true);
    expect(pideVideollamada({ connector: "enlace-fijo", incluyeGoogleMeet: null }, "google")).toBe(false);
  });
  it("sin conector guardado usa el activo", () => {
    expect(pideVideollamada({ connector: null, incluyeGoogleMeet: false }, "google")).toBe(false);
  });
});

describe("campos opcionales del contrato (Zod)", () => {
  const schema = z.object(camposCitaShape);

  it("todo omitido es válido", () => {
    expect(schema.parse({})).toEqual({ title: null, location: null });
  });
  it("título y ubicación se recortan y el vacío se omite (null)", () => {
    expect(schema.parse({ title: "  Control  ", location: "   " })).toEqual({
      title: "Control",
      location: null,
    });
  });
  it("200 caracteres caben; 201 no", () => {
    expect(schema.safeParse({ title: "a".repeat(200) }).success).toBe(true);
    expect(schema.safeParse({ title: "a".repeat(201) }).success).toBe(false);
    expect(schema.safeParse({ location: "a".repeat(201) }).success).toBe(false);
  });
  it("la modalidad solo acepta booleanos (y null como omitida)", () => {
    expect(schema.safeParse({ includeGoogleMeet: true }).success).toBe(true);
    expect(schema.safeParse({ includeGoogleMeet: false }).success).toBe(true);
    expect(schema.safeParse({ includeGoogleMeet: null }).success).toBe(true);
    for (const malo of ["si", "true", 1, 0, {}]) {
      expect(schema.safeParse({ includeGoogleMeet: malo }).success).toBe(false);
    }
  });
});

describe("eventoIdDeCita", () => {
  it("es determinista y cae en el alfabeto base32hex de Google (5–1024)", () => {
    const id = eventoIdDeCita("booking_abc123");
    expect(id).toBe(eventoIdDeCita("booking_abc123"));
    expect(id).toMatch(/^[a-v0-9]{5,1024}$/);
    expect(eventoIdDeCita("booking_otra")).not.toBe(id);
  });
});
