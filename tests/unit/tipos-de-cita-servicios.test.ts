import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SalaDto, ServicioDto } from "@/lib/agenda-profesionales";
import { schema } from "@/lib/db";
import { servicioCrearConCopiaSchema, servicioEditarSchema } from "@/server/agenda/profesionales/validacion";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 079 — El tipo de cita en el servidor: los avisos de la pantalla y las reglas
 * al guardarlo (contrato § 2.1). La base es de mentira.
 */
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return { ...original, getDb: () => dbFalsa() };
});

import { avisosDeServicios, crearServicio, editarServicio } from "@/server/agenda/profesionales/servicios";

const SONRISA = { id: "esp_sonrisa", nombre: "Diseño de sonrisa" };
const ORTODONCIA = { id: "esp_orto", nombre: "Ortodoncia" };

const servicio = (id: string, extra: Partial<ServicioDto> = {}): ServicioDto => ({
  id, nombre: `Servicio ${id}`, descripcion: null, duracionMinutos: 30, especialidad: null,
  equipamientoRequerido: null, agendablePorAgente: true, predeterminado: false, activo: true, orden: 0,
  precioCentavos: null, sesiones: null, salaIds: null, ocultoAlAgente: false,
  ...extra,
});
const doctor = (especialidadIds: string[], serviciosExcluidos?: string[], activo = true) => ({
  activo, especialidades: especialidadIds.map((id) => ({ id })), serviciosExcluidos,
});
const sala = (id: string, equipamiento: string[] = [], activa = true): SalaDto => ({
  id, sedeId: "sede_1", sedeNombre: "Poblado", nombre: id, orden: 0, equipamiento, limpiezaMinutos: null, activa,
});

describe("avisosDeServicios", () => {
  it("079 ES3 un tipo sin especialidad sale en sinEspecialidad", () => {
    const r = avisosDeServicios({
      servicios: [servicio("srv_libre"), servicio("srv_resina", { especialidad: SONRISA })],
      profesionales: [doctor([SONRISA.id])],
      salas: [],
    });
    expect(r).toEqual({ sinProfesional: [], sinSala: [], sinEspecialidad: ["srv_libre"] });
  });

  it("079 ES8 un tipo que todos excluyeron sale en sinProfesional", () => {
    const servicios = [servicio("srv_resina", { especialidad: SONRISA }), servicio("srv_libre")];
    const conUno = avisosDeServicios({
      servicios, salas: [],
      profesionales: [doctor([SONRISA.id], ["srv_resina"]), doctor([SONRISA.id], [])],
    });
    expect(conUno.sinProfesional).toEqual([]);
    const sinNadie = avisosDeServicios({
      servicios, salas: [],
      // El único que no lo excluyó está inactivo.
      profesionales: [doctor([SONRISA.id], ["srv_resina", "srv_libre"]), doctor([SONRISA.id], [], false)],
    });
    expect(sinNadie.sinProfesional).toEqual(["srv_resina", "srv_libre"]);
  });

  it("079 TC3 un tipo sin sala activa en su lista sale en sinSala", () => {
    const r = avisosDeServicios({
      servicios: [
        servicio("srv_apagada", { salaIds: ["sala_2"] }),
        servicio("srv_viva", { salaIds: ["sala_1", "sala_2"] }),
        // Está en su lista, pero no tiene lo que exige.
        servicio("srv_rx", { salaIds: ["sala_1"], equipamientoRequerido: "Rayos X" }),
      ],
      profesionales: [doctor([])],
      salas: [sala("sala_1"), sala("sala_2", ["Rayos X"], false)],
    });
    expect(r.sinSala).toEqual(["srv_apagada", "srv_rx"]);
  });

  it("sin exclusiones, sin lista de salas y con alguien activo, los dos avisos de antes valen lo mismo", () => {
    const servicios = [
      servicio("srv_orto", { especialidad: ORTODONCIA }),
      servicio("srv_rx", { equipamientoRequerido: "Rayos X" }),
      servicio("srv_libre"),
    ];
    const profesionales = [doctor([SONRISA.id])];
    const r = avisosDeServicios({ servicios, profesionales, salas: [sala("sala_1"), sala("sala_2", ["rayos x"], false)] });
    expect(r.sinProfesional).toEqual(["srv_orto"]);
    expect(r.sinSala).toEqual(["srv_rx"]);
    // Sin ninguna sala, uno que no restringe dónde se hace sigue sin salir.
    expect(avisosDeServicios({ servicios, profesionales, salas: [] }).sinSala).toEqual(["srv_rx"]);
  });
});

describe("lo que acepta el cuerpo", () => {
  const nuevo = (extra: Record<string, unknown>) =>
    servicioCrearConCopiaSchema.safeParse({ nombre: "Sonrisa en resina", duracionMinutos: 60, ...extra });

  it("079 TC1 el precio se guarda en centavos y vacío es null", async () => {
    expect(nuevo({ precioCentavos: 2_500_000_000 }).success).toBe(true);
    expect(nuevo({ precioCentavos: null }).success).toBe(true);
    for (const precioCentavos of [-1, 1.5, "180", 100_000_000_001]) expect(nuevo({ precioCentavos }).success).toBe(false);

    const con = await crearServicio("org_1", { nombre: "Resina", duracionMinutos: 60, precioCentavos: 180_000_000 });
    expect(con).toMatchObject({ ok: true, servicio: { precioCentavos: 180_000_000 } });
    const sin = await crearServicio("org_1", { nombre: "Limpieza", duracionMinutos: 30 });
    expect(sin).toMatchObject({ ok: true, servicio: { precioCentavos: null, sesiones: null, salaIds: null, ocultoAlAgente: false } });
    expect(escritos("insert")[1]).toMatchObject({ precioCentavos: null, sesiones: null });

    await editarServicio("org_1", "srv_1", { precioCentavos: null });
    expect(escritos("update").at(-1)).toMatchObject({ precioCentavos: null });
    // Lo que no viene no se toca.
    await editarServicio("org_1", "srv_1", { nombre: "Otro" });
    expect(escritos("update").at(-1)).not.toHaveProperty("precioCentavos");
  });

  it("079 TC2 las sesiones admiten de 1 a 99 o vacío", async () => {
    for (const sesiones of [1, 99, null, undefined]) expect(nuevo({ sesiones }).success).toBe(true);
    for (const sesiones of [0, 100, 2.5]) expect(nuevo({ sesiones }).success).toBe(false);
    await editarServicio("org_1", "srv_1", { sesiones: 2 });
    expect(escritos("update").at(-1)).toMatchObject({ sesiones: 2 });
  });

  it("los consultorios no se repiten, y editar no copia exclusiones", () => {
    expect(nuevo({ salaIds: ["sala_1", "sala_1"] }).success).toBe(false);
    expect(nuevo({ salaIds: ["sala_1", "sala_2"] }).success).toBe(true);
    expect(servicioEditarSchema.parse({ sesiones: 3, copiarExclusionesDe: "srv_1" })).toEqual({ sesiones: 3 });
  });
});

const fila = (extra: Record<string, unknown> = {}) => ({
  id: "srv_1", nombre: "Resina", descripcion: null, duracionMinutos: 60, especialidadId: null, especialidadNombre: null,
  equipamientoRequerido: null, agendablePorAgente: true, predeterminado: false, activo: true, orden: 0,
  precioCentavos: null, sesiones: null, salaIds: null, ocultoAlAgente: false, ...extra,
});
const escritos = (op: "insert" | "update") => falsa.de(schema.servicio, op).map((e) => e.valores);

beforeEach(() => {
  falsa.reset();
  falsa.con(schema.servicio, [fila()]);
});

describe("079 § 2.1 — reglas al guardar", () => {
  it("079 TC3 un consultorio inactivo o de otra organización se rechaza", async () => {
    // La consulta solo devuelve las activas de la organización: falta la otra.
    falsa.con(schema.sala, [{ id: "sala_2" }]);
    expect(await editarServicio("org_1", "srv_1", { salaIds: ["sala_2", "sala_apagada"] })).toEqual({ ok: false, error: "sala_invalida" });
    expect(await crearServicio("org_1", { nombre: "Otro", duracionMinutos: 30, salaIds: ["sala_ajena"] }))
      .toEqual({ ok: false, error: "sala_invalida" });
    expect(falsa.escrituras).toEqual([]);
    expect((await editarServicio("org_1", "srv_1", { salaIds: ["sala_2"] })).ok).toBe(true);
    expect(escritos("update")).toEqual([expect.objectContaining({ salaIds: ["sala_2"] })]);
  });

  it("una lista vacía se guarda como «en cualquiera»", async () => {
    expect((await editarServicio("org_1", "srv_1", { salaIds: [] })).ok).toBe(true);
    expect(escritos("update")).toEqual([expect.objectContaining({ salaIds: null })]);
    expect(await crearServicio("org_1", { nombre: "Otro", duracionMinutos: 30, salaIds: [] }))
      .toMatchObject({ ok: true, servicio: { salaIds: null } });
  });

  it("079 TC4 ocultar al agente fuerza que lo agende el personal", async () => {
    expect((await editarServicio("org_1", "srv_1", { ocultoAlAgente: true })).ok).toBe(true);
    // Venga lo que venga en la misma petición.
    expect((await editarServicio("org_1", "srv_1", { ocultoAlAgente: true, agendablePorAgente: true })).ok).toBe(true);
    expect(escritos("update")).toEqual([
      expect.objectContaining({ ocultoAlAgente: true, agendablePorAgente: false }),
      expect.objectContaining({ ocultoAlAgente: true, agendablePorAgente: false }),
    ]);
    expect(await crearServicio("org_1", { nombre: "Otro", duracionMinutos: 30, ocultoAlAgente: true }))
      .toMatchObject({ ok: true, servicio: { ocultoAlAgente: true, agendablePorAgente: false } });
  });

  it("079 TC4 el tipo por defecto no se puede ocultar", async () => {
    const rechazo = { ok: false, error: "oculto_predeterminado" };
    falsa.con(schema.servicio, [fila({ predeterminado: true })]);
    expect(await editarServicio("org_1", "srv_1", { ocultoAlAgente: true })).toEqual(rechazo);
    falsa.con(schema.servicio, [fila({ ocultoAlAgente: true, agendablePorAgente: false })]);
    expect(await editarServicio("org_1", "srv_1", { predeterminado: true })).toEqual(rechazo);
    expect(await crearServicio("org_1", { nombre: "Otro", duracionMinutos: 30, ocultoAlAgente: true, predeterminado: true }))
      .toEqual(rechazo);
    expect(falsa.escrituras).toEqual([]);
    // Y si la base lo ataja porque alguien lo cambió a la vez, dice lo mismo.
    falsa.con(schema.servicio, [fila()]);
    falsa.fallos.update.push(Object.assign(new Error("check"), { code: "23514", constraint_name: "servicio_oculto_ck" }));
    expect(await editarServicio("org_1", "srv_1", { ocultoAlAgente: true })).toEqual(rechazo);
  });

  it("dejar que el agente agende uno oculto exige mostrarlo en la misma petición", async () => {
    falsa.con(schema.servicio, [fila({ ocultoAlAgente: true, agendablePorAgente: false })]);
    expect(await editarServicio("org_1", "srv_1", { agendablePorAgente: true })).toEqual({ ok: false, error: "oculto_al_agente" });
    expect(falsa.escrituras).toEqual([]);
    expect((await editarServicio("org_1", "srv_1", { ocultoAlAgente: false, agendablePorAgente: true })).ok).toBe(true);
    expect(escritos("update")).toEqual([expect.objectContaining({ ocultoAlAgente: false, agendablePorAgente: true })]);
  });

  it("079 TC5 duplicar copia las exclusiones del original", async () => {
    falsa.con(schema.profesionalServicioExcluido, [{ profesionalId: "prof_2" }, { profesionalId: "prof_3" }]);
    const r = await crearServicio("org_1", { nombre: "Resina (copia)", duracionMinutos: 60, copiarExclusionesDe: "srv_1" });
    expect(r.ok).toBe(true);
    const id = r.ok ? r.servicio.id : "";
    expect(id).not.toBe("srv_1");
    expect(falsa.de(schema.profesionalServicioExcluido, "insert").map((e) => e.valores)).toEqual([[
      { organizationId: "org_1", profesionalId: "prof_2", servicioId: id },
      { organizationId: "org_1", profesionalId: "prof_3", servicioId: id },
    ]]);
  });

  it("duplicar uno que nadie excluyó no escribe exclusiones; uno que no existe se rechaza", async () => {
    const copia = { nombre: "Resina (copia)", duracionMinutos: 60, copiarExclusionesDe: "srv_1" };
    expect((await crearServicio("org_1", copia)).ok).toBe(true);
    expect(falsa.de(schema.profesionalServicioExcluido)).toEqual([]);
    falsa.con(schema.servicio, []);
    expect(await crearServicio("org_1", copia)).toEqual({ ok: false, error: "servicio_invalido" });
    expect(escritos("insert")).toHaveLength(1);
  });
});
