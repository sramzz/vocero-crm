import { describe, expect, it } from "vitest";
import type { SalaDto, ServicioDto } from "@/lib/agenda-profesionales";
import { avisosDeServicios } from "@/server/agenda/profesionales/servicios";

/**
 * 079 — El tipo de cita en el servidor: los avisos de la pantalla (T06).
 */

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
