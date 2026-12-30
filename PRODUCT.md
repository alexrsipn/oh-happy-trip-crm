# Product

<!-- impeccable:product-schema 1 -->

Qué es Oh Happy Trip, para quién y por qué. El comportamiento de las pantallas, el movimiento y las fases viven en `docs/diseno.md`; los valores visuales (colores, tipografía, espaciado, radios, sombras y componentes), en `DESIGN.md`; las reglas técnicas, en `CLAUDE.md`. Si este archivo contradice a `docs/diseno.md` o a `DESIGN.md` en algo de diseño, mandan ellos.

## Platform

web

PWA pensada para el iPhone de Andy. La instalación en la pantalla de inicio llega en la fase 2; mientras tanto se usa desde Safari. No hay app nativa ni widget.

## Users

- **Andy (`owner`)**: dueña de la agencia de viajes Oh Happy Trip. Vende sobre todo viajes a Disney (Disney World, Disneyland, Disney Cruise) y Universal, en paquete o solo hotel. Trabaja con un patrocinador y cobra una parte de la comisión de cada reservación. Atiende a sus clientes por WhatsApp y usa la app desde su iPhone, entre conversaciones. Su trabajo: saber a quién contactar, cotizar o volver a escribir, y que ningún interesado se le escape.
- **Alex (`admin`)**: construye y administra la app. Además de lo que ve Andy, asigna las preguntas del formulario a los campos de la app (pantalla Campos) y revisa los avisos del sistema.

No hay registro público. Cada persona entra con una invitación de un uso y la llave de acceso (passkey) de su teléfono.

## Product Purpose

Reemplazar la hoja de Google donde Andy lleva hoy sus leads con una app hecha para su forma de trabajar.

La app funcionó cuando:

1. **Andy deja la hoja.** La app es su lugar de trabajo diario.
2. **Ningún lead se pierde.** Cada envío del formulario aparece en la app en segundos, aunque alguien cambie el formulario.
3. **Andy sabe qué sigue.** Al abrir la app ve de inmediato a quién contactar, a quién cotizar y quién está en espera.

## Positioning

Una herramienta a la medida de una sola agencia, no un CRM genérico. Sus estados son los de Andy (Nuevo, Contactado, Por cotizar, Cotización enviada, Reservado, En espera de apertura, Perdido). Recibe directamente su formulario de Tally, guarda el envío original antes de interpretarlo y lo interpreta según la pregunta asignada, nunca por su texto, así que cambiar el formulario no exige cambiar código. Las fases siguientes agregan lo que un CRM genérico no conoce: la comisión que se reparte con el patrocinador, los plazos de compra de cada viaje y las plantillas de WhatsApp.

## Operating Context

- **Entrada de leads:** un cliente llena el formulario de Tally. El webhook guarda el envío en la app, y la integración de Tally con Google Sheets sigue activa en paralelo durante el cambio.
- **Seguimiento:** Andy habla con cada cliente por WhatsApp; la app le dice con quién y en qué estado está. Desde la fase 2 abre WhatsApp desde la app con plantillas.
- **La hoja actual:** pestañas `Tally(ReadOnly)` y `Seguimiento`. Se importa a la app con un script repetible. El color azul de Andy en la hoja (Por cotizar) no viaja en el CSV; ella lo asigna después de importar.
- **Volumen:** menos de 1,000 leads al mes.
- **Zona del negocio:** `America/Mexico_City`. Interfaz en español de México.
- **Infraestructura:** Cloudflare Workers y D1 en el plan gratuito. Producción responde en `app.ohhappytrip.com` desde la fase 1; staging, con datos inventados, sigue en `workers.dev`. El dominio y los correos se quedan en IONOS; el DNS, en Cloudflare.

## Capabilities and Constraints

**Fase 1 (actual):** recepción e interpretación de envíos de Tally, acceso con passkeys, importación de la hoja, Hoy con categorías y conteos, Clientes con buscador y filtros, y un detalle de solo lectura (Viaje, Respuestas e Historial). La pantalla Campos, solo para admin, es la tarea 9.

**Fases siguientes** (ver `docs/diseno.md`, "Qué se construye en cada fase"):

- Fase 2: acciones y cambio de estado, WhatsApp con plantillas, alta rápida de cliente, marca de no leído e instalación como PWA.
- Fase 3: reservaciones, comisiones y Ganancias.
- Fase 4: Viajes, tareas, día de colchón y calendario.
- Fase 5: reportes "Tu año".

No se construye ni se muestra lo que pertenece a otra fase.

**Restricciones de producto:**

- La app nunca guarda contraseñas de clientes, ni de Disney ni de otros sitios.
- No hay datos reales en el repositorio, las pruebas ni los logs. En logs van ids, nunca nombres ni teléfonos.
- Todo cambio de estado queda en el historial.
- Dinero en centavos enteros y porcentajes en puntos base. Las fechas de viaje son días (`YYYY-MM-DD`), no instantes.
- 10 ms de CPU por solicitud (plan gratuito de Workers).

**Vocabulario:** lead o cliente (en la interfaz, "cliente"), estado, envío, pregunta, campo, aviso, reservación, comisión, patrocinador, tarea.

## Brand Commitments

- Nombre: **Oh Happy Trip**.
- Voz: español de México, de tú, cálida y breve ("Preparando tus viajes", "Tu año"). La app le habla a Andy.
- Las referencias a Disney son de idea, no de marca: sin logotipos, personajes, castillos de Disney, globos con orejas, íconos ni ilustraciones suyas. El castillo de la app es de arena y propio.
- Andy revisó la dirección visual el 29 de diciembre de 2026 y la aprobó. Está registrada en `docs/diseno.md`.

## Evidence on Hand

- `docs/prototipo.html`: maqueta del comportamiento que Andy revisó. Sus clientes son inventados.
- `docs/trazo-carga.svg`: trazos de la animación de carga, de la letra Hershey Script Simplex (dominio público).
- `fixtures/tally-ejemplo.json`: un envío de Tally con datos inventados.
- `npm run fake-leads -w @oht/api`: genera leads inventados para revisar la app sin datos reales.
- Los datos reales (CSV de la hoja) viven solo en `private/`, fuera de git, y nunca se usan en capturas, pruebas ni ejemplos.
- No hay testimonios, logotipo final, fotografías ni cifras de negocio publicables. No se inventan.

## Product Principles

1. **Nunca se pierde un lead.** Primero se guarda lo que llegó; después se interpreta.
2. **Lo siguiente, a la vista.** Cada pantalla responde qué tiene que hacer Andy ahora, antes que mostrar todo lo que se sabe.
3. **Rápida en el iPhone, en la calle.** La lista y el detalle responden en menos de 1 segundo con 4G; nada de esperar para ver una animación.
4. **Solo lo que ya funciona.** Nada de botones de una fase futura ni funciones a medias.
5. **Los datos de los clientes se cuidan.** Nada de copias innecesarias en el navegador, logs ni repositorio.

## Accessibility & Inclusion

- Texto de al menos 13 px, campos de 16 px (para que Safari no haga zoom) y controles de 44 px.
- El estado se lee también sin color: el color siempre va con el nombre del estado.
- Contraste suficiente en todo el texto.
- Con `prefers-reduced-motion`, sin desplazamientos, estrellas ni avión.
- Íconos sin texto con `aria-label`; las vistas alternativas (como la lista por mes de Ganancias) funcionan con VoiceOver y teclado.
