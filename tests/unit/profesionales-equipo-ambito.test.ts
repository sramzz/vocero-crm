import { describe, expect, it } from "vitest";
import { ambitoCompleto, ambitoInicial } from "@/components/settings/selector-ambito";
import {
  etiquetaDeRolEnEquipo,
  rolesOfrecidos,
  sedesAlCambiarDeRol,
  type Sede,
} from "@/lib/equipo";

/**
 * 075 · T50b — El formulario de Equipo con el rol Profesional: qué roles se
 * ofrecen, cuándo un ámbito está completo y qué pasa con las sedes al cambiar
 * de rol. Todo función pura: el componente solo la pinta.
 */

const sedes: Sede[] = [
  { id: "sede_a", nombre: "Poblado", predeterminada: true },
  { id: "sede_b", nombre: "Laureles", predeterminada: false },
];

describe("075 C1 el ámbito completo", () => {
  it("un profesional sin sedes es válido (si no, el formulario nunca deja guardar)", () => {
    expect(ambitoCompleto({ role: "profesional", sedeIds: [] })).toBe(true);
  });

  it("los demás roles siguen igual: el propietario sin sedes sí; operador y supervisor sin sedes, no", () => {
    expect(ambitoCompleto({ role: "owner", sedeIds: [] })).toBe(true);
    expect(ambitoCompleto({ role: "member", sedeIds: [] })).toBe(false);
    expect(ambitoCompleto({ role: "supervisor", sedeIds: [] })).toBe(false);
    expect(ambitoCompleto({ role: "member", sedeIds: ["sede_a"] })).toBe(true);
    expect(ambitoCompleto({ role: "supervisor", sedeIds: ["sede_a", "sede_b"] })).toBe(true);
  });

  it("el alta nueva sigue empezando como operador de la sede predeterminada", () => {
    expect(ambitoInicial(sedes)).toEqual({ role: "member", sedeIds: ["sede_a"] });
  });
});

describe("075 C1 qué roles ofrece el selector", () => {
  it("sin la bandera: los tres de siempre, en el mismo orden", () => {
    expect(rolesOfrecidos(false)).toEqual(["owner", "supervisor", "member"]);
  });

  it("con la bandera: también Profesional, al final", () => {
    expect(rolesOfrecidos(true)).toEqual(["owner", "supervisor", "member", "profesional"]);
  });

  it("sin la bandera, una cuenta que ya es profesional conserva su opción (el selector no la muestra vacía)", () => {
    expect(rolesOfrecidos(false, "profesional")).toEqual(["owner", "supervisor", "member", "profesional"]);
    expect(rolesOfrecidos(false, "member")).toEqual(["owner", "supervisor", "member"]);
  });
});

describe("075 C1 las sedes al cambiar de rol", () => {
  it("a profesional: sin sedes (las suyas salen de su horario)", () => {
    expect(sedesAlCambiarDeRol("profesional", ["sede_a", "sede_b"], ["sede_a"])).toEqual([]);
  });

  it("de profesional a operador: la sede predeterminada, no una lista vacía", () => {
    expect(sedesAlCambiarDeRol("member", [], ["sede_a"])).toEqual(["sede_a"]);
  });

  it("lo de siempre: propietario sin sedes, operador una sola, supervisor las que tenía", () => {
    expect(sedesAlCambiarDeRol("owner", ["sede_a"], ["sede_a"])).toEqual([]);
    expect(sedesAlCambiarDeRol("member", ["sede_a", "sede_b"], ["sede_a"])).toEqual(["sede_a"]);
    expect(sedesAlCambiarDeRol("supervisor", ["sede_a", "sede_b"], ["sede_a"])).toEqual(["sede_a", "sede_b"]);
    expect(sedesAlCambiarDeRol("supervisor", [], ["sede_a"])).toEqual(["sede_a"]);
  });
});

describe("075 C1 la etiqueta del rol", () => {
  it("Profesional usa la palabra del negocio; los demás, su etiqueta fija", () => {
    expect(etiquetaDeRolEnEquipo("profesional", "Doctor")).toBe("Doctor");
    expect(etiquetaDeRolEnEquipo("profesional", "Profesional")).toBe("Profesional");
    expect(etiquetaDeRolEnEquipo("owner", "Doctor")).toBe("Propietario");
    expect(etiquetaDeRolEnEquipo("member", "Doctor")).toBe("Operador");
    expect(etiquetaDeRolEnEquipo("admin", "Doctor")).toBe("Administrador heredado");
    expect(etiquetaDeRolEnEquipo("raro", "Doctor")).toBe("Rol desconocido");
  });
});
