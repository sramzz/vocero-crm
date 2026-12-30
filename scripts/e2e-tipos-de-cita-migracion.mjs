/**
 * Self-test E2E de comportamiento — 079: la migración 0050 (tipos de cita y
 * preferencia entre doctores). Sin app.
 * Diseño: specs/079-tipos-de-cita-y-preferencia/e2e.md § 4.3
 *
 * Usa su PROPIA base, vacía (`…_migracion`): migra hasta la migración anterior
 * a la de esta feature, inserta una clínica «de antes», migra con la carpeta
 * `drizzle/` entera y comprueba que nada cambió para nadie —cada tipo lo
 * atienden los mismos doctores, en el mismo orden— y que las restricciones
 * nuevas rechazan lo que deben.
 * Cada fila de la tabla del diseño es UNA llamada a `ok(`; las etiquetas no se
 * cambian sin cambiar la tabla.
 *
 * Uso: DATABASE_URL=<base vacía …_migracion> node scripts/e2e-tipos-de-cita-migracion.mjs
 * Se puede repetir sobre una base recién creada: exige que no tenga tablas.
 */
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// --- Guardia: solo una base local, de la migración y vacía ------------------
let urlBase;
try {
  urlBase = new URL(process.env.DATABASE_URL ?? "");
} catch {
  console.log("  FAIL DATABASE_URL no está definida o no es una URL");
  process.exit(1);
}
if (!["localhost", "127.0.0.1"].includes(urlBase.hostname) || !urlBase.pathname.endsWith("_migracion")) {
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
    return e?.code ?? e?.cause?.code ?? "sin_codigo";
  }
}

const ORG = "org_m079";
const OTRA = "org_m079_b";
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Por tipo, los doctores activos que lo atienden, en orden: con las reglas de ANTES. */
const listaDeAntes = () => sql`
  SELECT s.id AS servicio, array_agg(p.id ORDER BY p.orden, p.id) AS doctores
  FROM servicio s JOIN profesional p ON p.organization_id = s.organization_id AND p.activo
  WHERE s.organization_id = ${ORG}
    AND (s.especialidad_id IS NULL OR EXISTS (
      SELECT 1 FROM profesional_especialidad pe
      WHERE pe.organization_id = p.organization_id AND pe.profesional_id = p.id AND pe.especialidad_id = s.especialidad_id))
  GROUP BY s.id ORDER BY s.id`;

/** Lo mismo con las reglas NUEVAS: sin los excluidos y con el orden del enlace. */
const listaDeDespues = () => sql`
  SELECT s.id AS servicio,
         array_agg(p.id ORDER BY coalesce(pe.orden, p.orden), p.id) AS doctores
  FROM servicio s
  JOIN profesional p ON p.organization_id = s.organization_id AND p.activo
  LEFT JOIN profesional_especialidad pe
    ON pe.organization_id = p.organization_id AND pe.profesional_id = p.id AND pe.especialidad_id = s.especialidad_id
  WHERE s.organization_id = ${ORG}
    AND (s.especialidad_id IS NULL OR pe.profesional_id IS NOT NULL)
    AND NOT EXISTS (
      SELECT 1 FROM profesional_servicio_excluido x
      WHERE x.organization_id = p.organization_id AND x.profesional_id = p.id AND x.servicio_id = s.id)
  GROUP BY s.id ORDER BY s.id`;

const enTexto = (filas) => filas.map((f) => `${f.servicio}: ${f.doctores.join(", ")}`);
const ordenDeEnlaces = async () =>
  (await sql`SELECT profesional_id, especialidad_id, orden, peso FROM profesional_especialidad
    WHERE organization_id = ${ORG} ORDER BY profesional_id, especialidad_id`)
    .map((f) => `${f.profesional_id}/${f.especialidad_id}=${f.orden}·${f.peso}`);

async function insertarClinicaDeAntes() {
  await sql`INSERT INTO organization (id, name, slug) VALUES
    (${ORG}, 'Migración 079', 'migracion-079'), (${OTRA}, 'Otra 079', 'otra-079')`;
  await sql`INSERT INTO especialidad (id, organization_id, nombre) VALUES
    ('esp_a', ${ORG}, 'Especialidad A'), ('esp_b', ${ORG}, 'Especialidad B')`;
  await sql`INSERT INTO profesional (id, organization_id, nombre, orden, activo) VALUES
    ('prof_1', ${ORG}, 'Doctor 1', 5, true), ('prof_2', ${ORG}, 'Doctor 2', 1, true),
    ('prof_3', ${ORG}, 'Doctor 3', 1, true), ('prof_4', ${ORG}, 'Doctor 4', 0, false),
    ('prof_x', ${OTRA}, 'Doctor X', 7, true)`;
  await sql`INSERT INTO profesional_especialidad (organization_id, profesional_id, especialidad_id) VALUES
    (${ORG}, 'prof_1', 'esp_a'), (${ORG}, 'prof_2', 'esp_a'), (${ORG}, 'prof_2', 'esp_b'),
    (${ORG}, 'prof_3', 'esp_b'), (${ORG}, 'prof_4', 'esp_a')`;
  await sql`INSERT INTO servicio (id, organization_id, nombre, duracion_minutos, especialidad_id, agendable_por_agente, predeterminado) VALUES
    ('srv_a', ${ORG}, 'Tipo A', 30, 'esp_a', true, true),
    ('srv_b', ${ORG}, 'Tipo B', 60, 'esp_b', true, false),
    ('srv_libre', ${ORG}, 'Tipo libre', 30, NULL, true, false),
    ('srv_x', ${OTRA}, 'Tipo X', 30, NULL, true, false)`;
  await sql`INSERT INTO calendar_settings (id, organization_id, weekly_hours, regla_profesional)
    VALUES ('cal_m079', ${ORG}, '{}'::jsonb, 'menos_citas')`;
}

async function main() {
  const [{ total }] = await sql`
    SELECT count(*)::int AS total FROM information_schema.tables WHERE table_schema = 'public'`;
  if (total !== 0) {
    console.log("  FAIL la base de la migración debe estar vacía (se recrea antes de cada corrida)");
    await sql.end();
    process.exit(1);
  }

  const carpeta = await mkdtemp(path.join(tmpdir(), "vocero-079-migraciones-"));
  try {
    // 1) Todas las migraciones anteriores a la de esta feature.
    await mkdir(path.join(carpeta, "meta"));
    const journal = JSON.parse(await readFile(path.join(carpetaMigraciones, "meta/_journal.json"), "utf8"));
    const propia = journal.entries.findIndex(({ tag }) => tag.includes("tipos_de_cita_y_preferencia"));
    if (propia === -1) throw new Error("no encuentro la migración de los tipos de cita en el journal");
    const previas = journal.entries.slice(0, propia);
    await Promise.all(
      previas.map(({ tag }) => copyFile(path.join(carpetaMigraciones, `${tag}.sql`), path.join(carpeta, `${tag}.sql`)))
    );
    await writeFile(path.join(carpeta, "meta/_journal.json"), JSON.stringify({ ...journal, entries: previas }));
    await migrate(drizzle(sql), { migrationsFolder: carpeta });

    // 2) y 3) La clínica de antes y quién atendía cada tipo.
    await insertarClinicaDeAntes();
    const antes = enTexto(await listaDeAntes());

    // 4) Migrar con la carpeta entera.
    const migro = await codigoDe(migrate(drizzle(sql), { migrationsFolder: carpetaMigraciones }));
    ok("RG1 la migración aplica sobre una base con datos de antes", migro === null, `código ${migro}`);

    // 5) Nada cambió para nadie.
    const despues = enTexto(await listaDeDespues());
    const esperada = ["srv_a: prof_2, prof_1", "srv_b: prof_2, prof_3", "srv_libre: prof_2, prof_3, prof_1"];
    ok(
      "RG1 cada tipo lo atienden los mismos doctores en el mismo orden",
      igual(antes, esperada) && igual(despues, esperada),
      `antes ${JSON.stringify(antes)}; después ${JSON.stringify(despues)}`
    );

    const enlaces = await ordenDeEnlaces();
    ok(
      "RG1 cada enlace queda con el orden de su doctor y peso 1",
      igual(enlaces, ["prof_1/esp_a=5·1", "prof_2/esp_a=1·1", "prof_2/esp_b=1·1", "prof_3/esp_b=1·1", "prof_4/esp_a=0·1"]),
      JSON.stringify(enlaces)
    );

    const [{ n: exclusiones }] = await sql`SELECT count(*)::int AS n FROM profesional_servicio_excluido`;
    ok("RG1 no hay exclusiones", exclusiones === 0, `${exclusiones} filas`);

    const [{ n: tocados }] = await sql`SELECT count(*)::int AS n FROM servicio
      WHERE precio_centavos IS NOT NULL OR sesiones IS NOT NULL OR sala_ids IS NOT NULL OR oculto_al_agente`;
    ok("RG1 los tipos quedan sin precio, sin sesiones, sin lista y visibles", tocados === 0, `${tocados} tipos distintos`);

    const especialidades = (await sql`SELECT id, especialidad_id FROM servicio WHERE organization_id = ${ORG} ORDER BY id`)
      .map((f) => `${f.id}→${f.especialidad_id}`);
    ok(
      "AN3 ningún tipo cambió de especialidad",
      igual(especialidades, ["srv_a→esp_a", "srv_b→esp_b", "srv_libre→null"]),
      JSON.stringify(especialidades)
    );

    const [ajustes] = await sql`SELECT regla_profesional FROM calendar_settings WHERE organization_id = ${ORG}`;
    ok("AN3 la regla sigue siendo la de antes", ajustes?.regla_profesional === "menos_citas", `${ajustes?.regla_profesional}`);

    // Otra vez: el migrador no repite nada, y el UPDATE escrito a mano, corrido de nuevo, tampoco mueve nada.
    const [{ n: filasAntes }] = await sql`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`;
    const otra = await codigoDe(migrate(drizzle(sql), { migrationsFolder: carpetaMigraciones }));
    const [{ n: filasDespues }] = await sql`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`;
    const texto = await readFile(path.join(carpetaMigraciones, `${journal.entries[propia].tag}.sql`), "utf8");
    const aMano = texto.split("--> statement-breakpoint").find((s) => /^UPDATE "/m.test(s));
    const repetido = aMano ? await codigoDe(sql.unsafe(aMano)) : "sin_update";
    const enlacesOtraVez = await ordenDeEnlaces();
    ok(
      "RG1 migrar otra vez no cambia nada",
      otra === null && repetido === null && filasAntes === filasDespues && igual(enlacesOtraVez, enlaces),
      `código ${otra}; update ${repetido}; ${filasAntes} → ${filasDespues}; ${JSON.stringify(enlacesOtraVez)}`
    );

    // 6) Lo que la base garantiza aunque una ruta lo olvide.
    const oculto = await codigoDe(sql`UPDATE servicio SET oculto_al_agente = true WHERE id = 'srv_b'`);
    ok("TC4 la base rechaza un tipo oculto que el agente agenda", oculto === "23514", `código ${oculto}`);

    const porDefecto = await codigoDe(sql`UPDATE servicio SET oculto_al_agente = true, agendable_por_agente = false WHERE id = 'srv_a'`);
    ok("TC4 la base rechaza un tipo oculto por defecto", porDefecto === "23514", `código ${porDefecto}`);

    const precio = await codigoDe(sql`UPDATE servicio SET precio_centavos = 2500000000 WHERE id = 'srv_a'`);
    const [leido] = await sql`SELECT precio_centavos::text AS precio FROM servicio WHERE id = 'srv_a'`;
    ok(
      "TC1 la base guarda un precio de 2.500.000.000 centavos",
      precio === null && leido?.precio === "2500000000",
      `código ${precio}; ${leido?.precio}`
    );

    const sesiones = await codigoDe(sql`UPDATE servicio SET sesiones = 0 WHERE id = 'srv_a'`);
    ok("TC2 la base rechaza 0 sesiones", sesiones === "23514", `código ${sesiones}`);

    const peso = await codigoDe(sql`UPDATE profesional_especialidad SET peso = 101 WHERE organization_id = ${ORG}`);
    ok("PF5 la base rechaza un peso de 101", peso === "23514", `código ${peso}`);

    const ajeno = await codigoDe(sql`INSERT INTO profesional_servicio_excluido (organization_id, profesional_id, servicio_id)
      VALUES (${ORG}, 'prof_1', 'srv_x')`);
    ok("RG2 la base rechaza excluir un tipo de otra organización", ajeno === "23503", `código ${ajeno}`);
  } finally {
    for (const org of [ORG, OTRA]) {
      await sql`DELETE FROM organization WHERE id = ${org}`.catch((e) => console.log(`  (no se pudo borrar ${org}: ${e.message})`));
    }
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
