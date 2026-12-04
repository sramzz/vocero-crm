# 069 — Opciones de cita, bajas definitivas del directorio y edición de la base de conocimiento

**Diseño previo a implementación · 4 de diciembre de 2026 · Oral 10.** Ciclo completo por migraciones y ampliación del contrato de reservas del cerebro. [Plan](plan.md) · [Tareas y pruebas de aceptación](tasks.md).

## Historias y criterios

| ID | Historia | Resultado observable |
|---|---|---|
| C0 | Como propietario quiero elegir en Ajustes → Agenda si las nuevas citas de Google Calendar incluyen Meet por defecto. | Puedo guardar «Con Meet» o «Sin Meet». La preferencia corresponde a mi organización y se aplica a las nuevas reservas del personal y de Nea. Las reservas anteriores conservan su modalidad. |
| C1 | Como responsable de un hilo quiero decidir al agendar si la cita lleva Google Meet. | Con Google Calendar configurado, «Añadir Google Meet» empieza con el valor elegido por el propietario y puede cambiarse para esa cita. Desmarcarlo crea la cita y el evento de Calendar sin conferencia. Al marcarlo se obtiene el enlace o se muestra que está pendiente. |
| C2 | Como persona que agenda quiero completar los datos que verán quienes consulten el evento. | Puedo añadir título, ubicación y descripción del evento. El horario y el contacto ya están identificados. La reserva excluye invitados e invitaciones por correo. Antes de confirmar se distingue qué información se copiará a Calendar. En Citas se puede comprobar qué se guardó. El título vacío usa el actual «Cita — nombre». |
| C3 | Como negocio quiero que el cerebro también respete la modalidad solicitada por el cliente. | La opción explícita se guarda por reserva. Si el personal o Nea omiten la opción de Meet, el servidor aplica el valor vigente de la organización. Una elección explícita prevalece para esa cita. Reprogramar, cancelar o reintentar conserva la modalidad y la identidad del evento. |
| S1 | Como propietario quiero quitar una sede del directorio operativo sin perder el historial de quienes atendió. | Ajustes → Sedes muestra las dependencias antes de confirmar. Si sigue recibiendo clientes, tiene contactos actuales o personal activo adscrito, muestra qué cambiar y permite volver a intentarlo. La última sede activa queda protegida. |
| S2 | Como supervisor quiero que las cifras anteriores a la baja sigan correspondiendo a su sede original. | Una sede retirada desaparece de selección operativa, reparto, reglas nuevas y altas. Los informes y tramos históricos autorizados siguen mostrando su nombre. No se concede acceso histórico adicional al retirarla. |
| M1 | Como propietario quiero eliminar del equipo a una persona previamente desactivada. | En Equipo → Inactivos aparece «Eliminar del equipo». Tras confirmar deja de aparecer también en inactivos y deja de ser reactivable. Una cuenta activa requiere el paso previo de desactivación. Mensajes, notas, cierres y créditos permanecen atribuidos. |
| B1 | Como responsable del conocimiento del agente quiero corregir una entrada en la propia pantalla. | En Agente → Knowledge base, cada entrada ofrece «Editar» junto a la papelera. Puedo corregir solo la pregunta conservando su respuesta, modificar ambas o editar un bloque de texto. Guardar conserva ID, tipo y orden; cancelar conserva el texto anterior. Un fallo conserva el borrador para reintentar. La siguiente lectura del perfil por Nea refleja el cambio. |

## Reglas compartidas

- La baja de sede y la eliminación de personal requieren propietario activo, tanto en UI como en servidor. Un supervisor con acceso a todas las sedes tampoco puede ejecutarlas. La autorización para editar conocimiento sigue la capacidad existente.
- Una cita de Google sin Meet puede estar sincronizada correctamente. «Enlace pendiente», «Enviar enlace» y «Reintentar enlace» solo corresponden a una cita que solicita videollamada. Si falla la creación del evento, la cita local persiste y el personal debe ver que falta sincronizar Calendar.
- El selector de Meet corresponde al conector Google. Zoom y enlace fijo conservan sus propias reglas. AGENDA apagada oculta la superficie; una cita del Laboratorio jamás contacta al proveedor.
- La baja de personal es posterior a la desactivación introducida en [068](../068-roles-sedes-asignacion/spec.md). Eliminar del directorio no inicia una purga de datos personales ni permite reutilizar automáticamente la identidad de autenticación.
- Eliminar requiere confirmación explícita con el nombre del objeto. Cancelar no altera datos. Una segunda confirmación o dos pestañas concurrentes dejan un único resultado.
