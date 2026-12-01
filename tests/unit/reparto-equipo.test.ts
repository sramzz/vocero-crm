import { describe, expect, it } from "vitest";
import { escogerResponsable, saldoTrasOportunidad, type Candidato } from "@/server/trabajo/reparto";

function candidato(memberId: string): Candidato {
  return { memberId, carga: 0, saldoMicro: 0, turnoIniciadoAt: new Date(0), ultimaAsignacionAt: null };
}

function repartir(candidatos: Candidato[], fecha: number, cupo = 6, preferido?: string) {
  const elegido = escogerResponsable(candidatos, cupo, true, preferido);
  if (!elegido) throw new Error("La prueba necesita una persona con cupo");
  candidatos.forEach((c, indice) => {
    c.saldoMicro = saldoTrasOportunidad(c.saldoMicro, indice, candidatos.length, c === elegido);
  });
  elegido.carga++;
  elegido.ultimaAsignacionAt = new Date(fecha);
  return elegido.memberId;
}

describe("reparto por sede", () => {
  it("balancea seis altas entre dos personas en línea", () => {
    const integrantes = [candidato("ana"), candidato("luis")];
    const asignaciones = Array.from({ length: 6 }, (_, i) => repartir(integrantes, i + 1));
    expect(asignaciones).toEqual(["ana", "luis", "ana", "luis", "ana", "luis"]);
    expect(integrantes.map(({ saldoMicro }) => saldoMicro)).toEqual([0, 0]);
  });

  it("una persona al cupo conserva prioridad y una fuera de línea no acumula saldo", () => {
    const ana = { ...candidato("ana"), carga: 1 };
    const luis = candidato("luis");
    expect(repartir([ana, luis], 1, 1, "ana")).toBe("luis");
    expect(ana.saldoMicro).toBe(500_000);
    ana.carga = 0;
    expect(repartir([ana, luis], 2, 2)).toBe("ana");
    expect(ana.saldoMicro).toBe(0);
    luis.carga = 0;
    expect(repartir([luis], 3, 1, "ana")).toBe("luis");
    expect(ana.saldoMicro).toBe(0);
  });

  it("en compartido prioriza la menor carga y luego a quien lleva más sin alta", () => {
    const ana = { ...candidato("ana"), carga: 2, ultimaAsignacionAt: new Date(1) };
    const luis = { ...candidato("luis"), carga: 1, ultimaAsignacionAt: new Date(2) };
    expect(escogerResponsable([ana, luis], 3, false)?.memberId).toBe("luis");
    luis.carga = 2;
    expect(escogerResponsable([ana, luis], 3, false)?.memberId).toBe("ana");
    expect(escogerResponsable([ana, luis], 3, false, "luis")?.memberId).toBe("luis");
    expect(escogerResponsable([ana, luis], 2, false)).toBeNull();
  });
});
