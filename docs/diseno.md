# Diseño de la app

Este documento manda en el comportamiento, el movimiento y las fases. Los valores visuales (colores, tipografía, espaciado, radios, sombras y componentes) están en `DESIGN.md`, en la raíz. Si este documento y `DESIGN.md` se contradicen, se pregunta a Alex antes de seguir.

`docs/prototipo.html` muestra el comportamiento y el movimiento. Ábrelo en un navegador antes de construir una pantalla. Es una maqueta: copia su comportamiento, no su código. Si algo no coincide con este documento o con `DESIGN.md`, mandan ellos.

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

El color pinta el renglón completo y siempre va acompañado del nombre del estado. En una lista filtrada por un estado, el filtro elegido lo nombra y los renglones no lo repiten.

## Hoy

- Ilustración propia (sol, avión, isla, castillo de arena, palmera y maleta) con 40 % del alto de la pantalla. Al desplazar se encoge hasta 76 px y el saludo queda visible. La altura depende solo del desplazamiento y no mueve el contenido.
- El avión entra una vez al abrir; no se repite.
- Arriba a la derecha, un botón redondo con las iniciales de quien entró abre su cuenta: Cerrar sesión y, solo para admin, Campos. Lleva `aria-label`.
- Seis categorías: Tareas de hoy, Nuevo, Por cotizar, Volver a escribir, Comisiones y En espera de apertura. Cada una abre su lista; la que agrupa un estado lleva su nombre, igual que su filtro en Clientes. En modo hoja, Cotización enviada ocupa el lugar de Volver a escribir. Comisiones se pone roja si una vence en 7 días o menos.
- Debajo: pendientes de hoy y próximos 10 días.

### Volver a escribir (fase 2, tarea 6)

- Reúne a los clientes con próximo contacto hoy o en una fecha pasada, contando con la fecha de hoy en México. Perdido no entra.
- El mosaico lleva su conteo. Abre Clientes con el filtro Volver a escribir, que se combina con la búsqueda igual que los de estado. Primero van los atrasados, del más antiguo al más reciente, y después los de hoy. Cada renglón dice "hoy" o "hace 3 días".
- En el detalle, "Próximo contacto" ofrece Mañana, En 3 días, En una semana y Otra fecha, todas contadas en hora de México: a las 23:30, "mañana" es el día siguiente del calendario. El cliente sale de la categoría cuando su próximo contacto pasa a una fecha futura o se quita.
- En modo hoja no aparece, porque el próximo contacto solo se edita en modo app.
- El próximo contacto no se quita solo al cambiar de estado ni al abrir WhatsApp.

## Clientes

- Buscador arriba, filtros por estado y renglones con iniciales, nombre, destino, resumen y fecha.
- El estado, la búsqueda y los filtros van en la dirección. Al salir a Hoy y volver por la barra, la lista regresa con todos y en el mismo lugar.
- **Filtros** (fase 2, tarea 8): el botón junto al buscador abre una hoja con Destino (los del catálogo, Otro destino o Sin destino), Fecha de salida (entre fechas, Más de un año o Sin fecha) y Prioridad (alta, media, baja o sin prioridad). Se aplican juntos al tocar "Ver clientes" y se combinan con el estado y la búsqueda. Los activos se ven debajo del buscador y cada uno se quita con un toque. También funcionan en modo hoja.
- Con una búsqueda o un filtro, cada estado cuenta los que coinciden.
- Sin resultados, el vacío dice qué no coincidió y ofrece "Quitar filtros", "Borrar búsqueda" o "Ver todos".
- "Este cliente no existe" dice la causa posible y lleva un botón para volver a Clientes.
- Un lead nuevo sin abrir va en negritas y con punto azul. Es un dato por usuario: hace falta guardar cuándo lo abrió cada quien.
- Abrir el detalle marca al cliente como abierto solo para quien lo abrió. Los clientes que ya existían al empezar la fase 2, los importados y los inventados cuentan como abiertos.
- Orden: en Nuevo y Cotización enviada va primero quien lleva más tiempo en ese estado. En esas dos, la fecha del renglón dice desde cuándo está en ese estado. En espera va por grupos. Todos y las demás listas van del más nuevo al más viejo.
- La marca "Más de un año" se explica en En espera.

## Detalle

- Entra desde la derecha en 340 ms (`cubic-bezier(.22,.8,.3,1)`); la lista se recorre 28 % y se oscurece. Volver invierte el movimiento y conserva la posición de la lista.
- La navegación inferior desaparece. En su lugar van la acción siguiente, WhatsApp y "Más".
- Al desplazar, el nombre queda en la barra superior. Pestañas fijas: Viaje, Respuestas e Historial.
- Desde la fase 2, el teléfono va en el encabezado con un ícono pequeño de copiar en la parte de arriba del renglón, que confirma con una palomita y "Copiado". Un teléfono inválido se muestra como llegó y también se puede copiar. No es enlace: WhatsApp va en la barra de acciones.
- "Tareas" tiene un botón "Agregar" con el cliente ya elegido. Tocar una tarea permite editarla o eliminarla.
- Al cambiar de estado, el color nuevo se extiende sobre el anterior. Al reservar aparecen estrellas una sola vez.

| Estado | Acción principal | Dentro de "Más" |
| --- | --- | --- |
| Nuevo | WhatsApp en primer lugar y más ancho; Ya confirmó después | En espera, Perdido |
| Contactado | Ya confirmó | En espera, Perdido |
| Por cotizar | Ya coticé | En espera, Perdido |
| Cotización enviada | Ya reservó | En espera, Perdido |
| Reservado | Comisión lista; después Ya liquidó; después Ya me pagaron; después Calendario | Ya liquidó, Calendario, Canceló |
| En espera | Ya abrió | Perdido |
| Perdido | Reabrir | Sin opciones adicionales |

- **WhatsApp** (fase 2, tarea 5) va en la barra en todos los estados, también en Reservado y Perdido. Salvo en Nuevo, va después de la acción principal.
- **Canceló** (fase 2, tarea 4) pasa de Reservado a Perdido, con el motivo "Canceló el viaje" ya elegido. En la fase 2, Reservado solo tiene esa opción; las demás de su renglón llegan en las fases 3 y 4.
- **Perdido** pide un motivo opcional: No respondió, Presupuesto, Eligió otra agencia, Canceló el viaje u Otro.
- **Reabrir** regresa al estado que tenía antes de Perdido. Un cliente que llegó de la hoja ya como Perdido regresa a Nuevo.
- **Ya reservó** pide en la fase 2 solo la fecha de reservación, con hoy como valor inicial y sin fechas futuras.
- **Deshacer** aparece 7 s después de cada cambio, y sigue a la vista al volver a la lista. Regresa al cliente como estaba, con su antigüedad en ese estado, y agrega un evento; nunca borra historial. Si alguien lo cambió después, no lo pisa.
- **Cambio de otra persona:** la app dice quién lo cambió y muestra cómo quedó. Si se corta la red, "Reintentar" no repite el cambio.

### Avance de la reservación

- Desde Reservado, un círculo se llena alrededor de las iniciales, en la lista y en el encabezado del detalle. En el detalle lleva el porcentaje debajo.
- El desglose no se muestra de entrada. Al tocar el círculo se despliega en el encabezado, y se cierra al volver a tocarlo o al salir. Es un botón con `aria-expanded`, visible sin importar la pestaña.
- Cuenta por igual cada tarea del viaje, la liquidación del cliente y el registro de la comisión. Los productos sin comisión no cuentan el último.
- El cobro de la comisión no suma al porcentaje: cambia el círculo a un **degradado pastel** con los tonos de los estados (`#ffdc6b`, `#ffb587`, `#c5b2f8`, `#8fc9f8`, `#86dccf`) sobre un borde blanco. Son datos independientes, porque en cruceros el cobro llega antes del viaje y en paquetes, después. No hay un estado "Comisionado".
- El degradado siempre va con texto: "cobrado" en la lista y "Completo y cobrado" en el desglose. Al marcar "Ya me pagaron" el círculo brilla una vez.
- El desglose dice qué falta. Al llegar a 100 % aparecen estrellas.
- Se calcula al consultar; no se guarda el porcentaje.

### Datos de la reservación

Desde la fase 3, al reservar se piden solo fecha, producto, monto y fechas de viaje. Hotel, número de confirmación y límite del pago total se completan después. Si cambia la fecha del viaje, se recorren las tareas automáticas pendientes; las hechas, las manuales y las que Andy reprogramó no se tocan. El límite del pago crea su propia tarea.

### Edición (fase 2, tarea 6)

Todo va en la pestaña Viaje y solo en modo app; en modo hoja es de solo lectura.

- **Editar datos:** "Editar", junto al título Datos, abre una hoja con los nueve campos de la app, la prioridad y, en Reservado, la fecha de reservación. Las respuestas originales del formulario no cambian. Cerrarla con cambios pide confirmar.
  - Destino ofrece el catálogo y "Otro", que abre un texto.
  - Un teléfono nuevo debe servir para WhatsApp. Uno que llegó mal y no se toca no impide guardar lo demás.
  - Un dato que se borra queda vacío: reprocesar desde Campos no lo vuelve a llenar ni cambia uno corregido.
- **Próximo contacto:** dice la fecha y cuánto falta o cuánto pasó. Cada opción guarda al tocarla; "Otra fecha" abre un campo y no acepta fechas pasadas. "Quitar" aparece si hay una.
- **Notas:** se escriben en la misma pestaña y se guardan con "Guardar nota". Mientras hay algo sin guardar se lee "Nota sin guardar", con "Descartar". Lo escrito se queda en el dispositivo: sigue ahí al salir, sin red o si iOS cierra la app.
- **Dos personas a la vez:** si la otra cambió otra cosa, se guarda sin preguntar. Si cambió lo mismo, no se guarda: la app muestra lo que hay ahora, conserva lo escrito y guardar otra vez lo reemplaza.
- El historial dice qué se editó, no los valores; del próximo contacto sí dice la fecha.

### WhatsApp

Se elige una plantilla y "Editar" convierte la vista previa en un campo de texto. El cambio vale solo para ese envío. El historial guarda el nombre de la plantilla y si se editó, no el texto completo.

- Hay cuatro plantillas fijas. Andy y Alex cambian su nombre y su texto desde la cuenta, solo en modo app; no se agregan ni se borran. En cada estado se propone una y se puede elegir cualquiera:

| Plantilla | Se propone en |
| --- | --- |
| Confirmar datos | Nuevo, Contactado, Por cotizar |
| Dar seguimiento | Cotización enviada, Perdido |
| Antes del viaje | Reservado |
| Ya abrieron las fechas | En espera |

- El texto lleva datos del cliente entre llaves, como {nombre}. Una plantilla con una llave que no es un dato conocido no se guarda.
- Un dato que falta se escribe "por confirmar" y se resalta en la vista previa. Si falta el nombre, el saludo queda sin él: "Hola."
- La app sabe que se abrió WhatsApp, no que el mensaje se envió: el historial dice "Abrió WhatsApp".
- Desde Nuevo, abrirlo pasa al cliente a Contactado y ofrece Deshacer. Los 7 s empiezan al volver a la app. En los demás estados solo queda en el historial.
- Sin red, WhatsApp se abre de todos modos y el registro se reintenta al volver, sin repetirse.
- **Teléfono inválido:** en lugar del mensaje, la hoja pide corregirlo. El corregido reemplaza al que se ve; el que llegó sigue en Respuestas. El historial dice que se corrigió, sin mostrar números.

## En espera (fase 2, tarea 8)

- **Más de un año:** la fecha de inicio es posterior al mismo día del año siguiente, contando con la fecha de hoy en México. Con hoy en el 30 dic 2026, un viaje del 31 dic 2027 lleva la marca y uno del 30 dic 2027 no. Si hoy es 29 de febrero, el límite es el 28 de febrero del año siguiente. Un cliente sin fecha de inicio no lleva la marca.
- La marca, con su texto, aparece en el renglón y en el encabezado del detalle para Nuevo, Contactado, Por cotizar y Cotización enviada.
- En el detalle de un cliente con la marca aparece la sugerencia "Viaja en más de un año. ¿Pasar a En espera?" con un botón. Es una línea dentro de la pantalla, no una ventana. La app nunca cambia el estado sola: un cliente nuevo sigue en Nuevo hasta que Andy le escriba. Solo aparece en modo app.
- **Lista En espera:** se agrupa por destino (el del catálogo o, si no está, el texto que llegó) y por año de inicio, por ejemplo "Disney World, FL 2028", con su conteo. Los grupos van por año y después por destino; dentro de cada uno, por fecha de inicio. Quien no tiene fecha va al final, en "Sin fecha".
- Un grupo con algún viaje que empieza en un año o menos lleva la señal "Revisar: falta menos de un año".
- **Ya abrió** desde la lista: Andy elige uno o varios grupos, la app dice "Pasar 23 clientes a Por cotizar" y pide confirmar. Cambian todos o ninguno, una sola vez, y cada uno deja su evento. Si se corta la red, "Reintentar" no repite a nadie. Si el número cambió mientras Andy confirmaba, no cambia nadie y la hoja muestra el nuevo. "Sin fecha" no se puede elegir, porque mezcla destinos, y con una búsqueda o un filtro activo no se ofrece. Solo aparece en modo app. En el detalle, "Ya abrió" cambia solo a ese cliente.
- **Deshacer** dura 7 s y regresa a En espera a todo el grupo. A quien alguien cambió después no lo toca, y el aviso dice cuántos regresaron y cuántos no.
- Después Andy escribe a cada uno desde su detalle, porque un enlace de WhatsApp no permite el envío masivo.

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
- En la fase 2 la barra lleva Hoy, Clientes, "+" y la cuenta, en ese orden. El "+" solo agrega clientes, así que abre la hoja directo; el menú llega en la fase 3, con Reservación. En modo hoja no aparece.

### Agregar cliente (fase 2, tarea 7)

- Pide nombre y teléfono; lo demás (destino, fechas, presupuesto, personas, correo y cómo se enteró) está en "Agregar más detalles".
- El cliente queda en Nuevo y se abre su detalle. Cuenta como abierto y no manda aviso. Su historial dice "Se agregó a mano" y quién.
- El teléfono debe servir para WhatsApp. `55…`, `+52 55…` y `521 55…` son el mismo.
- **Teléfono repetido:** al tocar "Agregar" no se guarda. La hoja muestra a los clientes que lo tienen, cada uno con su estado, para abrirlos, y el botón cambia a "Agregar de todos modos", porque puede ser otro viaje. Un segundo toque seguido no lo confirma.
- Dos toques o un reintento sin señal crean un solo cliente. Si algo se corrige antes de reintentar, queda lo último que se escribió.
- Cerrar la hoja con algo escrito pide confirmar. Nada de lo escrito se guarda en el dispositivo.
- **En el detalle:** la pestaña Viaje muestra "Otros registros con este teléfono", si los hay, con los renglones de Clientes. No se fusionan. En modo hoja no aparece.

## Campos (solo admin)

- Se abre desde la cuenta. Quien no es admin vuelve a Hoy.
- Arriba, los avisos abiertos, si hay: el mensaje, su antigüedad y "Resuelto". El de una pregunta que falta se cierra solo al asignarla.
- Debajo, las preguntas de cada formulario, de la vista más reciente a la más antigua: su texto, el tipo, cuándo llegó por última vez y un selector con "Sin campo" y los campos del lead. La que no llega desde hace más de 30 días se ve en segundo plano y dice "ya no llega".
- Al elegir un campo se guarda y se completan los clientes que llegaron sin ese dato. Debajo del selector se lee el avance ("Completando clientes: 20 de 37") y al final cuántos se completaron. Mientras tanto no se cambia otra pregunta.
- Solo se llenan datos vacíos: nunca cambia estado, notas ni un dato que ya tiene valor.
- Si otra sesión cambió la pregunta, se dice y se muestra como quedó. Si se corta la red, "Reintentar" sigue desde donde se quedó.
- Desde 700 px, el selector va a la derecha del texto y el contenido no pasa de 760 px.

### Campos propios (fase 2, tarea 9)

- El selector ofrece "Sin campo", los nueve campos de la app y "Nombre propio…", que abre un texto y sugiere, mientras se escribe, hasta cinco nombres ya usados. Si la pregunta ya tiene nombre, el selector lo muestra elegido y "Nombre propio…" sirve para cambiarlo. Una pregunta lleva un campo o un nombre, no los dos.
- Varias preguntas pueden compartir un nombre, porque cada destino tiene las suyas. No se acepta un nombre igual al de un campo de la app, como "Teléfono": en ese caso se sugiere elegir el campo.
- Arriba, junto a los avisos, se lee "N preguntas sin campo ni nombre". Cuenta también las que ya no llegan, porque siguen en clientes anteriores. Si no falta ninguna, no aparece.
- Guardar o cambiar un nombre es inmediato: no reprocesa clientes ni cambia respuestas guardadas, porque el detalle lee el nombre al mostrarse. Renombrar una pregunta cambia lo que se ve en todos los clientes de ese formulario.
- **Detalle, pestaña Respuestas:** cada respuesta lleva el nombre propio de su pregunta; si la pregunta llena un campo de la app, el nombre del campo ("Fecha de inicio"); y si no tiene ninguno, el texto original. Las respuestas con el mismo nombre, sin distinguir acentos ni mayúsculas, van juntas bajo ese nombre, donde estaba la primera. Una pregunta nueva aparece con su texto hasta que se nombra; nunca bloquea ni pierde al cliente. Los clientes importados muestran los encabezados de la hoja.
- Los nueve campos siguen fijos: de ellos dependen WhatsApp, los filtros, las fechas y los duplicados.

## Modo de trabajo (fase 2, tarea 1)

- Cada ambiente tiene un modo: `hoja`, si la hoja es la oficial, o `app`. Lo cambia Alex desde la terminal; la app no tiene control para cambiarlo.
- En modo hoja, la app se ve como en la fase 1 más lo que no escribe en clientes: la marca de no leído, la instalación y los avisos. No muestra la barra de acciones, el "+", WhatsApp, la edición, el próximo contacto ni la sugerencia de En espera.
- La hoja de la cuenta muestra "Trabajando en la hoja: los cambios se hacen ahí". En modo app no aparece.
- Campos funciona igual en los dos modos.
- Si el modo cambia con la app abierta, se nota al volver a ella. Si la API rechaza un cambio por el modo, la app dice "Ahora se trabaja en la hoja; este cambio no se guardó", oculta las acciones y deja visible lo escrito para que se pueda copiar.

## App instalada (fase 2, tarea 2)

- **Instalar:** en la hoja de la cuenta, el renglón "Instalar en el iPhone" aparece solo si la app está abierta en el navegador y no instalada. Abre una hoja con tres pasos: tocar Compartir, "Agregar a pantalla de inicio" y entrar con la misma llave. Avisa que la app instalada pide entrar una vez más. Aparece en los dos modos de trabajo.
- **Versión nueva:** el aviso "Hay una versión nueva" con "Actualizar" se queda hasta que se toca. La app nunca recarga sola. Solo aparece en pantallas con sesión, no en Entrar, Invitación ni Recuperar, donde salen los códigos de un solo uso. Se busca una versión al abrir y cada vez que se vuelve a la app.
- **Sin conexión:** una franja abajo dice "Sin conexión" mientras no hay red. Al volver la red se pone verde con "Conectado otra vez" unos 3 s y se va; la pantalla actualiza sus datos como al volver a la app. Si una pantalla no tiene nada que mostrar (abrir la app sin red, o un cliente que no ha cargado), sale una pantalla "Sin conexión" con "Reintentar", en lugar de la lista vacía o de Entrar. Con datos ya en pantalla, se quedan.
- La app nunca guarda en el dispositivo las respuestas de `/api/`: sin red no hay clientes que mostrar. La única excepción es una nota sin guardar (Edición): se borra al guardarla, al descartarla, al cerrar sesión, que avisa si queda alguna, y si entra otra persona.

## Avisos (fase 2, tarea 3)

- Solo la dueña recibe avisos de clientes nuevos. En la hoja de la cuenta, con la app instalada, aparece un renglón según el permiso:
  - Sin pedir: el botón "Activar avisos". iOS solo pide el permiso al tocarlo.
  - Activos: "Avisos activados".
  - Bloqueados: "Los avisos están bloqueados. Actívalos en Ajustes › Notificaciones › Oh Happy Trip".
- Aparece en los dos modos de trabajo. Admin no lo ve.
- El aviso dice "Cliente nuevo: <destino del catálogo>" o "Cliente nuevo"; nunca el nombre ni el teléfono. Al tocarlo se abre el detalle de ese cliente.
- El número del ícono cuenta los clientes sin abrir de quien entró. Se actualiza al llegar un aviso, al abrir la app, al volver a ella y al abrir un cliente. Al cerrar sesión se borra.

## Carga

- Una estela de estrellas escribe "Oh Happy Trip" en cursiva en 1.9 s, con "Preparando tus viajes" debajo.
- `docs/trazo-carga.svg` tiene los trazos en orden de escritura. Viene de la letra Hershey Script Simplex, de dominio público. Es la animación de carga; no sustituye al logotipo.
- **Al abrir la app** se ve siempre completa: 2.2 s como mínimo, aunque el contenido llegue antes, y después se desvanece. Con `prefers-reduced-motion` no hay mínimo.
- **En las demás esperas** aparece solo si pasan de 300 ms y se desvanece en cuanto llega el contenido.
- Si el contenido tarda más que la animación, el nombre queda escrito y siguen las estrellas.
- El detalle usa lo que ya trae la lista y completa el resto sin pantalla de carga.

## Pantallas grandes

La app se diseña primero para el iPhone, pero Andy también la usa en iPad y MacBook Air. `docs/pantallas-grandes.html` es la referencia: ábrela y cambia el ancho de la ventana.

| Ancho disponible | Navegación | Clientes | Inicio |
| --- | --- | --- | --- |
| Menos de 700 px | Barra inferior | Lista; el detalle entra por la derecha | Categorías en 2 columnas |
| 700 a 899 px | Barra lateral de 84 px | Igual que en el teléfono | 4 categorías en fila; listas en 2 columnas |
| 900 px o más | Barra lateral de 84 px | Lista (36 %, entre 320 y 420 px) y detalle juntos | Igual, con contenido de 1120 px como máximo |

Los cortes dependen del ancho de la ventana, no del dispositivo: un iPad en pantalla dividida usa la versión que le quepa.

**Encabezado del inicio**

- La ilustración se separa en capas; nunca es una sola imagen que se amplía para llenar el ancho.
- El cielo y el mar son fondos de CSS y ocupan todo el ancho. El mar mide 84 px en teléfono y 92 px desde 700 px.
- Sol y nubes se anclan a la izquierda; isla, castillo, palmera y avión, a la derecha. Ambos se apoyan en el horizonte y conservan su proporción.
- Alto: 40 % de la pantalla en teléfono; desde 700 px, 28 % con mínimo de 230 y máximo de 320 px. Se encoge igual al desplazar.
- Las iniciales de la cuenta salen del encabezado: van en la navegación.

**Inicio:** debajo de las categorías, los más recientes por contactar y por cotizar, para no dejar la pantalla vacía. Son los últimos que llegaron, aunque la lista de Nuevo empiece por quien más espera. Usa datos que ya existen en la fase 1.

**Lista y detalle juntos**

- Sin flecha de volver ni animación de entrada. El cliente abierto queda marcado en la lista.
- El cliente abierto vive en la dirección (`/clientes/:id`), para no perderlo al girar el iPad o cambiar el tamaño de la ventana. Si no hay ninguno, se muestra una invitación a elegir.
- La lista y el detalle se desplazan por separado. Los textos y campos no pasan de 760 px de ancho.
- Desde la fase 2, la barra de acciones se queda dentro del detalle, alineada a la izquierda y sin estirar los botones. El "+" va en la barra lateral y abre su menú al lado. Las hojas inferiores se vuelven ventanas centradas de 480 px.

**Teclado y ratón:** estado al pasar el cursor, foco visible, flechas para recorrer la lista, Enter para abrir y Escape para cerrar. Los controles siguen midiendo 44 px por el iPad.

**Revisar en:** 390, 744, 1024, 1180 y 1440 px, y con el iPad girado.

## Calidad

- Con `prefers-reduced-motion`, sin desplazamientos, estrellas ni avión.
- Animar solo `transform` y `opacity`, salvo la altura del encabezado de Hoy.
- El gesto de volver de iOS puede duplicarse con el propio en la app instalada. Probar en un iPhone real y dejar solo uno.

## Qué se construye en cada fase

**Fase 1, tarea 8:** base visual, inicio ilustrado con las categorías que ya tengan datos, botón de cuenta, navegación, lista con buscador, detalle con transición, pestañas y carga. No mostrar botones que todavía no funcionan: en esta fase no van la barra de acciones ni el "+", y la barra lleva solo Hoy y Clientes. En Hoy aparecen Nuevo, Por cotizar, En espera de apertura y Cotización enviada.

**Fase 1, tarea 9:** Campos, solo para admin, desde la cuenta.

**Fase 2:** modo de trabajo y marca de no leído (tarea 1); instalación, versión nueva y sin conexión (tarea 2); avisos de cliente nuevo y número en el ícono (tarea 3); teléfono con ícono de copiar, barra de acciones, Canceló, Deshacer, cambio de color y estrellas al reservar (tarea 4); WhatsApp con edición (tarea 5); edición, notas, próximo contacto y Volver a escribir (tarea 6); "+" solo con Cliente (tarea 7); filtros, orden de Nuevo y Cotización enviada, Más de un año y En espera por grupos (tarea 8); Campos propios (tarea 9).

**Fase 3:** Ganancias en la barra, Comisiones, siguiente pago, ocultar montos, datos de la reservación, "+" con Reservación y círculo de avance con comisión, liquidación y degradado pastel al cobrar.

**Fase 4:** Viajes en la barra, Tareas de hoy, tareas por cliente, día de colchón, calendario, "+" con Tarea y tareas dentro del círculo de avance.

**Fase 5:** "Tu año" con sus tres secciones y demás reportes.

## Preguntas abiertas

Ninguna por ahora. Las del 2026-12-29 se resolvieron el 2026-12-30 (`docs/decisiones.md`).
