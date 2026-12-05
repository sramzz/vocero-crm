import { describe, expect, it } from "vitest";
import { sedeDelTitulo, tituloDeCita } from "@/server/agenda/titulo";

/** 070 — El título de la cita, en Citas y en el evento de Calendar. */

function titulo(over: Partial<Parameters<typeof tituloDeCita>[0]> = {}) {
  return tituloDeCita({
    titulo: null,
    contactName: "Ana",
    sedeNombre: "Norte",
    mostrarSede: true,
    ...over,
  });
}

describe("070 título de la cita con sede", () => {
  it("con más de una sede termina en la sede", () => {
    expect(titulo()).toBe("Cita — Ana · Norte");
  });

  it("con una sola sede nada cambia", () => {
    expect(titulo({ mostrarSede: false })).toBe("Cita — Ana");
    expect(titulo({ titulo: "Control", mostrarSede: false })).toBe("Control");
  });

  it("el título escrito a mano también lleva la sede", () => {
    expect(titulo({ titulo: "Control" })).toBe("Control · Norte");
  });

  it("no la repite si el título ya la nombra", () => {
    expect(titulo({ titulo: "Control norte" })).toBe("Control norte");
    expect(titulo({ titulo: "NORTE: control" })).toBe("NORTE: control");
    expect(titulo({ titulo: "Control (Sede 2)", sedeNombre: "Sede 2" })).toBe("Control (Sede 2)");
  });

  it("una palabra que solo contiene el nombre de la sede no la nombra", () => {
    expect(titulo({ titulo: "Resurfacing", sedeNombre: "Sur" })).toBe("Resurfacing · Sur");
  });

  it("un apellido igual a la sede no cuenta como nombrarla", () => {
    expect(titulo({ contactName: "Luz Norte" })).toBe("Cita — Luz Norte · Norte");
  });

  it("sin contacto ni sede es «Cita»", () => {
    expect(titulo({ contactName: null, sedeNombre: null })).toBe("Cita");
  });

  it("sin sede no deja un separador colgando", () => {
    expect(titulo({ sedeNombre: null })).toBe("Cita — Ana");
  });

  it("un título en blanco cuenta como sin título", () => {
    expect(titulo({ titulo: "   " })).toBe("Cita — Ana · Norte");
  });
});

describe("070 — sedeDelTitulo: la sede que se le agrega al título", () => {
  const base = { titulo: null, sedeNombre: "Norte", mostrarSede: true };

  it("con varias sedes es la sede de la cita", () => {
    expect(sedeDelTitulo(base)).toBe("Norte");
    expect(sedeDelTitulo({ ...base, titulo: "Control", sedeNombre: " Norte " })).toBe("Norte");
  });

  it("es null cuando el título no la lleva: una sola sede, sin sede o ya nombrada a mano", () => {
    expect(sedeDelTitulo({ ...base, mostrarSede: false })).toBeNull();
    expect(sedeDelTitulo({ ...base, sedeNombre: null })).toBeNull();
    expect(sedeDelTitulo({ ...base, titulo: "Control norte" })).toBeNull();
  });
});
