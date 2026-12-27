# 071 — Modelo de datos

[Spec](spec.md) · [Plan](plan.md) · [Investigación](research.md)

**Sin migración.** La 071 solo lee tablas que ya existen, más un registro en
memoria y una conversación de prueba que reusa las tablas de siempre.

Revisado contra el esquema de `590bc39` (26 de diciembre de 2026). Las fechas
se guardan en UTC, sin zona.

## Lo que se lee (solo lectura)

| Tabla | Columnas que importan | Para qué señal |
|---|---|---|
| `meta_credentials` | `organization_id`, `status`, `waba_id`, `messaging_account_id`, `phone_number_id`, token cifrado (siempre vía `getCredentialsByOrg`) | si la organización de la instancia tiene WhatsApp (R4), y la comprobación WhatsApp (R9) |
| `template` | la lee `revisarConexionMeta` (074) para su veredicto de plantillas, que la 071 no usa | — |
| `webhook_event` | `organization_id`, `status`, `created_at`, `updated_at` | Entrada (R5) |
| `agent_profile` | `organization_id`, `enabled` | Agente (R6) |
| `dispatch` | `organization_id`, `conversation_id`, `status`, `first_message_at`, `updated_at` | Agente (R6) y Clientes esperando (R8) |
| `conversation` | `organization_id`, `is_test`, `channel`, `handoff_at`, `handoff_reason`, `last_inbound_at` | Clientes esperando (R8) y Tráfico |
| `message` | `organization_id`, `conversation_id`, `direction`, `ai_generated`, `origin`, `status`, `created_at` | Clientes esperando (R8) y Tráfico |

`message.origin` vale `ai`, `operator`, `manual`, `template` o `automatico`.
El último lo añadió la 070 para los recordatorios y avisos que manda el
sistema: no cuenta como respuesta de una persona (R8).

Toda lectura va acotada a la organización de la instancia, con `scoped()` de
`src/lib/db/tenant.ts`.

## Lo que se escribe

### La conversación de prueba (R10)

| Fila | Valores |
|---|---|
| `contact` (uno, reutilizado) | `waIdentity = phone = "5210000007100"`, `name = "Chequeo vital"`, `archivedAt = now`, `channel = whatsapp` |
| `conversation` (una viva a la vez) | `isTest = true`, `aiEnabled = true` |
| `message` | un entrante `direction = 'in'`, `type = 'text'`, `text = "Hola, ¿siguen atendiendo hoy?"`, `status = 'delivered'`. Lo que conteste el cerebro lo guarda el sandbox del Laboratorio (`src/server/lab/sandbox.ts`), sin enviarlo |
| `dispatch` | lo crea `encolarDespacho` con `inmediato: true` |

**Ciclo de vida:**

```
inicio del chequeo
  └─ ¿hay conversaciones is_test del contacto 5210000007100?
       └─ sí → avisarOlvido al cerebro + borrar cada una (cascada: message, dispatch, notas, registros de envío)
  └─ crear conversación nueva → mensaje entrante → despacho inmediato
  └─ sondear 90 s: ¿respuesta? → ok | ¿caducado o traspaso por error? → falla
                   | ¿otro traspaso? → ok | ¿callado o sin entregar a los 90 s? → falla
  └─ si falla: una vez más, con otra conversación
  └─ (la conversación se queda hasta el próximo chequeo: así se puede mirar si falló)
```

La conversación se queda hasta el siguiente chequeo a propósito: si la prueba
falla, alguien puede abrir la base y ver qué pasó. Entre dos chequeos nunca
hay más de una.

Todas las tablas que apuntan a `conversation` borran en cascada, salvo
`booking` y `agent_test_case`, que se quedan con `conversation_id` nulo. Una
cita de prueba que el cerebro llegara a crear seguiría siendo `is_test`.

### El registro de la IA (R7), en memoria

```ts
// globalThis.__voceroRegistroIa
type LlamadaIa = { en: number /* epoch ms */; ok: boolean };
// anillo de 200: al llenarse se descarta la más vieja
```

`resumenIa(now, ventanaMs)` devuelve `{ exitos, fallos }` de la ventana. Al
reiniciar el proceso empieza vacío: la parte de IA dice «sin datos».

### El candado del chequeo (R11), en memoria

`globalThis.__voceroVitalesEnCurso: boolean`. Se suelta en un `finally`,
también si el chequeo lanza.

## Tipos compartidos (`src/server/vitales/tipos.ts`)

```ts
export type NombreSenal = "entrada" | "agente" | "esperando";

export type ResultadoSenal = {
  ok: boolean;
  senal: NombreSenal;
  motivo: string;
  aplica: boolean;
  conteos: Record<string, number>;
  revisadoEn: string; // ISO
};

export type EstadoComprobacion = "ok" | "falla" | "no_aplica";

export type Comprobacion = {
  nombre: string;
  estado: EstadoComprobacion;
  motivo: string;
};

export type ResultadoChequeo = {
  ok: boolean;
  inicio: string;
  fin: string;
  comprobaciones: Comprobacion[];
  resumen: string;
};
```
