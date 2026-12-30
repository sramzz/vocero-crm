"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ClipboardList } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialogo, pedir } from "@/components/agenda/catalogo-ui";
import { useVocabulario } from "@/components/vocabulario";
import {
  agruparPorEspecialidad,
  claveEquipamiento,
  LIMITES_075,
  LIMITES_079,
  textoSesiones,
  type EspecialidadDto,
  type ProfesionalDto,
  type SalaDto,
  type ServicioDto,
} from "@/lib/agenda-profesionales";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import { enFrase } from "@/lib/vocabulario";
import { cn } from "@/lib/utils";

/**
 * 075 · C3 — Ajustes → Tipos de cita: nombre, duración, la especialidad que
 * exige, el equipamiento que exige y si el agente puede agendarlo. Exactamente
 * uno es «Por defecto» (el que se agenda cuando no está claro). Crear y editar
 * abren el mismo diálogo.
 *
 * 079 — Se ven agrupados por especialidad: cada grupo dice quién lo atiende, y
 * los tipos sin especialidad van al final con su aviso. Las especialidades se
 * crean, se renombran y se borran desde aquí. Cada tipo guarda además su
 * precio, sus sesiones, en qué salas se hace y si el agente no debe verlo.
 */

type Formulario = { modo: "crear"; especialidadId: string } | { modo: "duplicar"; servicio: ServicioDto } | { modo: "editar"; servicio: ServicioDto } | null;

/** El precio guardado, como se escribe en el campo («1800000» o «1800000.50»). */
const precioEscrito = (centavos: number | null) =>
  centavos === null ? "" : centavos % 100 === 0 ? String(centavos / 100) : (centavos / 100).toFixed(2);

/** «Resina (copia)», sin pasarse del largo permitido: se recorta el nombre, no la marca. */
function nombreDeLaCopia(nombre: string) {
  const marca = " (copia)";
  return nombre.slice(0, LIMITES_075.nombre - marca.length).trimEnd() + marca;
}

function FormularioServicio({
  servicio,
  sala,
  salas,
  existente,
  original,
  especialidadInicial,
  especialidades,
  equipamientoConocido,
  alGuardar,
  alCancelar,
}: {
  servicio: { uno: string };
  sala: { uno: string };
  /** Las activas: entre ellas se elige dónde se hace. */
  salas: SalaDto[];
  existente: ServicioDto | null;
  /** Al duplicar: de aquí sale todo menos el nombre y la marca de por defecto. */
  original: ServicioDto | null;
  /** Al crear desde el grupo de una especialidad, la suya ya va puesta. */
  especialidadInicial: string;
  especialidades: EspecialidadDto[];
  /** Etiquetas que ya tienen las salas: se sugieren con un `<datalist>`. */
  equipamientoConocido: string[];
  alGuardar: () => void;
  alCancelar: () => void;
}) {
  const base = existente ?? original;
  const [nombre, setNombre] = useState(
    existente?.nombre ?? (original ? nombreDeLaCopia(original.nombre) : "")
  );
  const [descripcion, setDescripcion] = useState(base?.descripcion ?? "");
  const [duracion, setDuracion] = useState(base ? String(base.duracionMinutos) : "30");
  const [especialidadId, setEspecialidadId] = useState(base ? (base.especialidad?.id ?? "") : especialidadInicial);
  const [equipamiento, setEquipamiento] = useState(base?.equipamientoRequerido ?? "");
  const [agendable, setAgendable] = useState(base?.agendablePorAgente ?? true);
  const [predeterminado, setPredeterminado] = useState(existente?.predeterminado ?? false);
  const [precio, setPrecio] = useState(precioEscrito(base?.precioCentavos ?? null));
  const [sesiones, setSesiones] = useState(base?.sesiones ? String(base.sesiones) : "");
  const [soloAlgunas, setSoloAlgunas] = useState(Boolean(base?.salaIds));
  // Una sala de la lista que ya se desactivó no se puede volver a guardar: sale.
  const [salaIds, setSalaIds] = useState<string[]>(
    () => (base?.salaIds ?? []).filter((id) => salas.some((s) => s.id === id))
  );
  const [oculto, setOculto] = useState(base?.ocultoAlAgente ?? false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const precioCentavos = precio.trim() ? parseMoneyToCents(precio) : null;
    if (precio.trim() && (precioCentavos === null || precioCentavos < 0)) {
      return setError("Escribe un precio o déjalo vacío.");
    }
    if (soloAlgunas && salaIds.length === 0) return setError(`Marca al menos un ${enFrase(sala.uno)}.`);
    setGuardando(true);
    setError(null);
    const cuerpo = {
      nombre: nombre.trim(),
      descripcion: descripcion.trim() || null,
      duracionMinutos: Number(duracion),
      especialidadId: especialidadId || null,
      equipamientoRequerido: equipamiento.trim() || null,
      agendablePorAgente: agendable && !oculto,
      predeterminado,
      precioCentavos,
      sesiones: sesiones.trim() ? Number(sesiones) : null,
      salaIds: soloAlgunas ? salaIds : null,
      ocultoAlAgente: oculto,
    };
    const r = existente
      ? await pedir(`/api/agenda/servicios/${encodeURIComponent(existente.id)}`, "PATCH", cuerpo, "No se pudo guardar")
      : await pedir(
          "/api/agenda/servicios", "POST",
          // La copia nace sin los mismos profesionales que el original.
          original ? { ...cuerpo, copiarExclusionesDe: original.id } : cuerpo,
          "No se pudo guardar"
        );
    setGuardando(false);
    if (!r.ok) {
      setError(r.message);
      return;
    }
    alGuardar();
  }

  return (
    <>
      <h3 className="mb-4 font-semibold">
        {`${existente ? "Editar" : original ? "Duplicar" : "Agregar"} ${enFrase(servicio.uno)}`}
      </h3>
      <form className="space-y-4" onSubmit={guardar}>
        <div className="space-y-1.5">
          <Label htmlFor="servicio-nombre">Nombre</Label>
          <Input
            id="servicio-nombre"
            required
            maxLength={LIMITES_075.nombre}
            disabled={guardando}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="servicio-descripcion">Descripción</Label>
          <Input
            id="servicio-descripcion"
            maxLength={LIMITES_075.descripcion}
            disabled={guardando}
            aria-describedby="servicio-descripcion-ayuda"
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
          />
          <p id="servicio-descripcion-ayuda" className="text-xs text-text-3">
            Una línea para el agente: cuándo elegirlo
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="servicio-duracion">Duración en minutos</Label>
          <Input
            id="servicio-duracion"
            type="number"
            required
            min={LIMITES_075.duracionMinutos.min}
            max={LIMITES_075.duracionMinutos.max}
            step={1}
            disabled={guardando}
            value={duracion}
            onChange={(e) => setDuracion(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="servicio-especialidad">Especialidad</Label>
          <select
            id="servicio-especialidad"
            disabled={guardando}
            value={especialidadId}
            onChange={(e) => setEspecialidadId(e.target.value)}
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
          >
            <option value="">Cualquiera</option>
            {especialidades.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nombre}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="servicio-equipamiento">Equipamiento</Label>
          <Input
            id="servicio-equipamiento"
            list="servicio-equipamiento-sugerido"
            maxLength={LIMITES_075.etiqueta}
            disabled={guardando}
            value={equipamiento}
            onChange={(e) => setEquipamiento(e.target.value)}
          />
          <datalist id="servicio-equipamiento-sugerido">
            {equipamientoConocido.map((e) => (
              <option key={e} value={e} />
            ))}
          </datalist>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="servicio-donde">Dónde se hace</Label>
          <select
            id="servicio-donde"
            disabled={guardando}
            value={soloAlgunas ? "algunas" : "cualquiera"}
            onChange={(e) => setSoloAlgunas(e.target.value === "algunas")}
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
          >
            <option value="cualquiera">{`Cualquier ${enFrase(sala.uno)}`}</option>
            <option value="algunas">Solo en algunos…</option>
          </select>
          {soloAlgunas && (
            <ul className="space-y-1 pt-1">
              {salas.map((s) => (
                <li key={s.id}>
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--brand)]"
                      disabled={guardando}
                      checked={salaIds.includes(s.id)}
                      onChange={(e) =>
                        setSalaIds((previas) => (e.target.checked ? [...previas, s.id] : previas.filter((id) => id !== s.id)))
                      }
                    />
                    {`${s.nombre} · ${s.sedeNombre}`}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="servicio-precio">Precio</Label>
            <Input
              id="servicio-precio"
              inputMode="decimal"
              disabled={guardando}
              aria-describedby="servicio-precio-ayuda"
              value={precio}
              onChange={(e) => setPrecio(e.target.value)}
            />
            <p id="servicio-precio-ayuda" className="text-xs text-text-3">Solo lo ve el equipo. El agente no lo dice.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="servicio-sesiones">Sesiones</Label>
            <Input
              id="servicio-sesiones"
              type="number"
              min={LIMITES_079.sesiones.min}
              max={LIMITES_079.sesiones.max}
              step={1}
              disabled={guardando}
              aria-describedby="servicio-sesiones-ayuda"
              value={sesiones}
              onChange={(e) => setSesiones(e.target.value)}
            />
            <p id="servicio-sesiones-ayuda" className="text-xs text-text-3">Informativo: agendar crea una sola cita.</p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm">El agente puede agendarlo</span>
          <Switch
            label="El agente puede agendarlo"
            checked={agendable && !oculto}
            disabled={guardando || oculto}
            onCheckedChange={setAgendable}
          />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">Ocultar al agente</span>
            <Switch label="Ocultar al agente" checked={oculto} disabled={guardando || predeterminado} onCheckedChange={setOculto} />
          </div>
          {predeterminado && (
            <p className="text-xs text-text-3">El que se agenda por defecto no se puede ocultar.</p>
          )}
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">Es el que se agenda cuando no está claro</span>
            <Switch
              label="Es el que se agenda cuando no está claro"
              checked={predeterminado}
              // El que ya es el de por defecto no se desmarca: se marca otro.
              disabled={guardando || oculto || Boolean(existente?.predeterminado)}
              onCheckedChange={setPredeterminado}
            />
          </div>
          {existente?.predeterminado && (
            <p className="text-xs text-text-3">
              {`Para cambiarlo, marca otro ${enFrase(servicio.uno)}.`}
            </p>
          )}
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
          <Button type="submit" disabled={guardando || !nombre.trim() || !duracion.trim()}>
            {guardando ? "Guardando…" : existente ? "Guardar" : "Agregar"}
          </Button>
        </div>
      </form>
    </>
  );
}

/** Lo que se hace con una especialidad: crearla, cambiarle el nombre o borrarla. */
type AccionEspecialidad =
  | { accion: "crear" }
  | { accion: "renombrar"; especialidad: EspecialidadDto }
  | { accion: "borrar"; especialidad: EspecialidadDto }
  | null;

/** El nombre de una especialidad, al crearla o al renombrarla. */
function FormularioEspecialidad({
  existente,
  alGuardar,
  alCancelar,
}: {
  existente: EspecialidadDto | null;
  alGuardar: () => void;
  alCancelar: () => void;
}) {
  const [nombre, setNombre] = useState(existente?.nombre ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    const cuerpo = { nombre: nombre.trim() };
    const r = existente
      ? await pedir(`/api/agenda/especialidades/${encodeURIComponent(existente.id)}`, "PATCH", cuerpo, "No se pudo renombrar la especialidad")
      : await pedir("/api/agenda/especialidades", "POST", cuerpo, "No se pudo agregar la especialidad");
    setGuardando(false);
    if (!r.ok) return setError(r.message);
    alGuardar();
  }

  return (
    <>
      <h3 className="mb-4 font-semibold">{existente ? "Renombrar especialidad" : "Agregar especialidad"}</h3>
      <form className="space-y-4" onSubmit={guardar}>
        <div className="space-y-1.5">
          <Label htmlFor="especialidad-nombre">Nombre</Label>
          <Input
            id="especialidad-nombre"
            required
            maxLength={LIMITES_075.nombre}
            disabled={guardando}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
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

/** Confirmar el borrado. Una especialidad en uso no se borra: el aviso se queda en el diálogo. */
function BorrarEspecialidad({
  especialidad,
  palabras,
  alBorrar,
  alCancelar,
}: {
  especialidad: EspecialidadDto;
  /** «tipos de cita» y «doctores», con las palabras del negocio. */
  palabras: { servicios: string; profesionales: string };
  alBorrar: () => void;
  alCancelar: () => void;
}) {
  const [borrando, setBorrando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function borrar() {
    setBorrando(true);
    setError(null);
    const r = await pedir(
      `/api/agenda/especialidades/${encodeURIComponent(especialidad.id)}`, "DELETE", undefined, "No se pudo borrar la especialidad"
    );
    setBorrando(false);
    if (r.ok) return alBorrar();
    setError(
      r.code === "en_uso"
        ? `Tiene ${palabras.servicios} o ${palabras.profesionales}: muévelos o quítalos antes.`
        : r.message
    );
  }

  return (
    <div className="space-y-4">
      <h3 className="font-semibold">Borrar especialidad</h3>
      <p className="text-sm">{`Vas a borrar «${especialidad.nombre}». No se puede deshacer.`}</p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" disabled={borrando} onClick={alCancelar}>
          Cancelar
        </Button>
        <Button type="button" variant="destructive" disabled={borrando} onClick={() => void borrar()}>
          {borrando ? "Borrando…" : "Borrar"}
        </Button>
      </div>
    </div>
  );
}

/** `moneda`: la del negocio, en la que se escriben y se ven los precios. */
export function ServiciosClient({ moneda }: { moneda: string }) {
  const { servicio, profesional, sala } = useVocabulario();
  const [servicios, setServicios] = useState<ServicioDto[] | null>(null);
  const [sinProfesional, setSinProfesional] = useState<string[]>([]);
  const [sinSala, setSinSala] = useState<string[]>([]);
  const [especialidades, setEspecialidades] = useState<EspecialidadDto[]>([]);
  const [profesionales, setProfesionales] = useState<ProfesionalDto[]>([]);
  const [salas, setSalas] = useState<SalaDto[]>([]);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<Formulario>(null);
  const [accionEspecialidad, setAccionEspecialidad] = useState<AccionEspecialidad>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const [serviciosR, especialidadesR, profesionalesR, salasR] = await Promise.all([
      pedir<{ servicios: ServicioDto[]; sinProfesional: string[]; sinSala: string[] }>(
        "/api/agenda/servicios?todos=1", "GET", undefined, `No se pudieron cargar los ${enFrase(servicio.varios)}`
      ),
      pedir<{ especialidades: EspecialidadDto[] }>("/api/agenda/especialidades", "GET", undefined, "No se pudieron cargar las especialidades"),
      pedir<{ profesionales: ProfesionalDto[] }>("/api/agenda/profesionales", "GET", undefined, `No se pudieron cargar los ${enFrase(profesional.varios)}`),
      pedir<{ salas: SalaDto[] }>("/api/agenda/salas", "GET", undefined, `No se pudieron cargar los ${enFrase(sala.varios)}`),
    ]);
    if (!serviciosR.ok) return setErrorCarga(serviciosR.message);
    if (!especialidadesR.ok) return setErrorCarga(especialidadesR.message);
    if (!profesionalesR.ok) return setErrorCarga(profesionalesR.message);
    if (!salasR.ok) return setErrorCarga(salasR.message);
    setErrorCarga(null);
    setServicios(serviciosR.json.servicios);
    setSinProfesional(serviciosR.json.sinProfesional);
    setSinSala(serviciosR.json.sinSala);
    setEspecialidades(especialidadesR.json.especialidades);
    setProfesionales(profesionalesR.json.profesionales);
    setSalas(salasR.json.salas);
  }, [servicio.varios, profesional.varios, sala.varios]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Las etiquetas que ya existen en alguna sala, sin repetir (como en el servidor).
  const equipamientoConocido = useMemo(() => {
    const vistas = new Map<string, string>();
    for (const s of salas) {
      for (const e of s.equipamiento) if (!vistas.has(claveEquipamiento(e))) vistas.set(claveEquipamiento(e), e);
    }
    return [...vistas.values()].sort((a, b) => a.localeCompare(b, "es"));
  }, [salas]);

  async function cambiarEstado(s: ServicioDto, activo: boolean) {
    setCambiando(s.id);
    setErrorAccion(null);
    const r = await pedir(
      `/api/agenda/servicios/${encodeURIComponent(s.id)}`,
      "PATCH",
      { activo },
      activo ? "No se pudo activar" : "No se pudo desactivar"
    );
    setCambiando(null);
    if (!r.ok) {
      setErrorAccion(r.message);
      return;
    }
    await cargar();
  }

  const botonAgregar = (
    <Button type="button" onClick={() => setFormulario({ modo: "crear", especialidadId: "" })}>
      {`Agregar ${enFrase(servicio.uno)}`}
    </Button>
  );

  function cuerpo() {
    if (errorCarga && !servicios) {
      return (
        <div role="alert" className="space-y-3 rounded-lg border bg-card p-4 text-sm">
          <p className="text-destructive">{errorCarga}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>
            Reintentar
          </Button>
        </div>
      );
    }
    if (!servicios) return <p className="text-sm text-text-3">Cargando…</p>;
    if (servicios.length === 0 && especialidades.length === 0) {
      return (
        <EmptyState
          icon={ClipboardList}
          title={`Todavía no hay ${enFrase(servicio.varios)}`}
          description={`Pulsa «Agregar ${enFrase(servicio.uno)}» para empezar.`}
          action={botonAgregar}
          className="rounded-lg border border-dashed"
        />
      );
    }
    return (
      <div className="space-y-5">
        {agruparPorEspecialidad(servicios, especialidades).map((g) => grupo(g.especialidad, g.servicios))}
      </div>
    );
  }

  /** Los nombres de quienes tienen esa especialidad y siguen activos. */
  const quienesLaTienen = (especialidadId: string) =>
    profesionales.filter((p) => p.activo && p.especialidades.some((e) => e.id === especialidadId)).map((p) => p.nombre);

  function grupo(especialidad: EspecialidadDto | null, suyos: ServicioDto[]) {
    const clave = especialidad?.id ?? "sin";
    const nombre = especialidad?.nombre ?? "Sin especialidad";
    const atienden = especialidad ? quienesLaTienen(especialidad.id) : [];
    return (
      <section
        key={clave}
        data-testid="grupo-especialidad"
        data-especialidad={clave}
        aria-labelledby={`grupo-${clave}`}
        className="overflow-hidden rounded-lg border bg-card"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 px-3 py-3">
          <div className="min-w-0 space-y-1">
            <h4 id={`grupo-${clave}`} className="font-semibold">{nombre}</h4>
            {especialidad ? (
              <p className="text-xs text-text-3">
                {atienden.length ? `Lo atienden: ${atienden.join(", ")}` : "Nadie activo tiene esta especialidad."}
              </p>
            ) : (
              <p className="rounded-sm border border-warning-soft bg-warning-tint px-2 py-1 text-xs text-warning-text">
                {`Lo puede atender cualquier ${enFrase(profesional.uno)}. Asígnale una especialidad.`}
              </p>
            )}
          </div>
          {especialidad && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Renombrar ${nombre}`}
                onClick={() => setAccionEspecialidad({ accion: "renombrar", especialidad })}
              >
                Renombrar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label={`Borrar ${nombre}`}
                onClick={() => setAccionEspecialidad({ accion: "borrar", especialidad })}
              >
                Borrar
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Agregar ${enFrase(servicio.uno)} en ${nombre}`}
                onClick={() => setFormulario({ modo: "crear", especialidadId: especialidad.id })}
              >
                {`Agregar ${enFrase(servicio.uno)}`}
              </Button>
            </div>
          )}
        </div>
        {suyos.length === 0 ? (
          <p className="border-t px-3 py-3 text-sm text-text-3">{`Todavía no tiene ${enFrase(servicio.varios)}.`}</p>
        ) : (
          tabla(nombre, suyos)
        )}
      </section>
    );
  }

  /** «Cualquier consultorio», o los nombres de los de su lista que siguen activos. */
  const dondeSeHace = (s: ServicioDto) =>
    s.salaIds === null
      ? `Cualquier ${enFrase(sala.uno)}`
      : salas.filter((x) => s.salaIds!.includes(x.id)).map((x) => x.nombre).join(", ") || `Ningún ${enFrase(sala.uno)} activo`;

  function tabla(nombre: string, suyos: ServicioDto[]) {
    return (
      <div className="relative overflow-x-auto border-t">
        <table aria-label={nombre} className="w-full min-w-[46rem] table-fixed text-left text-sm">
          <thead className="border-b text-xs text-text-3">
            <tr>
              <th scope="col" className="w-[30%] px-3 py-2 font-medium">Nombre</th>
              <th scope="col" className="w-[5.5rem] px-3 py-2 font-medium">Duración</th>
              <th scope="col" className="px-3 py-2 font-medium">Dónde se hace</th>
              <th scope="col" className="px-3 py-2 font-medium">Quién agenda</th>
              <th scope="col" className="w-[12.5rem] px-3 py-2"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {suyos.map((s) => (
              <tr key={s.id} aria-label={s.nombre} className={cn("align-top", !s.activo && "opacity-60")}>
                <th scope="row" className="px-3 py-2.5 font-medium">
                  <span className="flex flex-wrap items-center gap-1.5">
                    {s.nombre}
                    {s.predeterminado && <Badge variant="default">Por defecto</Badge>}
                    {s.ocultoAlAgente && <Badge variant="secondary">Oculto al agente</Badge>}
                    {!s.activo && <Badge variant="outline">Inactivo</Badge>}
                  </span>
                  {(s.precioCentavos !== null || s.sesiones !== null) && (
                    <span className="mt-0.5 block text-xs font-normal text-text-3">
                      {[formatMoneyCents(s.precioCentavos, moneda), s.sesiones === null ? null : textoSesiones(s.sesiones)]
                        .filter(Boolean).join(" · ")}
                    </span>
                  )}
                  {sinProfesional.includes(s.id) && (
                    <span className="mt-1 block rounded-sm border border-warning-soft bg-warning-tint px-2 py-1 text-xs font-normal text-warning-text">
                      {s.especialidad && quienesLaTienen(s.especialidad.id).length === 0
                        ? "Nadie activo tiene esta especialidad: no se ofrecerá."
                        : "Nadie activo lo atiende: no se ofrecerá."}
                    </span>
                  )}
                  {sinSala.includes(s.id) && (
                    <span className="mt-1 block rounded-sm border border-warning-soft bg-warning-tint px-2 py-1 text-xs font-normal text-warning-text">
                      {s.salaIds
                        ? `Ningún ${enFrase(sala.uno)} de su lista sirve: no se ofrecerá.`
                        : `No hay ${enFrase(sala.uno)} con ese equipamiento: no se ofrecerá.`}
                    </span>
                  )}
                </th>
                <td className="px-3 py-2.5 tabular-nums">{`${s.duracionMinutos} min`}</td>
                <td className="px-3 py-2.5">
                  {dondeSeHace(s)}
                  {s.equipamientoRequerido && (
                    <span className="block text-xs text-text-3">{`Necesita: ${s.equipamientoRequerido}`}</span>
                  )}
                </td>
                <td className="px-3 py-2.5">{s.agendablePorAgente ? "Agente y personal" : "Solo personal"}</td>
                <td className="px-3 py-2.5">
                  <span className="flex flex-wrap justify-end gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setFormulario({ modo: "editar", servicio: s })}>
                      Editar
                    </Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setFormulario({ modo: "duplicar", servicio: s })}>
                      Duplicar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={cambiando === s.id}
                      onClick={() => void cambiarEstado(s, !s.activo)}
                    >
                      {s.activo ? "Desactivar" : "Activar"}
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
    <section className="min-w-0 max-w-5xl space-y-4" aria-labelledby="servicios-titulo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="servicios-titulo" className="text-lg font-semibold">{servicio.varios}</h3>
        {servicios && (
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => setAccionEspecialidad({ accion: "crear" })}>
              Agregar especialidad
            </Button>
            {(servicios.length > 0 || especialidades.length > 0) && botonAgregar}
          </div>
        )}
      </div>
      {errorCarga && servicios && (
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

      <Dialogo
        abierto={formulario !== null}
        nombre={
          formulario?.modo === "editar"
            ? `Editar ${formulario.servicio.nombre}`
            : formulario?.modo === "duplicar"
              ? `Duplicar ${formulario.servicio.nombre}`
              : `Agregar ${enFrase(servicio.uno)}`
        }
        onCerrar={() => setFormulario(null)}
      >
        {formulario && (
          <FormularioServicio
            key={formulario.modo === "crear" ? "nuevo" : `${formulario.modo}-${formulario.servicio.id}`}
            servicio={servicio}
            sala={sala}
            salas={salas}
            existente={formulario.modo === "editar" ? formulario.servicio : null}
            original={formulario.modo === "duplicar" ? formulario.servicio : null}
            especialidadInicial={formulario.modo === "crear" ? formulario.especialidadId : ""}
            especialidades={especialidades}
            equipamientoConocido={equipamientoConocido}
            alGuardar={() => {
              setFormulario(null);
              void cargar();
            }}
            alCancelar={() => setFormulario(null)}
          />
        )}
      </Dialogo>

      <Dialogo
        abierto={accionEspecialidad !== null}
        nombre={
          accionEspecialidad?.accion === "renombrar"
            ? `Renombrar ${accionEspecialidad.especialidad.nombre}`
            : accionEspecialidad?.accion === "borrar"
              ? `Borrar ${accionEspecialidad.especialidad.nombre}`
              : "Agregar especialidad"
        }
        onCerrar={() => setAccionEspecialidad(null)}
      >
        {accionEspecialidad?.accion === "borrar" ? (
          <BorrarEspecialidad
            especialidad={accionEspecialidad.especialidad}
            palabras={{ servicios: enFrase(servicio.varios), profesionales: enFrase(profesional.varios) }}
            alBorrar={() => {
              setAccionEspecialidad(null);
              void cargar();
            }}
            alCancelar={() => setAccionEspecialidad(null)}
          />
        ) : accionEspecialidad ? (
          <FormularioEspecialidad
            existente={accionEspecialidad.accion === "renombrar" ? accionEspecialidad.especialidad : null}
            alGuardar={() => {
              setAccionEspecialidad(null);
              void cargar();
            }}
            alCancelar={() => setAccionEspecialidad(null)}
          />
        ) : null}
      </Dialogo>
    </section>
  );
}
