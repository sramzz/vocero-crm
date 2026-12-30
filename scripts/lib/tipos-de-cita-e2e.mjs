// 079 — Datos y ayudantes de los guiones E2E de los tipos de cita y la
// preferencia entre doctores (specs/079-tipos-de-cita-y-preferencia/e2e.md § 2
// y § 3).
//
// Todo lo común (comprobaciones, sesiones, llamadas, la clínica de prueba)
// viene de `profesionales-e2e.mjs`; aquí solo está lo que la 079 añade: tres
// tipos de cita con precio, sesiones y consultorios, y cómo se vuelve a dejar
// la clínica entre una sección y otra.
import {
  C,
  CORRIDA,
  PN,
  api,
  asumir,
  encenderModo,
  limpiarEstado,
  sql,
  until,
} from "./profesionales-e2e.mjs";
import { utcDe } from "./profesionales-fechas.mjs";

/** Los tres tipos de e2e.md § 3. `especialidad` es la clave de `C.esp`; `salas`, las de `C.salas`. */
export const DATOS_079 = {
  resina: {
    nombre: "079 Sonrisa en resina", duracionMinutos: 60, especialidad: "sonrisa",
    precioCentavos: 180000000, sesiones: 2, salas: null,
    ocultoAlAgente: false, agendablePorAgente: true, orden: 20,
  },
  porcelana: {
    nombre: "079 Sonrisa en porcelana", duracionMinutos: 90, especialidad: "sonrisa",
    precioCentavos: 450000000, sesiones: 3, salas: ["c2"],
    ocultoAlAgente: true, agendablePorAgente: false, orden: 21,
  },
  limpieza: {
    nombre: "079 Limpieza", duracionMinutos: 30, especialidad: null,
    precioCentavos: null, sesiones: null, salas: null,
    ocultoAlAgente: false, agendablePorAgente: true, orden: 22,
  },
};

/** Los ids que deja `prepararCatalogo079()`. */
export const C79 = { srv: { resina: null, porcelana: null, limpieza: null } };

/** Lanza si la respuesta no es la esperada: una base mal preparada invalida todo el guion. */
function exigir(r, estados, que) {
  if (!estados.includes(r.status)) {
    throw new Error(`${que}: status=${r.status} ${JSON.stringify(r.json?.error ?? null)}`);
  }
  return r;
}

/**
 * Idempotente: crea los tres tipos si faltan y los deja con los valores de la
 * tabla. Los campos que una fase todavía no conoce se mandan igual: los
 * esquemas del catálogo no son estrictos y Zod los descarta.
 */
export async function prepararCatalogo079() {
  if (!C.esp.sonrisa || !C.salas.c2) throw new Error("prepararCatalogo079(): llama primero a prepararCatalogo()");
  const servicios = exigir(await api("/api/agenda/servicios?todos=1"), [200], "no se listaron los tipos de cita").json?.servicios ?? [];
  for (const [clave, t] of Object.entries(DATOS_079)) {
    const cuerpo = {
      duracionMinutos: t.duracionMinutos,
      especialidadId: t.especialidad ? C.esp[t.especialidad] : null,
      descripcion: null,
      equipamientoRequerido: null,
      precioCentavos: t.precioCentavos,
      sesiones: t.sesiones,
      salaIds: t.salas ? t.salas.map((s) => C.salas[s]) : null,
      ocultoAlAgente: t.ocultoAlAgente,
      agendablePorAgente: t.agendablePorAgente,
      orden: t.orden,
    };
    const existente = servicios.find((s) => s.nombre === t.nombre);
    if (existente) {
      exigir(
        await api(`/api/agenda/servicios/${existente.id}`, { method: "PATCH", body: { ...cuerpo, activo: true } }),
        [200], `no se dejó ${t.nombre} como en la tabla`
      );
      C79.srv[clave] = existente.id;
    } else {
      const r = exigir(
        await api("/api/agenda/servicios", { method: "POST", body: { nombre: t.nombre, ...cuerpo } }),
        [201], `no se creó ${t.nombre}`
      );
      C79.srv[clave] = r.json.servicio.id;
    }
  }
}

/**
 * `limpiarEstado()` de la 075 y, además, solo en la organización del
 * propietario: sin exclusiones, cada doctor en su lugar general con peso 1, la
 * regla en «orden», el paso en 30 minutos y los tres tipos como en la tabla.
 */
export async function limpiarEstado079() {
  await limpiarEstado();
  const org = C.organizationId;
  const [{ hay }] = await sql`SELECT to_regclass('profesional_servicio_excluido') IS NOT NULL AS hay`;
  if (hay) {
    await sql`DELETE FROM profesional_servicio_excluido WHERE organization_id = ${org}`;
    await sql`UPDATE profesional_especialidad pe SET orden = p.orden, peso = 1
      FROM profesional p
      WHERE p.organization_id = pe.organization_id AND p.id = pe.profesional_id AND pe.organization_id = ${org}`;
  }
  await encenderModo();
  exigir(
    await api("/api/calendar/settings", { method: "PUT", body: { slotMinutes: 30 } }),
    [200], "no se dejó el paso de las horas en 30 minutos"
  );
  await prepararCatalogo079();
}

/**
 * `pacienteNuevo` con otra serie de teléfonos (`57301…`): diez personas más por
 * corrida, para las secciones que necesitan varias a la vez.
 */
export async function pacienteExtra(n) {
  if (!Number.isInteger(n) || n < 0 || n > 9) throw new Error(`pacienteExtra(${n}): n va de 0 a 9`);
  const telefono = `57301${CORRIDA}${n}`;
  const texto = `Hola, quiero una cita (${CORRIDA}.${n})`;
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    timeout: 180000,
    body: {
      phoneNumberId: PN,
      from: telefono,
      name: `Paciente extra ${CORRIDA}-${n}`,
      text: texto,
      waMessageId: `wamid.e2e.079.${telefono}`,
    },
  });
  let hilo = null;
  const llego = await until(async () => {
    hilo = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.contact?.phone === telefono) ?? null;
    if (!hilo) return false;
    return ((await api(`/api/conversations/${hilo.id}/messages`)).json?.messages ?? []).some((m) => m.text === texto);
  });
  if (!llego) throw new Error(`no entró el mensaje de ${telefono}`);
  return { contactId: hilo.contact.id, conversationId: hilo.id, telefono };
}

/** `GET /api/calendar/availability?<q>` como propietario, ya desarmada. */
export async function horasDe(q) {
  const r = await api(`/api/calendar/availability?${q}`);
  return {
    status: r.status,
    slots: r.json?.slots ?? [],
    opciones: r.json?.opciones ?? null,
    preferido: r.json?.preferido ?? null,
    motivoVacio: r.json?.motivoVacio ?? null,
  };
}

/** La hora de esa lista que empieza ese día a esa hora de Bogotá, o `null`. */
export function horaEn(slots, dia, hhmm) {
  const inicio = Date.parse(utcDe(dia, hhmm));
  return (slots ?? []).find((s) => Date.parse(s.startUtc) === inicio) ?? null;
}

/**
 * `POST /api/bookings` como propietario, con el contacto y su conversación.
 * Antes toma el hilo: sin él la ruta responde 404 «Contacto no encontrado».
 * Un paciente con el que el cerebro va a RESERVAR no pasa por aquí antes:
 * con el hilo tomado el cerebro ya no atiende.
 */
export async function agendar(paciente, startUtc, extra = {}) {
  const tomado = await asumir(paciente.conversationId);
  if (tomado.status >= 400) throw new Error(`no se tomó el hilo: status=${tomado.status} ${JSON.stringify(tomado.json).slice(0, 200)}`);
  return api("/api/bookings", {
    method: "POST",
    body: {
      kind: "session",
      contactId: paciente.contactId,
      conversationId: paciente.conversationId,
      startUtc,
      ...extra,
    },
  });
}

/** Lo que la base guardó de una cita. */
export async function filaDeCita(id) {
  const [fila] = await sql`SELECT profesional_id, sala_id, servicio_id, duration_minutes, status
    FROM booking WHERE id = ${id ?? ""}`;
  return fila ?? null;
}
