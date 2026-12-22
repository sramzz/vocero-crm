import { describe, expect, it } from "vitest";
import {
  FILTRO_BAJA,
  FILTRO_SIN,
  FILTRO_TODOS,
  filtrarPorProfesional,
  filtroVigente,
  opcionesDelFiltro,
} from "@/lib/filtro-citas-profesional";
import { VOCABULARIOS } from "@/lib/vocabulario";

/**
 * 075 T45 — El filtro por profesional de Semana, Mes y Lista (V2): qué
 * opciones ofrece y qué deja pasar. Se hace en el cliente, sobre las citas ya
 * cargadas: cambiar el filtro no vuelve a pedir nada.
 */

type C = Parameters<typeof filtrarPorProfesional>[0][number] & { id: string };
const RUIZ = { id: "pr_ruiz", nombre: "Dra. Ruiz", activo: true };
const GOMEZ = { id: "pr_gomez", nombre: "Dr. Gómez", activo: true };
const BAJA = { id: "pr_baja", nombre: "Dr. Baja", activo: false };
const c = (id: string, extra: Partial<C> = {}): C => ({
  id, kind: "session", profesional: RUIZ, sala: { id: "sl_c1" }, ...extra,
});

const RECURSOS = {
  modoProfesional: true as const,
  profesionales: [
    { id: "pr_ruiz", nombre: "Dra. Ruiz", especialidades: "" },
    { id: "pr_gomez", nombre: "Dr. Gómez", especialidades: "" },
  ],
  salas: [], franjas: [], avisosAutomaticos: false,
};

const CITAS = [
  c("bk_ruiz"),
  c("bk_gomez", { profesional: GOMEZ }),
  c("bk_sin", { profesional: null, sala: null }),
  c("bk_baja", { profesional: BAJA }),
  c("bk_aus_ruiz", { kind: "block", sala: null }),
  c("bk_aus_gomez", { kind: "block", profesional: GOMEZ, sala: null }),
  c("bk_cierre", { kind: "block", profesional: null, sala: null }),
  c("bk_sala_fuera", { kind: "block", profesional: null }),
];
const ids = (l: { id: string }[]) => l.map((x) => x.id);

describe("opcionesDelFiltro", () => {
  it("«Todos» y cada profesional activo, con las palabras del negocio", () => {
    const opciones = opcionesDelFiltro([c("a")], RECURSOS, VOCABULARIOS.clinica);
    expect(opciones).toEqual([
      { value: FILTRO_TODOS, label: "Todos" },
      { value: "pr_ruiz", label: "Dra. Ruiz" },
      { value: "pr_gomez", label: "Dr. Gómez" },
    ]);
  });

  it("«Sin doctor» solo aparece si alguna cita carga sin doctor (un cierre general no cuenta)", () => {
    expect(opcionesDelFiltro([c("a"), c("cierre", { kind: "block", profesional: null, sala: null })], RECURSOS, VOCABULARIOS.clinica).map((o) => o.label))
      .not.toContain("Sin doctor");
    const con = opcionesDelFiltro([c("a"), c("b", { profesional: null })], RECURSOS, VOCABULARIOS.clinica);
    expect(con.at(-1)).toEqual({ value: FILTRO_SIN, label: "Sin doctor" });
  });

  it("«Ya no atienden» solo aparece si alguna cita carga con un doctor dado de baja", () => {
    expect(opcionesDelFiltro([c("a")], RECURSOS, VOCABULARIOS.clinica).map((o) => o.value)).not.toContain(FILTRO_BAJA);
    const con = opcionesDelFiltro([c("a"), c("b", { profesional: BAJA })], RECURSOS, VOCABULARIOS.clinica);
    expect(con.at(-1)).toEqual({ value: FILTRO_BAJA, label: "Ya no atienden" });
  });

  it("con el vocabulario general dice «Sin profesional»", () => {
    const opciones = opcionesDelFiltro([c("a", { profesional: null })], RECURSOS, VOCABULARIOS.general);
    expect(opciones.at(-1)!.label).toBe("Sin profesional");
  });
});

describe("filtrarPorProfesional", () => {
  it("«Todos» deja pasar todo, sin copiar", () => {
    expect(filtrarPorProfesional(CITAS, FILTRO_TODOS)).toBe(CITAS);
  });

  it("075 V2 el filtro de doctor deja las citas de ese doctor, sus ausencias y los cierres generales", () => {
    expect(ids(filtrarPorProfesional(CITAS, "pr_ruiz"))).toEqual(["bk_ruiz", "bk_aus_ruiz", "bk_cierre"]);
    expect(ids(filtrarPorProfesional(CITAS, "pr_gomez"))).toEqual(["bk_gomez", "bk_aus_gomez", "bk_cierre"]);
  });

  it("«Sin doctor» deja solo las citas sin doctor (no los bloqueos)", () => {
    expect(ids(filtrarPorProfesional(CITAS, FILTRO_SIN))).toEqual(["bk_sin"]);
  });

  it("«Ya no atienden» deja solo las citas de un doctor dado de baja", () => {
    expect(ids(filtrarPorProfesional(CITAS, FILTRO_BAJA))).toEqual(["bk_baja"]);
  });
});

describe("filtroVigente", () => {
  it("un filtro que ya no está entre las opciones (cambió el rango) vuelve a «Todos»", () => {
    const opciones = opcionesDelFiltro([c("a")], RECURSOS, VOCABULARIOS.clinica);
    expect(filtroVigente(FILTRO_SIN, opciones)).toBe(FILTRO_TODOS);
    expect(filtroVigente("pr_ruiz", opciones)).toBe("pr_ruiz");
  });
});
