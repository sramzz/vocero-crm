/**
 * Self-test E2E de comportamiento — 078: con `PROFESIONALES` apagada la
 * disponibilidad por fecha no existe, y la agenda clásica conserva lo que ganó
 * (hasta 120 días y el reparto que salta al primer día con horas).
 * Diseño: specs/078-disponibilidad-por-fecha/e2e.md § 5
 *
 * Uso: node --env-file=.env.e2e-075 scripts/e2e-disponibilidad-sin-bandera.mjs
 * Requiere la app local en :3260 con AGENDA=on, PROFESIONALES=off y los mocks,
 * sobre la base `vocero_075_e2e`.
 */
import { api, cerebro, guardias, navegador, ok, pacienteNuevo, prepararBase, resumen, sesionDelPropietario, sql, BASE } from "./lib/profesionales-e2e.mjs";
import { diaDeSemana, hoyEnBogota, sumarDias } from "./lib/profesionales-fechas.mjs";
import { exigir, visto } from "./lib/disponibilidad-e2e.mjs";

const HOY = hoyEnBogota();
const AJUSTES = "/api/calendar/settings";
const leerAjustes = async () => exigir(await api(AJUSTES), [200], "no se leyó la agenda").settings;
const ajustar = async (body) => exigir(await api(AJUSTES, { method: "PUT", body }), [200], "no se guardó la agenda");

async function rutas() {
  const base = "/api/agenda/disponibilidad";
  const fecha = sumarDias(HOY, 7);
  const cuerpo = {
    profesionalId: "prof_x", clase: "atiende", dias: [fecha], repetir: null, rangos: [{ inicio: "09:00", fin: "12:00" }],
    todoElDia: false, motivo: null, sedeId: "sede_x", salaId: null, reemplaza: null,
  };
  const pedidas = [
    ["GET", `${base}?profesionalId=prof_x&from=${HOY}&to=${fecha}`],
    ["GET", `${base}/profesionales`],
    ["POST", `${base}/fechas`, cuerpo],
    ["POST", `${base}/fechas/quitar`, { profesionalId: "prof_x", alcance: "dia", ids: ["fch_x"], ausenciaIds: [], serieId: null }],
    ["GET", "/api/agenda/festivos"],
    ["PUT", "/api/agenda/festivos", { festivos: [{ fecha, nombre: "Festivo de prueba" }] }],
  ];
  const vistas = [];
  for (const [method, ruta, body] of pedidas) vistas.push(`${method} ${ruta.split("?")[0]} → ${(await api(ruta, { method, body })).status}`);
  ok("RG3 las rutas de disponibilidad responden 404", vistas.every((v) => v.endsWith("→ 404")), vistas.join(" · "));

  const paginas = [];
  for (const ruta of ["/bookings/disponibilidad", "/bookings/disponibilidad/semana"]) {
    const r = await sesionDelPropietario().request.get(`${BASE}${ruta}`, { timeout: 90000 });
    paginas.push([r.status(), new URL(r.url()).pathname].join(" "));
  }
  // La ruta final también: un 404 tras una redirección a otra página no diría nada de esta.
  ok("RG3 las páginas de disponibilidad responden 404",
    paginas.join() === "404 /bookings/disponibilidad,404 /bookings/disponibilidad/semana", paginas.join(" · "));
}

async function agendaClasica() {
  const { weeklyHours, maxDaysAhead } = await leerAjustes();
  try {
    await ajustar({ maxDaysAhead: 120 });
    const leido = (await leerAjustes()).maxDaysAhead;
    ok("H6 la agenda clásica admite 120 días", leido === 120, `maxDaysAhead=${leido}`);

    const dia = sumarDias(HOY, 3);
    await ajustar({ weeklyHours: { [diaDeSemana(dia)]: [{ start: "08:00", end: "18:00" }] } });
    const { conversationId } = await pacienteNuevo(1);
    const r = await cerebro(`/api/bot/availability?conversationId=${conversationId}&limit=12&perDay=3&days=2`);
    const { slots = [], query } = r.json ?? {};
    ok("H6 el reparto clásico salta al primer día con agenda",
      r.status === 200 && slots[0]?.dayIso === dia && query?.emptyUntil === sumarDias(dia, -1),
      `${visto(r)} primero=${slots[0]?.dayIso} esperado=${dia} ${JSON.stringify(query)}`);
  } finally {
    await ajustar({ weeklyHours, maxDaysAhead });
  }
}

async function main() {
  await guardias({ profesionales: false });
  await prepararBase();
  try {
    await rutas();
    await agendaClasica();
  } finally {
    await (await navegador()).close();
    await sql.end();
  }
}

main()
  .then(() => resumen())
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
