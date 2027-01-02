---
name: Oh Happy Trip
description: La app con la que Andy sigue a sus clientes de viaje desde el iPhone, entre conversaciones de WhatsApp.
colors:
  blue: "#1b6594"
  blue-deep: "#114a6e"
  sky: "#d8ecf8"
  sun: "#ffd43b"
  ink: "#12303f"
  ink-soft: "#4a6472"
  surface: "#ffffff"
  line: "#d5e1e8"
  field-stroke: "#9fb4c0"
  nav-idle: "#5d7684"
  header-subtext: "#e3f1fa"
  search-fill: "#e6f1f8"
  neutral-fill: "#e9eff3"
  tab-rail: "#e0ebf2"
  progress-track: "#dfe8ed"
  scrim: "#0b293b99"
  plus-veil: "#eaf5fcf2"
  whatsapp: "#087f5b"
  whatsapp-bubble: "#e3f7e8"
  urgent: "#b3261e"
  urgent-bg: "#ffe1dd"
  urgent-ink: "#7a1710"
  status-nuevo: "#ffe38a"
  status-nuevo-avatar: "#805a00"
  status-contactado: "#dcd3fb"
  status-contactado-avatar: "#5b45b0"
  status-por-cotizar: "#b5dafa"
  status-por-cotizar-avatar: "#14639f"
  status-cotizacion-enviada: "#ffcfa8"
  status-cotizacion-enviada-avatar: "#a34a00"
  status-reservado: "#bde8b8"
  status-reservado-avatar: "#1c7a3c"
  status-en-espera: "#aee7df"
  status-en-espera-avatar: "#0f7268"
  status-perdido: "#dde1e4"
  status-perdido-avatar: "#56636b"
  pastel-yellow: "#ffdc6b"
  pastel-peach: "#ffb587"
  pastel-lilac: "#c5b2f8"
  pastel-blue: "#8fc9f8"
  pastel-mint: "#86dccf"
  chart-empty: "#eef4f8"
  chart-pending: "#d3e9fb"
  star-violet: "#7b63d6"
  star-cyan: "#4fb3e8"
  star-orange: "#ff9f5a"
  script-orange: "#e07b2a"
typography:
  display:
    fontFamily: "Poppins, Figtree, sans-serif"
    fontSize: "34px"
    fontWeight: 700
    lineHeight: 1.15
  headline:
    fontFamily: "Poppins, Figtree, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.15
  headline-detail:
    fontFamily: "Poppins, Figtree, sans-serif"
    fontSize: "25px"
    fontWeight: 700
    lineHeight: 1.15
  title-sheet:
    fontFamily: "Poppins, Figtree, sans-serif"
    fontSize: "21px"
    fontWeight: 700
    lineHeight: 1.15
  title:
    fontFamily: "Poppins, Figtree, sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.15
  numeral:
    fontFamily: "Poppins, Figtree, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1
  body:
    fontFamily: "Figtree, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.45
  body-strong:
    fontFamily: "Figtree, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 700
    lineHeight: 1.3
  secondary:
    fontFamily: "Figtree, system-ui, sans-serif"
    fontSize: "14.5px"
    fontWeight: 400
    lineHeight: 1.4
  label:
    fontFamily: "Figtree, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.3
  code:
    fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace"
    fontSize: "18px"
    fontWeight: 400
    lineHeight: 2
    letterSpacing: "0.04em"
rounded:
  hairline: "4px"
  check: "8px"
  field: "11px"
  segment: "12px"
  button: "13px"
  box: "14px"
  card: "16px"
  accordion: "18px"
  tile: "20px"
  pill: "9999px"
spacing:
  hair: "4px"
  xs: "8px"
  sm: "10px"
  md: "12px"
  gutter: "16px"
  nav-air: "20px"
  section: "26px"
components:
  button-primary:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.surface}"
    typography: "{typography.body-strong}"
    rounded: "{rounded.button}"
    padding: "8px 16px"
    height: "50px"
  button-whatsapp:
    backgroundColor: "{colors.whatsapp}"
    textColor: "{colors.surface}"
    rounded: "{rounded.button}"
    height: "50px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.blue-deep}"
    rounded: "{rounded.button}"
    height: "50px"
  button-danger:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.urgent}"
    rounded: "{rounded.button}"
    height: "50px"
  action-main:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "50px"
  action-whatsapp:
    backgroundColor: "{colors.whatsapp}"
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    height: "50px"
  action-neutral:
    backgroundColor: "{colors.status-por-cotizar}"
    textColor: "{colors.blue-deep}"
    rounded: "{rounded.pill}"
    height: "50px"
  action-more:
    backgroundColor: "{colors.status-por-cotizar}"
    textColor: "{colors.blue-deep}"
    rounded: "{rounded.pill}"
    size: "50px"
  search-field:
    backgroundColor: "{colors.search-fill}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.pill}"
    padding: "0 20px"
    height: "50px"
  input-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.field}"
    padding: "9px 12px"
    height: "48px"
  chip-all:
    backgroundColor: "{colors.neutral-fill}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "44px"
  chip-status:
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0 14px"
    height: "44px"
  tile-category:
    textColor: "{colors.ink}"
    rounded: "{rounded.tile}"
    padding: "13px 15px"
    height: "96px"
  tile-tasks:
    backgroundColor: "{colors.blue-deep}"
    textColor: "{colors.surface}"
    rounded: "{rounded.tile}"
    padding: "13px 15px"
    height: "96px"
  tile-urgent:
    backgroundColor: "{colors.urgent-bg}"
    textColor: "{colors.urgent-ink}"
    rounded: "{rounded.tile}"
    padding: "13px 15px"
    height: "96px"
  lead-row:
    textColor: "{colors.ink}"
    padding: "12px 14px"
  avatar:
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    size: "42px"
  avatar-detail:
    textColor: "{colors.surface}"
    rounded: "{rounded.pill}"
    size: "54px"
  icon-button-round:
    backgroundColor: "#ffffffc9"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    size: "44px"
  button-copy:
    textColor: "{colors.blue-deep}"
    size: "18px"
  tabs:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-soft}"
    height: "52px"
  tab-selected:
    textColor: "{colors.blue-deep}"
  nav-bar:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.nav-idle}"
    height: "52px"
  nav-item-active:
    textColor: "{colors.blue-deep}"
  segmented:
    backgroundColor: "{colors.neutral-fill}"
    rounded: "{rounded.segment}"
    padding: "4px"
  segmented-selected:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.blue-deep}"
    rounded: "9px"
    height: "44px"
  sheet:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.tile}"
    padding: "18px 18px 22px"
  toast:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.button}"
    padding: "6px 8px 6px 16px"
    height: "52px"
  toast-update:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.button}"
    padding: "6px 8px 6px 16px"
    height: "52px"
  connection-strip:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface}"
    rounded: "{rounded.button}"
    height: "36px"
  connection-strip-back:
    backgroundColor: "{colors.status-reservado-avatar}"
    textColor: "{colors.surface}"
    rounded: "{rounded.button}"
    height: "36px"
  info-box:
    backgroundColor: "{colors.sky}"
    textColor: "{colors.ink}"
    rounded: "{rounded.box}"
    padding: "14px 16px"
  alert-card:
    backgroundColor: "{colors.urgent-bg}"
    textColor: "{colors.urgent-ink}"
    rounded: "{rounded.card}"
    padding: "13px 15px"
---

# Design System: Oh Happy Trip

Este archivo manda en los **valores visuales**: colores, tipografía, espaciado, radios, sombras, duraciones y el aspecto de cada componente. `docs/diseno.md` manda en el **comportamiento y las fases**: qué hace cada pantalla y qué se construye en cada fase. Que un componente aparezca aquí no autoriza construirlo; primero se consulta su fase en `docs/diseno.md`. Si los dos archivos se contradicen, se pregunta a Alex antes de seguir.

Los valores salen de `docs/diseno.md` y de `docs/prototipo.html`, no del código de `apps/web`. Si el código no coincide con este archivo, se corrige el código. El marco del prototipo (la barra amarilla de demostración, la guía de recorrido, el cuestionario, el marco del teléfono y la notificación simulada) no forma parte del sistema.

## Overview

**Creative North Star: "La postal soleada"**

Por fuera, una postal de vacaciones: cielo azul, sol amarillo, una isla con su castillo de arena y un avión que entra una sola vez. Por dentro, una bandeja de correo ordenada, donde cada renglón se lee de un vistazo y el color dice en qué va cada cliente. Andy usa la app entre conversaciones de WhatsApp, con una mano y con prisa: la alegría vive en el inicio, la carga y los festejos, y nunca estorba el trabajo.

La densidad es la de una app de correo en el iPhone: renglones de unos 90 px con tres líneas, texto que se recorre con el pulgar, controles de 44 px como mínimo. La superficie es blanca y plana; la profundidad la dan los rellenos de color, no las sombras. Hay dos tipos de color con papeles separados: el azul de la marca para la estructura y las acciones, y los siete tonos pastel de estado para los clientes. El rojo solo aparece cuando algo es urgente.

Las referencias (Gmail, la app de Disneyland y Recordatorios de iPhone) aportan ideas de interacción, nunca su marca. No se usan logotipos, personajes, castillos de Disney, globos con orejas ni sus íconos o ilustraciones. El castillo de la app es de arena y es propio.

**Key Characteristics:**
- Superficie blanca y plana, con el color como relleno completo del renglón o del mosaico.
- Siete tonos pastel de estado, siempre con el nombre del estado al lado.
- Poppins para títulos y cifras, Figtree para todo lo demás.
- Esquinas generosas: mosaicos de 20 px, tarjetas de 16 px, botones de acción en píldora.
- Movimiento breve y con propósito. Los festejos (estrellas, avión, brillo) suceden una sola vez.

## Colors

Un cielo de playa con sol: azules profundos para la estructura, amarillo para el foco, y pasteles saturados que identifican cada etapa del cliente.

### Primary
- **Azul Oh Happy Trip** (`blue`): encabezados de pestaña, botón principal, acción siguiente del detalle, indicador de pestaña, punto de no leído, punto del elemento activo de la navegación, casillas marcadas y barras "Cobrado" de Ganancias. Es el color de "lo que toca hacer".
- **Azul profundo** (`blue-deep`): texto sobre rellenos claros (pestaña elegida, botón secundario, opción elegida), el mosaico "Tareas de hoy" y el año elegido.

### Secondary
- **Cielo** (`sky`): fondo de la página detrás de la app y de las cajas informativas (siguiente pago, resumen del mes).
- **Sol** (`sun`): anillo de foco y texto de acción dentro del aviso ("Deshacer"). También es el sol de la ilustración y una de las estrellas.

### Tertiary
- **Verde WhatsApp** (`whatsapp`): solo para enviar por WhatsApp, en el botón y en el borde del mensaje editable. La burbuja de vista previa usa `whatsapp-bubble`.
- **Rojo urgente** (`urgent`, sobre `urgent-bg`, con texto `urgent-ink`): comisión por vencer en 7 días o menos, tareas atrasadas y acciones destructivas como "Perdido" o "Canceló".

### Estados

Cada estado tiene un fondo pastel y un tono oscuro para el avatar con iniciales blancas.

| Estado | Fondo | Avatar |
| --- | --- | --- |
| Nuevo | `status-nuevo` | `status-nuevo-avatar` |
| Contactado | `status-contactado` | `status-contactado-avatar` |
| Por cotizar | `status-por-cotizar` | `status-por-cotizar-avatar` |
| Cotización enviada | `status-cotizacion-enviada` | `status-cotizacion-enviada-avatar` |
| Reservado | `status-reservado` | `status-reservado-avatar` |
| En espera de apertura | `status-en-espera` | `status-en-espera-avatar` |
| Perdido | `status-perdido` | `status-perdido-avatar` |

El fondo pinta el renglón completo de la lista, el encabezado del detalle, el filtro de ese estado y el mosaico de la categoría en Hoy. El texto encima es siempre `ink`.

### Degradado pastel de cobro

Cuando la comisión está cobrada, el círculo de avance pasa a un degradado cónico con `pastel-yellow` (0 %), `pastel-peach` (20 %), `pastel-lilac` (42 %), `pastel-blue` (64 %), `pastel-mint` (84 %) y de vuelta a `pastel-yellow`, sobre un borde blanco de 8 px. La parte del viaje que todavía falta se cubre con `#e9eee0e0`. El degradado siempre va con texto: "cobrado" en la lista y "Completo y cobrado" en el desglose.

### Neutral
- **Tinta** (`ink`): todo el texto principal y el borde del filtro elegido. Es el único negro de la app.
- **Tinta suave** (`ink-soft`): texto secundario, pistas, etiquetas de datos y pestañas no elegidas.
- **Blanco** (`surface`): superficie de todas las páginas, la barra de navegación, las hojas y la barra de acciones.
- **Línea** (`line`): divisores de renglones, de la navegación y de la barra de acciones.
- **Borde de campo** (`field-stroke`): el contorno de 1.5 px de campos y selectores.
- **Navegación inactiva** (`nav-idle`): íconos no elegidos de la barra inferior.
- **Rellenos neutros**: `search-fill` (buscador), `neutral-fill` (filtro "Todos", control segmentado, años sin elegir), `tab-rail` (riel de 4 px bajo las pestañas) y `progress-track` (lo que falta del círculo de avance).
- **Velos**: `scrim` detrás de las hojas y `plus-veil` detrás del menú del "+".

### Ilustración, gráficas y festejos
- **Ilustración de Hoy**: cielo en degradado de `#3f9fd8` a `#bfe6f8`, sol `sun` con un halo al 28 %, nubes blancas al 55 % y 75 %, mar `blue` y arena `#ffe3a3`, castillo de arena `#dca544` con trazo `#8a5a2b`. Estos tonos solo se usan en la ilustración.
- **Rueda de Ganancias**: sector vacío `chart-empty`; valor cumplido en `blue`; valor pendiente en `chart-pending` con borde `blue` de 1.5 px; mes elegido con contorno `ink` de 3 px.
- **Estrellas**: `blue`, `sun`, `star-violet`, `star-cyan` y `star-orange`, elegidas al azar.
- **Trazo de carga**: degradado horizontal de `blue` a `star-violet` (55 %) y a `script-orange`.

### Named Rules
**The Red Means Now Rule.** El rojo es exclusivo de lo urgente y de lo destructivo. Nada decorativo, ningún estado y ninguna gráfica usa rojo.

**The Color Has a Name Rule.** Un color de estado nunca aparece solo: siempre va con el nombre del estado en texto. Lo mismo vale para el degradado de cobro. Se cumple por pantalla: en una lista filtrada por un estado, el filtro elegido lo nombra y los renglones no lo repiten.

**The Green Is WhatsApp Rule.** `whatsapp` solo identifica acciones de WhatsApp. El verde de Reservado es otro tono (`status-reservado`) y no se intercambian.

## Typography

**Display Font:** Poppins 600 y 700 (con Figtree y sans-serif de respaldo)
**Body Font:** Figtree 400, 500, 600 y 700 (con system-ui y sans-serif de respaldo)
**Mono Font:** la monoespaciada del sistema (ui-monospace, SF Mono, Menlo), solo para los códigos de recuperación

Las dos familias se sirven desde la propia app, no desde un servicio externo.

**Character:** Poppins, geométrica y redonda, da la voz alegre de los títulos y las cifras grandes. Figtree, clara y compacta, hace el trabajo de leer nombres, destinos y fechas a tamaño pequeño.

### Hierarchy
- **Display** (Poppins 700, 34 px, 1.15): el saludo de Hoy. Al desplazar se reduce hasta 24 px junto con la ilustración.
- **Headline** (Poppins 700, 28 px, 1.15): título de las pestañas con encabezado azul. En el detalle, el nombre del cliente va a 25 px (`headline-detail`), con el estado y el destino debajo en Figtree de 15.5 px (el estado en 700).
- **Title** (Poppins 700, 19 px, 1.15): títulos de sección dentro de una vista ("Para hoy", "Próximos 10 días", "Tareas"). En las hojas, 21 px (`title-sheet`).
- **Numeral** (Poppins 700, 30 px, 1): conteos de los mosaicos y montos grandes de las cajas. El porcentaje del círculo de avance en el desglose va a 18 px.
- **Body** (Figtree 400, 16 px, 1.45): texto corrido, campos, pestañas y valores. Ningún campo baja de 16 px, para que Safari no haga zoom.
- **Body strong** (Figtree 700, 17 px): nombre en tarjetas y encabezados de secciones desplegables. En los mosaicos de Hoy, el nombre va a 16 px en 700. En los renglones de la lista, el nombre va a 16.5 px en 400 y se pone en negritas solo si el lead es nuevo y no se ha abierto.
- **Secondary** (Figtree 400, 14.5 px): destino y resumen del renglón, texto de filtros (600) y subtítulos. Las pistas y etiquetas de datos usan 14 px; las etiquetas de formulario, 15 px en 600.
- **Label** (Figtree 600, 13 px): pequeña línea de los mosaicos (13.5 px en 500) y la pastilla del porcentaje (700). La fecha del renglón va a 13.5 px en 400, como el resto del renglón.
- **Code** (monoespaciada del sistema, 18 px, interlineado 2, 0.04em): solo los códigos de recuperación, que se leen y se copian carácter por carácter.

### Named Rules
**The 13 Pixel Floor Rule.** Ningún texto baja de 13 px, ninguno.

**The Poppins Is a Headline Rule.** Poppins solo va en títulos y cifras. Botones, renglones, pestañas y etiquetas van en Figtree.

## Layout

Una sola columna para el iPhone, de borde a borde. Las vistas tienen 16 px de margen lateral (`gutter`), 18 px arriba y 24 px abajo; la lista de Clientes usa 10 px laterales para que los renglones aprovechen el ancho. Los títulos de sección dejan 26 px arriba (`section`) y 8 px abajo.

- **Hoy:** la ilustración ocupa el 40 % del alto de la pantalla y se encoge hasta 76 px al desplazar; el contenido empieza 16 px debajo. Las categorías van en una cuadrícula de dos columnas con 10 px de separación (`sm`).
- **Clientes:** buscador de 50 px con 14 px arriba, y debajo una fila de filtros con desplazamiento horizontal, 8 px entre filtros y sin barra visible. Los renglones van en un grupo de esquinas redondeadas con 2 px entre ellos.
- **Detalle:** barra superior con el botón redondo de volver; encabezado del color del estado con 4 px arriba y 20 px abajo; pestañas fijas de tres columnas; cuerpo con 16 px de margen.
- **Barras inferiores:** la navegación y la barra de acciones dejan 20 px de aire debajo (`nav-air`), además de `env(safe-area-inset-bottom)`.

Ritmo de espacio: 4, 8, 10, 12, 16, 20 y 26 px. Los rellenos de tarjetas y mosaicos usan 13 por 15 px.

## Elevation & Depth

El sistema es plano. La profundidad viene del color (renglones y mosaicos rellenos sobre blanco) y de los velos, no de las sombras. Las sombras aparecen solo en lo que flota sobre otra capa.

### Shadow Vocabulary
- **Borde del detalle** (`box-shadow: -8px 0 24px #0b293b40`): el detalle que entra por la derecha, sobre la lista.
- **Opción del "+"** (`box-shadow: 0 3px 14px #114a6e2b`): las píldoras que salen del botón "+".
- **Elegido en el segmentado** (`box-shadow: 0 1px 3px #12303f33`): la opción blanca del control segmentado.
- **Pastilla del porcentaje** (`box-shadow: 0 1px 3px #12303f40`): el porcentaje bajo el círculo de avance.

### Named Rules
**The Flat Until It Floats Rule.** Nada en reposo dentro de una página lleva sombra. Solo la llevan las capas que se mueven por encima de otra: el detalle, el menú del "+" y lo elegido dentro de un control.

## Shapes

Formas suaves y redondas, como fichas de juego. Los controles que se tocan con el pulgar son píldoras: buscador, filtros, botones de la barra de acciones, años y opciones del "+". Los contenedores tienen esquinas generosas que crecen con su tamaño: 20 px para mosaicos, grupos de renglones y la parte superior de las hojas; 18 px para secciones desplegables; 16 px para tarjetas; 14 px para cajas; 13 px para botones de ancho completo y avisos; 11 px para campos. Avatares, botones de ícono y el círculo de avance son círculos.

Los bordes son escasos: 1.5 px en campos y secciones desplegables, 2 px en botones secundarios, filtros elegidos y casillas.

## Components

### Buttons
Llenos, redondos y seguros, hechos para el pulgar.
- **Shape:** esquinas suaves (13 px) en botones de ancho completo; píldora en la barra de acciones.
- **Primary:** relleno `blue`, texto blanco en Figtree 700, 50 px de alto, 8 por 16 px de relleno. Con ícono, 9 px entre ícono y texto.
- **WhatsApp:** igual que el principal, en `whatsapp`.
- **Secondary:** blanco, texto `blue-deep`, borde `blue` de 2 px.
- **Danger:** blanco, texto y borde de 2 px en `urgent`.
- **Press:** se reduce a 97.5 % en 120 ms.
- **Focus:** anillo `sun` de 3 px separado 2 px, con un contorno `ink` de 2 px para que se vea sobre cualquier fondo.

### Action Bar (detalle)
Máximo tres botones en píldora de 50 px, con 8 px entre ellos, sobre blanco con una línea superior. La acción siguiente va en `blue` con texto blanco, WhatsApp en `whatsapp` y las demás en `status-por-cotizar` con texto `blue-deep`. "Más" es un botón circular de 50 px con tres puntos.

Relleno de 10 px arriba, 14 px a los lados y 20 px abajo más el área segura. En el teléfono la acción siguiente ocupa el ancho libre, salvo en Nuevo, donde WhatsApp va primero y más ancho, y en Reservado, donde WhatsApp lo ocupa porque no hay acción siguiente; desde 900 px los botones van a la izquierda, sin estirarse.

**Teléfono y copiar (`button-copy`):** en el encabezado, debajo del resumen, el número en 600 y a su lado un ícono de 18 px en `blue-deep`, sin fondo, subido 4 px sobre el renglón. El área que se toca mide 44 px sin ocupar ese espacio. Al copiar, el ícono pasa a palomita y a su derecha se lee "Copiado" durante 2 s.

### Chips (filtros)
- **Style:** píldoras de 44 px con texto 14.5 px en 600. "Todos" usa `neutral-fill`; cada estado, su fondo pastel. Siempre muestran el conteo; con una búsqueda, el de los que coinciden.
- **State:** el elegido gana un borde `ink` de 2 px; los demás tienen un borde transparente del mismo grosor para no mover el texto.
- **Fila:** si quedan filtros fuera de la vista, ese borde de la fila se desvanece en 32 px, para que se note que sigue. Al llegar con un filtro elegido que no se ve (por ejemplo, desde un mosaico de Hoy), la fila lo centra.
- **Filtros:** botón redondo de 44 px en `search-fill`, entre el buscador y Actualizar; con filtros activos lleva su número en un círculo `blue` con texto blanco. Los activos son píldoras de 44 px en `neutral-fill`, con su nombre y "×", debajo del buscador; si no caben en un renglón, bajan al siguiente.

### Grupos de En espera
Encabezado en Poppins de 17 px con el conteo a la derecha y, si toca revisarlo, "Revisar: falta menos de un año" debajo en 14 px y 600, en `ink`. Cada grupo es un bloque de renglones (Lead Row, Grupo). "Ya abrió…" va arriba de la lista como botón secundario a todo el ancho. En su hoja, cada grupo es un renglón de 52 px como mínimo con casilla de 24 px, nombre, señal y conteo.

### Tiles (categorías de Hoy)
Mosaicos de 96 px de alto como mínimo, con esquinas de 20 px y 13 por 15 px de relleno. Ícono de 29 px arriba a la izquierda, conteo en Numeral arriba a la derecha y nombre en Figtree 700 de 16 px abajo, con una línea opcional en 13.5 px. Cada categoría toma el fondo del estado que agrupa; "Volver a escribir", que reúne varios estados, va en `sky` con texto `ink`, igual que su filtro; "Tareas de hoy" va en `blue-deep` con texto blanco y "Comisiones" pasa a `urgent-bg` con texto `urgent-ink` cuando una vence en 7 días o menos.

### Lead Row (renglón de cliente)
- **Layout:** avatar de 42 px, 12 px de separación y tres líneas: nombre con la fecha a la derecha, destino y estado con resumen. Con un filtro de estado activo, la tercera línea empieza por el resumen. Mide unos 90 px de alto, o unos 110 px cuando el resumen ocupa dos líneas. Nombre y destino se cortan con puntos suspensivos; el resumen ocupa hasta dos líneas para no perder fechas ni personas, y la fecha siempre queda a la vista.
- **Peso:** todo en 400; el nombre destaca solo por tamaño (16.5 px contra 14.5 px).
- **Color:** el fondo del estado pinta el renglón completo.
- **Nuevo sin abrir:** nombre, fecha y destino en 700, y un punto `blue` de 9 px junto a la fecha.
- **Grupo:** los renglones van juntos en un bloque con esquinas de 20 px y 2 px entre ellos.
- **Más de un año:** píldora blanca con texto `ink` de 14 px en 600, debajo del resumen; en el detalle, dentro del encabezado. La sugerencia de pasar a En espera es una caja informativa (`info-box`) con un botón secundario.
- **Focus:** el grupo recorta lo que sale del renglón, así que el anillo va por dentro: 3 px `ink`, 3 px `sun` y 2 px `ink`.

### Avatar y círculo de avance
Círculo con las iniciales en blanco, 700, sobre el tono oscuro del estado: 42 px (15 px de texto) en la lista y 54 px (19 px) en el detalle. Desde Reservado, un anillo de 4 px separado 6 px se llena en el tono del avatar sobre un riel de tinta al 17 %. En el detalle, el porcentaje va en una pastilla blanca debajo. El desglose se despliega en una caja blanca al 85 % con esquinas de 16 px; su círculo mide 76 px con un anillo de 8 px.

### Cards / Containers
- **Tarjeta de aviso** (Para hoy): esquinas de 16 px, 13 por 15 px de relleno. Si es urgente, fondo `urgent-bg`, texto `urgent-ink` y borde `urgent` de 2 px.
- **Caja informativa:** `sky`, esquinas de 14 px, 14 por 16 px de relleno, monto en Numeral.
- **Sección desplegable:** borde `line` de 1.5 px, esquinas de 18 px, cabecera de 68 px con el total a la derecha y una flecha que gira 180° en 200 ms.
- **Shadow Strategy:** ninguna; ver Elevation & Depth.

### Inputs / Fields
- **Style:** blanco, borde `field-stroke` de 1.5 px, esquinas de 11 px, 48 px de alto, texto de 16 px en 400. La etiqueta va encima, en 15 px y 600, con 5 px de separación.
- **Buscador:** píldora `search-fill` de 50 px, sin borde, con 20 px de relleno lateral.
- **Mensaje de WhatsApp editable:** borde `whatsapp` de 2 px y 270 px de alto como mínimo. Crece con el texto hasta la mitad de la pantalla.
- **Dato que falta (vista previa):** texto `ink` en 700 sobre `sun`, con esquinas de 3 px, y debajo de la burbuja "Falta: …" en `ink-soft`.
- **Editor de plantillas:** una sección por plantilla, con borde `line` de 1.5 px y esquinas de 18 px. Los datos se insertan con píldoras `neutral-fill` de 44 px.
- **Notas:** 96 px de alto como mínimo; crece con el texto hasta la mitad de la pantalla. Con algo sin guardar, debajo van "Nota sin guardar" en 14 px `ink-soft`, "Descartar" (secundario) y "Guardar nota" (principal), de 44 px y del mismo ancho.
- **Próximo contacto:** la fecha en 600 y las opciones en píldoras `neutral-fill` de 44 px, como las del editor de plantillas.
- **Editar datos:** píldora `neutral-fill` de 44 px con el lápiz de 18 px y texto `blue-deep`, a la derecha del título.
- **Nombre propio (Campos):** campo de texto debajo del selector, con sugerencias en píldoras de 44 px, blancas porque el renglón ya es `neutral-fill`, y los botones "Cancelar" (secundario) y "Guardar" (principal), de 44 px y del mismo ancho. El contador va en Body 600, `ink`, debajo de la introducción. En Respuestas, varias respuestas con el mismo nombre van una debajo de otra, con 6 px entre ellas.
- **Focus:** el mismo anillo `sun` de los botones.
- **Error:** texto en `urgent` debajo del campo.

### Navigation
- **Barra inferior:** blanca, con una línea superior `line`, cinco columnas iguales y 52 px por elemento. Solo íconos de 28 px, sin texto, cada uno con `aria-label`.
- **Activo:** ícono `blue-deep` con relleno `status-por-cotizar` y un punto `blue` de 6 px debajo. Inactivo en `nav-idle`.
- **"+":** ícono de 36 px en `blue`, al centro. En la fase 2 son cuatro columnas: Hoy, Clientes, "+" y la cuenta; en la barra lateral va debajo de Clientes.
- **Clientes con el mismo teléfono:** en la hoja y en el detalle van con el renglón de Clientes (Lead Row), en un grupo con esquinas de 20 px.
- **Encabezado de pestaña:** franja `blue` con título Headline blanco y subtítulo de 15 px en `header-subtext`, 20 por 18 px de relleno. El botón de cuenta o el de ocultar montos va a la derecha: círculo de 48 px en blanco al 15 %.

### Tabs (detalle)
Tres columnas iguales de 52 px, fijas arriba al desplazar, sobre blanco con un riel `tab-rail` de 4 px. Texto 16 px en `ink-soft` y 600; la elegida en `blue-deep` y 700. El subrayado `blue` de 4 px se desliza en 280 ms con `cubic-bezier(.3,.9,.3,1)`.

Si el detalle mide menos de 304 px (zoom de página), las tres columnas no caben: las pestañas se recorren de lado, cada una a su ancho con 14 px a los lados, y la elegida lleva su propio subrayado `blue` de 4 px sobre el riel, sin deslizarse.

### Sheets, Menu y Toast
- **Hoja:** sube desde abajo sobre `scrim`, blanca, con esquinas superiores de 20 px y 18 px de relleno; entra en 220 ms (`ease-out`), desde 70 px abajo y al 90 %.
- **Modo hoja (cuenta):** caja informativa (`info-box`) a todo el ancho de la hoja, debajo del rol y antes de los botones. Texto Body en `ink`: "Trabajando en la hoja" en 600 y el resto en 400. Sin ícono, borde ni botón: es un estado que Andy no cambia. En modo app no aparece ni deja espacio.
- **Menú "Más":** renglones de 56 px con ícono, 14 px de separación y línea inferior. Las opciones destructivas, en `urgent`.
- **Aviso (toast):** `ink` con texto blanco, esquinas de 13 px, 52 px de alto, flotando a 14 px de los lados y por encima de la barra inferior o, con el detalle abierto, de la barra de acciones. La acción ("Deshacer") va en `sun` y 700. Dura 7 s.
- **Versión nueva (`toast-update`):** el mismo aviso con "Actualizar" en `sun` y 700. No caduca: se queda hasta que se toca.
- **Franja de conexión (`connection-strip`):** 36 px de alto, Label 600 en blanco, esquinas de 13 px, a 14 px de los lados y por encima de la barra inferior; con el detalle abierto, por encima de la barra de acciones. Si no hay ninguna barra abajo, a 14 px del borde inferior más el área segura. Fondo `ink` sin red; al reconectar, `status-reservado-avatar` (`connection-strip-back`, blanco encima con contraste AA). Entra y sale con `opacity` y `transform` en 220 ms; con `prefers-reduced-motion`, solo `opacity`.
- **Ícono de la app:** castillo de arena propio sobre `blue`, con el dibujo dentro del 80 % central para que la máscara de Android y iPadOS no lo corte. Es provisional: se reemplaza su SVG fuente.

### Segmented Control
Riel `neutral-fill` con esquinas de 12 px y 4 px de relleno; opciones de 44 px. La elegida es blanca, con texto `blue-deep`, esquinas de 9 px y la sombra de elegido.

### Tasks
Casilla de 26 px con borde `blue` de 2 px y esquinas de 8 px, dentro de un área táctil de 44 px. Marcada, se rellena de `blue` con una palomita blanca, y el texto se tacha en `ink-soft`. La fecha va en 14 px `ink-soft`; si está atrasada, en `urgent` y 600.

### Hero de Hoy (componente distintivo)
La ilustración propia (sol, avión, isla, castillo de arena, palmera y maleta) sobre `blue`. Al desplazar, la ilustración se desvanece, sube 34 px y crece al 112 %; el saludo pasa de 34 a 24 px y el subtítulo se desvanece. La altura depende solo del desplazamiento y no mueve el contenido. El avión entra una vez en 1.5 s con `cubic-bezier(.2,.7,.3,1)`, desde abajo a la izquierda.

### Carga (componente distintivo)
Fondo blanco. Una estela de estrellas escribe "Oh Happy Trip" en cursiva con el trazo de carga (3.6 px, extremos redondos) en 1.9 s, con aceleración y frenado suaves. Debajo, "Preparando tus viajes" en 17 px y 600. Al abrir la app dura 2.2 s como mínimo: la escritura y 300 ms con el nombre completo. Al terminar, la capa se desvanece en 350 ms.

### Movimiento
- **Detalle:** entra desde la derecha en 340 ms con `cubic-bezier(.22,.8,.3,1)`. La lista se recorre 28 % a la izquierda y se oscurece con una capa de `#0b293b` que sube a 28 % de opacidad, en el mismo tiempo. Volver invierte el movimiento.
- **Nombre en la barra del detalle:** aparece al pasar 56 px de desplazamiento, subiendo 6 px y apareciendo en 180 ms.
- **Cambio de estado:** el color nuevo crece como un círculo desde abajo a la izquierda (30 % del ancho, bajo el borde) hasta cubrir el encabezado, en 600 ms (`ease-out`), con `transform: scale` sobre un círculo.
- **Desglose del avance:** se despliega en 240 ms (`ease-out`), desde 10 px arriba y al 97 %.
- **Brillo al cobrar:** el avatar crece al 116 % y gira 8° a la mitad de 900 ms, una sola vez.
- **"+":** el botón gira 45° en 300 ms; las opciones salen desde él en 380 ms con `cubic-bezier(.2,1.4,.4,1)` y 45 ms entre cada una.
- **Estrellas:** se dibujan en un lienzo sin interacción, encima de todo.

### Named Rules
**The Once Is a Celebration Rule.** El avión, las estrellas de Reservado, las de 100 % y el brillo de cobro suceden una sola vez por evento. Nada festivo se repite en bucle.

**The Transform and Opacity Rule.** Solo se animan `transform` y `opacity`. La única excepción es la altura del encabezado de Hoy.

## Do's and Don'ts

### Do:
- **Do** pintar el renglón completo con el fondo del estado y escribir el nombre del estado en el mismo renglón, salvo en una lista filtrada por ese estado, donde lo dice el filtro elegido.
- **Do** usar 44 px como mínimo para cualquier control, 16 px en todo campo y 13 px como mínimo en cualquier texto.
- **Do** usar el anillo de foco `sun` de 3 px con contorno `ink` en todo lo que se pueda enfocar.
- **Do** poner `aria-label` a cada botón que solo tenga ícono.
- **Do** quitar desplazamientos, estrellas y avión con `prefers-reduced-motion`.
- **Do** servir Poppins y Figtree desde la propia app.

### Don't:
- **Don't** usar rojo para algo que no sea urgente o destructivo.
- **Don't** usar logotipos, personajes, castillos de Disney, globos con orejas, ni íconos o ilustraciones de Disney o de las otras referencias.
- **Don't** poner sombras en tarjetas, renglones o mosaicos en reposo.
- **Don't** usar Poppins en botones, renglones o etiquetas.
- **Don't** animar `filter`, `clip-path`, `background-color`, ancho o márgenes; la única excepción es la altura del encabezado de Hoy.
- **Don't** repetir un festejo ni retrasar contenido listo para lucir una animación.
- **Don't** mostrar el degradado de cobro sin su texto.
