import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DE_OTRA_SEDE, RESULTADO_DE_OTRA_SEDE, SIN_EL_CHAT, SIN_LA_CONVERSACION, textoSinPermiso,
} from "@/lib/agenda-profesionales";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { SessionContext } from "@/lib/auth/session";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/** 080 T08 — Quién agenda desde Citas: la capacidad `agenda.agendar` y sus preguntas. */

const h = vi.hoisted(() => ({ bandera: true, sedes: [] as { id: string }[] }));

vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/equipo/acceso", () => ({ listarSedes: async () => h.sedes }));
vi.mock("@/lib/db", async (importOriginal) => {
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...(await importOriginal<typeof import("@/lib/db")>()), getDb: () => dbFalsa() };
});

const { gestionaCitaSinChat, puedeAgendarDesdeCitas } = await import("@/server/agenda/acceso");
const { puedeAgendarEnSede, sedesDondeAgenda } = await import("@/server/agenda/profesionales/acceso");

function actor(role: string): SessionContext {
  return { userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role, politica: politicaDelRol(role)! };
}

beforeEach(() => {
  h.bandera = true;
  h.sedes = [{ id: "sede_poblado" }];
  falsa.reset();
});

describe("agenda.agendar en el catálogo", () => {
  it("080 P1 owner, supervisor y member tienen agenda.agendar", () => {
    expect(politicaDelRol("owner")?.["agenda.agendar"]).toBe("organizacion");
    expect(politicaDelRol("supervisor")?.["agenda.agendar"]).toBe("sedes");
    expect(politicaDelRol("member")?.["agenda.agendar"]).toBe("sedes");
  });

  it("080 P3 admin y profesional no tienen agenda.agendar", () => {
    expect(politicaDelRol("admin")?.["agenda.agendar"]).toBeUndefined();
    expect(politicaDelRol("profesional")).toEqual({});
  });
});

describe("dónde agenda cada quien", () => {
  it("con la bandera apagada, nadie en ninguna sede", async () => {
    h.bandera = false;
    for (const rol of ["owner", "supervisor", "member"]) {
      expect(await sedesDondeAgenda(actor(rol))).toEqual([]);
      expect(await puedeAgendarEnSede(actor(rol), "sede_poblado")).toBe(false);
    }
  });

  it("el propietario en todas; el supervisor y el operador en las suyas; admin y profesional en ninguna", async () => {
    expect(await sedesDondeAgenda(actor("owner"))).toBe("todas");
    expect(await sedesDondeAgenda(actor("supervisor"))).toEqual(["sede_poblado"]);
    expect(await sedesDondeAgenda(actor("member"))).toEqual(["sede_poblado"]);
    expect(await sedesDondeAgenda(actor("admin"))).toEqual([]);
    expect(await sedesDondeAgenda(actor("profesional"))).toEqual([]);
    expect(await puedeAgendarEnSede(actor("member"), "sede_poblado")).toBe(true);
    expect(await puedeAgendarEnSede(actor("member"), "sede_laureles")).toBe(false);
  });
});

describe("puedeAgendarDesdeCitas", () => {
  const pedir = (sedeId: string) => puedeAgendarDesdeCitas(actor("member"), { contactId: "ct_1", sedeId });

  it("la persona visible en una sede propia: sí", async () => {
    falsa.con(schema.contact, [{ id: "ct_1" }]);
    expect(await pedir("sede_poblado")).toBe("si");
  });

  it("la persona visible en otra sede: fuera de sede", async () => {
    falsa.con(schema.contact, [{ id: "ct_1" }]);
    expect(await pedir("sede_laureles")).toBe("fuera_de_sede");
  });

  it("una persona que no ve: sin contacto, también en una sede ajena (no se revela que existe)", async () => {
    expect(await pedir("sede_poblado")).toBe("sin_contacto");
    expect(await pedir("sede_laureles")).toBe("sin_contacto");
  });
});

describe("la cita sin chat", () => {
  it("080 P4 gestionaCitaSinChat exige sin conversación y sede propia", () => {
    const cita = (conversationId: string | null, sedeId: string | null) => ({ conversationId, sedeId });
    expect(gestionaCitaSinChat(["sede_poblado"], cita(null, "sede_poblado"))).toBe(true);
    expect(gestionaCitaSinChat(["sede_poblado"], cita("cv_1", "sede_poblado"))).toBe(false);
    expect(gestionaCitaSinChat(["sede_poblado"], cita(null, "sede_laureles"))).toBe(false);
    expect(gestionaCitaSinChat(["sede_poblado"], cita(null, null))).toBe(false);
    expect(gestionaCitaSinChat([], cita(null, "sede_poblado"))).toBe(false);
    expect(gestionaCitaSinChat("todas", cita(null, null))).toBe(true);
    expect(gestionaCitaSinChat("todas", cita("cv_1", "sede_poblado"))).toBe(false);
  });
});

describe("qué dice el 403 de una cita", () => {
  const texto = (agendaDesdeCitas: boolean, action: string, conversationId: string | null) =>
    textoSinPermiso({ agendaDesdeCitas, action, conversationId });

  it.each([
    ["cancel", "cv_1", SIN_EL_CHAT], ["reschedule", "cv_1", SIN_EL_CHAT], ["reassign", "cv_1", SIN_EL_CHAT],
    ["cancel", null, DE_OTRA_SEDE], ["reschedule", null, DE_OTRA_SEDE], ["reassign", null, DE_OTRA_SEDE],
    ["status", null, RESULTADO_DE_OTRA_SEDE],
    ["status", "cv_1", SIN_LA_CONVERSACION], ["send_link", "cv_1", SIN_LA_CONVERSACION], ["retry_link", null, SIN_LA_CONVERSACION],
  ] as const)("080 P9 textoSinPermiso elige el texto de cada caso: %s, chat %s", (action, chat, esperado) => {
    expect(texto(true, action, chat)).toBe(esperado);
  });

  it("080 P9 sin agenda.agendar o con la bandera apagada el texto es el de hoy", () => {
    for (const action of ["cancel", "reschedule", "reassign", "status", "send_link"]) {
      for (const chat of ["cv_1", null]) expect(texto(false, action, chat)).toBe(SIN_LA_CONVERSACION);
    }
    expect(SIN_LA_CONVERSACION).toBe(
      "Para cambiar esta cita tienes que llevar la conversación del paciente. Ábrela y pulsa «Tomar conversación», o pídele el cambio a quien la lleva."
    );
  });
});
