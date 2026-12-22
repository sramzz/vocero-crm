import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FranjaDto, ProfesionalDto, SalaDto } from "@/lib/agenda-profesionales";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T44a — Lo que la vista Día por recurso lee junto a las citas
 * (`recursos` de `GET /api/bookings`, contrato § 3.5): quién atiende, dónde,
 * en qué franjas y si los avisos salen solos. La base es de mentira
 * (regla 4); lo que se fija aquí es QUIÉN recibe QUÉ columnas.
 */

const h = vi.hoisted(() => ({
  profesionales: [] as unknown[],
  salas: [] as unknown[],
  sedesDelActor: [] as { id: string; nombre: string }[],
  perfil: null as { id: string; nombre: string } | null,
  pidioInactivos: [] as boolean[],
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});
vi.mock("@/server/agenda/profesionales/profesionales", () => ({
  listarProfesionales: async (_org: string, o: { incluirInactivos: boolean }) => {
    h.pidioInactivos.push(o.incluirInactivos);
    return h.profesionales;
  },
}));
vi.mock("@/server/agenda/profesionales/salas", () => ({
  listarSalas: async (_org: string, o: { incluirInactivas: boolean }) => {
    h.pidioInactivos.push(o.incluirInactivas);
    return h.salas;
  },
}));
vi.mock("@/server/agenda/profesionales/acceso", () => ({
  perfilDelActor: async () => h.perfil,
}));
vi.mock("@/server/equipo/acceso", () => ({
  listarSedes: async () => h.sedesDelActor,
}));

import {
  armarRecursos,
  recursosParaCalendario,
} from "@/server/agenda/profesionales/contexto";
import type { SessionContext } from "@/lib/auth/session";
import { politicaDelRol } from "@/lib/auth/capacidades";

const pro = (id: string, nombre: string, sedes: string[], especialidades: string[] = []): ProfesionalDto => ({
  id, nombre, orden: 1, activo: true,
  especialidades: especialidades.map((e) => ({ id: `es_${e}`, nombre: e })),
  sedes: sedes.map((s) => ({ id: s, nombre: s })),
  cuenta: null, solicitudPendiente: false,
});
const sala = (id: string, nombre: string, sedeId: string): SalaDto => ({
  id, sedeId, sedeNombre: sedeId, nombre, orden: 1, equipamiento: [], limpiezaMinutos: null, activa: true,
});
const franja = (profesionalId: string, sedeId: string, dia: FranjaDto["dia"] = "mon"): FranjaDto & { profesionalId: string } => ({
  profesionalId, sedeId, dia, inicio: "08:00", fin: "12:00", servicioIds: null,
});

const RUIZ = pro("pr_ruiz", "Dra. Ruiz", ["sd_poblado"], ["Odontología general", "Diseño de sonrisa"]);
const GOMEZ = pro("pr_gomez", "Dr. Gómez", ["sd_laureles", "sd_poblado"], ["Endodoncia"]);
const PEREZ = pro("pr_perez", "Dra. Pérez", ["sd_laureles"]);
const SALAS = [sala("sl_c1", "Consultorio 1", "sd_poblado"), sala("sl_l1", "L1", "sd_laureles")];
const FRANJAS = [
  franja("pr_ruiz", "sd_poblado"),
  franja("pr_gomez", "sd_poblado"), franja("pr_gomez", "sd_laureles", "tue"),
  franja("pr_perez", "sd_laureles"),
];

describe("armarRecursos — qué columnas llegan a cada quien", () => {
  const entrada = (extra: Partial<Parameters<typeof armarRecursos>[0]> = {}) => ({
    profesionales: [RUIZ, GOMEZ, PEREZ], salas: SALAS, franjas: FRANJAS,
    sedes: "todas" as const, soloPerfilId: undefined, avisosAutomaticos: false, ...extra,
  });

  it("con todas las sedes: todos los profesionales, salas y franjas, con las especialidades en un texto", () => {
    const r = armarRecursos(entrada());
    expect(r.modoProfesional).toBe(true);
    expect(r.profesionales.map((p) => p.id)).toEqual(["pr_ruiz", "pr_gomez", "pr_perez"]);
    expect(r.profesionales[0]).toEqual({
      id: "pr_ruiz", nombre: "Dra. Ruiz", especialidades: "Odontología general, Diseño de sonrisa",
    });
    expect(r.profesionales[2]!.especialidades).toBe("");
    expect(r.salas).toEqual([
      { id: "sl_c1", nombre: "Consultorio 1", sedeId: "sd_poblado", sedeNombre: "sd_poblado" },
      { id: "sl_l1", nombre: "L1", sedeId: "sd_laureles", sedeNombre: "sd_laureles" },
    ]);
    expect(r.franjas).toHaveLength(4);
    expect(r.franjas[0]).toEqual({ profesionalId: "pr_ruiz", sedeId: "sd_poblado", dia: "mon", inicio: "08:00", fin: "12:00" });
  });

  it("avisosAutomaticos viaja tal cual", () => {
    expect(armarRecursos(entrada({ avisosAutomaticos: true })).avisosAutomaticos).toBe(true);
    expect(armarRecursos(entrada({ avisosAutomaticos: false })).avisosAutomaticos).toBe(false);
  });

  it("075 V1 un supervisor de Poblado no recibe columnas ni franjas de Laureles", () => {
    const r = armarRecursos(entrada({ sedes: ["sd_poblado"] }));
    expect(r.salas.map((s) => s.id)).toEqual(["sl_c1"]);
    // Pérez solo atiende en Laureles: no tiene columna para este supervisor.
    expect(r.profesionales.map((p) => p.id)).toEqual(["pr_ruiz", "pr_gomez"]);
    // Gómez atiende en las dos: se queda con lo de Poblado.
    expect(r.franjas.map((f) => `${f.profesionalId}:${f.sedeId}`)).toEqual(["pr_ruiz:sd_poblado", "pr_gomez:sd_poblado"]);
  });

  it("un actor sin ninguna sede no recibe ni profesionales, ni salas, ni franjas", () => {
    const r = armarRecursos(entrada({ sedes: [] }));
    expect(r.profesionales).toEqual([]);
    expect(r.salas).toEqual([]);
    expect(r.franjas).toEqual([]);
  });

  it("un profesional sin franjas en ninguna sede solo lo ven los que ven todas las sedes", () => {
    const sinHorario = pro("pr_nuevo", "Dr. Nuevo", []);
    expect(armarRecursos(entrada({ profesionales: [sinHorario] })).profesionales).toHaveLength(1);
    expect(armarRecursos(entrada({ profesionales: [sinHorario], sedes: ["sd_poblado"] })).profesionales).toEqual([]);
  });

  it("075 P1 el rol profesional recibe solo su perfil, con sus franjas y sin salas", () => {
    const r = armarRecursos(entrada({ soloPerfilId: "pr_ruiz" }));
    expect(r.profesionales.map((p) => p.id)).toEqual(["pr_ruiz"]);
    expect(r.salas).toEqual([]);
    expect(r.franjas.every((f) => f.profesionalId === "pr_ruiz")).toBe(true);
    expect(r.franjas).toHaveLength(1);
  });

  it("un profesional sin perfil activo (soloPerfilId: null) no recibe nada", () => {
    const r = armarRecursos(entrada({ soloPerfilId: null }));
    expect(r.profesionales).toEqual([]);
    expect(r.salas).toEqual([]);
    expect(r.franjas).toEqual([]);
  });
});

describe("recursosParaCalendario — de dónde sale y para quién", () => {
  const actor = (role: string): SessionContext => ({
    userId: `usr_${role}`, memberId: `mem_${role}`, organizationId: "org_a", role,
    politica: politicaDelRol(role)!,
  });
  const ajustes = (avisos = false) => ({ avisosAutomaticos: avisos }) as never;

  beforeEach(() => {
    falsa.reset();
    h.profesionales = [RUIZ, GOMEZ, PEREZ];
    h.salas = SALAS;
    h.sedesDelActor = [];
    h.perfil = null;
    h.pidioInactivos = [];
    falsa.con(schema.franjaProfesional, FRANJAS.map((f) => ({ ...f, id: `fr_${f.profesionalId}_${f.dia}` })));
  });

  it("el propietario lee todo y pide solo lo activo", async () => {
    const r = await recursosParaCalendario("org_a", actor("owner"), ajustes(true));
    expect(r.profesionales).toHaveLength(3);
    expect(r.salas).toHaveLength(2);
    expect(r.franjas).toHaveLength(4);
    expect(r.avisosAutomaticos).toBe(true);
    expect(h.pidioInactivos.every((x) => x === false)).toBe(true);
  });

  it("075 V1 el supervisor ve solo las sedes que su política le abre", async () => {
    h.sedesDelActor = [{ id: "sd_poblado", nombre: "Poblado" }];
    const r = await recursosParaCalendario("org_a", actor("supervisor"), ajustes());
    expect(r.salas.map((s) => s.sedeId)).toEqual(["sd_poblado"]);
    expect(r.profesionales.map((p) => p.id)).toEqual(["pr_ruiz", "pr_gomez"]);
    expect(r.franjas.every((f) => f.sedeId === "sd_poblado")).toBe(true);
  });

  it("el administrador (lee toda la organización) recibe todo", async () => {
    const r = await recursosParaCalendario("org_a", actor("admin"), ajustes());
    expect(r.profesionales).toHaveLength(3);
  });

  it("075 P1 el rol profesional con perfil activo recibe solo el suyo y sin salas", async () => {
    h.perfil = { id: "pr_ruiz", nombre: "Dra. Ruiz" };
    const r = await recursosParaCalendario("org_a", actor("profesional"), ajustes());
    expect(r.profesionales.map((p) => p.id)).toEqual(["pr_ruiz"]);
    expect(r.salas).toEqual([]);
  });

  it("un profesional dado de baja (sin perfil activo) no recibe nada", async () => {
    h.perfil = null;
    const r = await recursosParaCalendario("org_a", actor("profesional"), ajustes());
    expect(r.profesionales).toEqual([]);
    expect(r.franjas).toEqual([]);
  });
});
