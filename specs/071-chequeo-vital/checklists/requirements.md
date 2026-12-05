# Specification Quality Checklist: 071 — Chequeo vital

**Purpose**: Validate specification completeness and quality before proceeding to planning
**Created**: 2026-12-04
**Feature**: [spec.md](../spec.md)

## Content Quality

- [x] No implementation details (languages, frameworks, APIs) — *según el estilo de la casa (047, 069): las Decisiones nombran rutas, variables y estados existentes porque el contrato con Kuma es parte de lo que se especifica; el cómo (módulos, consultas, comando de la tarea) queda para el plan*
- [x] Focused on user value and business needs
- [x] Written for non-technical stakeholders — *Problema, Criterios de éxito y Puesta en marcha se leen sin código*
- [x] All mandatory sections completed — *formato de la casa: Problema, Decisiones, Criterios de aceptación, Criterios de éxito, Qué NO se hace, Supuestos, Constitution Check*

## Requirement Completeness

- [x] No [NEEDS CLARIFICATION] markers remain
- [x] Requirements are testable and unambiguous — *AC1–AC14, cada uno con resultado observable*
- [x] Success criteria are measurable — *SC-001 a SC-007 con tiempos*
- [x] Success criteria are technology-agnostic (no implementation details)
- [x] All acceptance scenarios are defined
- [x] Edge cases are identified — *silencio deliberado (D5), instancia sin cerebro (D10), agotado viejo, `waba_override`, concurrencia con el Laboratorio, proveedor con hipo, Kuma caído*
- [x] Scope is clearly bounded — *Qué NO se hace: prueba con segundo número (fase 2), copias, adjuntos, agenda, plantillas, latido externo de Kuma*
- [x] Dependencies and assumptions identified — *Supuestos: zona del negocio, Nea contesta saludos y lista de permitidos, conteo de la IA, comando de la tarea*

## Feature Readiness

- [x] All functional requirements have clear acceptance criteria
- [x] User scenarios cover primary flows — *las dos fallas del dueño: entrada silenciosa y agente mudo*
- [x] Feature meets measurable outcomes defined in Success Criteria
- [x] No implementation details leak into specification — *ver la nota de la primera casilla*

## Notes

- Revisión de constructor (subagente) hecha el 2026-12-04: sus 7 preguntas quedaron resueltas. Dos las decidió el dueño: el chequeo de Meta 4 veces al día y la regla de «Clientes esperando». Las demás las decidió el autor y quedan en la spec.
