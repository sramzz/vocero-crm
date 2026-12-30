"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pedir } from "@/components/agenda/catalogo-ui";
import {
  LIMITES_079,
  TEXTO_REGLA,
  type EspecialidadDto,
  type ProfesionalDto,
  type ReglaProfesional,
} from "@/lib/agenda-profesionales";

/**
 * 079 · PF3 y PF5 — «A quién se ofrece primero»: por cada especialidad, el
 * orden de quienes la atienden y, con la regla del porcentaje, el peso de cada
 * uno. Nada se guarda hasta «Guardar orden», y cada especialidad va por su lado.
 */

type Puesto = { id: string; nombre: string; peso: string };
type Aviso = { error: boolean; texto: string };

/** Quienes tienen esa especialidad y atienden, en el orden en que el motor los mira. */
function puestosDe(especialidadId: string, profesionales: ProfesionalDto[]): Puesto[] {
  return profesionales
    .flatMap((p) => {
      const suya = p.activo ? p.especialidades.find((e) => e.id === especialidadId) : undefined;
      return suya ? [{ id: p.id, nombre: p.nombre, orden: suya.orden, peso: String(suya.peso) }] : [];
    })
    .sort((a, b) => a.orden - b.orden || (a.id < b.id ? -1 : 1))
    .map(({ id, nombre, peso }) => ({ id, nombre, peso }));
}

const NOTA: Partial<Record<ReglaProfesional, string>> = {
  menos_citas: "Con esta regla el orden solo desempata.",
  azar: "Con esta regla el orden solo vale cuando no se conoce a la persona.",
};

function Bloque({
  especialidad,
  iniciales,
  conPesos,
  aviso,
  alGuardar,
}: {
  especialidad: EspecialidadDto;
  iniciales: Puesto[];
  /** Con la regla del porcentaje, cada uno lleva su peso. */
  conPesos: boolean;
  aviso: Aviso | null;
  /** Vuelve a pedir la lista y deja dicho cómo fue. */
  alGuardar: (aviso: Aviso, recargar: boolean) => Promise<void>;
}) {
  const [puestos, setPuestos] = useState(iniciales);
  const [guardando, setGuardando] = useState(false);
  const pesos = puestos.map((p) => Number(p.peso) || 0);
  const suma = pesos.reduce((a, b) => a + b, 0);
  const titulo = `orden-${especialidad.id}`;

  function mover(desde: number, hacia: number) {
    setPuestos((previos) => {
      const siguientes = [...previos];
      const [movido] = siguientes.splice(desde, 1);
      siguientes.splice(hacia, 0, movido!);
      return siguientes;
    });
  }

  async function guardar() {
    setGuardando(true);
    const r = await pedir(
      `/api/agenda/especialidades/${encodeURIComponent(especialidad.id)}/orden`,
      "PUT",
      { profesionales: puestos.map((p, i) => ({ profesionalId: p.id, ...(conPesos ? { peso: pesos[i] } : {}) })) },
      "No se pudo guardar el orden"
    );
    if (r.ok) await alGuardar({ error: false, texto: "Orden guardado" }, true);
    else if (r.code === "lista_desactualizada") {
      await alGuardar({ error: true, texto: "La lista cambió. Revísala y guarda otra vez." }, true);
    } else await alGuardar({ error: true, texto: r.message }, false);
    setGuardando(false);
  }

  return (
    <section
      data-testid="orden-especialidad"
      data-especialidad={especialidad.id}
      aria-labelledby={titulo}
      className="space-y-3 rounded-lg border bg-card p-3"
    >
      <h5 id={titulo} className="text-sm font-semibold">{especialidad.nombre}</h5>
      {puestos.length === 1 ? (
        <p className="text-sm text-text-2">{`Solo ${puestos[0]!.nombre} la atiende.`}</p>
      ) : (
        <>
          <ol className="divide-y rounded-md border">
            {puestos.map((p, i) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 basis-32 font-medium">{p.nombre}</span>
                {conPesos && (
                  <span className="flex items-center gap-2">
                    <Input
                      type="number"
                      min={LIMITES_079.peso.min}
                      max={LIMITES_079.peso.max}
                      step={1}
                      aria-label={`Peso de ${p.nombre} en ${especialidad.nombre}`}
                      disabled={guardando}
                      value={p.peso}
                      onChange={(e) =>
                        setPuestos((previos) => previos.map((x) => (x.id === p.id ? { ...x, peso: e.target.value } : x)))
                      }
                      className="h-8 w-20 tabular-nums"
                    />
                    <span className="w-14 text-xs tabular-nums text-text-3">
                      {suma > 0 ? `≈ ${Math.round((pesos[i]! * 100) / suma)} %` : "—"}
                    </span>
                  </span>
                )}
                <span className="flex gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Subir a ${p.nombre} en ${especialidad.nombre}`}
                    disabled={guardando || i === 0}
                    onClick={() => mover(i, i - 1)}
                  >
                    <ArrowUp className="size-4" aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Bajar a ${p.nombre} en ${especialidad.nombre}`}
                    disabled={guardando || i === puestos.length - 1}
                    onClick={() => mover(i, i + 1)}
                  >
                    <ArrowDown className="size-4" aria-hidden />
                  </Button>
                </span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={guardando || (conPesos && suma === 0)}
              onClick={() => void guardar()}
            >
              {guardando ? "Guardando…" : "Guardar orden"}
            </Button>
            {conPesos && suma === 0 && <span className="text-xs text-text-3">Pon al menos un peso mayor que 0.</span>}
          </div>
        </>
      )}
      {aviso && (
        <p role={aviso.error ? "alert" : "status"} className={aviso.error ? "text-sm text-destructive" : "text-sm text-brand-text"}>
          {aviso.texto}
        </p>
      )}
    </section>
  );
}

export function OrdenEspecialidad({
  regla,
  especialidades,
  profesionales,
  alGuardar,
}: {
  regla: ReglaProfesional;
  especialidades: EspecialidadDto[];
  profesionales: ProfesionalDto[];
  /** Vuelve a pedir la lista de profesionales. */
  alGuardar: () => Promise<void>;
}) {
  // Los avisos viven aquí: al recargar, cada bloque se vuelve a montar con lo guardado.
  const [avisos, setAvisos] = useState<Record<string, Aviso>>({});
  const bloques = especialidades
    .map((especialidad) => ({ especialidad, puestos: puestosDe(especialidad.id, profesionales) }))
    .filter((b) => b.puestos.length > 0);
  if (bloques.length === 0) return null;

  return (
    <section className="space-y-3 pt-2" aria-labelledby="orden-titulo">
      <div className="space-y-1">
        <h4 id="orden-titulo" className="font-semibold">A quién se ofrece primero</h4>
        <p className="text-sm text-text-2">
          {`Regla: ${TEXTO_REGLA[regla]}. Se cambia en `}
          <Link href="/settings/calendar" className="font-medium text-brand-text underline-offset-2 hover:underline">
            Ajustes → Agenda
          </Link>
          .
        </p>
        {NOTA[regla] && <p className="text-xs text-text-3">{NOTA[regla]}</p>}
      </div>
      {bloques.map(({ especialidad, puestos }) => (
        <Bloque
          key={`${especialidad.id} ${puestos.map((p) => `${p.id}:${p.peso}`).join(" ")}`}
          especialidad={especialidad}
          iniciales={puestos}
          conPesos={regla === "reparto"}
          aviso={avisos[especialidad.id] ?? null}
          alGuardar={async (aviso, recargar) => {
            if (recargar) await alGuardar();
            setAvisos((previos) => ({ ...previos, [especialidad.id]: aviso }));
          }}
        />
      ))}
    </section>
  );
}
