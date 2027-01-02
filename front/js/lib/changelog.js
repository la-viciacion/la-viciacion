// The changelog the players read (#/changelog). It is written by hand and is NOT the GitHub release notes: those list
// every commit; this lists only what a player notices while using the app, and several small releases share one entry.
//
// What never goes here (tests/changelog.test.js guards the obvious words): anything about the admin panel, secrets or
// keys, how an achievement is unlocked, easter eggs, the inner workings of the app or its infrastructure. If it does
// not change what a player sees or does, it is not an entry.
//
// To add a release: put a new entry FIRST, with the number of the newest release it covers (`version`) and its date.
// While a group of releases is still small, extend the newest entry (move its `version` and `date`) instead of adding
// another one; open a new entry when a release brings something worth its own title.
// Item kinds: 'new' (something that was not there), 'better' (something that was already there and now is nicer or
// easier), 'fix' (something that did not work and now does).

// The published user guide (the MkDocs site of the repository, only its player pages)
export const DOCS_URL = 'https://la-viciacion.github.io/la-viciacion/guia-usuario/';

export const KINDS = {
  new: 'Nuevo',
  better: 'Mejora',
  fix: 'Arreglo',
};

export const CHANGELOG = [
  {
    version: '2.55', date: '2027-01-02',
    title: 'El timer, sin paradas por accidente',
    items: [
      ['better', 'La barra del timer que salía en todas las páginas desaparece: era fácil pulsar Detener sin querer. Ahora un timer se detiene solo desde Inicio.'],
      ['better', 'En el móvil, con un timer en marcha, el botón central late en verde y dice «Jugando». Púlsalo desde cualquier página para ir a tu timer.'],
      ['fix', 'En pantallas pequeñas, las ventanas largas, como la de la sesión manual, ya no dejan sus botones fuera de la vista.'],
    ],
  },
  {
    version: '2.54', date: '2027-01-02',
    title: 'Un botón para jugar, siempre a mano',
    items: [
      ['new', 'Jugar, en el centro de la barra de abajo del móvil: desde cualquier página empiezas un timer o apuntas una sesión manual. Con un timer en marcha dice «Jugando» y te lleva a él.'],
      ['better', 'Buscar pasa al final de la barra de abajo, y a tu perfil entras tocando tu foto, arriba.'],
      ['better', 'En la sesión manual escribes cuántos minutos has jugado, los que sean, y ves al momento de qué hora a qué hora van.'],
      ['better', 'En el móvil, la tarjeta para seguir con tu último juego ocupa casi la mitad, así que tus sesiones se ven antes.'],
      ['better', 'En la lista de sesiones del móvil ya no está la flecha junto al botón de jugar, que llevaba a pulsarlo sin querer: toca el juego para ver sus sesiones.'],
      ['better', 'Si usas el chat con tu propia cuenta de IA, ahora se abre desde Buscar, sin botón flotante: escribe ahí tu pregunta. Las respuestas llevan enlaces a lo que nombran, la conversación aguanta al recargar y una pregunta que falla se puede reintentar.'],
    ],
  },
  {
    version: '2.53', date: '2027-01-02',
    title: 'Una app más cómoda en el móvil',
    items: [
      ['new', 'Mientras tienes un timer en marcha, una barra bajo la cabecera lo enseña en todas las páginas, con su botón Detener.'],
      ['new', 'Al empezar un timer salen primero tus últimos juegos: toca uno y arranca en la plataforma en la que lo jugaste la última vez.'],
      ['new', 'Desde la página de un juego puedes empezar a jugar o apuntar una sesión.'],
      ['new', 'Sesión manual más corta: di cuánto has jugado, de 30 min a 3 h, y las horas de inicio y fin se ponen solas.'],
      ['better', 'Mis juegos tiene una sola fila por juego, con las horas de todas las temporadas sumadas. Las de cada año, con sus sesiones, están en «Por temporada» (en el móvil, en los tres puntos).'],
      ['better', 'En el móvil, Mis juegos ocupa mucho menos: los botones de cada juego salen con los tres puntos y los filtros, con su propio botón.'],
      ['better', 'Un solo botón para completar un juego en tu perfil: eliges el día al marcarlo y, con el mismo botón, cambias la fecha o lo desmarcas.'],
      ['better', 'Los juegos se completan solo en la temporada en curso. Los primeros días de enero sirven para corregir las sesiones del año que acaba, no para completar sus juegos.'],
      ['better', 'Lo que has gastado en juegos se ve junto al número de juegos de tu lista, y se abre con un toque.'],
      ['better', 'Ajustes es ahora una lista de pantallas, y lo que cambias se guarda solo. El email y la contraseña siguen teniendo su botón.'],
      ['better', 'Tu perfil y las páginas del grupo tienen pestañas en el móvil, y en el perfil tus cifras salen lo primero.'],
      ['better', 'Los rankings de Temporada tienen un podio más pequeño y tu línea resaltada. Quien aún no tiene nada en un ranking ya no ocupa puesto.'],
      ['better', 'En el móvil, los botones y los textos pequeños son más grandes, y la pantalla ya no se amplía sola al escribir.'],
      ['fix', 'La página de Juegos ya no se sale por el lado de la pantalla en el móvil.'],
      ['fix', 'Las sesiones de tu perfil dicen el nombre de la plataforma.'],
    ],
  },
  {
    version: '2.52', date: '2026-12-30',
    title: 'Un cambio de año sin prisas',
    items: [
      ['new', 'Hasta el 5 de enero puedes corregir, añadir o borrar sesiones del año que acaba de terminar, también una que cruce la medianoche de Nochevieja.'],
      ['fix', 'Si paras el timer pasada la medianoche de Nochevieja, los logros del año que termina se consiguen igual.'],
      ['fix', 'Las rachas que se cortan alrededor de Año Nuevo también se avisan, contando todos sus días.'],
      ['fix', 'En los avisos de cambios de ranking, los juegos y jugadores que entran por primera vez se marcan como nuevos, y quien aún no ha jugado en la temporada ya no aparece.'],
    ],
  },
  {
    version: '2.47', date: '2026-11-16',
    title: 'La guía de cada juego y una IA que puedes llevar a tu manera',
    items: [
      ['new', 'Calendario: el día en que un juego entra en early access también aparece, con su etiqueta; si luego tiene lanzamiento oficial, sale una segunda vez en su día.'],
      ['new', 'Early access: los juegos que aún están en acceso anticipado llevan una etiqueta con el día en que entraron y, si se conoce, el de su lanzamiento oficial; desaparece sola cuando sale. En Juegos hay un filtro para verlos.'],
      ['new', 'Guía del juego: en la página de un juego, y con el botón «¿Atascado?» del timer, una IA busca en internet y te ayuda con ese juego, sabiendo cuánto llevas, si juegas la historia, con extras, al 100 % o sin mirar el reloj y con el nivel de destripes que elijas.'],
      ['new', 'Mi IA, en Perfil → Ajustes: usa tu propia cuenta de OpenAI, Anthropic, Google u OpenRouter para el chat y la guía, elige el modelo de cada una y cuál se usa primero.'],
      ['new', 'Tu gasto: cuántas preguntas has hecho a la IA y una estimación de lo que han costado, por mes, función y modelo. Solo lo ves tú.'],
      ['new', 'La IA del grupo se paga con un saldo por jugador: en Mi IA ves lo que has aportado y lo que has gastado.'],
      ['new', 'En Servidor, los costes de mantenimiento incluyen ahora lo que gasta la IA.'],
      ['better', 'En Logros, los que aún no tienes ya traen su descripción, para saber qué te falta.'],
      ['better', 'Las barras de progreso de los logros acumulativos muestran la cifra actual y la meta, por ejemplo 35 / 100 h.'],
      ['new', 'Si no quieres ver el botón del chat, puedes ocultarlo en Perfil → Mi IA y volver a mostrarlo cuando quieras.'],
      ['better', 'El botón del chat se puede arrastrar y el final de las páginas queda despejado para que no tape nada.'],
      ['new', 'Retos: un reto nuevo, «Horas en un juego», sin objetivo: solo suma las horas que se juegan a un juego durante un periodo (por ejemplo, el fin de semana de un lanzamiento) y al acabar avisa de cuántas se han acumulado. Lo hay para el grupo y también personal, para ti.'],
      ['new', 'En la biblioteca del grupo se ve el coste medio por hora de cada juego.'],
      ['better', 'El coste por hora ya no cuenta los juegos gratis: con 0 € siempre saldría 0 y no decía nada.'],
      ['new', 'En Temporada, un nuevo botón «Total» muestra los mismos rankings sumando todas las temporadas, y dos más: los juegos más baratos y más caros por hora.'],
      ['better', 'En la lista de deseos, un juego se quita solo cuando ya ha salido y lo has jugado. Si lo juegas antes de que salga, por ejemplo en acceso anticipado, se queda hasta su día de salida.'],
      ['better', 'En Mis juegos, la portada va junto al título de cada juego y cada dato se distingue mejor.'],
      ['better', 'En Mis juegos, «¿Qué juego sigo?» y «Lo que has gastado» aparecen plegados para dejar la lista a la vista.'],
      ['better', 'En Mis juegos, cada estado se explica: un juego pausado dice cuántos días llevas sin jugarlo, y el icono junto al filtro «Estado» resume qué significa cada uno y cuáles cambian solos.'],
      ['better', 'Si la IA del grupo no puede responder (se ha quedado sin saldo o sin cupo del día), el chat y la guía siguen solos con tu propia cuenta de IA si la tienes. Y cuando no hay forma de responder, el mensaje dice qué cuenta ha fallado y por qué, para que sepas qué arreglar.'],
    ],
  },
  {
    version: '2.41', date: '2026-11-11',
    title: 'Salón de la fama, temporadas anteriores y una app más cómoda',
    items: [
      ['new', 'Salón de la fama: en Temporada, una línea del tiempo con los campeones de cada temporada cerrada y quién acumula más títulos.'],
      ['new', 'Temporada te deja elegir qué temporada ver, y en las anteriores aparecen todos los que jugaron, estén activos hoy o no.'],
      ['new', 'Buscador global: encuentra páginas, jugadores y juegos.'],
      ['new', 'Barra inferior en el móvil, parte de una interfaz renovada.'],
      ['new', 'La biblioteca del grupo suma los más deseados, lo que une al grupo, los terminados por varios y las sagas.'],
      ['better', '«Seguir donde lo dejaste» se ha rediseñado: la tarjeta se queda con Continuar y Nuevo timer y Sesión manual pasan a una fila propia justo debajo.'],
      ['better', 'En la lista de sesiones de Inicio, el botón de completar el juego ahora está dentro del desplegable, y cada juego ocupa mucho menos en el móvil.'],
      ['better', 'El menú lateral se ha reorganizado.'],
    ],
  },
  {
    version: '2.40', date: '2026-11-10',
    title: 'Temporada, Novedades y tus ids de jugador',
    items: [
      ['new', 'Temporada: en Explorar, los rankings de la temporada en curso.'],
      ['new', 'Novedades: una página que cuenta lo que va cambiando en la app, con un enlace a la documentación completa. Se abre pulsando la versión al pie del menú.'],
      ['new', 'Puedes añadir tus ids de Nintendo, Xbox, PlayStation, Steam y Discord en Perfil → Ajustes, y el grupo los ve en tu página de jugador, con un toque para copiarlos.'],
      ['new', 'Puedes retrasar la hora de inicio de un timer en marcha sin pararlo.'],
      ['new', 'Servidor: una página abierta a todos con el estado del server y los costes de mantenimiento de la app.'],
      ['better', 'En el perfil, tus juegos se pueden plegar y la lista de juegos cortos se entiende mejor.'],
      ['better', 'Iconos de ayuda junto a los apartados que necesitan una explicación.'],
      ['better', 'La página de logros y el perfil están más pulidos.'],
    ],
  },
  {
    version: '2.34', date: '2026-11-03',
    title: 'Nuevos datos de juegos y retos más flexibles',
    items: [
      ['new', 'Las fichas de los juegos usan una fuente de datos nueva, más completa, y enseñan la nota de los usuarios.'],
      ['new', 'La ficha de un juego separa lo que dice el mundo de lo vuestro, en una sección «En el grupo».'],
      ['new', 'Una barra y una tarjeta te invitan a completar tu perfil.'],
      ['new', 'Los retos del grupo pueden durar un mes, una semana o unas fechas libres.'],
      ['better', 'En Inicio, tus retos son un único bloque compacto con los dos que más atención piden.'],
      ['fix', 'Si el servicio de datos de juegos falla, la búsqueda lo dice en vez de mostrar «sin resultados».'],
    ],
  },
  {
    version: '2.30', date: '2026-10-31',
    title: 'Más retos y un calendario más útil',
    items: [
      ['new', 'Retos para terminar los juegos que tienes empezados, para sumar horas entre todos o retar a alguien a un duelo.'],
      ['new', 'Los retos temáticos parten de temáticas ya preparadas.'],
      ['new', 'Encuestas en el grupo de Telegram para votar, y en algunas puedes añadir tus propias opciones.'],
      ['new', 'En el calendario de lanzamientos, al pulsar un día se abre la lista de sus juegos.'],
      ['fix', 'El calendario resalta el día de hoy.'],
    ],
  },
  {
    version: '2.23', date: '2026-10-27',
    title: 'La ficha del juego, la biblioteca y los lanzamientos',
    items: [
      ['new', 'La ficha de un juego enseña su descripción, desarrollador, plataformas y multimedia, y los juegos nombrados en la app enlazan a ella.'],
      ['new', 'Biblioteca con estados (en curso, pausado, pendiente…), tu ritmo frente al del grupo, la biblioteca del grupo, sagas y precios.'],
      ['new', 'Los DLC y las expansiones se marcan como tales y enlazan a su juego base.'],
      ['new', 'Desde la tarjeta del timer puedes continuar con el último juego que jugaste.'],
      ['new', 'Avisos de los lanzamientos de tu lista de deseados: al grupo (la víspera, el mismo día o un resumen semanal) y a ti, el día de salida.'],
      ['new', 'Retos ampliados: duelos entre jugadores, retos a partir de plantillas y propuestas de retos para el grupo.'],
      ['better', 'Un juego jugado en varias plataformas en una temporada sale en una sola fila de la biblioteca.'],
      ['better', 'Los botones de las filas del timer son más grandes y las plataformas salen por orden alfabético.'],
      ['better', 'Los ajustes del perfil se reparten en grupos y la página de jugadores enseña solo a los activos, salvo que quieras ver a todos.'],
      ['better', 'Los apartados plegables tienen un botón con etiqueta.'],
      ['better', 'Un deseo se queda en tu lista cuando ya tienes el juego, con una etiqueta que lo dice.'],
      ['fix', 'Las fechas de sesiones de otros años enseñan el año.'],
      ['fix', 'Los enlaces de los avisos de la app se ven como texto y el aviso de juego empezado abre la ficha del juego.'],
    ],
  },
  {
    version: '2.14', date: '2026-10-21',
    title: 'Bandeja de avisos y asistente',
    items: [
      ['new', 'Una bandeja dentro de la app guarda tus avisos.'],
      ['new', 'Un asistente en un botón flotante contesta sobre juegos y sobre los datos del grupo, y explica cómo funciona la app.'],
      ['fix', 'El asistente se mantiene a la vista cuando se abre el teclado del móvil.'],
    ],
  },
  {
    version: '2.8', date: '2026-10-19',
    title: 'Tu resumen',
    items: [
      ['new', 'Resumen mensual en forma de historias, para ver tu mes de un vistazo y compartirlo.'],
      ['new', 'Resumen anual, con un único aviso cuando está listo.'],
      ['better', 'Imágenes nuevas y renovadas en los logros.'],
      ['fix', 'El resumen se detiene en el mes anterior al que está en curso.'],
    ],
  },
  {
    version: '2.4', date: '2026-10-15',
    title: 'Calendario de lanzamientos, afinidad y retos',
    items: [
      ['new', 'Calendario de lanzamientos de los juegos que espera el grupo, con una lista del mes al lado.'],
      ['new', 'En la página de otro jugador, la afinidad que tenéis y los juegos que compartís.'],
      ['new', 'Clasificación de la deuda (lo que te falta para terminar lo que has empezado) en las consultas de Telegram.'],
      ['new', 'Retos: el juego del mes, probar un género, bajar la deuda y retos temáticos del grupo.'],
      ['new', 'Se añaden logros nuevos.'],
      ['new', 'En tu perfil, «Mis juegos» con filtros y un botón para puntuar juegos al azar.'],
      ['better', 'Perfil y paneles más anchos, con casillas de cifras más compactas.'],
      ['fix', 'Actividad ordena los eventos por la hora a la que pasaron.'],
      ['fix', 'El tiempo de un juego completado suma todas las sesiones desde la vez anterior que lo completaste.'],
    ],
  },
  {
    version: '2.1', date: '2026-10-08',
    title: 'La versión 2.0',
    items: [
      ['new', 'Puntúa los juegos de 1 a 100; las notas de los demás influyen en tus recomendaciones.'],
      ['new', 'Jugando ahora: la barra de arriba enseña quién está jugando, y agrupa a quienes juegan lo mismo.'],
      ['new', 'Página de cada juego con quién del grupo lo juega, sus horas y sus notas.'],
      ['new', 'Página de actividad del grupo.'],
      ['new', 'Menú lateral con las secciones de la app.'],
      ['new', 'Logros: una página con el catálogo y quién tiene cada uno, y logros nuevos.'],
      ['new', 'Si un juego no aparece en la búsqueda, puedes crearlo tú a mano; también cuando el servicio de datos de juegos no responde.'],
      ['new', 'Juegos: el catálogo entero con búsqueda, filtros y orden.'],
      ['new', 'Jugadores: la lista del grupo y el perfil público de cada uno.'],
      ['new', 'Deseados: tu lista de deseos y los próximos lanzamientos.'],
      ['new', 'Puedes marcar un juego como abandonado desde la lista y retomarlo después.'],
      ['new', 'Atajos de la app instalada y su nombre correcto, «La Viciación».'],
      ['new', 'Un mensaje de prueba comprueba desde el perfil que tu Telegram está bien vinculado.'],
      ['new', 'Eliges por canal si quieres el aviso de un timer olvidado.'],
      ['better', 'En tu perfil, los juegos se filtran por temporada.'],
      ['better', 'La app carga bastante más rápido.'],
      ['better', 'Completar un juego es una sola pulsación.'],
      ['better', 'Los jugadores que ya no juegan se siguen viendo por la app.'],
      ['better', 'Las sesiones manuales piden confirmación y no se pueden añadir con un timer en marcha.'],
    ],
  },
];

/** The items of an entry grouped by kind, in the order of KINDS, leaving out the kinds with none. */
export function groups(entry) {
  return Object.keys(KINDS)
    .map((kind) => ({ kind, label: KINDS[kind], items: entry.items.filter(([k]) => k === kind).map(([, text]) => text) }))
    .filter((group) => group.items.length);
}
