"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { DoorOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialogo, pedir } from "@/components/agenda/catalogo-ui";
import { useVocabulario } from "@/components/vocabulario";
import { claveEquipamiento, LIMITES_075, type SalaDto } from "@/lib/agenda-profesionales";
import type { Sede } from "@/lib/equipo";
import { enFrase } from "@/lib/vocabulario";
import { cn } from "@/lib/utils";

/**
 * 075 · C2 — Ajustes → Consultorios: agrupados por sede, con su equipamiento
 * (etiquetas) y su tiempo de limpieza. Un supervisor solo recibe —y solo puede
 * crear en— las sedes de su ámbito: el servidor ya filtra; aquí no se vuelve
 * a decidir quién ve qué.
 */

type Formulario = { modo: "crear" } | { modo: "editar"; sala: SalaDto } | null;
type BajaConCitas = { sala: SalaDto; citas: number };

function FormularioSala({
  sala,
  existente,
  sedes,
  limpiezaPorDefecto,
  alGuardar,
  alCancelar,
}: {
  sala: { uno: string };
  existente: SalaDto | null;
  sedes: Sede[];
  limpiezaPorDefecto: number;
  alGuardar: () => void;
  alCancelar: () => void;
}) {
  const [sedeId, setSedeId] = useState(sedes[0]?.id ?? "");
  const [nombre, setNombre] = useState(existente?.nombre ?? "");
  const [orden, setOrden] = useState(existente ? String(existente.orden) : "");
  const [etiquetas, setEtiquetas] = useState<string[]>(existente?.equipamiento ?? []);
  const [nueva, setNueva] = useState("");
  const [propia, setPropia] = useState(existente?.limpiezaMinutos != null);
  const [minutos, setMinutos] = useState(
    existente?.limpiezaMinutos != null ? String(existente.limpiezaMinutos) : ""
  );
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const llena = etiquetas.length >= LIMITES_075.etiquetasPorSala;

  function agregarEtiqueta() {
    const texto = nueva.trim();
    if (!texto || llena) return;
    const clave = claveEquipamiento(texto);
    if (!etiquetas.some((e) => claveEquipamiento(e) === clave)) setEtiquetas([...etiquetas, texto]);
    setNueva("");
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (propia && (minutos.trim() === "" || !Number.isInteger(Number(minutos)))) {
      setError("Escribe los minutos de limpieza, en números enteros");
      return;
    }
    setGuardando(true);
    setError(null);
    const cuerpo = {
      nombre: nombre.trim(),
      equipamiento: etiquetas,
      limpiezaMinutos: propia ? Number(minutos) : null,
      ...(orden.trim() !== "" ? { orden: Number(orden) } : {}),
    };
    const r = existente
      ? await pedir(`/api/agenda/salas/${encodeURIComponent(existente.id)}`, "PATCH", cuerpo, "No se pudo guardar")
      : await pedir("/api/agenda/salas", "POST", { ...cuerpo, sedeId }, "No se pudo guardar");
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
        {existente ? `Editar ${enFrase(sala.uno)}` : `Agregar ${enFrase(sala.uno)}`}
      </h3>
      <form className="space-y-4" onSubmit={guardar}>
        {!existente && (
          <div className="space-y-1.5">
            <Label htmlFor="sala-sede">Sede</Label>
            <select
              id="sala-sede"
              required
              disabled={guardando}
              value={sedeId}
              onChange={(e) => setSedeId(e.target.value)}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            >
              {sedes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="sala-nombre">Nombre</Label>
          <Input
            id="sala-nombre"
            required
            maxLength={LIMITES_075.nombre}
            disabled={guardando}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sala-orden">Orden</Label>
          <Input
            id="sala-orden"
            type="number"
            min={0}
            max={999}
            step={1}
            disabled={guardando}
            value={orden}
            onChange={(e) => setOrden(e.target.value)}
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Equipamiento</legend>
          {etiquetas.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {etiquetas.map((e) => (
                <li key={e}>
                  <Badge variant="secondary" className="gap-1.5">
                    {e}
                    <button
                      type="button"
                      aria-label={`Quitar ${e}`}
                      disabled={guardando}
                      onClick={() => setEtiquetas(etiquetas.filter((x) => x !== e))}
                      className="text-text-3 hover:text-foreground"
                    >
                      ×
                    </button>
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          <div className="flex gap-2">
            <Input
              aria-label="Nueva etiqueta de equipamiento"
              maxLength={LIMITES_075.etiqueta}
              disabled={guardando || llena}
              value={nueva}
              onChange={(e) => setNueva(e.target.value)}
              onKeyDown={(e) => {
                // Enter aquí agrega la etiqueta; no envía el formulario.
                if (e.key === "Enter") {
                  e.preventDefault();
                  agregarEtiqueta();
                }
              }}
            />
            <Button
              type="button"
              variant="outline"
              aria-label="Agregar equipamiento"
              disabled={guardando || llena || !nueva.trim()}
              onClick={agregarEtiqueta}
            >
              Agregar
            </Button>
          </div>
        </fieldset>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Limpieza</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="sala-limpieza"
              className="size-4 accent-[var(--brand)]"
              disabled={guardando}
              checked={!propia}
              onChange={() => setPropia(false)}
            />
            {`Usar el valor de la agenda (${limpiezaPorDefecto} min)`}
          </label>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="sala-limpieza"
                className="size-4 accent-[var(--brand)]"
                disabled={guardando}
                checked={propia}
                onChange={() => setPropia(true)}
              />
              Propio
            </label>
            <Input
              type="number"
              aria-label="Minutos de limpieza"
              min={LIMITES_075.limpiezaMinutos.min}
              max={LIMITES_075.limpiezaMinutos.max}
              step={1}
              className="w-24"
              disabled={guardando || !propia}
              value={minutos}
              onChange={(e) => setMinutos(e.target.value)}
            />
            <span className="text-sm text-text-3">min</span>
          </div>
        </fieldset>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" disabled={guardando} onClick={alCancelar}>
            Cancelar
          </Button>
          <Button type="submit" disabled={guardando || !nombre.trim() || (!existente && !sedeId)}>
            {guardando ? "Guardando…" : existente ? "Guardar" : "Agregar"}
          </Button>
        </div>
      </form>
    </>
  );
}

export function SalasClient() {
  const { sala } = useVocabulario();
  const [salas, setSalas] = useState<SalaDto[] | null>(null);
  const [sedes, setSedes] = useState<Sede[]>([]);
  const [limpiezaPorDefecto, setLimpiezaPorDefecto] = useState(0);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [formulario, setFormulario] = useState<Formulario>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [baja, setBaja] = useState<BajaConCitas | null>(null);
  const [errorBaja, setErrorBaja] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const [salasR, sedesR] = await Promise.all([
      pedir<{ salas: SalaDto[]; limpiezaPorDefecto: number }>("/api/agenda/salas?todas=1", "GET", undefined, `No se pudieron cargar los ${enFrase(sala.varios)}`),
      pedir<{ sedes: Sede[] }>("/api/settings/sedes", "GET", undefined, "No se pudieron cargar las sedes"),
    ]);
    if (!salasR.ok) return setErrorCarga(salasR.message);
    if (!sedesR.ok) return setErrorCarga(sedesR.message);
    setErrorCarga(null);
    setSalas(salasR.json.salas);
    setLimpiezaPorDefecto(salasR.json.limpiezaPorDefecto);
    setSedes(sedesR.json.sedes);
  }, [sala.varios]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  /** Desactiva o activa. `confirmar` repite la baja que pidió confirmación. */
  async function cambiarEstado(s: SalaDto, activa: boolean, confirmar = false) {
    setCambiando(s.id);
    setErrorAccion(null);
    setErrorBaja(null);
    const r = await pedir(
      `/api/agenda/salas/${encodeURIComponent(s.id)}`,
      "PATCH",
      { activa, ...(confirmar ? { confirmarConCitas: true } : {}) },
      activa ? "No se pudo activar" : "No se pudo desactivar"
    );
    setCambiando(null);
    if (r.ok) {
      setBaja(null);
      await cargar();
      return;
    }
    if (!activa && !confirmar && r.status === 409 && r.code === "con_citas") {
      const citas = Number(r.json?.citas);
      setBaja({ sala: s, citas: Number.isFinite(citas) ? citas : 0 });
      return;
    }
    if (confirmar) setErrorBaja(r.message);
    else setErrorAccion(r.message);
  }

  const botonAgregar = (
    <Button type="button" onClick={() => setFormulario({ modo: "crear" })}>
      {`Agregar ${enFrase(sala.uno)}`}
    </Button>
  );

  function tabla(lista: SalaDto[]) {
    return (
      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[36rem] text-left text-sm">
          <thead className="border-b text-xs text-text-3">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Nombre</th>
              <th scope="col" className="px-3 py-2 font-medium">Equipamiento</th>
              <th scope="col" className="px-3 py-2 font-medium">Limpieza</th>
              <th scope="col" className="px-3 py-2 font-medium">Estado</th>
              <th scope="col" className="px-3 py-2"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {lista.map((s) => (
              <tr key={s.id} aria-label={s.nombre} className={cn("align-top", !s.activa && "opacity-60")}>
                <th scope="row" className="px-3 py-2.5 font-medium">{s.nombre}</th>
                <td className="px-3 py-2.5">
                  {s.equipamiento.length ? (
                    <span className="flex flex-wrap gap-1">
                      {s.equipamiento.map((e) => (
                        <Badge key={e} variant="secondary">{e}</Badge>
                      ))}
                    </span>
                  ) : (
                    <span className="text-text-3">Sin equipamiento especial</span>
                  )}
                </td>
                <td className="px-3 py-2.5">
                  {s.limpiezaMinutos === null
                    ? `El de la agenda: ${limpiezaPorDefecto} min`
                    : `Propio: ${s.limpiezaMinutos} min`}
                </td>
                <td className="px-3 py-2.5">{s.activa ? "Activo" : "Inactivo"}</td>
                <td className="px-3 py-2.5">
                  <span className="flex flex-wrap justify-end gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setFormulario({ modo: "editar", sala: s })}>
                      Editar
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={cambiando === s.id}
                      onClick={() => void cambiarEstado(s, !s.activa)}
                    >
                      {s.activa ? "Desactivar" : "Activar"}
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

  function cuerpo() {
    if (errorCarga && !salas) {
      return (
        <div role="alert" className="space-y-3 rounded-lg border bg-card p-4 text-sm">
          <p className="text-destructive">{errorCarga}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void cargar()}>
            Reintentar
          </Button>
        </div>
      );
    }
    if (!salas) return <p className="text-sm text-text-3">Cargando…</p>;
    if (sedes.length === 0) return <p className="text-sm text-text-3">No tienes sedes asignadas.</p>;
    if (salas.length === 0) {
      return (
        <EmptyState
          icon={DoorOpen}
          title={`Todavía no hay ${enFrase(sala.varios)}`}
          description={`Pulsa «Agregar ${enFrase(sala.uno)}» para empezar.`}
          action={botonAgregar}
          className="rounded-lg border border-dashed"
        />
      );
    }
    // Un encabezado por sede, en el orden de las sedes del actor.
    return (
      <div className="space-y-6">
        {sedes.map((sede) => {
          const deLaSede = salas.filter((s) => s.sedeId === sede.id);
          return (
            <section key={sede.id} aria-labelledby={`salas-sede-${sede.id}`} className="space-y-2">
              <h4 id={`salas-sede-${sede.id}`} className="text-sm font-semibold">{sede.nombre}</h4>
              {deLaSede.length ? (
                tabla(deLaSede)
              ) : (
                <p className="text-sm text-text-3">{`Sin ${enFrase(sala.varios)} en esta sede.`}</p>
              )}
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <section className="min-w-0 max-w-4xl space-y-4" aria-labelledby="salas-titulo">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="salas-titulo" className="text-lg font-semibold">{sala.varios}</h3>
        {salas && salas.length > 0 && sedes.length > 0 && botonAgregar}
      </div>
      {errorCarga && salas && (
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
        abierto={baja !== null}
        nombre={baja ? `Desactivar ${baja.sala.nombre}` : "Desactivar"}
        onCerrar={() => setBaja(null)}
      >
        {baja && (
          <div className="space-y-4">
            <p className="text-sm">
              {`${baja.sala.nombre} tiene ${baja.citas} ${baja.citas === 1 ? "cita" : "citas"} por venir. Deja de ofrecerse desde ya. Sus citas siguen en pie.`}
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
                onClick={() => void cambiarEstado(baja.sala, false, true)}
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
            ? `Editar ${formulario.sala.nombre}`
            : `Agregar ${enFrase(sala.uno)}`
        }
        onCerrar={() => setFormulario(null)}
      >
        {formulario && (
          <FormularioSala
            key={formulario.modo === "editar" ? formulario.sala.id : "nueva"}
            sala={sala}
            existente={formulario.modo === "editar" ? formulario.sala : null}
            sedes={sedes}
            limpiezaPorDefecto={limpiezaPorDefecto}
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
