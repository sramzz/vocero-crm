import { describe, expect, it } from "vitest";

/**
 * 075 · R01 — la cuenta del doctor no recibe un teléfono escrito con
 * separadores ni dentro del nombre del paciente (contrato § 3.5).
 *
 * `toListItem(..., paraProfesional = true)` es el único sitio donde se decide
 * qué lee el rol: lo que sale (nota, título, nombre) no lleva dígitos de un
 * teléfono, aunque vengan con paréntesis, guiones, barras, comas o espacios
 * dobles. Enmascarar de más (una fecha larga) es aceptable; dejar pasar un
 * teléfono, no.
 */
const { toListItem, PACIENTE_SIN_NOMBRE } = await import("@/server/agenda/queries");

function fila(over: { notes?: string | null; titulo?: string | null; contactName?: string | null } = {}) {
  return {
    booking: {
      id: "bk_1", organizationId: "org_a", kind: "session", status: "agendada", source: "manual",
      scheduledAt: new Date("2026-12-21T15:00:00.000Z"), durationMinutes: 30, contactId: "ct_1", conversationId: "cv",
      sedeId: "sd", connector: "enlace-fijo", meetingLink: null, linkPending: false, linkNeedsDelivery: false,
      incluyeGoogleMeet: null, titulo: over.titulo ?? null, ubicacion: null, calendarSyncPending: false,
      limpiezaMinutos: 0, isTest: false, notes: over.notes ?? null,
    },
    contactId: "ct_1", contactName: over.contactName === undefined ? "Ana" : over.contactName,
    sede: { id: "sd", nombre: "Poblado" }, profesional: { id: "pr", nombre: "Dra. Ruiz", activo: true },
    sala: { id: "sa", nombre: "C1" }, servicio: { id: "sv", nombre: "Valoración" },
    envio: null, channel: "whatsapp", estadoGoogle: null, puedeGestionar: false,
  } as never;
}
const rol = (o: Parameters<typeof fila>[0]) => toListItem(fila(o), "America/Bogota", true, [], true);

const TELEFONOS = [
  "(300) 123-4567", "+57 (300) 123 4567", "300 - 123 - 4567", "300  123  4567", "+57-300-123-4567",
  "3 0 0 1 2 3 4 5 6 7", "300/123/4567", "300,123,4567", "tel:3001234567", "573001234567", "300 123 4567",
];

describe("teléfonos en lo que lee el rol profesional", () => {
  for (const t of TELEFONOS) {
    it(`nota «${t}»`, () => {
      const c = rol({ notes: `llamar al ${t} por favor` });
      expect(JSON.stringify(c)).not.toMatch(/123|3001|4567|300/);
    });
    it(`nombre del contacto «Ana ${t}» (y el título con él)`, () => {
      const c = rol({ contactName: `Ana ${t}` });
      expect(JSON.stringify(c)).not.toMatch(/123|3001|4567/);
    });
  }

  it("el nombre con un teléfono dentro conserva solo lo que no es teléfono", () => {
    expect(rol({ contactName: "Ana 573001234567" }).contact?.name).toBe("Ana");
    expect(rol({ contactName: "Ana 300 123 4567" }).contact?.name).toBe("Ana");
    expect(rol({ contactName: "Ana tel:3001234567" }).contact?.name).toBe("Ana tel:");
    expect(rol({ contactName: "Ana (300) 123-4567 Ruiz" }).contact?.name).toBe("Ana Ruiz");
  });

  it("el título de la cita se arma con el nombre ya limpio", () => {
    const c = rol({ contactName: "Ana 573001234567" });
    expect(c.tituloMostrado).toContain("Ana");
    expect(c.tituloMostrado).not.toMatch(/\d{4}/);
  });

  it("un nombre que es solo un teléfono (o no tiene ninguna letra) sale sin nombre", () => {
    for (const n of ["573001234567", "+57 (300) 123-4567", "300,123,4567", "   ", "(300) 123-4567"]) {
      expect(rol({ contactName: n }).contact?.name).toBe(PACIENTE_SIN_NOMBRE);
    }
  });

  it("un nombre normal no se toca", () => {
    expect(rol({ contactName: "María José Pérez" }).contact?.name).toBe("María José Pérez");
  });
});
