"use client";

import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";
import { pedir } from "@/components/agenda/catalogo-ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { consultaDePersonas, telefonoLimpio, telefonoValido, type Borrador } from "@/lib/agendar-semana";
import { leerJson } from "@/lib/leer-json";
import { DialogoLateral } from "./dialogo-lateral";

/**
 * 080 — El panel «Agendar cita» de la semana: a quién, cuándo, qué, con quién y
 * dónde, con el motivo de lo que no se puede. Ocupa el lugar del riel; la rejilla
 * no se mueve y pinta el bloque de lo elegido, por eso el borrador vive en
 * `BookingsClient`.
 *
 * Qué se puede lo dice el servidor (`GET /api/agenda/opciones-de-hora`); los
 * textos, `agendar-semana.ts`. Es otro diálogo que el del chat
 * (`agendar-hilo.tsx`), que no cambia.
 */

export function AgendarPanel({
  borrador,
  onBorrador,
  onCerrar,
}: {
  borrador: Borrador;
  onBorrador: (cambio: (actual: Borrador) => Borrador) => void;
  onCerrar: () => void;
}) {
  return (
    <DialogoLateral titulo="Agendar cita" panel="agendar" onCerrar={onCerrar}>
      <div className="space-y-4 p-3">
        <Persona elegida={borrador.persona} onElegir={(persona) => onBorrador((b) => ({ ...b, persona }))} />
      </div>
    </DialogoLateral>
  );
}

/* ------------------------------------------------------------- la persona */

const personasSchema = z.object({
  contacts: z.array(z.object({ id: z.string(), name: z.string(), phone: z.string().nullable() })),
});
type PersonaLeida = z.infer<typeof personasSchema>["contacts"][number];
const creadaSchema = z.object({ contact: z.object({ id: z.string(), name: z.string() }) });

const ESPERA_AL_ESCRIBIR_MS = 250;
const MAX_PERSONAS = 8;
const OTRA_SEDE = "Ya hay un contacto con ese teléfono en otra sede. Pídele a un supervisor que lo agende.";
const NO_SE_PUDO_BUSCAR = "No se pudo buscar. Inténtalo de nuevo.";

/**
 * El contacto que ya tiene ese teléfono, si el actor lo ve. Se busca por los
 * últimos 10 dígitos porque el servidor guarda los de México sin el «1» que va
 * tras el «52».
 */
async function quienTieneEse(telefono: string): Promise<PersonaLeida | null> {
  const final = telefono.slice(-10);
  const leido = await leerJson(`/api/contacts?${new URLSearchParams({ q: final })}`, personasSchema);
  const suyos = leido?.contacts.filter((c) => c.phone?.endsWith(final)) ?? [];
  return suyos.length === 1 ? suyos[0]! : null;
}

function Persona({ elegida, onElegir }: { elegida: Borrador["persona"]; onElegir: (persona: Borrador["persona"]) => void }) {
  const id = useId();
  const [texto, setTexto] = useState("");
  const [encontradas, setEncontradas] = useState<PersonaLeida[]>([]);
  const [falla, setFalla] = useState(false);
  const [creando, setCreando] = useState(false);
  /** Ya se eligió o se quitó a alguien: el foco sigue al control que quedó en su lugar. */
  const cambiada = useRef(false);
  const consulta = elegida || creando ? null : consultaDePersonas(texto);

  useEffect(() => {
    setFalla(false);
    if (!consulta) {
      setEncontradas([]);
      return;
    }
    const aborto = new AbortController();
    const espera = window.setTimeout(async () => {
      const leido = await leerJson(`/api/contacts?${new URLSearchParams({ q: consulta })}`, personasSchema, aborto.signal);
      if (aborto.signal.aborted) return;
      setEncontradas(leido?.contacts.slice(0, MAX_PERSONAS) ?? []);
      setFalla(leido === null);
    }, ESPERA_AL_ESCRIBIR_MS);
    return () => {
      window.clearTimeout(espera);
      aborto.abort();
    };
  }, [consulta]);

  function elegir(persona: Borrador["persona"]) {
    cambiada.current = true;
    setTexto("");
    setCreando(false);
    onElegir(persona);
  }

  if (elegida) {
    return (
      <div role="group" aria-label="Persona" className="space-y-1.5">
        <p className="text-sm font-medium" aria-hidden>Persona</p>
        <div className="flex min-h-9 items-center justify-between gap-2 rounded-md border px-3">
          <span className="min-w-0 truncate text-sm font-semibold">{elegida.nombre}</span>
          <Button type="button" size="sm" variant="ghost" data-foco-inicial autoFocus={cambiada.current} onClick={() => elegir(null)}>
            Cambiar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Label htmlFor={`${id}-persona`}>Persona</Label>
      <Input
        id={`${id}-persona`}
        data-foco-inicial
        autoFocus={cambiada.current}
        autoComplete="off"
        placeholder="Nombre o teléfono"
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setCreando(false);
        }}
      />
      {encontradas.length > 0 && (
        <ul aria-label="Personas encontradas" className="overflow-hidden rounded-md border">
          {encontradas.map((c) => (
            <li key={c.id} className="border-b last:border-b-0">
              <button
                type="button"
                data-persona={c.id}
                onClick={() => elegir({ id: c.id, nombre: c.name })}
                className="flex min-h-10 w-full flex-col justify-center px-3 py-1.5 text-left hover:bg-row-hover focus-visible:bg-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand"
              >
                <span className="w-full truncate text-sm font-medium">{c.name}</span>
                {c.phone && <span className="font-mono text-[11px] text-text-3">{c.phone}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {falla && <p role="alert" className="text-sm text-danger-text">{NO_SE_PUDO_BUSCAR}</p>}
      {texto.trim() !== "" && !creando && (
        <Button type="button" size="sm" variant="outline" className="max-w-full" onClick={() => setCreando(true)}>
          <span className="truncate">Crear a “{texto.trim()}”</span>
        </Button>
      )}
      {creando && <CrearPersona nombreInicial={texto.trim()} onElegir={elegir} />}
    </div>
  );
}

function CrearPersona({ nombreInicial, onElegir }: { nombreInicial: string; onElegir: (persona: Borrador["persona"]) => void }) {
  const id = useId();
  const [nombre, setNombre] = useState(nombreInicial);
  const [telefono, setTelefono] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [creando, setCreando] = useState(false);

  async function crear() {
    setCreando(true);
    setError(null);
    const phone = telefonoLimpio(telefono);
    const respuesta = await pedir("/api/contacts", "POST", { name: nombre.trim(), phone }, "No se pudo crear el contacto.");
    if (!respuesta.ok && respuesta.code === "duplicate") {
      const existente = await quienTieneEse(phone);
      setCreando(false);
      if (existente) onElegir({ id: existente.id, nombre: existente.name });
      else setError(OTRA_SEDE);
      return;
    }
    setCreando(false);
    const creada = respuesta.ok ? creadaSchema.safeParse(respuesta.json) : null;
    if (creada?.success) onElegir({ id: creada.data.contact.id, nombre: creada.data.contact.name, nueva: true });
    else setError(respuesta.ok ? "No se pudo crear el contacto." : respuesta.message);
  }

  return (
    <form
      aria-label="Crear a la persona"
      className="space-y-3 rounded-md border p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!creando && nombre.trim() && telefonoValido(telefono)) void crear();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-nombre`}>Nombre</Label>
        <Input id={`${id}-nombre`} maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-telefono`}>Teléfono con indicativo</Label>
        <Input
          id={`${id}-telefono`}
          type="tel"
          inputMode="tel"
          autoFocus
          autoComplete="off"
          aria-describedby={error ? `${id}-error` : undefined}
          value={telefono}
          onChange={(e) => setTelefono(e.target.value)}
        />
        {error && <p id={`${id}-error`} role="alert" className="text-sm text-danger-text">{error}</p>}
      </div>
      <Button type="submit" size="sm" disabled={creando || !nombre.trim() || !telefonoValido(telefono)}>
        {creando ? "Creando…" : "Crear y elegir"}
      </Button>
    </form>
  );
}
