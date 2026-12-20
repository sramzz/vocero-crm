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

describe("075 — el título lleva servicio, profesional y sala", () => {
  const nuevo = {
    servicioNombre: "Valoración",
    profesionalNombre: "Dra. Ruiz",
    salaNombre: "Consultorio 1",
  };

  it("075 V3 el título lleva servicio, profesional y sala", () => {
    // Con servicio, profesional y sala (una sola sede: no se nombra).
    expect(titulo({ ...nuevo, contactName: "Marta G.", mostrarSede: false })).toBe(
      "Valoración — Marta G. · Dra. Ruiz · Consultorio 1"
    );
    // Un título escrito a mano gana al del servicio y conserva los sufijos.
    expect(titulo({ ...nuevo, titulo: "Control", mostrarSede: false })).toBe(
      "Control · Dra. Ruiz · Consultorio 1"
    );
    // Sin nada nuevo: exactamente el título de hoy.
    expect(titulo({ mostrarSede: false })).toBe("Cita — Ana");
    expect(titulo()).toBe("Cita — Ana · Norte");
  });

  it("la sede, si se muestra, va al final del todo", () => {
    expect(titulo({ ...nuevo, contactName: "Marta G." })).toBe(
      "Valoración — Marta G. · Dra. Ruiz · Consultorio 1 · Norte"
    );
  });

  it("cada sufijo aparece solo si existe, en orden: profesional, sala, sede", () => {
    expect(titulo({ profesionalNombre: "Dra. Ruiz", mostrarSede: false })).toBe("Cita — Ana · Dra. Ruiz");
    expect(titulo({ salaNombre: "Consultorio 1", mostrarSede: false })).toBe("Cita — Ana · Consultorio 1");
    expect(titulo({ profesionalNombre: "Dra. Ruiz" })).toBe("Cita — Ana · Dra. Ruiz · Norte");
    expect(titulo({ servicioNombre: "Valoración", mostrarSede: false })).toBe("Valoración — Ana");
  });

  it("un nombre nuevo vacío, en blanco o null cuenta como ausente", () => {
    expect(titulo({ servicioNombre: "  ", profesionalNombre: "", salaNombre: null, mostrarSede: false })).toBe("Cita — Ana");
    expect(titulo({ servicioNombre: null, profesionalNombre: null, salaNombre: null })).toBe("Cita — Ana · Norte");
  });

  it("con servicio y sin contacto, el título es el servicio (sin guion colgando)", () => {
    expect(titulo({ servicioNombre: "Valoración", contactName: null, mostrarSede: false })).toBe("Valoración");
    expect(titulo({ servicioNombre: "Valoración", contactName: null, profesionalNombre: "Dra. Ruiz", mostrarSede: false })).toBe(
      "Valoración · Dra. Ruiz"
    );
  });

  it("un título en blanco con servicio usa el del servicio", () => {
    expect(titulo({ ...nuevo, titulo: "   ", mostrarSede: false })).toBe("Valoración — Ana · Dra. Ruiz · Consultorio 1");
  });

  it("el título escrito a mano que ya nombra la sede no la repite, y los sufijos nuevos sí van", () => {
    expect(titulo({ ...nuevo, titulo: "Control norte" })).toBe("Control norte · Dra. Ruiz · Consultorio 1");
  });
});
