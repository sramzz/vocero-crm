import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { planificarRecordatorios } from "@/server/recordatorios/planificar";
import type { EstadoEnvio } from "@/server/recordatorios/tipos";

/**
 * 080 T18 — Las citas agendadas sin chat se unen a la conversación cuando se crea
 * (M4). La base es una cadena de mentira que anota qué se escribió y con qué
 * condición.
 */

const h = vi.hoisted(() => ({
  agenda: true,
  /** Lo que devuelve el INSERT de la conversación: vacío ⇒ ya existía. */
  insertada: [] as unknown[],
  existente: { id: "cv_vieja", isTest: false, channelThreadRef: null },
  unidas: [{ id: "bk_1" }, { id: "bk_2" }] as unknown[],
  falla: false,
  updates: [] as { tabla: unknown; valores: unknown; donde: unknown }[],
}));

vi.mock("@/server/agenda/flag", () => ({ agendaEnabled: () => h.agenda }));
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const insert = { values: () => insert, onConflictDoNothing: () => insert, returning: async () => h.insertada };
  const select = { from: () => select, where: () => select, limit: async () => [h.existente] };
  return {
    ...original,
    getDb: () => ({
      insert: () => insert,
      select: () => select,
      update: (tabla: unknown) => {
        if (h.falla) throw new Error("conexión perdida");
        const nota = { tabla, valores: undefined as unknown, donde: undefined as unknown };
        const cadena = {
          set: (v: unknown) => ((nota.valores = v), cadena),
          where: (c: unknown) => ((nota.donde = c), h.updates.push(nota), cadena),
          returning: async () => h.unidas,
        };
        return cadena;
      },
    }),
  };
});

const { getOrCreateConversation } = await import("@/server/inbox/ingest");
const { unirCitasSinChat } = await import("@/server/agenda/unir-chat");

const deCitas = () => h.updates.filter((u) => u.tabla === schema.booking);

beforeEach(() => {
  h.agenda = true;
  h.insertada = [{ id: "cv_nueva", isTest: false }];
  h.falla = false;
  h.updates = [];
});

describe("unir las citas sin chat a la conversación nueva", () => {
  it("080 M4 getOrCreateConversation une las citas solo cuando crea la conversación", async () => {
    expect((await getOrCreateConversation("org_a", "ct_1")).id).toBe("cv_nueva");
    expect(deCitas()).toHaveLength(1);
    expect(deCitas()[0]!.valores).toMatchObject({ conversationId: "cv_nueva" });

    // Ya existía: no se toca ninguna cita, ni con cada mensaje que llega después.
    h.insertada = [];
    h.updates = [];
    expect((await getOrCreateConversation("org_a", "ct_1")).id).toBe("cv_vieja");
    expect(deCitas()).toEqual([]);
  });

  it("con la agenda apagada, o si es una conversación de prueba, no se une nada", async () => {
    h.agenda = false;
    await getOrCreateConversation("org_a", "ct_1");
    h.agenda = true;
    h.insertada = [{ id: "cv_lab", isTest: true }];
    await getOrCreateConversation("org_a", "ct_1");
    expect(deCitas()).toEqual([]);
  });

  it("solo las de esa persona, en su organización, sin conversación, agendadas, reales y por venir", async () => {
    expect(await unirCitasSinChat("org_a", "ct_1", "cv_nueva")).toBe(2);
    const { sql, params } = new PgDialect().sqlToQuery(deCitas()[0]!.donde as SQL);
    for (const parte of [
      '"booking"."organization_id" = $', '"booking"."contact_id" = $', '"booking"."conversation_id" is null',
      '"booking"."kind" = $', '"booking"."status" = $', '"booking"."is_test" = $', '"booking"."scheduled_at" > $',
    ]) expect(sql).toContain(parte);
    expect(params).toEqual(expect.arrayContaining(["org_a", "ct_1", "session", "agendada", false]));
  });

  it("080 R8 un fallo al unir no se propaga", async () => {
    h.falla = true;
    const registro = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await unirCitasSinChat("org_a", "ct_1", "cv_nueva")).toBe(0);
    // Y la conversación se crea igual.
    expect((await getOrCreateConversation("org_a", "ct_1")).id).toBe("cv_nueva");
    // Lo que se registra no lleva a la persona.
    expect(registro.mock.calls.flat().join(" ")).toMatch(/^\[agenda\]/);
    expect(registro.mock.calls.flat().join(" ")).not.toContain("ct_1");
    registro.mockRestore();
  });
});

describe("los recordatorios de una cita que se unió a su chat", () => {
  const HORARIO = new Date("2027-01-05T15:00:00Z");
  const planificar = (previo?: EstadoEnvio) => planificarRecordatorios({
    ahora: new Date("2027-01-04T15:00:00Z"), minutos: [1440], vigentesDesde: new Date("2026-12-01T00:00:00Z"),
    citas: [{
      id: "bk_1", scheduledAt: HORARIO, horarioFijadoAt: new Date("2026-12-30T00:00:00Z"), sinRecordatorios: false,
      contactoSinRecordatorios: false, canal: "whatsapp", conversationId: "cv_nueva",
    }],
    envios: previo ? [{ bookingId: "bk_1", minutosAntes: 1440, horario: HORARIO, estado: previo }] : [],
  });

  it("080 M4 una cita unida antes de la hora del recordatorio se envía", () => {
    expect(planificar()).toEqual([{ bookingId: "bk_1", minutosAntes: 1440, horario: HORARIO, accion: "enviar" }]);
  });

  it("080 M4 un recordatorio ya omitido no se recupera", () => {
    expect(planificar("omitido")).toEqual([]);
  });
});
