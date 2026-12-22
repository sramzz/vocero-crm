import {
  CalendarDays,
  ChartColumn,
  FlaskConical,
  Inbox,
  Kanban,
  ListChecks,
  Settings,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import { canConfigure, esSoloProfesional } from "@/lib/auth/roles";
import { politicaDelRol, tieneCapacidad } from "@/lib/auth/capacidades";
import { VOCABULARIO_POR_DEFECTO, type Vocabulario } from "@/lib/vocabulario";

/**
 * #87 — El modelo del menú, separado del componente que lo pinta.
 *
 * Qué entradas existen lo deciden dos cosas que el nav de cliente no puede
 * leer solo: las banderas de la instancia (`AGENDA`, `CHANNELS`, `ATRIBUCION`,
 * que bajan por prop desde el servidor) y el rol de quien mira. Tenerlo aquí,
 * sin React, deja que una prueba unitaria afirme qué aparece y qué no sin
 * dibujar nada.
 */

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Muestra el contador de no leídos (solo la Bandeja). */
  badge?: boolean;
  /** 075 — Muestra el contador de pendientes de la agenda (solo Citas, con el modo por profesional). */
  contador?: "pendientes";
};

/**
 * 075 — El número que pinta una entrada del menú: los no leídos en la Bandeja,
 * los pendientes en Citas. `null` si no lleva contador o si no hay nada que
 * contar (cero, o aún no se sabe).
 */
export function contadorDeEntrada(
  item: Pick<NavItem, "badge" | "contador">,
  cuentas: { unread: number; pendientes: number | null }
): number | null {
  const n = item.badge ? cuentas.unread : item.contador === "pendientes" ? cuentas.pendientes : null;
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null;
}

export type NavGroup = {
  /** Encabezado pequeño; sin él, el grupo es una entrada suelta. */
  title?: string;
  items: NavItem[];
};

/** La única entrada que va abajo, separada del resto. */
export const SETTINGS_ITEM: NavItem = {
  href: "/settings",
  label: "Ajustes",
  icon: Settings,
};

/**
 * Grupos de la barra lateral, en el orden en que se leen: lo que se atiende
 * cada día, lo que configura al agente y, al final, cómo va el negocio.
 */
/**
 * 075 (T55b) — ¿Se cuentan los pendientes de la agenda en el menú? Solo con el
 * modo encendido (bandera e interruptor) y nunca para la cuenta del doctor,
 * que no los ve ni puede pedirlos. Una sola regla: la usan el layout (qué
 * prop baja) y el menú (qué pide).
 */
export function cuentaPendientesDelMenu({ modo, role }: { modo: boolean; role?: string | null }): boolean {
  return modo && !esSoloProfesional(role);
}

export function appNavGroups({
  agenda = false,
  profesionales = false,
  pendientes = false,
  role,
}: {
  /** 015 — "Citas" solo existe si esta instancia encendió la agenda. */
  agenda?: boolean;
  /** 075 — Solo cambia el menú de la cuenta profesional: ningún otro rol lo nota. */
  profesionales?: boolean;
  /**
   * 075 — El modo por profesional corre (la bandera Y el interruptor): «Citas»
   * lleva el contador de pendientes. Con el interruptor apagado el menú es el
   * de siempre. La cuenta del doctor no lo ve nunca.
   */
  pendientes?: boolean;
  /** #86 — La guía de inicio solo para quien puede configurar. */
  role?: string | null;
}): NavGroup[] {
  // 075 — La cuenta del doctor ve su agenda y nada más. Sin la bandera no hay
  // agenda propia a la que mandarla: el menú queda vacío (entra por «Mi
  // cuenta», ver `src/app/page.tsx`). `profesionales` ya implica `AGENDA`.
  if (esSoloProfesional(role)) {
    if (!profesionales) return [];
    return [
      {
        title: "Agenda",
        items: [
          { href: "/bookings", label: "Mis citas", icon: CalendarDays },
          { href: "/bookings/disponibilidad", label: "Mi disponibilidad", icon: ListChecks },
        ],
      },
    ];
  }
  const trabajo: NavItem[] = [
    { href: "/inbox", label: "Bandeja", icon: Inbox, badge: true },
    { href: "/pipeline", label: "Pipeline", icon: Kanban },
    { href: "/contacts", label: "Contactos", icon: Users },
  ];
  // Citas va después de Contactos: es el paso siguiente de un trato, no una
  // sección aparte.
  if (agenda) {
    trabajo.push({
      href: "/bookings",
      label: "Citas",
      icon: CalendarDays,
      ...(pendientes ? { contador: "pendientes" as const } : {}),
    });
  }

  const agente: NavItem[] = [];
  if (canConfigure(role)) {
    agente.push(
      { href: "/onboarding", label: "Guía de inicio", icon: ListChecks },
      { href: "/agent", label: "Agente", icon: Sparkles },
      { href: "/lab", label: "Laboratorio", icon: FlaskConical }
    );
  }

  return [
    { title: "Trabajo", items: trabajo },
    ...(agente.length ? [{ title: "Agente", items: agente }] : []),
    // 019 — Se mide al final: primero se atiende y se organiza.
    { items: [{ href: "/results", label: "Resultados", icon: ChartColumn }] },
  ];
}

/**
 * 075 — Las pantallas a las que lleva la barra de comandos (Ctrl+K): las del
 * menú y Ajustes al final. La cuenta del doctor no va a Ajustes: solo a las
 * suyas (ver `appNavGroups`).
 */
export function pantallasDeLaBarra(opciones: {
  agenda?: boolean;
  profesionales?: boolean;
  role?: string | null;
}): NavItem[] {
  const items = appNavGroups(opciones).flatMap((g) => g.items);
  return esSoloProfesional(opciones.role) ? items : [...items, SETTINGS_ITEM];
}

export type SettingsLink = { href: string; label: string };

export type SettingsSection = {
  title: string;
  links: SettingsLink[];
};

/**
 * Ajustes en tres secciones: por dónde entran los mensajes, qué hace el agente
 * con ellos y lo que es del negocio. Una pestaña por canal no escala; una
 * sección por canal, sí: cada canal nuevo cae en "Canales" sin tocar el resto.
 *
 * Instagram no tiene pantalla propia todavía: sus credenciales se guardan
 * por API (`/api/settings/instagram`). Cuando la tenga, va aquí tras
 * `CHANNELS`, igual que Messenger.
 */
export function settingsSections({
  agenda = false,
  atribucion = false,
  instagram = false,
  messenger = false,
  tiktok = false,
  sedes = false,
  profesionales = false,
  vocabulario = VOCABULARIO_POR_DEFECTO,
  role,
}: {
  agenda?: boolean;
  /** 016 — "Anuncios" existe solo con la bandera ATRIBUCION. */
  atribucion?: boolean;
  /** 023 — "Instagram" solo si el canal está encendido con CHANNELS. */
  instagram?: boolean;
  /** 017 — "Messenger", igual. */
  messenger?: boolean;
  /** 022 — "TikTok", igual: solo con el canal en CHANNELS. */
  tiktok?: boolean;
  sedes?: boolean;
  /** 075 — "Doctores", "Consultorios" y "Tipos de cita" existen solo con la bandera PROFESIONALES. */
  profesionales?: boolean;
  /** 075 — Las palabras del negocio para esos tres enlaces. */
  vocabulario?: Vocabulario;
  role?: string | null;
}): SettingsSection[] {
  // 075 — La cuenta del doctor no ve Ajustes: solo «Mi cuenta», que no es una
  // sección de este menú.
  if (esSoloProfesional(role)) return [];
  const puedeConfigurar = role === undefined || canConfigure(role);
  const puedeConfigurarCanales =
    role === undefined || tieneCapacidad(role, "canales.editar");
  const puedeLeerCanales =
    role === undefined || tieneCapacidad(role, "canales.leer");
  const puedeCambiarMarca =
    role === undefined || tieneCapacidad(role, "marca.editar");
  const canales: SettingsLink[] = [];
  // 023 — "Estado" reúne los canales sociales; solo quien conecta cuentas ve sus formularios.
  if ((instagram || messenger || tiktok) && puedeLeerCanales) {
    canales.push({ href: "/settings/channels", label: "Estado" });
  }
  if (puedeConfigurar) canales.push({ href: "/settings/whatsapp", label: "WhatsApp" });
  if (puedeConfigurarCanales) {
    if (instagram) canales.push({ href: "/settings/instagram", label: "Instagram" });
    if (messenger) canales.push({ href: "/settings/messenger", label: "Messenger" });
    if (tiktok) canales.push({ href: "/settings/tiktok", label: "TikTok" });
  }

  const agente: SettingsLink[] = puedeConfigurar ? [{ href: "/settings/ai", label: "IA" }] : [];
  if (agenda && puedeConfigurar) agente.push({ href: "/settings/calendar", label: "Agenda" });

  const negocio: SettingsLink[] = [];
  if (puedeCambiarMarca) negocio.push({ href: "/settings/branding", label: "Marca" });
  // 062 — La apariencia personal sigue disponible para cada miembro.
  negocio.push({ href: "/settings/appearance", label: "Apariencia" });
  if (puedeConfigurar) {
    negocio.push(
      { href: "/settings/templates", label: "Plantillas" },
      { href: "/settings/quick-replies", label: "Respuestas rápidas" },
      { href: "/settings/team", label: "Equipo" }
    );
  }
  if (sedes) negocio.push({ href: "/settings/sedes", label: "Sedes" });
  if (atribucion && puedeConfigurar) negocio.push({ href: "/settings/ads", label: "Anuncios" });

  // 075 — El catálogo de la agenda por profesional va en una sección aparte:
  // el enlace de "Agenda" está en "Agente", que un supervisor no ve, y el
  // supervisor sí gestiona los consultorios de su sede.
  const catalogo: SettingsLink[] = [];
  const puedeConfigurarAgenda =
    role === undefined || politicaDelRol(role)?.["agenda.configurar"] !== undefined;
  if (profesionales && puedeConfigurarAgenda) {
    catalogo.push(
      { href: "/settings/profesionales", label: vocabulario.profesional.varios },
      { href: "/settings/salas", label: vocabulario.sala.varios },
      { href: "/settings/servicios", label: vocabulario.servicio.varios }
    );
  }

  return [
    ...(canales.length ? [{ title: "Canales", links: canales }] : []),
    ...(agente.length ? [{ title: "Agente", links: agente }] : []),
    ...(catalogo.length ? [{ title: "Agenda", links: catalogo }] : []),
    { title: "Negocio", links: negocio },
  ];
}

/** Activa si la ruta es la entrada o cuelga de ella (`/inbox/cv_123`). */
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
