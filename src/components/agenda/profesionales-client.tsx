"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialogo, pedir } from "@/components/agenda/catalogo-ui";
import { OrdenEspecialidad } from "@/components/agenda/orden-especialidad";
import { useVocabulario } from "@/components/vocabulario";
import {
  avisoDeCuentaDeInactivo,
  cuentasParaVincular,
  type EspecialidadDto,
  type ProfesionalDto,
  type ReglaProfesional,
  type ServicioDto,
} from "@/lib/agenda-profesionales";
import type { MiembroEquipo } from "@/lib/equipo";
import { enFrase } from "@/lib/vocabulario";
import { cn } from "@/lib/utils";

/**
 * 075 · C1 — Ajustes → Doctores. Las palabras («Doctor», «Doctores»…) salen
 * del vocabulario del negocio. Crear y editar abren el mismo diálogo; la lista
 * se vuelve a pedir tras cada cambio, sin recargar la página.
 */

type Formulario = { modo: "crear" } | { modo: "editar"; profesional: ProfesionalDto } | null;

/** Una baja que el servidor frenó porque quedan citas por venir (`409 con_citas`). */
type BajaConCitas = { profesional: ProfesionalDto; citas: number };

function FormularioProfesional({
  profesional,
  servicio,
  existente,
  especialidades,
  servicios,
  puedeVincular,
  cuentas,
  errorCuentas,
  alCrearEspecialidad,
  alGuardar,
  alCancelar,
}: {
  profesional: { uno: string };
  servicio: { varios: string };
  existente: ProfesionalDto | null;
  especialidades: EspecialidadDto[];
  /** 079 — Los activos: debajo de cada especialidad marcada se elige lo que no hace. */
  servicios: ServicioDto[];
  /** Solo el propietario vincula la cuenta (el servidor lo exige: `equipo.editar`). */
  puedeVincular: boolean;
  /** Las cuentas de rol profesional que se pueden vincular a este. */
  cuentas: { id: string; name: string }[];
  errorCuentas: string | null;
  alCrearEspecialidad: (e: EspecialidadDto) => void;
  alGuardar: () => void;
  alCancelar: () => void;
}) {
  const [nombre, setNombre] = useState(existente?.nombre ?? "");
  const [marcadas, setMarcadas] = useState<Set<string>>(
    () => new Set(existente?.especialidades.map((e) => e.id) ?? [])
  );
  // 079 — Lo que NO atiende. Se manda entero: también lo de especialidades sin
  // marcar y lo desactivado, que siguen excluidos si vuelven.
  const [excluidos, setExcluidos] = useState<Set<string>>(() => new Set(existente?.serviciosExcluidos ?? []));
  const [orden, setOrden] = useState(existente ? String(existente.orden) : "");
  const cuentaInicial = existente?.cuenta?.memberId ?? "";
  const [cuenta, setCuenta] = useState(cuentaInicial);
  const [otra, setOtra] = useState("");
  const [creandoEspecialidad, setCreandoEspecialidad] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const con = (previas: Set<string>, id: string, valor: boolean) => {
    const siguientes = new Set(previas);
    if (valor) siguientes.add(id);
    else siguientes.delete(id);
    return siguientes;
  };
  const marcar = (id: string, valor: boolean) => setMarcadas((previas) => con(previas, id, valor));
  const atender = (servicioId: string, valor: boolean) => setExcluidos((previos) => con(previos, servicioId, !valor));

  async function agregarEspecialidad() {
    const texto = otra.trim();
    if (!texto) return;
    setCreandoEspecialidad(true);
    setError(null);
    const r = await pedir<{ especialidad: EspecialidadDto }>(
      "/api/agenda/especialidades",
      "POST",
      { nombre: texto },
      "No se pudo agregar la especialidad"
    );
    setCreandoEspecialidad(false);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    alCrearEspecialidad(r.json.especialidad);
    marcar(r.json.especialidad.id, true);
    setOtra("");
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    const cuerpo = {
      nombre: nombre.trim(),
      especialidadIds: [...marcadas],
      serviciosExcluidos: [...excluidos],
      ...(orden.trim() !== "" ? { orden: Number(orden) } : {}),
      // Solo el propietario manda la cuenta, y al editar solo si cambió: un
      // supervisor que guarda no toca el vínculo (y el servidor le diría 403).
      ...(puedeVincular && (!existente || cuenta !== cuentaInicial) ? { memberId: cuenta || null } : {}),
    };
    const r = existente
      ? await pedir(`/api/agenda/profesionales/${encodeURIComponent(existente.id)}`, "PATCH", cuerpo, "No se pudo guardar")
      : await pedir("/api/agenda/profesionales", "POST", cuerpo, "No se pudo guardar");
    setGuardando(false);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    alGuardar();
  }

  /** Lo que trae una especialidad, o lo que no tiene ninguna (`null`). */
  const tiposDe = (especialidadId: string | null) =>
    servicios.filter((s) => (s.especialidad?.id ?? null) === especialidadId);
  const sinEspecialidad = tiposDe(null);
  const casillas = (grupo: string, suyos: ServicioDto[]) => (
    <ul className="mt-1 space-y-1">
      {suyos.map((s) => (
        <li key={s.id}>
          <label className="flex items-center gap-2 text-sm text-text-2">
            <input
              type="checkbox"
              className="size-4 accent-[var(--brand)]"
              aria-label={`${grupo}: ${s.nombre}`}
              disabled={guardando}
              checked={!excluidos.has(s.id)}
              onChange={(ev) => atender(s.id, ev.target.checked)}
            />
            {s.nombre}
          </label>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      <h3 className="mb-4 font-semibold">
        {existente ? `Editar ${enFrase(profesional.uno)}` : `Agregar ${enFrase(profesional.uno)}`}
      </h3>
      <form className="space-y-4" onSubmit={guardar}>
        <div className="space-y-1.5">
          <Label htmlFor="profesional-nombre">Nombre</Label>
          <Input
            id="profesional-nombre"
            required
            maxLength={80}
            disabled={guardando}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Especialidades</legend>
          <p className="text-xs text-text-3">Atiende todo lo de sus especialidades. Desmarca lo que no hace.</p>
          {especialidades.length === 0 ? (
            <p className="text-sm text-text-3">Todavía no hay especialidades.</p>
          ) : (
            <ul className="space-y-1.5">
              {especialidades.map((e) => (
                <li key={e.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--brand)]"
                      disabled={guardando}
                      checked={marcadas.has(e.id)}
                      onChange={(ev) => marcar(e.id, ev.target.checked)}
                    />
                    {e.nombre}
                  </label>
                  {marcadas.has(e.id) && (
                    <div className="ml-6">
                      {tiposDe(e.id).length ? (
                        casillas(e.nombre, tiposDe(e.id))
                      ) : (
                        <p className="mt-0.5 text-xs text-text-3">{`Todavía no tiene ${enFrase(servicio.varios)}.`}</p>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {sinEspecialidad.length > 0 && (
            <div className="text-sm">
              <p>Sin especialidad</p>
              <div className="ml-6">{casillas("Sin especialidad", sinEspecialidad)}</div>
            </div>
          )}
          <div className="space-y-1.5 pt-1">
            <Label htmlFor="profesional-otra-especialidad">Otra especialidad</Label>
            <div className="flex gap-2">
              <Input
                id="profesional-otra-especialidad"
                maxLength={80}
                disabled={guardando || creandoEspecialidad}
                value={otra}
                onChange={(e) => setOtra(e.target.value)}
                onKeyDown={(e) => {
                  // Enter aquí agrega la especialidad; no envía el formulario.
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void agregarEspecialidad();
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                aria-label="Agregar especialidad"
                disabled={guardando || creandoEspecialidad || !otra.trim()}
                onClick={() => void agregarEspecialidad()}
              >
                Agregar
              </Button>
            </div>
          </div>
        </fieldset>

        <div className="space-y-1.5">
          {puedeVincular ? (
            <>
              <Label htmlFor="profesional-cuenta">Cuenta de acceso</Label>
              <select
                id="profesional-cuenta"
                className="block h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                disabled={guardando}
                value={cuenta}
                onChange={(e) => setCuenta(e.target.value)}
              >
                <option value="">Sin cuenta</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <p className="text-xs text-text-3">
                {`Crea la cuenta en Equipo con el rol ${profesional.uno}.`}
              </p>
              {errorCuentas && (
                <p role="alert" className="text-xs text-destructive">{errorCuentas}</p>
              )}
            </>
          ) : (
            <>
              <p className="text-sm font-medium">Cuenta de acceso</p>
              <p className="text-sm">{existente?.cuenta ? existente.cuenta.nombre : "Sin cuenta"}</p>
              <p className="text-xs text-text-3">La cuenta la vincula el propietario.</p>
            </>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profesional-orden">Orden</Label>
          <Input
            id="profesional-orden"
            type="number"
            min={0}
            max={999}
            step={1}
            disabled={guardando}
            aria-describedby="profesional-orden-ayuda"
            value={orden}
            onChange={(e) => setOrden(e.target.value)}
          />
          <p id="profesional-orden-ayuda" className="text-xs text-text-3">
            {`Lugar en la lista y en los ${enFrase(servicio.varios)} sin especialidad. El orden dentro de cada especialidad está en «A quién se ofrece primero».`}
          </p>
        </div>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={guardando} onClick={alCancelar}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || !nombre.trim()}>
            {guardando ? "Guardando…" : existente ? "Guardar" : "Agregar"}
          </Button>
        </div>
      </form>
    </>
  );
}

export function ProfesionalesClient({
  puedeVincular = false,
  regla,
}: {
  puedeVincular?: boolean;
  /** 079 — La regla vigente de a quién se ofrece una hora (Ajustes → Agenda). */
  regla: ReglaProfesional;
}) {
  const { profesional, servicio } = useVocabulario();
  const [lista, setLista] = useState<ProfesionalDto[] | null>(null);
  const [especialidades, setEspecialidades] = useState<EspecialidadDto[]>([]);
  const [servicios, setServicios] = useState<ServicioDto[]>([]);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<Formulario>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [baja, setBaja] = useState<BajaConCitas | null>(null);
  const [errorBaja, setErrorBaja] = useState<string | null>(null);
  // Las cuentas de equipo, solo para quien vincula: un supervisor no recibe
  // las de otras sedes ni las de un profesional (no tiene sedes), así que ni se piden.
  const [miembros, setMiembros] = useState<MiembroEquipo[]>([]);
  const [errorCuentas, setErrorCuentas] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const [profesionales, especialidadesR, serviciosR] = await Promise.all([
      pedir<{ profesionales: ProfesionalDto[] }>("/api/agenda/profesionales?todos=1", "GET", undefined, `No se pudieron cargar los ${enFrase(profesional.varios)}`),
      pedir<{ especialidades: EspecialidadDto[] }>("/api/agenda/especialidades", "GET", undefined, "No se pudieron cargar las especialidades"),
      pedir<{ servicios: ServicioDto[] }>("/api/agenda/servicios", "GET", undefined, `No se pudieron cargar los ${enFrase(servicio.varios)}`),
    ]);
    if (!profesionales.ok) return setErrorCarga(profesionales.message);
    if (!especialidadesR.ok) return setErrorCarga(especialidadesR.message);
    if (!serviciosR.ok) return setErrorCarga(serviciosR.message);
    setErrorCarga(null);
    setLista(profesionales.json.profesionales);
    setEspecialidades(especialidadesR.json.especialidades);
    setServicios(serviciosR.json.servicios);
    if (puedeVincular) {
      const equipo = await pedir<{ members: MiembroEquipo[] }>(
        "/api/settings/team", "GET", undefined, "No se pudieron cargar las cuentas del equipo"
      );
      setMiembros(equipo.ok ? equipo.json.members : []);
      setErrorCuentas(equipo.ok ? null : equipo.message);
    }
  }, [profesional.varios, servicio.varios, puedeVincular]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  /** Desactiva o activa. `confirmar` repite la baja que pidió confirmación. */
  async function cambiarEstado(p: ProfesionalDto, activo: boolean, confirmar = false) {
    setCambiando(p.id);
    setErrorAccion(null);
    setErrorBaja(null);
    const r = await pedir(
      `/api/agenda/profesionales/${encodeURIComponent(p.id)}`,
      "PATCH",
      { activo, ...(confirmar ? { confirmarConCitas: true } : {}) },
      activo ? "No se pudo activar" : "No se pudo desactivar"
    );
    setCambiando(null);
    if (r.ok) {
      setBaja(null);
      await cargar();
      return;
    }
    if (!activo && !confirmar && r.status === 409 && r.code === "con_citas") {
      const citas = Number(r.json?.citas);
      setBaja({ profesional: p, citas: Number.isFinite(citas) ? citas : 0 });
      return;
    }
    // Con el diálogo abierto el error se ve ahí; si no, sobre la lista.
    if (confirmar) setErrorBaja(r.message);
    else setErrorAccion(r.message);
  }

  const botonAgregar = (
    <Button type="button" onClick={() => setFormulario({ modo: "crear" })}>
      {`Agregar ${enFrase(profesional.uno)}`}
    </Button>
  );

  function cuerpo() {
    if (errorCarga && !lista) {
      return (
        <div role="alert" className="space-y-3 rounded-lg border bg-card p-4 text-sm">
          <p className="text-destructive">{errorCarga}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>
            Reintentar
          </Button>
        </div>
      );
    }
    if (!lista) return <p className="text-sm text-text-3">Cargando…</p>;
    if (lista.length === 0) {
      return (
        <EmptyState
          icon={UserRound}
          title={`Todavía no hay ${enFrase(profesional.varios)}`}
          description={`Pulsa «Agregar ${enFrase(profesional.uno)}» para empezar.`}
          action={botonAgregar}
          className="rounded-lg border border-dashed"
        />
      );
    }
    return (
      <div className="relative overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[40rem] text-left text-sm">
          <thead className="border-b text-xs text-text-3">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Orden</th>
              <th scope="col" className="px-3 py-2 font-medium">Nombre</th>
              <th scope="col" className="px-3 py-2 font-medium">Especialidades</th>
              <th scope="col" className="px-3 py-2 font-medium">Sedes</th>
              <th scope="col" className="px-3 py-2 font-medium">Cuenta</th>
              <th scope="col" className="px-3 py-2 font-medium">Estado</th>
              <th scope="col" className="px-3 py-2"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {lista.map((p) => (
              <tr key={p.id} aria-label={p.nombre} className={cn("align-top", !p.activo && "opacity-60")}>
                <td className="px-3 py-2.5 tabular-nums">{p.orden}</td>
                <th scope="row" className="px-3 py-2.5 font-medium">{p.nombre}</th>
                <td className="px-3 py-2.5">
                  {p.especialidades.length ? (
                    <span className="flex flex-wrap gap-1">
                      {p.especialidades.map((e) => (
                        <Badge key={e.id} variant="secondary">{e.nombre}</Badge>
                      ))}
                    </span>
                  ) : (
                    <span className="text-text-3">—</span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  {p.sedes.length ? p.sedes.map((s) => s.nombre).join(", ") : <span className="text-text-3">—</span>}
                </td>
                <td className="px-3 py-2.5">
                  {p.cuenta ? p.cuenta.nombre : <span className="text-text-3">Sin cuenta</span>}
                  {avisoDeCuentaDeInactivo(p) && (
                    <p className="mt-1 max-w-[16rem] text-xs text-text-3">
                      {avisoDeCuentaDeInactivo(p)}{" "}
                      <Link href="/settings/team" className="font-semibold text-brand-text underline-offset-2 hover:underline">
                        Ir a Equipo
                      </Link>
                    </p>
                  )}
                </td>
                <td className="px-3 py-2.5">{p.activo ? "Activo" : "Inactivo"}</td>
                <td className="px-3 py-2.5">
                  <span className="flex flex-wrap justify-end gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setFormulario({ modo: "editar", profesional: p })}>
                      Editar
                    </Button>
                    <Link
                      href={`/bookings/disponibilidad?profesional=${encodeURIComponent(p.id)}`}
                      className="inline-flex h-8 items-center rounded-full border border-border-strong px-3 text-xs font-semibold hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      Disponibilidad
                    </Link>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={cambiando === p.id}
                      onClick={() => void cambiarEstado(p, !p.activo)}
                    >
                      {p.activo ? "Desactivar" : "Activar"}
                    </Button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <section className="min-w-0 max-w-4xl space-y-4" aria-labelledby="profesionales-titulo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="profesionales-titulo" className="text-lg font-semibold">{profesional.varios}</h3>
        {lista && lista.length > 0 && botonAgregar}
      </div>
      {errorCarga && lista && (
        <p role="alert" className="text-sm text-destructive">
          {errorCarga}
        </p>
      )}
      {errorAccion && (
        <p role="alert" className="text-sm text-destructive">
          {errorAccion}
        </p>
      )}
      {cuerpo()}
      {lista && (
        <OrdenEspecialidad regla={regla} especialidades={especialidades} profesionales={lista} alGuardar={cargar} />
      )}

      <Dialogo
        abierto={baja !== null}
        nombre={baja ? `Desactivar ${baja.profesional.nombre}` : "Desactivar"}
        onCerrar={() => setBaja(null)}
      >
        {baja && (
          <div className="space-y-4">
            <p className="text-sm">
              {`${baja.profesional.nombre} tiene ${baja.citas} ${baja.citas === 1 ? "cita" : "citas"} por venir. Deja de ofrecerse desde ya. Sus citas siguen en pie hasta que las pases a otro ${enFrase(profesional.uno)} o las canceles: las verás en Citas → Pendientes.`}
            </p>
            {errorBaja && (
              <p role="alert" className="text-sm text-destructive">
                {errorBaja}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" disabled={cambiando !== null} onClick={() => setBaja(null)}>
                Cancelar
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={cambiando !== null}
                onClick={() => void cambiarEstado(baja.profesional, false, true)}
              >
                {cambiando !== null ? "Desactivando…" : "Desactivar de todos modos"}
              </Button>
            </div>
          </div>
        )}
      </Dialogo>

      <Dialogo
        abierto={formulario !== null}
        nombre={
          formulario?.modo === "editar"
            ? `Editar ${formulario.profesional.nombre}`
            : `Agregar ${enFrase(profesional.uno)}`
        }
        onCerrar={() => setFormulario(null)}
      >
        {formulario && (
          <FormularioProfesional
            key={formulario.modo === "editar" ? formulario.profesional.id : "nuevo"}
            profesional={profesional}
            servicio={servicio}
            existente={formulario.modo === "editar" ? formulario.profesional : null}
            especialidades={especialidades}
            servicios={servicios}
            puedeVincular={puedeVincular}
            cuentas={cuentasParaVincular({
              miembros,
              profesionales: lista ?? [],
              actual: formulario.modo === "editar"
                ? { id: formulario.profesional.id, memberId: formulario.profesional.cuenta?.memberId ?? null }
                : null,
            })}
            errorCuentas={errorCuentas}
            alCrearEspecialidad={(e) =>
              setEspecialidades((previas) =>
                [...previas, e].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
              )
            }
            alGuardar={() => {
              setFormulario(null);
              void cargar();
            }}
            alCancelar={() => setFormulario(null)}
          />
        )}
      </Dialogo>
    </section>
  );
}
