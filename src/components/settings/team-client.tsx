"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { UserPlus } from "lucide-react";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { guardarEquipo } from "@/components/settings/guardar-equipo";
import { SelectorAmbito, ambitoCompleto, ambitoInicial, type AmbitoEquipo } from "@/components/settings/selector-ambito";
import { etiquetaDeRolEnEquipo, rolesDeEquipo, type MiembroEquipo, type NumeroRecepcion, type Sede } from "@/lib/equipo";
import { useVocabulario } from "@/components/vocabulario";
import { politicaDelRol } from "@/lib/auth/capacidades";

function FormularioAlta({ sedes, profesionales }: { sedes: Sede[]; profesionales: boolean }) {
  const router = useRouter();
  const [nombre, setNombre] = useState("");
  const [apellido, setApellido] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ambito, setAmbito] = useState(() => ambitoInicial(sedes));
  const [creada, setCreada] = useState<{ email: string; password: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  function generarContrasena() {
    const alfabeto = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const bytes = crypto.getRandomValues(new Uint32Array(14));
    setPassword(Array.from(bytes, (byte) => alfabeto[byte % alfabeto.length]).join(""));
  }

  async function crear(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    setCreada(null);
    const fallo = await guardarEquipo("/api/settings/team", "POST", {
      nombre, apellido, email, password, ...ambito,
    }, "No se pudo crear la cuenta");
    setGuardando(false);
    if (fallo) {
      setError(fallo);
      return;
    }
    setCreada({ email: email.trim(), password });
    setNombre("");
    setApellido("");
    setEmail("");
    setPassword("");
    setAmbito(ambitoInicial(sedes));
    router.refresh();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Crear cuenta de equipo</CardTitle>
        <CardDescription>Comparte la contraseña temporal con la persona después de crear su cuenta.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={crear} className="space-y-4">
          <fieldset disabled={guardando} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="team-name">Nombre</Label>
                <Input id="team-name" required maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="team-apellido">Apellido</Label>
                <Input id="team-apellido" required maxLength={120} value={apellido} onChange={(e) => setApellido(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="team-email">Correo</Label>
              <Input id="team-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="team-password">Contraseña temporal</Label>
              <div className="flex gap-2">
                <Input id="team-password" type="password" autoComplete="new-password" required minLength={8} maxLength={128}
                  placeholder="Mínimo 8 caracteres" value={password} onChange={(e) => setPassword(e.target.value)} />
                <Button type="button" variant="outline" onClick={generarContrasena}>Generar</Button>
              </div>
            </div>
            <SelectorAmbito ambito={ambito} sedes={sedes} profesionales={profesionales} onChange={setAmbito} />
          </fieldset>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {creada && (
            <div role="status" className="rounded-md border border-success-soft bg-success-tint p-3 text-sm text-success-text">
              <p className="font-medium">Cuenta creada</p>
              <p className="mt-1">Copia estos datos antes de salir de la página.</p>
              <p className="mt-1"><code>{creada.email}</code> · <code>{creada.password}</code></p>
              <Button type="button" size="sm" variant="outline" className="mt-2" onClick={() => setCreada(null)}>Ocultar datos</Button>
            </div>
          )}
          <Button type="submit" disabled={guardando || !ambitoCompleto(ambito)}>
            <UserPlus className="h-4 w-4" />
            {guardando ? "Creando…" : "Crear cuenta"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function EditarAmbito({ miembro, sedes, profesionales, cerrar }: {
  miembro: MiembroEquipo;
  sedes: Sede[];
  profesionales: boolean;
  cerrar: () => void;
}) {
  const router = useRouter();
  const [ambito, setAmbito] = useState<AmbitoEquipo>(() => {
    const role = rolesDeEquipo.find((rol) => rol === miembro.role);
    return role ? { role, sedeIds: miembro.sedeIds ?? [] } : ambitoInicial(sedes);
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    const fallo = await guardarEquipo(`/api/settings/team/${encodeURIComponent(miembro.id)}`,
      "PATCH", ambito, "No se pudieron cambiar el rol y las sedes");
    setGuardando(false);
    if (fallo) {
      setError(fallo);
      return;
    }
    cerrar();
    router.refresh();
  }

  return (
    <form onSubmit={guardar} className="space-y-3 border-t pt-3" aria-label={`Editar a ${miembro.name}`}>
      <fieldset disabled={guardando}>
        <SelectorAmbito ambito={ambito} sedes={sedes} profesionales={profesionales} onChange={setAmbito} />
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" disabled={guardando || !ambitoCompleto(ambito)}>
          {guardando ? "Guardando…" : "Guardar cambios"}
        </Button>
        <Button type="button" size="sm" variant="ghost" disabled={guardando} onClick={cerrar}>Cancelar</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  );
}

function PermisoRecepcion({ miembro, numero }: { miembro: MiembroEquipo; numero: NumeroRecepcion }) {
  const router = useRouter();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tieneRecepcion = miembro.tieneRecepcion === true;

  async function cambiarPermiso() {
    setGuardando(true);
    setError(null);
    const fallo = await guardarEquipo("/api/settings/team/recepcion", "PATCH", {
      memberId: miembro.id, phoneNumberId: numero.phoneNumberId, permitir: !tieneRecepcion,
    }, "No se pudo cambiar el permiso de recepción");
    setGuardando(false);
    setError(fallo);
    if (!fallo) router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-t pt-3">
      <span className="min-w-0 flex-1 text-xs text-muted-foreground">
        Recepción de {numero.displayPhoneNumber ?? numero.phoneNumberId}
        {tieneRecepcion ? " · Acceso concedido" : " · Sin acceso"}
      </span>
      <Button type="button" size="sm" variant="outline" disabled={guardando} onClick={cambiarPermiso}>
        {tieneRecepcion ? "Revocar acceso" : "Conceder acceso"}
      </Button>
      {error && <p role="alert" className="basis-full text-sm text-destructive">{error}</p>}
    </div>
  );
}

export function TeamClient({ miembros, sedes, numero, puedeCrear, puedeEditar, profesionales = false }: {
  miembros: MiembroEquipo[];
  sedes: Sede[];
  numero: NumeroRecepcion | undefined;
  puedeCrear: boolean;
  puedeEditar: boolean;
  /** 075 — ¿esta instancia agenda por profesional? Sin la bandera, el rol Profesional no se ofrece. */
  profesionales?: boolean;
}) {
  const router = useRouter();
  const palabraProfesional = useVocabulario().profesional.uno;
  const [editando, setEditando] = useState<string | null>(null);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [guardandoEstado, setGuardandoEstado] = useState(false);
  const [falloEstado, setFalloEstado] = useState<string | null>(null);
  // 069 M04: eliminar del equipo (solo inactivos), con confirmación por nombre.
  const [eliminando, setEliminando] = useState<string | null>(null);
  const [nombreEscrito, setNombreEscrito] = useState("");
  const [guardandoBaja, setGuardandoBaja] = useState(false);
  const [falloBaja, setFalloBaja] = useState<string | null>(null);
  const nombresDeSede = new Map(sedes.map((sede) => [sede.id, sede.nombre]));

  async function cambiarEstado(miembro: MiembroEquipo) {
    setGuardandoEstado(true);
    try {
      const fallo = await guardarEquipo(`/api/settings/team/${encodeURIComponent(miembro.id)}/estado`,
        "PATCH", { activo: miembro.activo === false }, "No se pudo cambiar el acceso del miembro.");
      if (fallo) {
        setFalloEstado(fallo);
        return;
      }
      setConfirmando(null);
      router.refresh();
    } finally {
      setGuardandoEstado(false);
    }
  }

  async function eliminarDelEquipo(miembro: MiembroEquipo) {
    setGuardandoBaja(true);
    setFalloBaja(null);
    try {
      const fallo = await guardarEquipo(`/api/settings/team/${encodeURIComponent(miembro.id)}`,
        "DELETE", {}, "No se pudo eliminar a la persona del equipo.");
      if (fallo) {
        setFalloBaja(fallo);
        return;
      }
      setEliminando(null);
      setNombreEscrito("");
      router.refresh();
    } finally {
      setGuardandoBaja(false);
    }
  }

  const activos = miembros.filter((miembro) => miembro.activo !== false);
  const inactivos = miembros.filter((miembro) => miembro.activo === false);

  function tarjeta(miembro: MiembroEquipo) {
    const { id, role, name, email, sedeIds } = miembro;
    const inactivo = miembro.activo === false;
    const puedeRecibir = politicaDelRol(role)?.["recepcion.leer"] === "numeros";
    const etiqueta = etiquetaDeRolEnEquipo(role, palabraProfesional);
    const nombres = sedeIds?.map((sedeId) => nombresDeSede.get(sedeId)).filter(Boolean).join(", ");
    return (
      <article key={id} aria-label={name} className="space-y-3 rounded-lg border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <ContactAvatar name={name} seed={id} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{name}</p>
            {email && <p className="truncate text-xs text-muted-foreground">{email}</p>}
            {miembro.presencia && (
              <p className="text-xs text-muted-foreground">
                {miembro.presencia === "online" ? "En línea"
                  : miembro.presencia === "por_confirmar" ? "Por confirmar" : "Fuera de línea"}
              </p>
            )}
            {nombres && <p className="text-xs text-muted-foreground">{nombres}</p>}
          </div>
          <Badge variant={role === "owner" ? "default" : "secondary"}>{etiqueta}</Badge>
          {inactivo && <Badge variant="outline">Desactivado</Badge>}
          {puedeEditar && editando !== id && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditando(id)}>Editar rol y sedes</Button>
          )}
          {puedeEditar && confirmando !== id && eliminando !== id && (
            <Button type="button" size="sm" variant="outline" disabled={guardandoEstado} onClick={() => {
              setFalloEstado(null);
              setEliminando(null);
              setConfirmando(id);
            }}>
              {inactivo ? "Reactivar" : "Desactivar"}
            </Button>
          )}
          {puedeEditar && inactivo && confirmando !== id && eliminando !== id && (
            <Button type="button" size="sm" variant="outline" className="text-destructive"
              disabled={guardandoEstado || guardandoBaja} onClick={() => {
                setFalloBaja(null);
                setNombreEscrito("");
                setConfirmando(null);
                setEliminando(id);
              }}>
              Eliminar del equipo
            </Button>
          )}
        </div>
        {puedeEditar && editando === id && (
          <EditarAmbito miembro={miembro} sedes={sedes} profesionales={profesionales} cerrar={() => setEditando(null)} />
        )}
        {numero && puedeRecibir && <PermisoRecepcion miembro={miembro} numero={numero} />}
        {puedeEditar && confirmando === id && (
          <div className="space-y-2 border-t pt-3">
            <p className="text-sm">
              {inactivo ? `${name} podrá iniciar sesión con su rol y sedes actuales.`
                : `Se cerrarán las sesiones de ${name} y su atención pendiente volverá a la cola.`}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" disabled={guardandoEstado} onClick={() => void cambiarEstado(miembro)}>
                {inactivo ? "Confirmar reactivación" : "Confirmar baja"}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={guardandoEstado}
                onClick={() => setConfirmando(null)}>Cancelar</Button>
            </div>
            {falloEstado && <p role="alert" className="text-sm text-destructive">{falloEstado}</p>}
          </div>
        )}
        {puedeEditar && inactivo && eliminando === id && (
          <form className="space-y-2 border-t pt-3" aria-label={`Eliminar a ${name} del equipo`}
            onSubmit={(evento) => {
              evento.preventDefault();
              if (nombreEscrito.trim() === name) void eliminarDelEquipo(miembro);
            }}>
            <p className="text-sm">
              Eliminar a {name} del equipo termina la posibilidad de reactivarla. Sus mensajes, notas,
              cierres y créditos siguen firmados con su nombre. No se borran sus datos personales.
            </p>
            <Label htmlFor={`eliminar-${id}`}>Escribe «{name}» para confirmar</Label>
            <Input id={`eliminar-${id}`} autoComplete="off" disabled={guardandoBaja}
              value={nombreEscrito} onChange={(e) => setNombreEscrito(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" variant="destructive"
                disabled={guardandoBaja || nombreEscrito.trim() !== name}>
                {guardandoBaja ? "Eliminando…" : "Confirmar eliminación"}
              </Button>
              <Button type="button" size="sm" variant="ghost" disabled={guardandoBaja}
                onClick={() => setEliminando(null)}>Cancelar</Button>
            </div>
            {falloBaja && <p role="alert" className="text-sm text-destructive">{falloBaja}</p>}
          </form>
        )}
      </article>
    );
  }

  return (
    <div className="max-w-2xl space-y-6">
      {puedeCrear && <FormularioAlta sedes={sedes} profesionales={profesionales} />}
      <section className="space-y-2" aria-labelledby="miembros-equipo">
        <h3 id="miembros-equipo" className="text-sm font-semibold">Miembros</h3>
        {activos.map(tarjeta)}
      </section>
      {inactivos.length > 0 && (
        <section className="space-y-2" aria-labelledby="miembros-inactivos">
          <h3 id="miembros-inactivos" className="text-sm font-semibold">Inactivos</h3>
          <p className="text-xs text-muted-foreground">
            Reactivar devuelve el acceso. Eliminar del equipo es definitivo para la cuenta en este negocio.
          </p>
          {inactivos.map(tarjeta)}
        </section>
      )}
    </div>
  );
}
