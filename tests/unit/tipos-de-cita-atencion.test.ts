import { describe, expect, it } from "vitest";
import {
  agruparPorEspecialidad,
  atiendeServicio,
  profesionalesDelServicio,
  salaAdmiteServicio,
} from "@/lib/agenda-profesionales";

/**
 * 079 T05 — «Quién atiende qué» y «dónde se hace», en funciones puras: las usan
 * el motor, las rutas y las pantallas, para que se decida en un solo lugar.
 */

const SONRISA = { id: "esp_sonrisa", nombre: "Diseño de sonrisa" };
const ORTODONCIA = { id: "esp_orto", nombre: "Ortodoncia" };
const GENERAL = { id: "esp_general", nombre: "Odontología general" };

const tipo = (id: string, especialidad: { id: string; nombre: string } | null) => ({ id, especialidad });

describe("agruparPorEspecialidad", () => {
  it("079 ES1 los tipos se agrupan por especialidad y los sin especialidad van al final", () => {
    const resina = tipo("srv_resina", SONRISA);
    const porcelana = tipo("srv_porcelana", SONRISA);
    const brackets = tipo("srv_brackets", ORTODONCIA);
    const valoracion = tipo("srv_valoracion", null);
    expect(agruparPorEspecialidad([valoracion, porcelana, brackets, resina], [ORTODONCIA, SONRISA])).toEqual([
      { especialidad: SONRISA, servicios: [porcelana, resina] },
      { especialidad: ORTODONCIA, servicios: [brackets] },
      { especialidad: null, servicios: [valoracion] },
    ]);
  });

  it("079 ES2 una especialidad sin tipos sale como grupo vacío", () => {
    expect(agruparPorEspecialidad([], [SONRISA])).toEqual([{ especialidad: SONRISA, servicios: [] }]);
    // Y sin tipos sueltos no hay grupo «Sin especialidad».
    expect(agruparPorEspecialidad([], [])).toEqual([]);
  });

  it("un tipo cuya especialidad no está en la lista cae en «Sin especialidad», no desaparece", () => {
    const suelto = tipo("srv_x", GENERAL);
    expect(agruparPorEspecialidad([suelto], [SONRISA])).toEqual([
      { especialidad: SONRISA, servicios: [] },
      { especialidad: null, servicios: [suelto] },
    ]);
  });
});

describe("atiendeServicio", () => {
  const resina = { id: "srv_resina", especialidadId: SONRISA.id };
  const libre = { id: "srv_libre", especialidadId: null };

  it("079 ES3 un tipo sin especialidad lo atiende cualquiera", () => {
    expect(atiendeServicio({ especialidadIds: [] }, libre)).toBe(true);
    expect(atiendeServicio({ especialidadIds: [ORTODONCIA.id], serviciosExcluidos: [] }, libre)).toBe(true);
  });

  it("079 ES4 un doctor atiende todos los tipos de sus especialidades", () => {
    const ruiz = { especialidadIds: [GENERAL.id, SONRISA.id] };
    expect(atiendeServicio(ruiz, resina)).toBe(true);
    expect(atiendeServicio(ruiz, { id: "srv_nuevo", especialidadId: SONRISA.id })).toBe(true);
    expect(atiendeServicio(ruiz, { id: "srv_brackets", especialidadId: ORTODONCIA.id })).toBe(false);
  });

  it("079 ES5 un tipo excluido no lo atiende aunque tenga la especialidad", () => {
    const ruiz = { especialidadIds: [SONRISA.id], serviciosExcluidos: ["srv_resina"] };
    expect(atiendeServicio(ruiz, resina)).toBe(false);
    expect(atiendeServicio(ruiz, { id: "srv_porcelana", especialidadId: SONRISA.id })).toBe(true);
  });

  it("la exclusión vale también para un tipo sin especialidad", () => {
    expect(atiendeServicio({ especialidadIds: [SONRISA.id], serviciosExcluidos: ["srv_libre"] }, libre)).toBe(false);
  });
});

describe("salaAdmiteServicio", () => {
  it("079 TC3 la sala debe cumplir lista y equipamiento", () => {
    const conRayos = { id: "sala_l1", equipamiento: ["Rayos X  panorámico"] };
    const sinNada = { id: "sala_c1", equipamiento: [] };
    const exige = "rayos x panorámico";
    // Sin lista ni equipamiento, cualquiera; `salaIds` ausente es lo mismo que null.
    expect(salaAdmiteServicio(sinNada, { equipamientoRequerido: null })).toBe(true);
    expect(salaAdmiteServicio(sinNada, { salaIds: null, equipamientoRequerido: null })).toBe(true);
    // Solo la lista.
    expect(salaAdmiteServicio(sinNada, { salaIds: ["sala_c1"], equipamientoRequerido: null })).toBe(true);
    expect(salaAdmiteServicio(conRayos, { salaIds: ["sala_c1"], equipamientoRequerido: null })).toBe(false);
    // Solo el equipamiento, comparado sin mayúsculas ni espacios de más.
    expect(salaAdmiteServicio(conRayos, { equipamientoRequerido: exige })).toBe(true);
    expect(salaAdmiteServicio(sinNada, { equipamientoRequerido: exige })).toBe(false);
    // Las dos cosas a la vez: cumplir una no basta.
    expect(salaAdmiteServicio(conRayos, { salaIds: ["sala_l1"], equipamientoRequerido: exige })).toBe(true);
    expect(salaAdmiteServicio(sinNada, { salaIds: ["sala_c1"], equipamientoRequerido: exige })).toBe(false);
    expect(salaAdmiteServicio(conRayos, { salaIds: ["sala_c1"], equipamientoRequerido: exige })).toBe(false);
  });
});

describe("profesionalesDelServicio", () => {
  const doctor = (
    id: string,
    orden: number,
    especialidades: { id: string; orden?: number }[],
    extra: { activo?: boolean; serviciosExcluidos?: string[] } = {}
  ) => ({ id, orden, activo: true, especialidades, ...extra });

  const resina = { id: "srv_resina", especialidad: { id: SONRISA.id } };
  const libre = { id: "srv_libre", especialidad: null };

  it("ordena por el lugar en la especialidad del tipo y, si el tipo no tiene, por el general", () => {
    const ruiz = doctor("prof_ruiz", 1, [{ id: SONRISA.id, orden: 2 }]);
    const gomez = doctor("prof_gomez", 2, [{ id: SONRISA.id, orden: 1 }]);
    expect(profesionalesDelServicio(resina, [ruiz, gomez])).toEqual(["prof_gomez", "prof_ruiz"]);
    expect(profesionalesDelServicio(libre, [gomez, ruiz])).toEqual(["prof_ruiz", "prof_gomez"]);
  });

  it("sin orden en el enlace vale el general, y un empate lo rompe el id", () => {
    const b = doctor("prof_b", 1, [{ id: SONRISA.id }]);
    const a = doctor("prof_a", 1, [{ id: SONRISA.id }]);
    const primero = doctor("prof_z", 0, [{ id: SONRISA.id }]);
    expect(profesionalesDelServicio(resina, [b, a, primero])).toEqual(["prof_z", "prof_a", "prof_b"]);
  });

  it("un inactivo nunca sale, ni quien no tiene la especialidad, ni quien lo excluyó", () => {
    const lista = [
      doctor("prof_inactivo", 0, [{ id: SONRISA.id, orden: 0 }], { activo: false }),
      doctor("prof_orto", 1, [{ id: ORTODONCIA.id, orden: 1 }]),
      doctor("prof_excluye", 2, [{ id: SONRISA.id, orden: 1 }], { serviciosExcluidos: ["srv_resina"] }),
      doctor("prof_si", 3, [{ id: SONRISA.id, orden: 2 }]),
    ];
    expect(profesionalesDelServicio(resina, lista)).toEqual(["prof_si"]);
    expect(profesionalesDelServicio(libre, lista)).toEqual(["prof_orto", "prof_excluye", "prof_si"]);
  });
});
