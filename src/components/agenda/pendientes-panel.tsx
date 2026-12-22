"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useVocabulario } from "@/components/vocabulario";
import type { PendienteDto } from "@/lib/agenda-profesionales";
import {
  botonesDePendiente,
  filasFijas,
  frasePendiente,
  panelVacio,
  textoCitasAfectadas,
  textoSinAviso,
  type FilaFija,
} from "@/lib/pendientes-agenda";

/**
 * 075 (T55a) — «Pendientes»: lo que el personal tiene por resolver en la
 * agenda, en un `<dialog>` nativo (mockup I). Una fila por pendiente con los
 * botones de su tipo, y arriba dos filas fijas con las citas que alguien tiene
 * que revisar (sin profesional, o de un profesional que ya no atiende).
 *
 * Se vuelve a pedir cuando cambia `revision` (el padre la sube con el evento
 * `agenda.pendientes`: no se abre otra conexión de tiempo real aquí).
 *
 * Cada botón que cambia algo se deshabilita mientras trabaja y, si el servidor
 * dice que no, la fila lo cuenta y sigue en su sitio. Si la lista no carga, se
 * dice y se puede reintentar: nunca un panel vacío que diga «Nada pendiente.».
 */

type Datos = { pendientes: PendienteDto[]; citasSinProfesional: number; citasDeInactivos: number };

export function PendientesPanel({
  revision,
  onCerrar,
  onVer,
  onResolver,
  aviso: avisoDeFuera = null,
}: {
  /** Sube cuando algo cambió (el evento `agenda.pendientes`): se vuelve a pedir la lista. */
  revision: number;
  onCerrar: () => void;
  /** «Ver» de una fila fija: lleva a la Lista con ese filtro. */
  onVer: (filtro: string) => void;
  /** «Resolver» de una solicitud de cambio (sin él, el botón no sale). */
  onResolver?: (solicitudId: string) => void;
  /** Un aviso que viene de fuera (la solicitud que se acaba de resolver, o que otra persona resolvió). */
  aviso?: string | null;
}) {
  const vocabulario = useVocabulario();
  const dialogo = useRef<HTMLDialogElement>(null);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [fallo, setFallo] = useState(false);
  const [cargando, setCargando] = useState(true);
  /** Los pendientes con una acción en curso: sus botones están apagados. */
  const [trabajando, setTrabajando] = useState<ReadonlySet<string>>(new Set());
  const enCurso = useRef(new Set<string>());
  /** Lo que el servidor contestó a una acción de una fila, para esa fila. */
  const [mensajes, setMensajes] = useState<Record<string, string>>({});
  const [aviso, setAviso] = useState<string | null>(null);
  const secuencia = useRef(0);

  const cargar = useCallback(async () => {
    const id = ++secuencia.current;
    setCargando(true);
    const res = await fetch("/api/agenda/pendientes").catch(() => null);
    const json = res?.ok ? ((await res.json().catch(() => null)) as Datos | null) : null;
    // Varias lecturas seguidas: solo vale la última.
    if (id !== secuencia.current) return;
    setCargando(false);
    if (!json || !Array.isArray(json.pendientes)) {
      setFallo(true);
      return;
    }
    setFallo(false);
    setDatos({
      pendientes: json.pendientes,
      citasSinProfesional: json.citasSinProfesional ?? 0,
      citasDeInactivos: json.citasDeInactivos ?? 0,
    });
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar, revision]);

  // Se abre como diálogo modal al montarse; Esc o «Cerrar» lo cierran.
  useEffect(() => {
    const d = dialogo.current;
    if (d && !d.open) d.showModal();
  }, []);

  const marcar = (id: string, activo: boolean) => {
    if (activo) enCurso.current.add(id);
    else enCurso.current.delete(id);
    setTrabajando(new Set(enCurso.current));
  };
  const decir = (id: string, texto: string | null) =>
    setMensajes((previos) => {
      const siguientes = { ...previos };
      if (texto === null) delete siguientes[id];
      else siguientes[id] = texto;
      return siguientes;
    });

  async function accionar(p: PendienteDto, accion: "resolver" | "avisar") {
    // Un doble clic no manda dos veces (el servidor tampoco lo permitiría).
    if (enCurso.current.has(p.id)) return;
    marcar(p.id, true);
    decir(p.id, null);
    setAviso(null);
    try {
      const res = await fetch(`/api/agenda/pendientes/${p.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accion }),
      }).catch(() => null);
      if (!res) {
        decir(p.id, "No se pudo conectar con el servidor. Intenta de nuevo.");
        return;
      }
      const json = (await res.json().catch(() => null)) as
        | { estado?: "enviado" | "no_enviado"; motivo?: string | null; error?: { message?: string } }
        | null;
      if (res.status === 404) {
        // Otra persona (u otra pestaña) ya lo cerró.
        setAviso("Ese pendiente ya estaba resuelto.");
        await cargar();
        return;
      }
      if (!res.ok) {
        decir(p.id, json?.error?.message ?? "No se pudo completar la acción");
        return;
      }
      if (accion === "avisar" && json?.estado === "no_enviado") {
        // No salió: el pendiente sigue abierto y se dice por qué. La lista se vuelve a pedir
        // porque un intento fallido gasta el único intento y el botón ya no se ofrece. El motivo se
        // muestra cuando la lista ya llegó: así nunca se lee «No se envió» junto a un «Enviando…».
        await cargar();
        decir(p.id, `No se envió el aviso: ${textoSinAviso(json.motivo)}`);
        return;
      }
      if (accion === "avisar") setAviso("El aviso salió por WhatsApp.");
      await cargar();
    } finally {
      marcar(p.id, false);
    }
  }

  const filas = datos ? filasFijas(datos, vocabulario) : [];

  return (
    <dialog
      ref={dialogo}
      aria-label="Pendientes"
      onClose={onCerrar}
      className="w-[calc(100%-2rem)] max-w-xl rounded-lg border bg-card p-0 text-foreground shadow-xl backdrop:bg-overlay"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex items-center justify-between gap-3 border-b px-5 py-4">
          <h3 className="text-[16px] font-bold tracking-tight">Pendientes</h3>
          <Button type="button" variant="ghost" size="sm" onClick={() => dialogo.current?.close()}>
            Cerrar
          </Button>
        </header>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {[avisoDeFuera, aviso].map(
            (texto, i) =>
              texto && (
                <p key={i} role="status" className="rounded-sm bg-success-tint px-3 py-2 text-sm text-success-text">
                  {texto}
                </p>
              )
          )}

          {fallo && (
            <p role="alert" className="rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
              {datos ? "No se pudo actualizar la lista." : "No se pudieron cargar los pendientes."}{" "}
              <button type="button" onClick={() => void cargar()} className="font-semibold underline">
                Reintentar
              </button>
            </p>
          )}

          {datos === null && !fallo && cargando && <p className="text-sm text-text-3">Cargando…</p>}

          {filas.map((fila) => (
            <FilaFijaDePendientes key={fila.clave} fila={fila} onVer={() => onVer(fila.filtro)} />
          ))}

          {datos && datos.pendientes.length > 0 && (
            <ul className="space-y-2" aria-label="Pendientes abiertos">
              {datos.pendientes.map((p) => (
                <FilaDePendiente
                  key={p.id}
                  pendiente={p}
                  trabajando={trabajando.has(p.id)}
                  mensaje={mensajes[p.id] ?? null}
                  onAccion={(accion) => void accionar(p, accion)}
                  onResolver={onResolver && p.solicitudId ? () => onResolver(p.solicitudId as string) : undefined}
                />
              ))}
            </ul>
          )}

          {panelVacio(datos) && !fallo && <p className="text-sm text-text-2">Nada pendiente.</p>}
        </div>
      </div>
    </dialog>
  );
}

function FilaFijaDePendientes({ fila, onVer }: { fila: FilaFija; onVer: () => void }) {
  return (
    <div data-fila={fila.clave} className="flex items-center justify-between gap-3 rounded-md border bg-subtle px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-semibold">{fila.texto}</p>
        {fila.ayuda && <p className="text-xs text-text-3">{fila.ayuda}</p>}
      </div>
      <Button type="button" size="sm" variant="outline" onClick={onVer}>
        Ver
      </Button>
    </div>
  );
}

/** Una fila de pendiente: su frase, sus botones y lo que el servidor contestó. */
export function FilaDePendiente({
  pendiente: p,
  trabajando = false,
  mensaje = null,
  onAccion = () => undefined,
  onResolver,
}: {
  pendiente: PendienteDto;
  trabajando?: boolean;
  mensaje?: string | null;
  onAccion?: (accion: "resolver" | "avisar") => void;
  onResolver?: () => void;
}) {
  const { acciones, sinAviso } = botonesDePendiente(p);
  const afectadas = textoCitasAfectadas(p);
  return (
    <li data-pendiente={p.id} data-tipo={p.tipo} className="space-y-2 rounded-md border px-3 py-2.5">
      <div>
        <p className="text-sm font-medium">{frasePendiente(p)}</p>
        {(afectadas || p.sede) && (
          <p className="text-xs text-text-3">{[afectadas, p.sede?.nombre].filter(Boolean).join(" · ")}</p>
        )}
        {!mensaje && sinAviso && <p className="text-xs text-text-3">{sinAviso}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {acciones.map((accion) => {
          switch (accion) {
            case "resolver_solicitud":
              return onResolver ? (
                <Button key={accion} type="button" size="sm" disabled={trabajando} onClick={onResolver}>
                  Resolver
                </Button>
              ) : null;
            case "enviar_aviso":
              return (
                <Button key={accion} type="button" size="sm" disabled={trabajando} onClick={() => onAccion("avisar")}>
                  {trabajando ? "Enviando…" : "Enviar aviso por WhatsApp"}
                </Button>
              );
            case "abrir_chat":
              return (
                <Link
                  key={accion}
                  href={`/inbox?conversation=${encodeURIComponent(p.conversationId ?? "")}`}
                  className="inline-flex h-8 items-center rounded-full border border-border-strong px-3 text-xs font-semibold hover:border-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Abrir chat
                </Link>
              );
            case "ya_avise":
              return (
                <Button key={accion} type="button" size="sm" variant="secondary" disabled={trabajando} onClick={() => onAccion("resolver")}>
                  Ya le avisé
                </Button>
              );
            case "entendido":
              return (
                <Button key={accion} type="button" size="sm" variant="secondary" disabled={trabajando} onClick={() => onAccion("resolver")}>
                  Entendido
                </Button>
              );
          }
        })}
      </div>

      {mensaje && (
        <p role="alert" className="rounded-sm bg-danger-tint px-3 py-2 text-sm text-danger-text">
          {mensaje}
        </p>
      )}
    </li>
  );
}
