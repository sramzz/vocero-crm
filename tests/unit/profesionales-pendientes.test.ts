import { describe, expect, it } from "vitest";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import type { SseEvent } from "@/server/events/bus";
import { eventoVisible } from "@/server/events/visibilidad";

/**
 * 075 T20 — Pendientes de la agenda: el evento `agenda.pendientes` y quién lo
 * recibe. (Los casos del servidor y de las rutas se añaden con T20a y T20c.)
 */

const actorDe = (rol: string): SessionContext => ({
  userId: `u_${rol}`,
  memberId: `mem_${rol}`,
  organizationId: "org_1",
  role: rol,
  politica: politicaDelRol(rol)!,
});

const evento: SseEvent = { type: "agenda.pendientes", data: {} };

describe("eventoVisible · agenda.pendientes", () => {
  it("lo recibe el operador (member): lee sedes", async () => {
    expect(await eventoVisible(actorDe("member"), evento)).toBe(evento);
  });

  it("lo recibe el supervisor", async () => {
    expect(await eventoVisible(actorDe("supervisor"), evento)).toBe(evento);
  });

  it("lo recibe el propietario", async () => {
    expect(await eventoVisible(actorDe("owner"), evento)).toBe(evento);
  });

  it("lo recibe el administrador (lee todas las sedes)", async () => {
    expect(await eventoVisible(actorDe("admin"), evento)).toBe(evento);
  });

  it("no lo recibe el rol profesional", async () => {
    expect(await eventoVisible(actorDe("profesional"), evento)).toBeNull();
  });

  it("no lo recibe quien no tiene política alguna sobre sedes o agenda, aunque lea todos los tramos", async () => {
    const lector: SessionContext = { ...actorDe("admin"), politica: { "tramo.leer": "organizacion" } };
    expect(await eventoVisible(lector, evento)).toBeNull();
  });

  it("lo recibe quien solo puede operar la agenda", async () => {
    const operador: SessionContext = { ...actorDe("profesional"), politica: { "agenda.operar": "sedes" } };
    expect(await eventoVisible(operador, evento)).toBe(evento);
  });
});
