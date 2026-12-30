"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { etiquetasDelPaso, TEXTO_REGLA, textoDelInterruptor, type ReglaProfesional } from "@/lib/agenda-profesionales";
import {
  CONNECTOR_META,
  CONNECTOR_ORDER,
  type ConnectorId,
} from "@/lib/agenda-connectors";
import { ConnectorCredentials } from "@/components/settings/connector-credentials";
import { RecordatoriosCard } from "@/components/settings/recordatorios-card";
import { FestivosCard } from "@/components/settings/festivos-card";
import { guardarEquipo } from "@/components/settings/guardar-equipo";
import { useVocabulario } from "@/components/vocabulario";
import { enFrase, VOCABULARIOS, type Vocabulario } from "@/lib/vocabulario";

/**
 * 015 — Ajustes → Agenda: cuándo atiende el negocio y cómo se entrega la
 * reunión. 070 — y, al final, los recordatorios y avisos de cada cita.
 */

type Interval = { start: string; end: string };
type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
type WeeklyHours = Partial<Record<DayKey, Interval[]>>;

type Settings = {
  weeklyHours: WeeklyHours;
  slotMinutes: number;
  bufferMinutes: number;
  minNoticeHours: number;
  maxDaysAhead: number;
  timezone: string;
  connector: ConnectorId;
  meetingLink: string | null;
  googleMeetPorDefecto: boolean;
  /** 075 — «Agendar por {profesional}» y la regla de a quién se ofrece una hora. */
  agendarPorProfesional?: boolean;
  reglaProfesional?: ReglaProfesional;
};

const DAYS: { key: DayKey; label: string }[] = [
  { key: "mon", label: "Lunes" },
  { key: "tue", label: "Martes" },
  { key: "wed", label: "Miércoles" },
  { key: "thu", label: "Jueves" },
  { key: "fri", label: "Viernes" },
  { key: "sat", label: "Sábado" },
  { key: "sun", label: "Domingo" },
];

const DEFAULT_INTERVAL: Interval = { start: "09:00", end: "18:00" };

type PalabraClave = keyof Vocabulario;

const FILAS_DE_PALABRAS: { clave: PalabraClave; titulo: string }[] = [
  { clave: "profesional", titulo: "Quien atiende" },
  { clave: "sala", titulo: "Dónde se atiende" },
  { clave: "servicio", titulo: "Lo que se agenda" },
];

/**
 * 075 — Las palabras del negocio (plan § 11 y § 12): cómo se llama quien
 * atiende, el lugar y lo que se agenda. Dos preajustes rellenan los campos;
 * «Guardar» hace el PUT y refresca el servidor para que el menú cambie sin
 * recargar la página.
 */
function PalabrasCard() {
  const router = useRouter();
  const actual = useVocabulario();
  const [palabras, setPalabras] = useState<Vocabulario>(actual);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function cambiar(clave: PalabraClave, parte: "uno" | "varios", valor: string) {
    setPalabras((p) => ({ ...p, [clave]: { ...p[clave], [parte]: valor } }));
    setGuardado(false);
  }

  function preajuste(v: Vocabulario) {
    setPalabras({
      profesional: { ...v.profesional },
      sala: { ...v.sala },
      servicio: { ...v.servicio },
    });
    setGuardado(false);
    setError(null);
  }

  const completas = FILAS_DE_PALABRAS.every(({ clave }) =>
    [palabras[clave].uno, palabras[clave].varios].every((t) => t.trim().length > 0)
  );

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    setGuardando(true);
    setError(null);
    setGuardado(false);
    const fallo = await guardarEquipo(
      "/api/settings/vocabulario",
      "PUT",
      { vocabulario: palabras },
      "No se pudieron guardar las palabras"
    );
    setGuardando(false);
    if (fallo) {
      setError(fallo);
      return;
    }
    setGuardado(true);
    router.refresh();
  }

  return (
    <Card role="region" aria-labelledby="palabras-titulo">
      <CardHeader>
        <CardTitle id="palabras-titulo">Palabras</CardTitle>
        <CardDescription>
          Cómo llama tu negocio a quien atiende, al lugar y a lo que se agenda.
          Se usan en el menú y en las pantallas de la agenda.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={guardar}>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Preajustes">
            <Button type="button" variant="outline" size="sm" disabled={guardando} onClick={() => preajuste(VOCABULARIOS.clinica)}>
              Clínica
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={guardando} onClick={() => preajuste(VOCABULARIOS.general)}>
              General
            </Button>
          </div>
          {FILAS_DE_PALABRAS.map(({ clave, titulo }) => (
            <fieldset key={clave} className="space-y-1.5">
              <legend className="text-sm font-medium">{titulo}</legend>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  aria-label={`${titulo}, singular`}
                  placeholder="Singular"
                  maxLength={30}
                  disabled={guardando}
                  value={palabras[clave].uno}
                  onChange={(e) => cambiar(clave, "uno", e.target.value)}
                />
                <Input
                  aria-label={`${titulo}, plural`}
                  placeholder="Plural"
                  maxLength={30}
                  disabled={guardando}
                  value={palabras[clave].varios}
                  onChange={(e) => cambiar(clave, "varios", e.target.value)}
                />
              </div>
            </fieldset>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={guardando || !completas}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
            {guardado && <span role="status" className="text-sm text-brand-text">Guardado</span>}
            {error && <span role="alert" className="text-sm text-destructive">{error}</span>}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

const REGLAS = Object.entries(TEXTO_REGLA).map(([valor, texto]) => ({ valor, texto }));

/**
 * 075 — «Agendar por {profesional}» (T34): el interruptor del modo y la regla
 * de a quién se ofrece una hora. Cada cambio se guarda al momento (no espera
 * al «Guardar» de más arriba) y solo toca esas dos llaves; el servidor decide
 * si se puede encender y, si no, dice qué falta.
 */
function ModoProfesionalCard({
  settings,
  requisitos,
  onGuardado,
}: {
  settings: Settings;
  requisitos: string[];
  onGuardado: (cambio: Pick<Settings, "agendarPorProfesional" | "reglaProfesional">) => void;
}) {
  const vocabulario = useVocabulario();
  const router = useRouter();
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const encendido = settings.agendarPorProfesional === true;
  const regla = settings.reglaProfesional ?? "orden";
  const textos = textoDelInterruptor(vocabulario);
  // Apagarlo siempre se puede; encenderlo, solo con todo lo necesario cargado.
  const sinRequisitos = !encendido && requisitos.length > 0;

  async function guardar(cambio: { agendarPorProfesional?: boolean; reglaProfesional?: ReglaProfesional }) {
    setGuardando(true);
    setGuardado(false);
    setError(null);
    const res = await fetch("/api/calendar/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cambio),
    }).catch(() => null);
    setGuardando(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo guardar");
      return;
    }
    const data = (await res.json()) as { settings: Settings };
    onGuardado({
      agendarPorProfesional: data.settings.agendarPorProfesional,
      reglaProfesional: data.settings.reglaProfesional,
    });
    setGuardado(true);
    // El menú (contador de pendientes de Citas) depende del interruptor: se vuelve a leer.
    if (cambio.agendarPorProfesional !== undefined) router.refresh();
  }

  return (
    <Card role="region" aria-labelledby="modo-profesional-titulo">
      <CardHeader>
        <CardTitle id="modo-profesional-titulo">{textos.titulo}</CardTitle>
        <CardDescription>
          {encendido ? textos.ayuda : "Apagado, las citas se agendan como siempre."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-medium">{encendido ? "Encendido" : "Apagado"}</p>
          <Switch
            label={textos.titulo}
            checked={encendido}
            disabled={guardando || sinRequisitos}
            onCheckedChange={(siguiente) => void guardar({ agendarPorProfesional: siguiente })}
          />
        </div>
        {sinRequisitos && (
          <div className="space-y-1 text-sm text-text-2">
            <p>Para encenderlo falta:</p>
            <ul className="list-disc space-y-0.5 pl-5">
              {requisitos.map((frase) => (
                <li key={frase}>{frase}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="regla-profesional">Cuando varios pueden atender</Label>
          <select
            id="regla-profesional"
            value={regla}
            disabled={guardando}
            onChange={(e) => void guardar({ reglaProfesional: e.target.value as ReglaProfesional })}
            className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:border-brand focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft disabled:opacity-50"
          >
            {REGLAS.map((r) => (
              <option key={r.valor} value={r.valor}>
                {r.texto}
              </option>
            ))}
          </select>
          {(regla === "azar" || regla === "reparto") && (
            <p className="text-xs text-text-3">
              {`Cada persona ve siempre al mismo ${enFrase(vocabulario.profesional.uno)}. Los pesos se ajustan en Ajustes → ${vocabulario.profesional.varios}.`}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3" aria-live="polite">
          {guardando && <span className="text-sm text-text-3">Guardando…</span>}
          {guardado && <span role="status" className="text-sm text-brand-text">Guardado</span>}
          {error && <span role="alert" className="text-sm text-destructive">{error}</span>}
        </div>
      </CardContent>
    </Card>
  );
}

export function AgendaClient({
  esPropietario,
  profesionales = false,
}: {
  esPropietario: boolean;
  /** 075 — Con la bandera PROFESIONALES, la tarjeta «Palabras» al final. */
  profesionales?: boolean;
}) {
  const [settings, setSettings] = useState<Settings | null>(null);
  // 075 — Lo que falta para encender el modo; solo viene con la bandera PROFESIONALES.
  const [requisitos, setRequisitos] = useState<string[] | null>(null);
  const vocabulario = useVocabulario();
  const [slots, setSlots] = useState<{ label: string }[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void (async () => {
      const [cfg, avail] = await Promise.all([
        fetch("/api/calendar/settings").catch(() => null),
        fetch("/api/calendar/availability").catch(() => null),
      ]);
      if (cfg?.ok) {
        const data = (await cfg.json()) as { settings: Settings; profesionales?: { requisitos?: string[] } };
        setSettings(data.settings);
        if (data.profesionales) setRequisitos(data.profesionales.requisitos ?? []);
      }
      if (avail?.ok) {
        const data = (await avail.json()) as { slots: { label: string }[] };
        setSlots(data.slots.slice(0, 5));
      } else {
        setSlots([]);
      }
    })();
  }, []);

  async function refreshPreview() {
    const res = await fetch("/api/calendar/availability").catch(() => null);
    if (!res?.ok) return setSlots([]);
    const data = (await res.json()) as { slots: { label: string }[] };
    setSlots(data.slots.slice(0, 5));
  }

  function patch(next: Partial<Settings>) {
    setSettings((s) => (s ? { ...s, ...next } : s));
    setSaved(false);
  }

  function toggleDay(day: DayKey) {
    if (!settings) return;
    const current = settings.weeklyHours[day];
    const weeklyHours = { ...settings.weeklyHours };
    if (current && current.length > 0) delete weeklyHours[day];
    else weeklyHours[day] = [{ ...DEFAULT_INTERVAL }];
    patch({ weeklyHours });
  }

  function setIntervalAt(day: DayKey, index: number, next: Partial<Interval>) {
    if (!settings) return;
    const intervals = [...(settings.weeklyHours[day] ?? [])];
    const current = intervals[index];
    if (!current) return;
    intervals[index] = { ...current, ...next };
    patch({ weeklyHours: { ...settings.weeklyHours, [day]: intervals } });
  }

  function addInterval(day: DayKey) {
    if (!settings) return;
    const intervals = [...(settings.weeklyHours[day] ?? [])];
    intervals.push({ start: "16:00", end: "18:00" });
    patch({ weeklyHours: { ...settings.weeklyHours, [day]: intervals } });
  }

  function removeInterval(day: DayKey, index: number) {
    if (!settings) return;
    const intervals = (settings.weeklyHours[day] ?? []).filter(
      (_, i) => i !== index
    );
    const weeklyHours = { ...settings.weeklyHours };
    if (intervals.length === 0) delete weeklyHours[day];
    else weeklyHours[day] = intervals;
    patch({ weeklyHours });
  }

  async function save() {
    if (!settings) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    const res = await fetch("/api/calendar/settings", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        weeklyHours: settings.weeklyHours,
        slotMinutes: settings.slotMinutes,
        bufferMinutes: settings.bufferMinutes,
        minNoticeHours: settings.minNoticeHours,
        maxDaysAhead: settings.maxDaysAhead,
        timezone: settings.timezone.trim(),
        connector: settings.connector,
        meetingLink: settings.meetingLink?.trim()
          ? settings.meetingLink.trim()
          : null,
        googleMeetPorDefecto: settings.googleMeetPorDefecto,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo guardar");
      return;
    }
    const data = (await res.json()) as { settings: Settings };
    setSettings(data.settings);
    setSaved(true);
    void refreshPreview();
  }

  if (!settings) return <p className="text-sm text-text-3">Cargando…</p>;

  // 075 — Con la bandera, el paso y la limpieza cambian de nombre si el modo está encendido.
  const modulo = requisitos !== null;
  const etiquetas = etiquetasDelPaso(modulo && settings.agendarPorProfesional === true, vocabulario);

  return (
    <div className="max-w-2xl space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Horario de atención</CardTitle>
          <CardDescription>
            En qué franjas puede agendarte un cliente. Las horas son las de tu
            zona; un día sin franjas está cerrado.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {DAYS.map((day) => {
            const intervals = settings.weeklyHours[day.key] ?? [];
            const open = intervals.length > 0;
            return (
              <div key={day.key} className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:gap-3">
                <button
                  type="button"
                  onClick={() => toggleDay(day.key)}
                  className={cn(
                    "w-24 shrink-0 rounded-sm px-2 py-1 text-left text-sm font-medium transition-colors sm:mt-1",
                    open
                      ? "bg-brand-tint text-brand-text"
                      : "text-text-3 hover:bg-accent"
                  )}
                >
                  {day.label}
                </button>
                <div className="flex-1 space-y-1.5">
                  {!open && <span className="text-sm text-text-3">Cerrado</span>}
                  {intervals.map((iv, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <Input
                        type="time"
                        value={iv.start}
                        onChange={(e) =>
                          setIntervalAt(day.key, i, { start: e.target.value })
                        }
                        className="min-w-0 flex-1 sm:w-36 sm:flex-none"
                      />
                      <span className="text-text-3">a</span>
                      <Input
                        type="time"
                        value={iv.end}
                        onChange={(e) =>
                          setIntervalAt(day.key, i, { end: e.target.value })
                        }
                        className="min-w-0 flex-1 sm:w-36 sm:flex-none"
                      />
                      <button
                        type="button"
                        onClick={() => removeInterval(day.key, i)}
                        className="text-sm text-text-3 hover:text-foreground"
                        aria-label="Quitar franja"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {open && (
                    <button
                      type="button"
                      onClick={() => addInterval(day.key)}
                      className="text-xs text-brand-text hover:underline"
                    >
                      + otra franja
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cómo se generan los huecos</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="slot">{etiquetas.paso}</Label>
            <Input
              id="slot"
              type="number"
              min={modulo ? 5 : 10}
              max={240}
              value={settings.slotMinutes}
              onChange={(e) => patch({ slotMinutes: Number(e.target.value) })}
            />
            {etiquetas.pasoAyuda && <p className="text-xs text-text-3">{etiquetas.pasoAyuda}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="buffer">{etiquetas.limpieza}</Label>
            <Input
              id="buffer"
              type="number"
              min={0}
              max={120}
              value={settings.bufferMinutes}
              onChange={(e) => patch({ bufferMinutes: Number(e.target.value) })}
            />
            {etiquetas.limpiezaAyuda && <p className="text-xs text-text-3">{etiquetas.limpiezaAyuda}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="notice">Aviso mínimo (horas)</Label>
            <Input
              id="notice"
              type="number"
              min={0}
              max={72}
              value={settings.minNoticeHours}
              onChange={(e) => patch({ minNoticeHours: Number(e.target.value) })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="ahead">Agenda abierta (días)</Label>
            <Input
              id="ahead"
              type="number"
              min={1}
              max={120}
              value={settings.maxDaysAhead}
              onChange={(e) => patch({ maxDaysAhead: Number(e.target.value) })}
            />
          </div>
          <div className="col-span-2 space-y-1.5">
            <Label htmlFor="tz">Zona horaria</Label>
            <Input
              id="tz"
              value={settings.timezone}
              onChange={(e) => patch({ timezone: e.target.value })}
              placeholder="America/Mexico_City"
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cómo se entrega la reunión</CardTitle>
          <CardDescription>
            El enlace fijo no depende de nadie. Los demás conectan con tu propia
            cuenta del proveedor y, si alguna vez falla, la cita se agenda igual
            y el enlace queda pendiente de reintentar.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {CONNECTOR_ORDER.map((id) => {
            const meta = CONNECTOR_META[id];
            const active = settings.connector === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => patch({ connector: id })}
                className={cn(
                  "block w-full rounded-sm border px-3 py-2.5 text-left transition-colors",
                  active
                    ? "border-brand bg-brand-tint"
                    : "border-border hover:bg-accent"
                )}
              >
                <span
                  className={cn(
                    "block text-sm font-semibold",
                    active && "text-brand-text"
                  )}
                >
                  {meta.label}
                  {!meta.external && (
                    <span className="ml-2 text-[11px] font-normal text-text-3">
                      sin dependencias
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-xs text-text-2">
                  {meta.description}
                </span>
              </button>
            );
          })}
        </CardContent>
      </Card>

      {settings.connector === "enlace-fijo" && (
        <Card>
          <CardHeader>
            <CardTitle>Tu sala de siempre</CardTitle>
            <CardDescription>
              Se comparte tal cual al confirmar una cita. Si lo dejas vacío, las
              citas se agendan igual y sin enlace — nadie promete un enlace que
              no existe.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Input
              value={settings.meetingLink ?? ""}
              onChange={(e) => patch({ meetingLink: e.target.value })}
              placeholder="https://…  (opcional)"
            />
          </CardContent>
        </Card>
      )}

      {settings.connector === "google" && (
        <Card>
          <CardHeader>
            <CardTitle>Videollamada de las citas nuevas</CardTitle>
            <CardDescription>
              Qué pasa cuando quien agenda (tu equipo o el agente) no decide si
              la cita lleva Google Meet. Puede cambiarse cita por cita; las
              citas anteriores conservan la suya.
              {!esPropietario && " Solo el propietario puede cambiarlo."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2" role="radiogroup" aria-label="Google Meet por defecto">
            {([[true, "Con Meet", "Cada cita nueva crea su enlace de Google Meet."],
              [false, "Sin Meet", "El evento se crea en tu calendario sin videollamada (citas presenciales)."]] as const)
              .map(([valor, titulo, ayuda]) => {
                const active = settings.googleMeetPorDefecto === valor;
                return (
                  <button
                    key={titulo}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={!esPropietario}
                    onClick={() => patch({ googleMeetPorDefecto: valor })}
                    className={cn(
                      "block w-full rounded-sm border px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                      active ? "border-brand bg-brand-tint" : "border-border hover:bg-accent"
                    )}
                  >
                    <span className={cn("block text-sm font-semibold", active && "text-brand-text")}>{titulo}</span>
                    <span className="mt-0.5 block text-xs text-text-2">{ayuda}</span>
                  </button>
                );
              })}
          </CardContent>
        </Card>
      )}

      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={saving}>
          {saving ? "Guardando…" : "Guardar"}
        </Button>
        {saved && <span className="text-sm text-brand-text">Guardado</span>}
        {error && <span className="text-sm text-destructive">{error}</span>}
      </div>

      {/* Las credenciales se guardan por su cuenta, no con el botón de arriba:
          se validan contra el proveedor antes de tocar la base. */}
      {settings.connector !== "enlace-fijo" && (
        <ConnectorCredentials connector={settings.connector} />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Próximos huecos</CardTitle>
          <CardDescription>
            Lo que se le ofrecería a un cliente ahora mismo.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {slots === null && <p className="text-sm text-text-3">Calculando…</p>}
          {slots?.length === 0 && (
            <p className="text-sm text-text-3">
              Sin huecos: revisa el horario, el aviso mínimo o si ya está todo
              ocupado.
            </p>
          )}
          {slots && slots.length > 0 && (
            <ul className="space-y-1 text-sm">
              {slots.map((s, i) => (
                <li key={i}>{s.label}</li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <RecordatoriosCard />

      {requisitos !== null && (
        <ModoProfesionalCard
          settings={settings}
          requisitos={requisitos}
          onGuardado={(cambio) => setSettings((s) => (s ? { ...s, ...cambio } : s))}
        />
      )}

      {profesionales && <PalabrasCard />}
      {/* 078 — Los festivos solo sirven con el modo encendido; con el interruptor
          apagado esta pantalla no pide ninguna ruta de /api/agenda/ (075 R3). */}
      {profesionales && settings.agendarPorProfesional === true && <FestivosCard />}
    </div>
  );
}
