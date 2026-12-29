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

Solo se toma la idea. No usar logotipos, personajes, castillos, globos con orejas, íconos ni ilustraciones de Disney.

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

- Ilustración propia (sol, avión, isla y maleta) con 40 % del alto de la pantalla. Al desplazar se encoge hasta 76 px y el saludo queda visible. La altura depende solo del desplazamiento y no mueve el contenido.
- El avión entra una vez al abrir; no se repite.
- Seis categorías: Tareas de hoy, Por contactar, Por cotizar, Volver a escribir, Comisiones y En espera. Cada una abre su lista. Comisiones se pone roja si una vence en 7 días o menos.
- Debajo: pendientes de hoy y próximos 10 días.

## Clientes

- Buscador arriba, filtros por estado y renglones con iniciales, nombre, destino, resumen y fecha.
- Un lead nuevo sin abrir va en negritas y con punto azul. Es un dato por usuario: hace falta guardar cuándo lo abrió cada quien.

## Detalle

- Entra desde la derecha en 340 ms (`cubic-bezier(.22,.8,.3,1)`); la lista se recorre 28 % y se oscurece. Volver invierte el movimiento y conserva la posición de la lista.
- La navegación inferior desaparece. En su lugar van la acción siguiente, WhatsApp y "Más".
- Al desplazar, el nombre queda en la barra superior. Pestañas fijas: Viaje, Respuestas e Historial.
- Al cambiar de estado, el color nuevo se extiende sobre el anterior. Al reservar aparecen estrellas una sola vez.

| Estado | Acción principal | Dentro de "Más" |
| --- | --- | --- |
| Nuevo | WhatsApp, y Ya confirmó como segunda | En espera, Perdido |
| Contactado | Ya confirmó | En espera, Perdido |
| Por cotizar | Ya coticé | En espera, Perdido |
| Cotización enviada | Ya reservó | En espera, Perdido |
| Reservado | Comisión lista; después Ya liquidó; después Calendario | Ya liquidó, Calendario, Canceló |
| En espera | Ya abrió | Perdido |
| Perdido | Reabrir | Sin opciones adicionales |

## Navegación y botón "+"

- Hoy, Clientes, "+", Viajes y Ganancias. Solo el activo muestra su nombre; todos llevan `aria-label`.
- 20 px de aire debajo, además de `env(safe-area-inset-bottom)`.
- El "+" gira y despliega Cliente, Reservación y Tarea, que salen desde el botón con 45 ms entre cada una.
- Agregar cliente pide nombre y teléfono; lo demás está en "Agregar más detalles".

## Carga

- Estela de estrellas en trazo infinito con "Preparando tus viajes".
- Mostrarla solo si la espera pasa de 300 ms. Nunca retrasar contenido listo para lucir la animación.
- El detalle usa lo que ya trae la lista y completa el resto sin pantalla de carga.

## Calidad

- Con `prefers-reduced-motion`, sin desplazamientos, estrellas ni avión.
- Animar solo `transform` y `opacity`, salvo la altura del encabezado de Hoy.
- El gesto de volver de iOS puede duplicarse con el propio en la app instalada. Probar en un iPhone real y dejar solo uno.

## Qué se construye en cada fase

**Fase 1, tarea 8:** base visual, inicio ilustrado con las categorías que ya tengan datos, navegación, lista, detalle con transición, pestañas y carga. No mostrar botones que todavía no funcionan: en esta fase no van la barra de acciones ni el "+". En Hoy aparecen Por contactar, Por cotizar, En espera y Cotización enviada.

**Fase 2:** barra de acciones, WhatsApp, cambio de color, "+" con Cliente y marca de no leído.

**Fase 3:** Comisiones, Ganancias y "+" con Reservación.

**Fase 4:** Viajes, Tareas de hoy, calendario y "+" con Tarea.
