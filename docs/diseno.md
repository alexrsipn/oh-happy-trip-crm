# Diseño de la app

`docs/prototipo.html` es la referencia visual y de movimiento. Ábrelo en un navegador antes de construir una pantalla. Es una maqueta: copia su comportamiento, no su código. Si algo no coincide, manda este documento.

## Referencias

| Idea | De dónde viene | Cómo se usa |
| --- | --- | --- |
| Lista que se recorre y detalle que entra por la derecha | Gmail | Clientes y detalle |
| Acciones abajo, máximo tres | Gmail | Detalle |
| Inicio ilustrado que se encoge | App de Disneyland | Hoy |
| Navegación con aire debajo y "+" al centro | App de Disneyland | Toda la app |
| Pestañas subrayadas | App de Disneyland | Detalle |
| Carga con estela de estrellas | App de Disneyland | Esperas |
| Categorías con ícono y conteo | Recordatorios de iPhone | Hoy |

Solo se toma la idea. No usar logotipos, personajes, castillos de Disney, globos con orejas, íconos ni ilustraciones suyas. El castillo de la app es de arena y propio.

Andy revisó la primera versión el 29 de diciembre de 2026 y aprobó la dirección. Este documento ya incluye los ajustes que pidió.

## Base visual

- Títulos: Poppins 600 y 700. Texto: Figtree. Servir las fuentes desde la propia app.
- Colores: azul `#1b6594`, azul profundo `#114a6e`, cielo `#d8ecf8`, amarillo `#ffd43b`, tinta `#12303f`, WhatsApp `#087f5b`, urgente `#b3261e` sobre `#ffe1dd`.
- El rojo se reserva para lo urgente. Texto mínimo de 13 px, campos de 16 px y controles de 44 px.

| Estado | Fondo | Avatar |
| --- | --- | --- |
| Nuevo | `#ffe38a` | `#805a00` |
| Contactado | `#dcd3fb` | `#5b45b0` |
| Por cotizar | `#b5dafa` | `#14639f` |
| Cotización enviada | `#ffcfa8` | `#a34a00` |
| Reservado | `#bde8b8` | `#1c7a3c` |
| En espera de apertura | `#aee7df` | `#0f7268` |
| Perdido | `#dde1e4` | `#56636b` |

El color pinta el renglón completo y siempre va acompañado del nombre del estado.

## Hoy

- Ilustración propia (sol, avión, isla, castillo de arena, palmera y maleta) con 40 % del alto de la pantalla. Al desplazar se encoge hasta 76 px y el saludo queda visible. La altura depende solo del desplazamiento y no mueve el contenido.
- El avión entra una vez al abrir; no se repite.
- Arriba a la derecha, un botón redondo con las iniciales de quien entró abre su cuenta: Cerrar sesión y, solo para admin, Campos. Lleva `aria-label`.
- Seis categorías: Tareas de hoy, Por contactar, Por cotizar, Volver a escribir, Comisiones y En espera. Cada una abre su lista. Comisiones se pone roja si una vence en 7 días o menos.
- Debajo: pendientes de hoy y próximos 10 días.

## Clientes

- Buscador arriba, filtros por estado y renglones con iniciales, nombre, destino, resumen y fecha.
- Un lead nuevo sin abrir va en negritas y con punto azul. Es un dato por usuario: hace falta guardar cuándo lo abrió cada quien.

## Detalle

- Entra desde la derecha en 340 ms (`cubic-bezier(.22,.8,.3,1)`); la lista se recorre 28 % y se oscurece. Volver invierte el movimiento y conserva la posición de la lista.
- La navegación inferior desaparece. En su lugar van la acción siguiente, WhatsApp y "Más".
- Al desplazar, el nombre queda en la barra superior. Pestañas fijas: Viaje, Respuestas e Historial.
- "Tareas" tiene un botón "Agregar" con el cliente ya elegido. Tocar una tarea permite editarla o eliminarla.
- Al cambiar de estado, el color nuevo se extiende sobre el anterior. Al reservar aparecen estrellas una sola vez.

| Estado | Acción principal | Dentro de "Más" |
| --- | --- | --- |
| Nuevo | WhatsApp, y Ya confirmó como segunda | En espera, Perdido |
| Contactado | Ya confirmó | En espera, Perdido |
| Por cotizar | Ya coticé | En espera, Perdido |
| Cotización enviada | Ya reservó | En espera, Perdido |
| Reservado | Comisión lista; después Ya liquidó; después Ya me pagaron; después Calendario | Ya liquidó, Calendario, Canceló |
| En espera | Ya abrió | Perdido |
| Perdido | Reabrir | Sin opciones adicionales |

### Avance de la reservación

- Desde Reservado, un círculo se llena alrededor de las iniciales, en la lista y en el encabezado del detalle. En el detalle lleva el porcentaje debajo.
- El desglose no se muestra de entrada. Al tocar el círculo se despliega en el encabezado, y se cierra al volver a tocarlo o al salir. Es un botón con `aria-expanded`, visible sin importar la pestaña.
- Cuenta por igual cada tarea del viaje, la liquidación del cliente y el registro de la comisión. Los productos sin comisión no cuentan el último.
- El cobro de la comisión no suma al porcentaje: cambia el círculo a un **degradado pastel** con los tonos de los estados (`#ffdc6b`, `#ffb587`, `#c5b2f8`, `#8fc9f8`, `#86dccf`) sobre un borde blanco. Son datos independientes, porque en cruceros el cobro llega antes del viaje y en paquetes, después. No hay un estado "Comisionado".
- El degradado siempre va con texto: "cobrado" en la lista y "Completo y cobrado" en el desglose. Al marcar "Ya me pagaron" el círculo brilla una vez.
- El desglose dice qué falta. Al llegar a 100 % aparecen estrellas.
- Se calcula al consultar; no se guarda el porcentaje.

### Datos de la reservación

Al reservar se piden solo fecha, producto, monto y fechas de viaje. Hotel, número de confirmación y límite del pago total se completan después. Si cambia la fecha del viaje, se recorren las tareas automáticas pendientes; las hechas, las manuales y las que Andy reprogramó no se tocan. El límite del pago crea su propia tarea.

### WhatsApp

Se elige una plantilla y "Editar" convierte la vista previa en un campo de texto. El cambio vale solo para ese envío. El historial guarda el nombre de la plantilla y si se editó, no el texto completo.

## Día de colchón

Cada tarea automática tiene dos fechas: el día en que abre la compra o vence la entrega, y el aviso, un día antes. Se muestran ambas: "mañana, abre el 5 ene". El aviso nunca es anterior a la reservación. El plazo de 30 días de la comisión no se recorre porque ya tiene avisos escalonados.

## Ganancias

- Botón de ojo que oculta los montos en toda la app. Se recuerda en ese dispositivo.
- "Tu año": selector de año y tres secciones desplegables. Solo una abierta a la vez; cerradas muestran el total del año. Abre primero Cobrado.

| Sección | Agrupa por | Mide | Azul | Celeste con borde |
| --- | --- | --- | --- | --- |
| Cobrado | Mes de cobro, real o esperado | Parte de Andy en USD | Cobrado | Por cobrar |
| Reservado | Mes de la reservación | Número de reservaciones | Todas | No aplica |
| Fechas de viaje | Mes de salida | Número de viajes | Ya viajaron | Por viajar |

- Cada sección tiene su rueda: doce sectores fijos, enero a la derecha de las 12. El **área** representa el valor del mes, no el radio.
- Las reservaciones canceladas no cuentan. Ocultar montos no oculta los conteos.
- Al tocar un mes se ve su valor y los clientes. Debajo, los meses más altos; en Cobrado también los tres más bajos. Solo se compara si hay datos suficientes: más de ocho meses con cobros, o más de siete reservaciones o viajes.
- Hay una lista por mes equivalente, accesible con teclado y VoiceOver.

## Navegación y botón "+"

- Hoy (castillo), Clientes, "+", Viajes y Ganancias. Solo íconos, sin texto; el activo lleva relleno y un punto. Todos con `aria-label`.
- 20 px de aire debajo, además de `env(safe-area-inset-bottom)`.
- El "+" gira y despliega Cliente, Reservación y Tarea, que salen desde el botón con 45 ms entre cada una.
- Agregar cliente pide nombre y teléfono; lo demás está en "Agregar más detalles".

## Carga

- Una estela de estrellas escribe "Oh Happy Trip" en cursiva en 1.9 s, con "Preparando tus viajes" debajo.
- `docs/trazo-carga.svg` tiene los trazos en orden de escritura. Viene de la letra Hershey Script Simplex, de dominio público. Es la animación de carga; no sustituye al logotipo.
- Si el contenido llega antes, la animación se corta. Si tarda más, el nombre queda escrito y siguen las estrellas.
- Mostrarla solo si la espera pasa de 300 ms. Nunca retrasar contenido listo para lucir la animación.
- El detalle usa lo que ya trae la lista y completa el resto sin pantalla de carga.

## Calidad

- Con `prefers-reduced-motion`, sin desplazamientos, estrellas ni avión.
- Animar solo `transform` y `opacity`, salvo la altura del encabezado de Hoy.
- El gesto de volver de iOS puede duplicarse con el propio en la app instalada. Probar en un iPhone real y dejar solo uno.

## Qué se construye en cada fase

**Fase 1, tarea 8:** base visual, inicio ilustrado con las categorías que ya tengan datos, botón de cuenta, navegación, lista con buscador, detalle con transición, pestañas y carga. No mostrar botones que todavía no funcionan: en esta fase no van la barra de acciones ni el "+", y la barra lleva solo Hoy y Clientes. En Hoy aparecen Por contactar, Por cotizar, En espera y Cotización enviada.

**Fase 2:** barra de acciones, WhatsApp con edición, cambio de color, "+" con Cliente y marca de no leído.

**Fase 3:** Ganancias en la barra, Comisiones, siguiente pago, ocultar montos, datos de la reservación, "+" con Reservación y círculo de avance con comisión, liquidación y degradado pastel al cobrar.

**Fase 4:** Viajes en la barra, Tareas de hoy, tareas por cliente, día de colchón, calendario, "+" con Tarea y tareas dentro del círculo de avance.

**Fase 5:** "Tu año" con sus tres secciones y demás reportes.
