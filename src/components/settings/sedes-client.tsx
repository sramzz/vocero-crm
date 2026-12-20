"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { guardarEquipo } from "@/components/settings/guardar-equipo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Sede } from "@/lib/equipo";
import type { DependenciasSede } from "@/server/equipo/baja-sede";

async function leerError(respuesta: Response, mensaje: string) {
  const cuerpo: { error?: { message?: string } } | null = await respuesta.json().catch(() => null);
  return cuerpo?.error?.message ?? mensaje;
}

function Conteo({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className={valor ? "font-semibold" : ""}>{valor}</dd>
    </div>
  );
}

function ContactoPendiente({ contacto, destinos, alMover }: {
  contacto: DependenciasSede["contactos"][number];
  destinos: DependenciasSede["sustitutas"];
  alMover: () => void;
}) {
  const [destino, setDestino] = useState(destinos[0]?.id ?? "");
  const [moviendo, setMoviendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function mover() {
    setMoviendo(true);
    setError(null);
    const fallo = await guardarEquipo(`/api/contacts/${encodeURIComponent(contacto.id)}/sede`,
      "PATCH", { sedeId: destino }, "No se pudo cambiar la sede del contacto");
    setMoviendo(false);
    if (fallo) setError(fallo);
    else alMover();
  }

  return (
    <li className="flex flex-wrap items-center gap-2 py-2" data-contacto={contacto.id}>
      <span className="min-w-0 flex-1 truncate">
        {contacto.nombre}
        {contacto.archivado && <span className="text-muted-foreground"> · archivado</span>}
      </span>
      {contacto.conversationId ? (
        <Link className="text-xs font-medium text-primary underline underline-offset-2"
          href={`/inbox?conversation=${encodeURIComponent(contacto.conversationId)}`}>
          Abrir y trasladar (con nota)
        </Link>
      ) : (
        <span className="flex items-center gap-2">
          <select aria-label={`Nueva sede de ${contacto.nombre}`} value={destino} disabled={moviendo}
            onChange={(e) => setDestino(e.target.value)}
            className="h-8 rounded-md border bg-background px-2 text-xs">
            {destinos.map((sede) => <option key={sede.id} value={sede.id}>{sede.nombre}</option>)}
          </select>
          <Button type="button" size="sm" variant="outline" disabled={moviendo || !destino} onClick={() => void mover()}>
            {moviendo ? "Moviendo…" : "Cambiar sede"}
          </Button>
        </span>
      )}
      {error && <p role="alert" className="basis-full text-xs text-destructive">{error}</p>}
    </li>
  );
}

function EliminarSede({ sede, cerrar }: { sede: Sede; cerrar: () => void }) {
  const router = useRouter();
  const [vista, setVista] = useState<DependenciasSede | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sustituta, setSustituta] = useState("");
  const [nombreEscrito, setNombreEscrito] = useState("");
  const [eliminando, setEliminando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const respuesta = await fetch(`/api/settings/sedes/${encodeURIComponent(sede.id)}/dependencias`);
      if (!respuesta.ok) {
        setError(await leerError(respuesta, "No se pudieron revisar las dependencias de la sede"));
        return;
      }
      const cuerpo: { dependencias: DependenciasSede } = await respuesta.json();
      setVista(cuerpo.dependencias);
    } catch {
      setError("No se pudieron revisar las dependencias de la sede");
    } finally {
      setCargando(false);
    }
  }, [sede.id]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function eliminar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setEliminando(true);
    setError(null);
    try {
      const respuesta = await fetch(`/api/settings/sedes/${encodeURIComponent(sede.id)}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(vista?.sede.predeterminada ? { sustitutaId: sustituta } : {}),
      });
      if (!respuesta.ok) {
        setError(await leerError(respuesta, "No se pudo eliminar la sede"));
        // Algo cambió mientras tanto: se vuelve a revisar sin perder la pantalla.
        await cargar();
        return;
      }
      cerrar();
      router.refresh();
    } catch {
      setError("No se pudo eliminar la sede");
    } finally {
      setEliminando(false);
    }
  }

  const bloqueada = Boolean(vista && (vista.bloqueos.length || vista.esUltimaActiva));
  const puedeConfirmar = Boolean(vista && !bloqueada && nombreEscrito.trim() === sede.nombre &&
    (!vista.sede.predeterminada || sustituta));

  return (
    <div className="space-y-3 border-t pt-3" role="region" aria-label={`Eliminar sede ${sede.nombre}`}>
      {cargando && !vista && <p className="text-sm text-muted-foreground">Revisando lo que depende de esta sede…</p>}
      {vista && (
        <>
          <p className="text-sm">
            Esto es lo que hoy depende de <strong>{sede.nombre}</strong>. El historial (tramos, informes y
            créditos) conserva su nombre aunque la sede deje de aparecer en la operación.
          </p>
          <dl className="space-y-1 rounded-md border p-3 text-sm" aria-label="Dependencias de la sede">
            <Conteo etiqueta="Número dedicado" valor={vista.conteos.numeroDedicado} />
            <Conteo etiqueta="Reglas territoriales" valor={vista.conteos.reglasTerritoriales} />
            <Conteo etiqueta="Personal activo" valor={vista.conteos.personalActivo} />
            <Conteo etiqueta="Contactos actuales" valor={vista.conteos.contactos} />
            <Conteo etiqueta="Contactos sin conversación" valor={vista.conteos.contactosSinHilo} />
            <Conteo etiqueta="Trabajo pendiente" valor={vista.conteos.trabajoPendiente} />
            <Conteo etiqueta="Citas pendientes" valor={vista.conteos.citasPendientes} />
          </dl>

          {vista.esUltimaActiva && (
            <p role="alert" className="text-sm text-destructive">
              Es la última sede activa. Crea otra antes de eliminarla.
            </p>
          )}
          {vista.bloqueos.includes("configuracion") && (
            <p className="text-sm">
              Hay un número o reglas territoriales que envían clientes aquí.{" "}
              <Link className="font-medium text-primary underline underline-offset-2" href="/settings/whatsapp">
                Cambiar en Ajustes → WhatsApp
              </Link>
            </p>
          )}
          {vista.bloqueos.includes("personal") && (
            <div className="text-sm">
              <p>Personal activo adscrito: {vista.personal.map((p) => p.nombre).join(", ")}.{" "}
                <Link className="font-medium text-primary underline underline-offset-2" href="/settings/team">
                  Cambiar sedes en Ajustes → Equipo
                </Link>
              </p>
            </div>
          )}
          {vista.bloqueos.includes("contactos") && (
            <div className="space-y-1 text-sm">
              <p>Contactos que pertenecen a esta sede. Los importados sin conversación se mueven aquí; los que ya
                tienen conversación se trasladan desde la bandeja, con su nota de traspaso.</p>
              <ul className="divide-y rounded-md border px-3">
                {vista.contactos.map((contacto) => (
                  <ContactoPendiente key={contacto.id} contacto={contacto} destinos={vista.sustitutas}
                    alMover={() => void cargar()} />
                ))}
              </ul>
              {vista.conteos.contactos > vista.contactos.length && (
                <p className="text-xs text-muted-foreground">
                  Se muestran {vista.contactos.length} de {vista.conteos.contactos}; al resolverlos aparecen los demás.
                </p>
              )}
            </div>
          )}
          {vista.bloqueos.includes("trabajo") && (
            <p className="text-sm">
              Hay trabajo pendiente de esta sede: se resuelve al trasladar sus conversaciones
              (<Link className="font-medium text-primary underline underline-offset-2" href="/inbox">Bandeja</Link>).
            </p>
          )}
          {vista.bloqueos.includes("citas") && (
            <p className="text-sm">
              Hay citas pendientes en esta sede: cancélalas o ciérralas en{" "}
              <Link className="font-medium text-primary underline underline-offset-2" href="/bookings">Citas</Link>;
              si el paciente sigue, agéndalo de nuevo en otra sede. Trasladar la conversación no mueve sus citas.
            </p>
          )}

          {!bloqueada && (
            <form onSubmit={eliminar} className="space-y-3">
              {vista.sede.predeterminada && (
                <div className="space-y-1.5">
                  <Label htmlFor="sede-sustituta">Esta es la sede predeterminada. Elige la que la reemplaza</Label>
                  <select id="sede-sustituta" value={sustituta} disabled={eliminando}
                    onChange={(e) => setSustituta(e.target.value)}
                    className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                    <option value="">Elige una sede</option>
                    {vista.sustitutas.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                  </select>
                </div>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="sede-confirmar">Escribe «{sede.nombre}» para confirmar</Label>
                <Input id="sede-confirmar" autoComplete="off" disabled={eliminando}
                  value={nombreEscrito} onChange={(e) => setNombreEscrito(e.target.value)} />
              </div>
              <Button type="submit" variant="destructive" size="sm" disabled={eliminando || !puedeConfirmar}>
                {eliminando ? "Eliminando…" : "Confirmar eliminación"}
              </Button>
            </form>
          )}
        </>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {bloqueada && (
          <Button type="button" size="sm" variant="outline" disabled={cargando} onClick={() => void cargar()}>
            {cargando ? "Revisando…" : "Volver a revisar"}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" disabled={eliminando} onClick={cerrar}>Cancelar</Button>
      </div>
    </div>
  );
}

/** 075 — Nombre, dirección y enlace de Google Maps de una sede. */
function EditarSede({ sede }: { sede: Sede }) {
  const router = useRouter();
  const dialogo = useRef<HTMLDialogElement>(null);
  const [nombre, setNombre] = useState(sede.nombre);
  const [direccion, setDireccion] = useState(sede.direccion ?? "");
  const [mapsUrl, setMapsUrl] = useState(sede.mapsUrl ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function abrir() {
    setNombre(sede.nombre);
    setDireccion(sede.direccion ?? "");
    setMapsUrl(sede.mapsUrl ?? "");
    setError(null);
    dialogo.current?.showModal();
  }

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    const fallo = await guardarEquipo(`/api/settings/sedes/${encodeURIComponent(sede.id)}`, "PATCH",
      { nombre, direccion, mapsUrl }, "No se pudo guardar la sede");
    setGuardando(false);
    if (fallo) {
      setError(fallo);
      return;
    }
    dialogo.current?.close();
    router.refresh();
  }

  return (
    <>
      <Button type="button" size="sm" variant="outline" onClick={abrir}>Editar</Button>
      <dialog ref={dialogo} aria-label={`Editar ${sede.nombre}`}
        className="w-[calc(100%-2rem)] max-w-md rounded-lg border bg-card p-5 text-foreground shadow-xl backdrop:bg-overlay">
        <h3 className="mb-4 font-semibold">Editar sede</h3>
        <form className="space-y-4" onSubmit={guardar}>
          <div className="space-y-1.5">
            <Label htmlFor={`sede-editar-nombre-${sede.id}`}>Nombre</Label>
            <Input id={`sede-editar-nombre-${sede.id}`} required maxLength={120} disabled={guardando}
              value={nombre} onChange={(e) => setNombre(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`sede-editar-direccion-${sede.id}`}>Dirección</Label>
            <Input id={`sede-editar-direccion-${sede.id}`} maxLength={200} disabled={guardando}
              value={direccion} onChange={(e) => setDireccion(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`sede-editar-maps-${sede.id}`}>Enlace de Google Maps</Label>
            <Input id={`sede-editar-maps-${sede.id}`} type="url" maxLength={500} disabled={guardando}
              placeholder="https://maps.app.goo.gl/…" value={mapsUrl} onChange={(e) => setMapsUrl(e.target.value)} />
            <p className="text-xs text-muted-foreground">Pega el enlace de Compartir de Google Maps</p>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" disabled={guardando} onClick={() => dialogo.current?.close()}>
              Cancelar
            </Button>
            <Button type="submit" disabled={guardando || !nombre.trim()}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </form>
      </dialog>
    </>
  );
}

export function SedesClient({ sedes, puedeCrear, puedeRetirar = false }: {
  sedes: Sede[];
  puedeCrear: boolean;
  puedeRetirar?: boolean;
}) {
  const router = useRouter();
  const [nombre, setNombre] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retirando, setRetirando] = useState<string | null>(null);

  async function crear(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    const fallo = await guardarEquipo("/api/settings/sedes", "POST", { nombre }, "No se pudo crear la sede");
    setGuardando(false);
    if (fallo) {
      setError(fallo);
      return;
    }
    setNombre("");
    router.refresh();
  }

  return (
    <section className="max-w-2xl space-y-6" aria-labelledby="sedes">
      <h3 id="sedes" className="text-lg font-semibold">Sedes</h3>
      {puedeCrear && (
        <Card>
          <CardHeader><CardTitle>Crear sede</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={crear} className="space-y-3">
              <Label htmlFor="sede-nombre">Nombre de la sede</Label>
              <Input id="sede-nombre" required maxLength={120} disabled={guardando}
                value={nombre} onChange={(e) => setNombre(e.target.value)} />
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <Button type="submit" disabled={guardando || !nombre.trim()}>
                {guardando ? "Creando…" : "Crear sede"}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}
      {sedes.length ? (
        <ul className="divide-y rounded-lg border bg-card">
          {sedes.map((sede) => (
            <li key={sede.id} aria-label={sede.nombre} className="space-y-3 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block">{sede.nombre}</span>
                  <span className="block text-xs text-muted-foreground">{sede.direccion || "Sin dirección"}</span>
                </span>
                <span className="flex items-center gap-2">
                  {sede.predeterminada && <Badge variant="secondary">Predeterminada</Badge>}
                  {puedeCrear && <EditarSede sede={sede} />}
                  {puedeRetirar && retirando !== sede.id && (
                    <Button type="button" size="sm" variant="outline" className="text-destructive"
                      onClick={() => setRetirando(sede.id)}>Eliminar sede</Button>
                  )}
                </span>
              </div>
              {puedeRetirar && retirando === sede.id && (
                <EliminarSede sede={sede} cerrar={() => setRetirando(null)} />
              )}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">No tienes sedes asignadas.</p>}
    </section>
  );
}
