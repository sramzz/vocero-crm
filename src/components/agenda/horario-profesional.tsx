"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { pedir } from "@/components/agenda/catalogo-ui";
import { useVocabulario } from "@/components/vocabulario";
import { DIAS, ETIQUETA_DIA, type FranjaDto, type SolicitudDto } from "@/lib/agenda-profesionales";
import { enFrase } from "@/lib/vocabulario";
import { cn } from "@/lib/utils";

/**
 * 075 · D1–D4 — El editor del horario de un profesional (plan § 12, mockup K).
 * Una fila por día; en cada una sus franjas: `[inicio] a [fin]`, sede,
 * «Atiende» (todo o solo algunos tipos de cita) y «×». Un turno partido son
 * dos franjas del mismo día; trabajar en dos sedes, dos franjas con sede
 * distinta.
 */

type Sede = { id: string; nombre: string };
type Servicio = { id: string; nombre: string };
type FueraDelHorario = { dia: FranjaDto["dia"]; inicio: string; fin: string };

/** Lo que devuelve `GET /api/agenda/profesionales/{id}/franjas` (contrato § 2.3). */
type Horario = {
  profesional: { id: string; nombre: string };
  franjas: FranjaDto[];
  solicitud: SolicitudDto | null;
  fueraDelHorarioDelNegocio: FueraDelHorario[];
  timezone: string;
  puedo: "directo" | "propio";
};

/** Una franja en pantalla: lleva una clave propia para que quitar una no mueva los campos de las demás. */
type FilaFranja = FranjaDto & { clave: number };

const minuscula = (dia: FranjaDto["dia"]) => enFrase(ETIQUETA_DIA[dia]);

/** Por día y, dentro del día, por hora de inicio. */
function ordenar(franjas: FranjaDto[]): FranjaDto[] {
  return [...franjas].sort(
    (a, b) => DIAS.indexOf(a.dia) - DIAS.indexOf(b.dia) || a.inicio.localeCompare(b.inicio)
  );
}

/** «HH:mm» + horas, sin pasar de 23:55. */
function sumarHoras(hhmm: string, horas: number): string {
  const [h = 0, m = 0] = hhmm.split(":").map(Number);
  const total = Math.min(h * 60 + m + horas * 60, 23 * 60 + 55);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

const selectClase =
  "h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:cursor-not-allowed disabled:opacity-50";
const horaClase =
  "h-9 w-[6.5rem] rounded-md border border-input bg-background px-2 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:cursor-not-allowed disabled:opacity-50";

export function HorarioProfesional({ profesionalId }: { profesionalId: string }) {
  const { servicio } = useVocabulario();
  const [horario, setHorario] = useState<Horario | null>(null);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [servicios, setServicios] = useState<Servicio[]>([]);
  const [filas, setFilas] = useState<FilaFranja[]>([]);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const clave = useRef(0);

  const conClaves = useCallback((franjas: FranjaDto[]): FilaFranja[] => {
    return ordenar(franjas).map((f) => ({ ...f, clave: clave.current++ }));
  }, []);

  const cargar = useCallback(async () => {
    const base = `/api/agenda/profesionales/${encodeURIComponent(profesionalId)}/franjas`;
    const [h, s, sv] = await Promise.all([
      pedir<Horario>(base, "GET", undefined, "No se pudo cargar el horario"),
      pedir<{ sedes: Sede[] }>("/api/settings/sedes", "GET", undefined, "No se pudieron cargar las sedes"),
      pedir<{ servicios: Servicio[] }>("/api/agenda/servicios", "GET", undefined, `No se pudieron cargar los ${enFrase(servicio.varios)}`),
    ]);
    if (!h.ok) return setErrorCarga(h.message);
    if (!s.ok) return setErrorCarga(s.message);
    if (!sv.ok) return setErrorCarga(sv.message);
    setErrorCarga(null);
    setHorario(h.json);
    setSedes(s.json.sedes);
    setServicios(sv.json.servicios);
    // Un tipo de cita desactivado ya no se ofrece: no se muestra ni se vuelve a enviar.
    const activos = new Set(sv.json.servicios.map((x) => x.id));
    setFilas(
      conClaves(
        h.json.franjas.map((f) => ({
          ...f,
          servicioIds: f.servicioIds === null ? null : f.servicioIds.filter((id) => activos.has(id)),
        }))
      )
    );
  }, [profesionalId, servicio.varios, conClaves]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function cambiar(claveFila: number, cambio: Partial<FranjaDto>) {
    setFilas((previas) => previas.map((f) => (f.clave === claveFila ? { ...f, ...cambio } : f)));
  }

  function quitar(claveFila: number) {
    setFilas((previas) => previas.filter((f) => f.clave !== claveFila));
  }

  function agregar(dia: FranjaDto["dia"]) {
    setFilas((previas) => {
      const delDia = previas.filter((f) => f.dia === dia);
      const ultima = delDia[delDia.length - 1];
      const inicio = ultima ? ultima.fin : "08:00";
      const nueva: FilaFranja = {
        clave: clave.current++,
        dia,
        inicio,
        fin: sumarHoras(inicio, 4),
        sedeId: ultima?.sedeId ?? previas[previas.length - 1]?.sedeId ?? sedes[0]?.id ?? "",
        servicioIds: null,
      };
      return [...previas, nueva];
    });
  }

  function marcarServicio(claveFila: number, servicioId: string, marcado: boolean) {
    setFilas((previas) =>
      previas.map((f) => {
        if (f.clave !== claveFila) return f;
        const actuales = new Set(f.servicioIds ?? []);
        if (marcado) actuales.add(servicioId);
        else actuales.delete(servicioId);
        return { ...f, servicioIds: [...actuales] };
      })
    );
  }

  if (errorCarga && !horario) {
    return (
      <div role="alert" className="space-y-3 rounded-lg border bg-card p-4 text-sm">
        <p className="text-destructive">{errorCarga}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>
          Reintentar
        </Button>
      </div>
    );
  }
  if (!horario) return <p className="text-sm text-text-3">Cargando…</p>;

  // Con una sola sede el campo sobra; si una franja ya está en otra que quien edita no ve, se muestra.
  const mostrarSede = sedes.length > 1 || filas.some((f) => !sedes.some((s) => s.id === f.sedeId));

  return (
    <div className="space-y-4">
      {errorCarga && (
        <p role="alert" className="text-sm text-destructive">
          {errorCarga}
        </p>
      )}

      {horario.fueraDelHorarioDelNegocio.length > 0 && (
        <div role="status" className="rounded-lg border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
          <p className="font-medium">Hay horas fuera del horario de atención: no se ofrecerán.</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {horario.fueraDelHorarioDelNegocio.map((t) => (
              <li key={`${t.dia}-${t.inicio}-${t.fin}`}>
                {`${ETIQUETA_DIA[t.dia]} de ${t.inicio} a ${t.fin}`}
              </li>
            ))}
          </ul>
        </div>
      )}

      <section aria-labelledby="horario-semana" className="space-y-1 rounded-lg border bg-card p-4">
        <h4 id="horario-semana" className="mb-2 text-sm font-semibold">Horario de la semana</h4>
        <div className="divide-y">
          {DIAS.map((dia) => {
            const delDia = filas.filter((f) => f.dia === dia);
            return (
              <div
                key={dia}
                role="group"
                aria-label={ETIQUETA_DIA[dia]}
                className="grid gap-2 py-3 sm:grid-cols-[7rem_minmax(0,1fr)]"
              >
                <p className="text-sm font-medium sm:pt-2">{ETIQUETA_DIA[dia]}</p>
                <div className="min-w-0 space-y-2">
                  {delDia.length === 0 && <p className="text-sm text-text-3 sm:pt-2">No atiende</p>}
                  {delDia.map((f, i) => {
                    const nombre = `${ETIQUETA_DIA[dia]}, franja ${i + 1}`;
                    const soloAlgunos = f.servicioIds !== null;
                    return (
                      <div key={f.clave} role="group" aria-label={nombre} className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="time"
                            step={300}
                            aria-label={`${nombre}: inicio`}
                            className={horaClase}
                            value={f.inicio}
                            onChange={(e) => cambiar(f.clave, { inicio: e.target.value })}
                          />
                          <span aria-hidden className="text-text-3">a</span>
                          <input
                            type="time"
                            step={300}
                            aria-label={`${nombre}: fin`}
                            className={horaClase}
                            value={f.fin}
                            onChange={(e) => cambiar(f.clave, { fin: e.target.value })}
                          />
                          {mostrarSede && (
                            <select
                              aria-label={`${nombre}: sede`}
                              className={cn(selectClase, "max-w-[11rem]")}
                              value={f.sedeId}
                              onChange={(e) => cambiar(f.clave, { sedeId: e.target.value })}
                            >
                              {!sedes.some((s) => s.id === f.sedeId) && <option value={f.sedeId}>Otra sede</option>}
                              {sedes.map((s) => (
                                <option key={s.id} value={s.id}>{s.nombre}</option>
                              ))}
                            </select>
                          )}
                          <span className="flex items-center gap-1.5">
                            <span aria-hidden className="text-xs text-text-3">Atiende</span>
                            <select
                              aria-label={`${nombre}: Atiende`}
                              className={selectClase}
                              value={soloAlgunos ? "algunos" : "todo"}
                              onChange={(e) =>
                                cambiar(f.clave, { servicioIds: e.target.value === "algunos" ? [] : null })
                              }
                            >
                              <option value="todo">Todo</option>
                              <option value="algunos">Solo algunos…</option>
                            </select>
                          </span>
                          <button
                            type="button"
                            aria-label={`Quitar franja ${i + 1} del ${minuscula(dia)}`}
                            className="inline-flex size-9 items-center justify-center rounded-md text-lg text-text-3 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => quitar(f.clave)}
                          >
                            ×
                          </button>
                        </div>
                        {soloAlgunos && (
                          <div className="flex flex-wrap gap-x-4 gap-y-1 pl-0.5">
                            {servicios.length === 0 && (
                              <p className="text-xs text-text-3">{`Todavía no hay ${enFrase(servicio.varios)}.`}</p>
                            )}
                            {servicios.map((s) => (
                              <label key={s.id} className="flex items-center gap-1.5 text-sm">
                                <input
                                  type="checkbox"
                                  className="size-4 accent-[var(--brand)]"
                                  checked={(f.servicioIds ?? []).includes(s.id)}
                                  onChange={(e) => marcarServicio(f.clave, s.id, e.target.checked)}
                                />
                                {s.nombre}
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    aria-label={`+ otra franja del ${minuscula(dia)}`}
                    className="text-xs text-brand-text hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    onClick={() => agregar(dia)}
                  >
                    + otra franja
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
