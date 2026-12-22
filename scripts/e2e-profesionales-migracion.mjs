/**
 * Self-test E2E de comportamiento — 075: la migración de la agenda por
 * profesional y sus dos restricciones de exclusión. Sin app.
 * Diseño: specs/075-agenda-por-profesional/e2e.md § 4.1
 *
 * Usa su PROPIA base, vacía (`vocero_075_migracion`, la crea la Q02): migra
 * hasta la migración anterior a la de esta feature, inserta citas «de antes»,
 * migra con la carpeta `drizzle/` entera y comprueba:
 *  - que las citas de antes siguen iguales y que volver a migrar no hace nada;
 *  - que `btree_gist` y las dos restricciones existen;
 *  - que el índice único de las citas sin profesional sigue chocando (23505);
 *  - que dos citas del mismo profesional, o de la misma sala con su limpieza,
 *    no se cruzan (23P01), que una pegada sí entra, que una cita realizada
 *    sigue reteniendo y que una cita de prueba o cancelada no ocupa.
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`; las etiquetas no se
 * cambian sin cambiar la tabla.
 *
 * Uso: DATABASE_URL=<base vacía …/vocero_075_migracion> node scripts/e2e-profesionales-migracion.mjs
 *      (o: node --env-file=.env scripts/e2e-profesionales-migracion.mjs con esa base)
 * Se puede repetir: borra la organización de prueba al terminar, pero el guion
 * exige una base SIN tablas al empezar (la Q02 la recrea cada vez).
 */
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// --- Guardia: solo una base local, de la migración y vacía ------------------
const local = (host) => ["localhost", "127.0.0.1"].includes(host);
let urlBase;
try {
  urlBase = new URL(process.env.DATABASE_URL ?? "");
} catch {
  console.log("  FAIL DATABASE_URL no está definida o no es una URL");
  process.exit(1);
}
if (!local(urlBase.hostname) || !urlBase.pathname.endsWith("_migracion")) {
  console.log("  FAIL este guion solo corre contra una base local cuyo nombre termina en _migracion");
  process.exit(1);
}

let failures = 0;
let checks = 0;
function ok(name, cond, extra = "") {
  checks++;
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
}

const sql = postgres(urlBase.href, { max: 1, onnotice: () => {}, connection: { TimeZone: "UTC" } });
const carpetaMigraciones = path.resolve("drizzle");

/** El SQLSTATE del error de `postgres`, o `null` si la promesa no lanzó. */
async function codigoDe(promesa) {
  try {
    await promesa;
    return null;
  } catch (e) {
    return e?.code ?? "sin_codigo";
  }
}

const hora = (dia, hhmm) => `${dia} ${hhmm}:00`;
const DIA = "2027-03-15";
const ORG = "org_m";

/** Una cita «de antes»: solo con las columnas que existían antes de la 075. */
async function insertarCitaDeAntes(c) {
  await sql`
    INSERT INTO booking (id, organization_id, contact_id, status, scheduled_at, duration_minutes, is_test)
    VALUES (${c.id}, ${ORG}, 'ct_m', ${c.status}, ${c.cuando}::timestamp, 60, false)`;
}

async function insertarCita(c) {
  await sql`
    INSERT INTO booking (id, organization_id, contact_id, status, scheduled_at, duration_minutes,
                         is_test, profesional_id, sala_id, limpieza_minutos)
    VALUES (${c.id}, ${ORG}, 'ct_m', ${c.status ?? "agendada"}, ${c.cuando}::timestamp, ${c.minutos ?? 60},
            ${c.prueba ?? false}, ${c.profesional ?? null}, ${c.sala ?? null}, ${c.limpieza ?? 0})`;
}

async function main() {
  const [{ total }] = await sql`
    SELECT count(*)::int AS total FROM information_schema.tables WHERE table_schema = 'public'`;
  if (total !== 0) {
    console.log("  FAIL la base de la migración debe estar vacía (la Q02 la recrea antes de cada corrida)");
    await sql.end();
    process.exit(1);
  }

  const carpeta = await mkdtemp(path.join(tmpdir(), "vocero-075-migraciones-"));
  try {
    // 1) Todas las migraciones anteriores a la de esta feature.
    await mkdir(path.join(carpeta, "meta"));
    const journal = JSON.parse(await readFile(path.join(carpetaMigraciones, "meta/_journal.json"), "utf8"));
    // Solo las ANTERIORES: Drizzle aplica lo que es más nuevo que la última aplicada, así que
    // dejar pasar una migración posterior (la 0048 de la 076) haría que la de la 075 no se aplicara.
    const propia = journal.entries.findIndex(({ tag }) => tag.includes("agenda_por_profesional"));
    if (propia === -1) throw new Error("no encuentro la migración de la agenda por profesional en el journal");
    const previas = journal.entries.slice(0, propia);
    await Promise.all(
      previas.map(({ tag }) => copyFile(path.join(carpetaMigraciones, `${tag}.sql`), path.join(carpeta, `${tag}.sql`)))
    );
    await writeFile(path.join(carpeta, "meta/_journal.json"), JSON.stringify({ ...journal, entries: previas }));
    await migrate(drizzle(sql), { migrationsFolder: carpeta });

    // 2) Datos de antes: dos citas a la misma hora (una cancelada) y una a otra hora.
    await sql`INSERT INTO organization (id, name, slug) VALUES (${ORG}, 'Migración 075', 'migracion-075')`;
    await sql`INSERT INTO contact (id, organization_id, wa_identity, name)
      VALUES ('ct_m', ${ORG}, '573000750001', 'Paciente de antes')`;
    const deAntes = [
      { id: "bk_m_cancelada", status: "cancelada", cuando: hora("2027-03-10", "14:00") },
      { id: "bk_m_agendada", status: "agendada", cuando: hora("2027-03-10", "14:00") },
      { id: "bk_m_otra_hora", status: "agendada", cuando: hora("2027-03-10", "15:00") },
    ];
    for (const c of deAntes) await insertarCitaDeAntes(c);

    // 3) Migrar con la carpeta entera.
    const migro = await codigoDe(migrate(drizzle(sql), { migrationsFolder: carpetaMigraciones }));
    ok("R3 la migración aplica sobre una base con citas de antes", migro === null, `código ${migro}`);

    const filas = await sql`
      SELECT id, to_char(scheduled_at, 'YYYY-MM-DD"T"HH24:MI:SS') AS cuando, status
      FROM booking WHERE organization_id = ${ORG}`;
    const vistas = filas.map((f) => `${f.id}|${f.cuando}|${f.status}`).sort();
    const esperadas = deAntes.map((c) => `${c.id}|${c.cuando.replace(" ", "T")}|${c.status}`).sort();
    ok("R3 las citas de antes siguen con su hora y su estado", JSON.stringify(vistas) === JSON.stringify(esperadas), vistas.join(" ; "));

    const [{ n: antes }] = await sql`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`;
    const otra = await codigoDe(migrate(drizzle(sql), { migrationsFolder: carpetaMigraciones }));
    const [{ n: despues }] = await sql`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`;
    ok("R3 volver a migrar no hace nada", otra === null && antes === despues, `código ${otra}; ${antes} → ${despues}`);

    // 4) Lo que la migración deja a mano.
    const ext = await sql`SELECT 1 FROM pg_extension WHERE extname = 'btree_gist'`;
    ok("R2 btree_gist está instalada", ext.length === 1, `${ext.length} filas`);

    const cons = await sql`
      SELECT conname FROM pg_constraint WHERE conname LIKE 'booking_%_sin_cruce_ex' ORDER BY conname`;
    const nombres = cons.map((c) => c.conname);
    ok(
      "R2 existen las dos restricciones de cruce",
      nombres.join(",") === "booking_profesional_sin_cruce_ex,booking_sala_sin_cruce_ex",
      nombres.join(",")
    );

    // 5) El índice único de hoy sigue valiendo para las citas sin profesional ni sala.
    await insertarCita({ id: "bk_m_hoy_1", cuando: hora("2027-03-16", "09:00") });
    const choqueSinProfesional = await codigoDe(insertarCita({ id: "bk_m_hoy_2", cuando: hora("2027-03-16", "09:00") }));
    ok( // [ya pasa]
      "R3 dos citas agendadas sin profesional a la misma hora chocan (23505)",
      choqueSinProfesional === "23505",
      `código ${choqueSinProfesional}`
    );

    // 6) Datos de catálogo para los grupos siguientes. Cada grupo prueba UNA restricción.
    await sql`INSERT INTO sede (id, organization_id, nombre, predeterminada) VALUES ('sd_m', ${ORG}, 'Sede M', true)`;
    for (const p of ["pr_m1", "pr_m2", "pr_m3", "pr_m4"]) {
      await sql`INSERT INTO profesional (id, organization_id, nombre) VALUES (${p}, ${ORG}, ${`Profesional ${p}`})`;
    }
    for (const s of ["sl_m1", "sl_m2", "sl_m4"]) {
      await sql`INSERT INTO sala (id, organization_id, sede_id, nombre) VALUES (${s}, ${ORG}, 'sd_m', ${`Sala ${s}`})`;
    }

    // 7) El mismo profesional, sin sala: la restricción del profesional.
    await insertarCita({ id: "bk_p_1000", profesional: "pr_m1", cuando: hora(DIA, "10:00") });
    const cruzaProf = await codigoDe(insertarCita({ id: "bk_p_1030", profesional: "pr_m1", cuando: hora(DIA, "10:30") }));
    ok("M5 el mismo profesional 10:00–11:00 y 10:30 choca (23P01)", cruzaProf === "23P01", `código ${cruzaProf}`);
    const pegadaProf = await codigoDe(insertarCita({ id: "bk_p_1100", profesional: "pr_m1", cuando: hora(DIA, "11:00") }));
    ok("M5 el mismo profesional a las 11:00 entra", pegadaProf === null, `código ${pegadaProf}`);

    // 8) La misma sala, sin profesional: la restricción de la sala, con su limpieza.
    await insertarCita({ id: "bk_s_1000", sala: "sl_m1", limpieza: 10, cuando: hora(DIA, "10:00") });
    const cruzaSala = await codigoDe(insertarCita({ id: "bk_s_1100", sala: "sl_m1", cuando: hora(DIA, "11:00") }));
    ok("M3 la sala con 10 min de limpieza rechaza las 11:00 (23P01)", cruzaSala === "23P01", `código ${cruzaSala}`);
    const pegadaSala = await codigoDe(insertarCita({ id: "bk_s_1110", sala: "sl_m1", cuando: hora(DIA, "11:10") }));
    ok("M3 la misma sala a las 11:10 entra", pegadaSala === null, `código ${pegadaSala}`);

    // 9) Una cita de prueba (Laboratorio) no ocupa nada.
    await insertarCita({ id: "bk_real", profesional: "pr_m2", sala: "sl_m2", cuando: hora(DIA, "10:00") });
    const deprueba = await codigoDe(
      insertarCita({ id: "bk_prueba", profesional: "pr_m2", sala: "sl_m2", prueba: true, cuando: hora(DIA, "10:00") })
    );
    ok("M6 una cita de prueba encima de otra entra", deprueba === null, `código ${deprueba}`);
    const [{ n: reales }] = await sql`
      SELECT count(*)::int AS n FROM booking
      WHERE organization_id = ${ORG} AND sala_id = 'sl_m2' AND is_test = false
        AND status IN ('agendada', 'realizada') AND scheduled_at = ${hora(DIA, "10:00")}::timestamp`;
    ok("AO7 la cita de prueba no ocupa la sala real", reales === 1, `${reales} citas reales`);

    // 10) Una cita cancelada deja libre al profesional.
    await insertarCita({ id: "bk_c_1", profesional: "pr_m3", cuando: hora(DIA, "10:00") });
    await sql`UPDATE booking SET status = 'cancelada' WHERE id = 'bk_c_1'`;
    const sobreCancelada = await codigoDe(insertarCita({ id: "bk_c_2", profesional: "pr_m3", cuando: hora(DIA, "10:00") }));
    ok("M5 una cita cancelada no ocupa", sobreCancelada === null, `código ${sobreCancelada}`);

    // 11) Una cita REALIZADA sigue reteniendo (la restricción vale para `agendada` y `realizada`).
    //     El profesional y la sala van en grupos separados: cada uno prueba una sola restricción.
    await insertarCita({ id: "bk_r_prof", status: "realizada", profesional: "pr_m4", cuando: hora(DIA, "10:00") });
    const sobreRealizadaProf = await codigoDe(insertarCita({ id: "bk_r_prof_2", profesional: "pr_m4", cuando: hora(DIA, "10:30") }));
    await insertarCita({ id: "bk_r_sala", status: "realizada", sala: "sl_m4", limpieza: 10, cuando: hora(DIA, "10:00") });
    const sobreRealizadaSala = await codigoDe(insertarCita({ id: "bk_r_sala_2", sala: "sl_m4", cuando: hora(DIA, "11:00") }));
    ok(
      "M5 una cita realizada sigue reteniendo a su profesional y su sala",
      sobreRealizadaProf === "23P01" && sobreRealizadaSala === "23P01",
      `profesional ${sobreRealizadaProf}; sala ${sobreRealizadaSala}`
    );
  } finally {
    // Al final borra la organización de prueba y todo lo suyo (las llaves cascada).
    await sql`DELETE FROM organization WHERE id = ${ORG}`.catch((e) => console.log(`  (no se pudo borrar ${ORG}: ${e.message})`));
    await rm(carpeta, { recursive: true, force: true });
    await sql.end();
  }
}

main()
  .then(() => {
    console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
    process.exit(failures === 0 ? 0 : 1);
  })
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
