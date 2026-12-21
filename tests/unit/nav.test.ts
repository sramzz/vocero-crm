import { describe, expect, it } from "vitest";
import {
  appNavGroups,
  contadorDeEntrada,
  cuentaPendientesDelMenu,
  isNavActive,
  SETTINGS_ITEM,
  settingsSections,
} from "@/lib/nav";
import { VOCABULARIOS } from "@/lib/vocabulario";

/**
 * #87 — El menú agrupado y Ajustes en tres secciones. Lo que aparece y lo
 * que no lo deciden las banderas (`AGENDA`, `CHANNELS`, `ATRIBUCION`) y el
 * rol; aquí se afirma sobre el modelo, sin dibujar nada.
 */

const labels = (groups: { items: { label: string }[] }[]) =>
  groups.map((g) => g.items.map((i) => i.label));

describe("barra lateral agrupada", () => {
  it("como operador deja Trabajo y Resultados; la configuración queda fuera del menú", () => {
    const groups = appNavGroups({ role: "member" });
    expect(groups.map((g) => g.title)).toEqual(["Trabajo", undefined]);
    expect(labels(groups)).toEqual([
      ["Bandeja", "Pipeline", "Contactos"],
      ["Resultados"],
    ]);
  });

  it("AGENDA añade Citas al final de Trabajo", () => {
    const [trabajo] = appNavGroups({ agenda: true, role: "member" });
    expect(trabajo!.items.map((i) => i.label)).toEqual([
      "Bandeja",
      "Pipeline",
      "Contactos",
      "Citas",
    ]);
    expect(trabajo!.items.at(-1)!.href).toBe("/bookings");
  });

  it("la guía de inicio abre el grupo Agente solo para quien configura", () => {
    for (const role of ["owner", "admin"]) {
      const agente = appNavGroups({ role })[1]!;
      expect(agente.items[0]).toMatchObject({ href: "/onboarding", label: "Guía de inicio" });
    }
    for (const role of ["member", "supervisor", null, undefined]) {
      const hrefs = appNavGroups({ role }).flatMap((g) => g.items).map((i) => i.href);
      expect(hrefs).not.toContain("/onboarding");
      expect(hrefs).not.toContain("/agent");
      expect(hrefs).not.toContain("/lab");
    }
  });

  it("solo la Bandeja lleva el contador y Ajustes queda fuera de los grupos", () => {
    const todos = appNavGroups({ agenda: true, role: "owner" }).flatMap((g) => g.items);
    expect(todos.filter((i) => i.badge).map((i) => i.href)).toEqual(["/inbox"]);
    expect(todos.map((i) => i.href)).not.toContain("/settings");
    expect(SETTINGS_ITEM.href).toBe("/settings");
    // Cada entrada trae su icono: el renglón lo pinta sin condicionar.
    for (const item of [...todos, SETTINGS_ITEM]) expect(item.icon).toBeDefined();
  });

  it("una ruta hija activa su entrada, y /settings no activa nada más", () => {
    expect(isNavActive("/inbox/cv_123", "/inbox")).toBe(true);
    expect(isNavActive("/inbox", "/inbox")).toBe(true);
    expect(isNavActive("/inboxes", "/inbox")).toBe(false);
    expect(isNavActive("/settings/ai", "/settings")).toBe(true);
    expect(isNavActive("/settings/ai", "/agent")).toBe(false);
  });
});

describe("ajustes en tres secciones", () => {
  const links = (s: { title: string; links: { label: string }[] }[]) =>
    Object.fromEntries(s.map((x) => [x.title, x.links.map((l) => l.label)]));

  it("con todo apagado: Canales, Agente y Negocio con lo mínimo", () => {
    const sections = settingsSections({});
    expect(sections.map((s) => s.title)).toEqual(["Canales", "Agente", "Negocio"]);
    expect(links(sections)).toEqual({
      Canales: ["WhatsApp"],
      Agente: ["IA"],
      Negocio: ["Marca", "Apariencia", "Plantillas", "Respuestas rápidas", "Equipo"],
    });
  });

  it("cada bandera añade su enlace en su sección y en ninguna otra", () => {
    // 023: con un canal social, "Estado" abre la sección.
    expect(links(settingsSections({ messenger: true }))).toEqual({
      Canales: ["Estado", "WhatsApp", "Messenger"],
      Agente: ["IA"],
      Negocio: ["Marca", "Apariencia", "Plantillas", "Respuestas rápidas", "Equipo"],
    });
    expect(links(settingsSections({ instagram: true })).Canales).toEqual([
      "Estado",
      "WhatsApp",
      "Instagram",
    ]);
    expect(
      links(settingsSections({ instagram: true, messenger: true, tiktok: true })).Canales
    ).toEqual(["Estado", "WhatsApp", "Instagram", "Messenger", "TikTok"]);
    expect(links(settingsSections({ agenda: true }))).toEqual({
      Canales: ["WhatsApp"],
      Agente: ["IA", "Agenda"],
      Negocio: ["Marca", "Apariencia", "Plantillas", "Respuestas rápidas", "Equipo"],
    });
    expect(links(settingsSections({ atribucion: true }))).toEqual({
      Canales: ["WhatsApp"],
      Agente: ["IA"],
      Negocio: ["Marca", "Apariencia", "Plantillas", "Respuestas rápidas", "Equipo", "Anuncios"],
    });
  });

  it("con todo encendido, cada pantalla de Ajustes tiene exactamente un enlace", () => {
    const all = settingsSections({
      agenda: true,
      atribucion: true,
      instagram: true,
      messenger: true,
      tiktok: true,
    })
      .flatMap((s) => s.links)
      .map((l) => l.href);
    expect(new Set(all).size).toBe(all.length);
    expect(all.sort()).toEqual(
      [
        "/settings/channels",
        "/settings/whatsapp",
        "/settings/instagram",
        "/settings/messenger",
        "/settings/tiktok",
        "/settings/ai",
        "/settings/calendar",
        "/settings/branding",
        "/settings/appearance",
        "/settings/templates",
        "/settings/quick-replies",
        "/settings/team",
        "/settings/ads",
      ].sort()
    );
  });

  it("respeta permisos de lectura, edición y configuración heredada", () => {
    const linksByRole = (role: string) =>
      links(settingsSections({ role, instagram: true, atribucion: true }));

    expect(linksByRole("owner").Canales).toEqual(["Estado", "WhatsApp", "Instagram"]);
    expect(linksByRole("owner").Negocio).toContain("Marca");

    expect(linksByRole("admin").Canales).toEqual(["Estado", "WhatsApp"]);
    expect(linksByRole("admin").Agente).toEqual(["IA"]);
    expect(linksByRole("admin").Negocio).toEqual([
      "Apariencia", "Plantillas", "Respuestas rápidas", "Equipo", "Anuncios",
    ]);

    for (const role of ["member", "supervisor"]) {
      expect(linksByRole(role)).toEqual({ Negocio: ["Apariencia"] });
    }
  });

  it("el Laboratorio no está en Ajustes: sigue en el menú principal", () => {
    const hrefs = settingsSections({ agenda: true, atribucion: true, messenger: true })
      .flatMap((s) => s.links)
      .map((l) => l.href);
    expect(hrefs).not.toContain("/lab");
    expect(appNavGroups({ role: "owner" }).flatMap((g) => g.items).map((i) => i.href)).toContain("/lab");
  });
});

describe("075 · entradas del catálogo en Ajustes", () => {
  const seccionAgenda = (opts: Parameters<typeof settingsSections>[0]) =>
    settingsSections(opts).find((s) => s.title === "Agenda");

  it("sin profesionales, los tres enlaces no existen", () => {
    const hrefs = settingsSections({ agenda: true, role: "owner" })
      .flatMap((s) => s.links)
      .map((l) => l.href);
    expect(hrefs).not.toContain("/settings/profesionales");
    expect(hrefs).not.toContain("/settings/salas");
    expect(hrefs).not.toContain("/settings/servicios");
    expect(seccionAgenda({ agenda: true, role: "owner" })).toBeUndefined();
  });

  it("con profesionales y rol owner, existen con las palabras del vocabulario", () => {
    const s = seccionAgenda({
      agenda: true,
      profesionales: true,
      vocabulario: VOCABULARIOS.clinica,
      role: "owner",
    });
    expect(s?.links).toEqual([
      { href: "/settings/profesionales", label: "Doctores" },
      { href: "/settings/salas", label: "Consultorios" },
      { href: "/settings/servicios", label: "Tipos de cita" },
    ]);
    const propias = seccionAgenda({
      profesionales: true,
      vocabulario: {
        profesional: { uno: "Estilista", varios: "Estilistas" },
        sala: { uno: "Silla", varios: "Sillas" },
        servicio: { uno: "Servicio", varios: "Servicios" },
      },
      role: "owner",
    });
    expect(propias?.links.map((l) => l.label)).toEqual(["Estilistas", "Sillas", "Servicios"]);
    // Sin vocabulario, el de por defecto.
    expect(seccionAgenda({ profesionales: true, role: "owner" })?.links.map((l) => l.label)).toEqual([
      "Profesionales",
      "Salas",
      "Servicios",
    ]);
  });

  it("con rol supervisor, existen", () => {
    expect(seccionAgenda({ profesionales: true, role: "supervisor" })?.links).toHaveLength(3);
  });

  it("con rol member, no", () => {
    expect(seccionAgenda({ profesionales: true, role: "member" })).toBeUndefined();
  });

  it("la sección Agenda va justo antes de la última, que sigue siendo Negocio", () => {
    const titulos = settingsSections({ profesionales: true, role: "owner" }).map((s) => s.title);
    expect(titulos).toEqual(["Canales", "Agente", "Agenda", "Negocio"]);
  });
});

describe("075 S5 a quién se le cuentan los pendientes del menú", () => {
  it("075 S5 solo con el modo encendido y nunca para el rol profesional", () => {
    expect(cuentaPendientesDelMenu({ modo: true, role: "owner" })).toBe(true);
    expect(cuentaPendientesDelMenu({ modo: true, role: "admin" })).toBe(true);
    expect(cuentaPendientesDelMenu({ modo: true, role: "member" })).toBe(true);
    expect(cuentaPendientesDelMenu({ modo: true, role: "profesional" })).toBe(false);
    expect(cuentaPendientesDelMenu({ modo: false, role: "owner" })).toBe(false);
    expect(cuentaPendientesDelMenu({ modo: false, role: "profesional" })).toBe(false);
  });
});

describe("075 S5 el contador de pendientes en el menú", () => {
  const todos = (opciones: Parameters<typeof appNavGroups>[0]) => appNavGroups(opciones).flatMap((g) => g.items);

  it("075 S5 la entrada Citas lleva contador solo con la opción", () => {
    const con = todos({ agenda: true, profesionales: true, pendientes: true, role: "member" });
    expect(con.filter((i) => i.contador).map((i) => [i.href, i.contador])).toEqual([["/bookings", "pendientes"]]);
    // Sin la opción (modo apagado, con o sin bandera): ninguna entrada lleva contador.
    for (const opciones of [
      { agenda: true, role: "member" },
      { agenda: true, profesionales: true, role: "member" },
      { agenda: true, profesionales: true, pendientes: false, role: "owner" },
    ]) {
      expect(todos(opciones).filter((i) => i.contador)).toEqual([]);
    }
  });

  it("sin agenda no hay Citas y, con ella, no hay contador que colgar", () => {
    expect(todos({ pendientes: true, role: "owner" }).filter((i) => i.contador)).toEqual([]);
  });

  it("075 S5 nunca para el rol profesional", () => {
    for (const opciones of [
      { agenda: true, profesionales: true, pendientes: true, role: "profesional" },
      { profesionales: true, pendientes: true, role: "profesional" },
      { agenda: true, pendientes: true, role: "profesional" },
    ]) {
      expect(todos(opciones).filter((i) => i.contador)).toEqual([]);
    }
    expect(todos({ agenda: true, profesionales: true, pendientes: true, role: "profesional" }).map((i) => i.label)).toEqual([
      "Mis citas",
      "Mi disponibilidad",
    ]);
  });

  it("los demás roles que ven Citas lo muestran", () => {
    for (const role of ["owner", "admin", "supervisor", "member"]) {
      const citas = todos({ agenda: true, profesionales: true, pendientes: true, role }).find((i) => i.href === "/bookings");
      expect(citas?.contador, role).toBe("pendientes");
    }
  });

  it("contadorDeEntrada: cada entrada pinta su número y solo si es mayor que cero", () => {
    const entradas = todos({ agenda: true, profesionales: true, pendientes: true, role: "owner" });
    const bandeja = entradas.find((i) => i.href === "/inbox")!;
    const citas = entradas.find((i) => i.href === "/bookings")!;
    const pipeline = entradas.find((i) => i.href === "/pipeline")!;
    expect(contadorDeEntrada(bandeja, { unread: 4, pendientes: 9 })).toBe(4);
    expect(contadorDeEntrada(citas, { unread: 4, pendientes: 9 })).toBe(9);
    expect(contadorDeEntrada(pipeline, { unread: 4, pendientes: 9 })).toBeNull();
    expect(contadorDeEntrada(citas, { unread: 4, pendientes: 0 })).toBeNull();
    expect(contadorDeEntrada(citas, { unread: 4, pendientes: null })).toBeNull();
    expect(contadorDeEntrada(bandeja, { unread: 0, pendientes: 3 })).toBeNull();
  });
});
