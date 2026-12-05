# 071 — Modelo de datos

[Spec](spec.md) · [Plan](plan.md) · [Investigación](research.md)

**Sin migración.** La 071 solo lee tablas que ya existen, más un registro en
memoria y una conversación de prueba que reusa las tablas de siempre.

## Lo que se lee (solo lectura)

| Tabla | Columnas que importan | Para qué señal |
|---|---|---|
| `meta_credentials` | `organization_id`, `status`, `waba_id`, `messaging_account_id`, `phone_number_id`, token cifrado (vía `getCredentialsByOrg`) | si la organización de la instancia tiene WhatsApp (R4), y la comprobación WhatsApp (R9) |
| `webhook_event` | `organization_id`, `status`, `created_at`, `updated_at` | Entrada (R5) |
| `agent_profile` | `organization_id`, `enabled` | Agente (R6) |
| `dispatch` | `organization_id`, `conversation_id`, `status`, `first_message_at`, `updated_at` | Agente (R6) y Clientes esperando (R8) |
| `conversation` | `organization_id`, `is_test`, `channel`, `handoff_at`, `handoff_reason`, `last_inbound_at` | Clientes esperando (R8) y Tráfico |
| `message` | `organization_id`, `conversation_id`, `direction`, `origin`, `created_at` | Clientes esperando (R8) y Tráfico |

Toda lectura va acotada a la organización de la instancia, con `scoped()` de
`src/lib/db/tenant.ts`.

## Lo que se escribe

### La conversación de prueba (R10)

| Fila | Valores |
|---|---|
| `contact` (uno, reutilizado) | `waIdentity = phone = "5210000007100"`, `name = "Chequeo vital"`, `archivedAt = now`, `channel = whatsapp` |
| `conversation` (una viva a la vez) | `isTest = true`, `aiEnabled = true` |
| `message` | un entrante `direction = 'in'`, `type = 'text'`, `text = "Hola, ¿siguen atendiendo hoy?"`, `status = 'delivered'` |
| `dispatch` | lo crea `encolarDespacho` con `inmediato: true` |

**Ciclo de vida:**

```
inicio del chequeo
  └─ ¿hay conversaciones is_test del contacto 5210000007100?
       └─ sí → borrar cada una (cascada: message, dispatch) + avisarOlvido al cerebro
  └─ crear conversación nueva → mensaje entrante → despacho inmediato
  └─ sondear 90 s: ¿respuesta saliente o traspaso? → ok | ¿caducado / callado / sin entregar? → falla
  └─ (la conversación se queda hasta el próximo chequeo: así se puede mirar si falló)
```

La conversación se queda hasta el siguiente chequeo a propósito: si la prueba
falla, alguien puede abrir la base y ver qué pasó. Entre dos chequeos nunca
hay más de una.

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
