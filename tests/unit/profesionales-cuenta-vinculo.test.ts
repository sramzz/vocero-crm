import { describe, expect, it } from "vitest";
import { cuentasParaVincular } from "@/lib/agenda-profesionales";
import type { MiembroEquipo } from "@/lib/equipo";

/**
 * 075 · T50c — A qué cuentas se puede vincular un profesional: solo las de rol
 * `profesional`, activas y que ningún otro profesional tenga ya.
 */

const miembros: MiembroEquipo[] = [
  { id: "m_owner", role: "owner", name: "Dueña", activo: true },
  { id: "m_op", role: "member", name: "Operadora", activo: true },
  { id: "m_ruiz", role: "profesional", name: "Ruiz", activo: true },
  { id: "m_gomez", role: "profesional", name: "Gómez", activo: true },
  { id: "m_perez", role: "profesional", name: "Pérez", activo: true },
  { id: "m_baja", role: "profesional", name: "Antigua", activo: false },
];

const profesionales = [
  { id: "prof_ruiz", cuenta: { memberId: "m_ruiz", nombre: "Ruiz" } },
  { id: "prof_gomez", cuenta: { memberId: "m_gomez", nombre: "Gómez" } },
  { id: "prof_sin", cuenta: null },
];

describe("075 C1 las cuentas que se pueden vincular", () => {
  it("un profesional nuevo: solo las cuentas profesional, activas y libres", () => {
    expect(cuentasParaVincular({ miembros, profesionales, actual: null }).map((c) => c.id)).toEqual(["m_perez"]);
  });

  it("al editar uno vinculado: su propia cuenta sigue en la lista, junto a las libres", () => {
    expect(
      cuentasParaVincular({ miembros, profesionales, actual: { id: "prof_ruiz", memberId: "m_ruiz" } }).map((c) => c.id)
    ).toEqual(["m_perez", "m_ruiz"]);
  });

  it("nunca ofrece a un propietario, un operador ni una cuenta desactivada", () => {
    const ids = cuentasParaVincular({ miembros, profesionales: [], actual: null }).map((c) => c.id);
    expect(ids).not.toContain("m_owner");
    expect(ids).not.toContain("m_op");
    expect(ids).not.toContain("m_baja");
    expect(ids).toEqual(["m_gomez", "m_perez", "m_ruiz"]);
  });

  it("sin cuentas profesional, la lista queda vacía (el diálogo solo ofrece «Sin cuenta»)", () => {
    expect(cuentasParaVincular({ miembros: miembros.slice(0, 2), profesionales, actual: null })).toEqual([]);
    expect(cuentasParaVincular({ miembros: [], profesionales: [], actual: null })).toEqual([]);
  });

  it("una cuenta vinculada a OTRO profesional no se ofrece aunque se esté editando a alguien más", () => {
    const ids = cuentasParaVincular({ miembros, profesionales, actual: { id: "prof_sin", memberId: null } }).map((c) => c.id);
    expect(ids).toEqual(["m_perez"]);
  });
});
