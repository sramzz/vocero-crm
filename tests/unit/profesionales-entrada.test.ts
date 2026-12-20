import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 075 · T49a — Por dónde entra la cuenta del doctor y qué páginas le cierran
 * la puerta. Las páginas se prueban con sus dependencias falsas: solo
 * interesa la decisión (a dónde redirige) y que ninguna lectura de datos ocurra
 * antes.
 */

const estado = vi.hoisted(() => ({
  session: null as null | { userId: string; organizationId: string; role: string; politica: Record<string, string> },
  profesionales: true,
  lecturas: 0,
}));

vi.mock("@/lib/auth/session", () => ({ getSessionOrNull: async () => estado.session }));
vi.mock("@/server/onboarding/guide", () => ({
  guideFirst: async () => {
    estado.lecturas += 1;
    return false;
  },
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => estado.profesionales,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("next/navigation", () => ({
  redirect: (ruta: string) => {
    throw new Error(`redirect:${ruta}`);
  },
  notFound: () => {
    throw new Error("notFound");
  },
}));
// Los clientes son componentes de React: aquí solo importa quién llega a pintarlos.
vi.mock("@/components/inbox/inbox-client", () => ({ InboxClient: () => null }));
vi.mock("@/components/pipeline/pipeline-client", () => ({ PipelineClient: () => null }));
vi.mock("@/components/contacts/contacts-client", () => ({ ContactsClient: () => null }));
vi.mock("@/components/results/results-client", () => ({ ResultsClient: () => null }));
vi.mock("@/components/settings/team-client", () => ({ TeamClient: () => null }));
// Cualquier lectura de datos revienta: la guarda va antes.
vi.mock("@/server/equipo/acceso", () => ({
  listarSedes: async () => {
    estado.lecturas += 1;
    return [];
  },
}));
vi.mock("@/server/equipo/gestion", () => ({
  listarEquipo: async () => {
    estado.lecturas += 1;
    return { members: [] };
  },
}));
vi.mock("@/server/branding", () => ({
  getBranding: async () => {
    estado.lecturas += 1;
    return { currency: "COP" };
  },
}));
vi.mock("@/server/analytics/period", () => ({
  businessTimezone: async () => {
    estado.lecturas += 1;
    return "America/Bogota";
  },
}));
vi.mock("@/server/channels/enabled", () => ({ enabledChannels: () => new Set() }));

import Home from "@/app/page";
import InboxPage from "@/app/(app)/inbox/page";
import PipelinePage from "@/app/(app)/pipeline/page";
import ContactsPage from "@/app/(app)/contacts/page";
import ResultsPage from "@/app/(app)/results/page";
import TeamSettingsPage from "@/app/(app)/settings/team/page";
import { destinoDeEntradaProfesional } from "@/lib/auth/roles";
import { politicaDelRol } from "@/lib/auth/capacidades";

const como = (role: string) => ({
  userId: "usr_1",
  organizationId: "org_1",
  role,
  politica: (politicaDelRol(role) ?? {}) as Record<string, string>,
});

async function destino(pagina: () => Promise<unknown> | unknown): Promise<string> {
  try {
    await pagina();
    return "render";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

beforeEach(() => {
  estado.session = como("profesional");
  estado.profesionales = true;
  estado.lecturas = 0;
});

describe("075 P2 a dónde entra la cuenta del doctor", () => {
  it("la función pura: con la bandera, Mis citas; sin ella, su cuenta", () => {
    expect(destinoDeEntradaProfesional(true)).toBe("/bookings");
    expect(destinoDeEntradaProfesional(false)).toBe("/settings/account");
  });

  it("075 P2 al entrar cae en Mis citas (la raíz decide)", async () => {
    expect(await destino(Home)).toBe("redirect:/bookings");
    // Sin leer la guía de inicio: es de quien configura.
    expect(estado.lecturas).toBe(0);
  });

  it("sin la bandera cae en su cuenta, no en una agenda que no existe", async () => {
    estado.profesionales = false;
    expect(await destino(Home)).toBe("redirect:/settings/account");
    expect(estado.lecturas).toBe(0);
  });

  it("la raíz de los demás roles no cambia", async () => {
    for (const role of ["owner", "member", "supervisor"]) {
      estado.session = como(role);
      expect(await destino(Home), role).toBe("redirect:/inbox");
    }
    estado.session = null;
    expect(await destino(Home)).toBe("redirect:/inbox");
  });
});

describe("075 P1 las páginas de chats lo devuelven", () => {
  const paginas: [string, () => Promise<unknown> | unknown][] = [
    ["/inbox", InboxPage],
    ["/pipeline", PipelinePage],
    ["/contacts", ContactsPage],
    ["/results", ResultsPage],
    ["/settings/team", TeamSettingsPage],
  ];

  it.each(paginas)("075 P1 %s devuelve a la cuenta profesional a la raíz, sin leer datos", async (_ruta, pagina) => {
    expect(await destino(pagina)).toBe("redirect:/");
    expect(estado.lecturas).toBe(0);
  });

  it.each(paginas)("%s sigue pintándose para el propietario, el operador y el supervisor", async (_ruta, pagina) => {
    for (const role of ["owner", "member", "supervisor"]) {
      estado.session = como(role);
      const resultado = await destino(pagina);
      expect(resultado, `${role}: ${resultado}`).not.toBe("redirect:/");
    }
  });

  it("la raíz decide a dónde va: la misma cuenta, con la bandera apagada, termina en su cuenta", async () => {
    estado.profesionales = false;
    // La página devuelve a «/», y «/» manda a Mi cuenta: no a una pantalla cerrada.
    expect(await destino(InboxPage)).toBe("redirect:/");
    expect(await destino(Home)).toBe("redirect:/settings/account");
  });
});
