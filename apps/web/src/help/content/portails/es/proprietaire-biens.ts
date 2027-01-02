import type { HelpEntry } from '../../../types';

/** Zona «proprietaire-biens» del módulo «portails» (es): inmuebles, contratos, ingresos, vencimientos y pagos del propietario. */
const entries: HelpEntry[] = [
  // ---------------------------------------------------------------- Accueil
  {
    id: 'portails.proprietaire.accueil',
    kind: 'page',
    title: 'Inicio del portal del propietario',
    summary:
      'Su panel de propietario: el estado de sus inmuebles, sus ingresos, los próximos vencimientos, los últimos pagos recibidos y las últimas incidencias. Es la pantalla de partida para seguir el patrimonio que ha confiado a la agencia.',
    purpose:
      'El portal le permite seguir sus inmuebles sin llamar a la agencia. Las cifras proceden de los inmuebles, contratos y pagos que la agencia registra para usted: solo ve los inmuebles que están vinculados a usted.',
    steps: [
      {
        title: 'Consultar la situación de sus inmuebles',
        detail:
          'Las tarjetas de arriba cuentan sus inmuebles, los que están alquilados, disponibles o en mantenimiento, y la tasa de ocupación.'
      },
      {
        title: 'Mirar sus ingresos',
        detail:
          'Las tarjetas «Ingresos de este mes», «Ingresos de este año» e «Ingresos del mes pasado» suman los pagos cobrados.'
      },
      {
        title: 'Anticipar los próximos pagos',
        detail: 'La tarjeta «Próximos pagos» muestra las 5 próximas cuotas por pagar.'
      },
      {
        title: 'Comprobar lo que ha llegado',
        detail:
          'La tarjeta «Pagos recientes» muestra los 5 últimos pagos recibidos, y «Tickets de mantenimiento recientes» las 5 últimas incidencias.'
      },
      {
        title: 'Actualizar',
        detail: 'El botón «Actualizar» vuelve a cargar todos los datos de la pantalla.'
      }
    ],
    consequences: [
      'Esta pantalla es de solo lectura: nada de lo que haga en ella modifica sus inmuebles, sus contratos ni sus pagos.',
      'Los importes son sumas cobradas a los inquilinos. No indican lo que la agencia ya le ha transferido.'
    ],
    faq: [
      {
        q: '¿Por qué falta un inmueble en mi panel?',
        a: 'Solo aparecen los inmuebles que la agencia ha vinculado a usted: inmuebles que le pertenecen, inmuebles con un mandato de gestión en curso o inmuebles alquilados mediante un contrato en el que figura como propietario. Si falta un inmueble, póngase en contacto con su agencia.'
      },
      {
        q: '¿Los ingresos incluyen el depósito de garantía?',
        a: 'No. El depósito de garantía es una suma que se guarda por cuenta del inquilino: nunca se cuenta en sus ingresos. Puede seguirlo en la pantalla «Depósitos de garantía».'
      },
      {
        q: 'Una cifra es errónea. ¿Qué hago?',
        a: 'Usted no puede corregirla: póngase en contacto con su agencia, que gestiona los datos de sus contratos y de sus pagos.'
      }
    ],
    permissions: {
      roles: ['Propietario'],
      note: 'Pantalla del portal del propietario. Solo muestra los inmuebles vinculados a su cuenta por la agencia.'
    },
    related: [
      { label: 'Mis inmuebles', helpId: 'portails.proprietaire.biens' },
      { label: 'Ingresos', helpId: 'portails.proprietaire.revenus' },
      { label: 'Vencimientos', helpId: 'portails.proprietaire.echeances' },
      { label: 'Pagos', helpId: 'portails.proprietaire.paiements' }
    ],
    keywords: ['panel', 'inicio', 'propietario', 'cartera', 'ingresos', 'ocupación', 'portal'],
    tour: {
      autoStart: true,
      steps: [
        {
          target: 'proprietaire-portefeuille',
          title: 'Sus inmuebles de un vistazo',
          description:
            'Esta tarjeta cuenta todos los inmuebles vinculados a usted. Al lado verá cuántos están alquilados, disponibles o en mantenimiento.'
        },
        {
          target: 'proprietaire-occupation',
          title: 'La tasa de ocupación',
          description:
            'Es la parte de sus inmuebles que tiene un contrato en curso. Cuanto más se acerque al 100 %, menos inmuebles vacíos tiene.'
        },
        {
          target: 'proprietaire-revenus-mois',
          title: 'Sus ingresos del mes',
          description:
            'Este importe suma los pagos de alquiler cobrados este mes por sus inmuebles. El depósito de garantía no se incluye.'
        },
        {
          target: 'proprietaire-prochains-paiements',
          title: 'Los próximos vencimientos',
          description:
            'Estas son las 5 próximas cuotas por pagar, con el inmueble, el inquilino y la fecha. El detalle completo está en «Vencimientos».'
        },
        {
          target: 'proprietaire-paiements-recents',
          title: 'Los últimos pagos recibidos',
          description:
            'Cada línea es un pago completado correctamente, con su importe, su método y su fecha. Encontrará todo el historial en «Pagos».'
        }
      ]
    }
  },
  {
    id: 'portails.proprietaire.accueil.portefeuille',
    kind: 'section',
    title: 'Indicadores de su cartera',
    summary:
      'Cinco tarjetas resumen el estado de sus inmuebles: el total, los que están alquilados, disponibles o en mantenimiento, y la tasa de ocupación.',
    howToRead: {
      notes: [
        'Total de inmuebles: todos los inmuebles que la agencia ha vinculado a usted.',
        'Alquilados: inmuebles con un contrato activo. El contrato es lo que cuenta: un inmueble marcado como «Alquilado» pero sin contrato activo no se cuenta como alquilado.',
        'En mantenimiento: inmuebles sin contrato activo cuyo estado es «En revisión».',
        'Disponibles: inmuebles sin contrato activo que no están en mantenimiento, ni vendidos, ni archivados, ni en borrador.',
        'Tasa de ocupación: número de inmuebles alquilados dividido por el total, en porcentaje con un decimal (por ejemplo, 66,7 %).',
        'Un inmueble vendido, archivado o en borrador se cuenta en el total, pero no en las otras tres tarjetas: por eso la suma de las tres puede ser menor que el total.'
      ]
    },
    faq: [
      {
        q: '¿Por qué «Alquilados» y «Disponibles» no suman el total?',
        a: 'Los inmuebles en mantenimiento, vendidos, archivados o en borrador se cuentan aparte o no se cuentan. Solo «Total de inmuebles» los incluye todos.'
      },
      {
        q: 'Mi inmueble está alquilado pero aparece como disponible. ¿Por qué?',
        a: 'La pantalla se basa en el contrato: sin un contrato activo vinculado al inmueble, no se cuenta como alquilado. Pida a su agencia que revise el contrato.'
      },
      {
        q: '¿Dónde veo la lista de mis inmuebles?',
        a: 'Abra «Mis inmuebles» en el menú.'
      }
    ],
    related: [{ label: 'Mis inmuebles', helpId: 'portails.proprietaire.biens' }],
    keywords: ['total', 'alquilados', 'disponibles', 'mantenimiento', 'tasa', 'ocupación', 'cartera']
  },
  {
    id: 'portails.proprietaire.accueil.revenus',
    kind: 'section',
    title: 'Indicadores de ingresos',
    summary: 'Tres tarjetas suman los alquileres cobrados por sus inmuebles: este mes, este año y el mes pasado.',
    howToRead: {
      notes: [
        'Ingresos de este mes: pagos completados correctamente cuya fecha cae en el mes en curso.',
        'Ingresos de este año: pagos completados correctamente desde el 1 de enero del año en curso.',
        'Ingresos del mes pasado: pagos completados correctamente del mes anterior.',
        'Los pagos destinados a constituir un depósito de garantía no se cuentan: no son un ingreso.',
        'Son los importes abonados por los inquilinos, tal como se registraron. No indican lo que la agencia le ha transferido.'
      ]
    },
    faq: [
      {
        q: 'Un pago del mes no figura en «Ingresos de este mes». ¿Por qué?',
        a: 'Solo cuentan los pagos completados correctamente, en la fecha en que se completaron. Un pago pendiente de aprobación todavía no se cuenta.'
      },
      {
        q: '¿Dónde veo el detalle por mes y por inmueble?',
        a: 'Abra «Ingresos» en el menú: allí hay un gráfico por mes y una tabla por inmueble.'
      },
      {
        q: '¿Por qué no están aquí los ingresos de años anteriores?',
        a: 'Esta pantalla solo muestra tres periodos recientes. La pantalla «Ingresos» da el total desde el principio y los meses de los últimos cinco años.'
      }
    ],
    related: [{ label: 'Ingresos', helpId: 'portails.proprietaire.revenus' }],
    keywords: ['ingresos', 'alquileres cobrados', 'mes', 'año']
  },
  {
    id: 'portails.proprietaire.accueil.prochains-paiements',
    kind: 'section',
    title: 'Próximos pagos',
    summary: 'Las 5 próximas cuotas de alquiler por pagar en sus inmuebles, de la más cercana a la más lejana.',
    howToRead: {
      notes: [
        'Cada línea muestra el importe de la cuota, su estado «Fecha límite», el inmueble, el inquilino, el periodo (año-mes) y la fecha de vencimiento.',
        'El importe es el total de la cuota: alquiler, gastos, otros gastos y penalización, si la hay.',
        'Aquí solo figuran las cuotas «Por pagar» cuya fecha aún no ha pasado. Una cuota vencida o ya pagada en parte no aparece: se encuentra en la pantalla «Vencimientos».',
        '«No hay cuotas próximas» aparece cuando no hay ninguna.'
      ]
    },
    faq: [
      {
        q: '¿Dónde veo las cuotas vencidas?',
        a: 'En «Vencimientos»: la tarjeta «Vencido» las cuenta y la tabla permite filtrar por ese estado.'
      },
      {
        q: '¿Muestra esta lista más de 5 cuotas?',
        a: 'No, solo las 5 más cercanas. Para ver la lista completa, abra «Vencimientos».'
      },
      {
        q: '¿El importe es lo que voy a recibir?',
        a: 'No, es lo que el inquilino debe pagar por la cuota. No tiene en cuenta lo que la agencia le transfiere.'
      }
    ],
    related: [{ label: 'Vencimientos', helpId: 'portails.proprietaire.echeances' }],
    keywords: ['próximas cuotas', 'alquiler por pagar', 'próximo vencimiento']
  },
  {
    id: 'portails.proprietaire.accueil.paiements-recents',
    kind: 'section',
    title: 'Pagos recientes',
    summary: 'Los 5 últimos pagos de alquiler recibidos por sus inmuebles, del más reciente al más antiguo.',
    howToRead: {
      notes: [
        'Cada línea muestra el importe, el método (Efectivo, Transferencia bancaria, Cheque, Mobile Money, Adeudo domiciliado, Tarjeta u Otro), el inmueble, el inquilino y la fecha.',
        'Solo aparecen los pagos completados correctamente, sin contar el depósito de garantía.',
        '«Ningún pago reciente» aparece cuando no hay ninguno.'
      ]
    },
    faq: [
      {
        q: '¿Dónde veo todos los pagos?',
        a: 'En la pantalla «Pagos», que ofrece búsqueda, filtros, exportación y el detalle de cada pago.'
      },
      {
        q: 'Un pago que hizo el inquilino no figura aquí. ¿Por qué?',
        a: 'Probablemente esté pendiente de aprobación por la agencia. Aparece aquí cuando se registra como completado correctamente.'
      },
      {
        q: '¿Por qué la fecha incluye el día completo?',
        a: 'Es la fecha en que el pago se completó, escrita con todas sus letras.'
      }
    ],
    related: [{ label: 'Pagos', helpId: 'portails.proprietaire.paiements' }],
    keywords: ['pagos recibidos', 'últimos pagos', 'cobros']
  },
  {
    id: 'portails.proprietaire.accueil.incidents',
    kind: 'section',
    title: 'Tickets de mantenimiento recientes',
    summary: 'Las 5 últimas incidencias declaradas en sus inmuebles, de la más reciente a la más antigua.',
    howToRead: {
      notes: [
        'Cada línea muestra el título del ticket, su estado, el inmueble afectado y la fecha de creación.',
        'Los estados «En curso» y «Resuelto» aparecen traducidos. Otros estados pueden mostrarse tal como el sistema los registra.',
        '«Ningún ticket reciente» aparece cuando no hay ninguno.'
      ]
    },
    faq: [
      {
        q: '¿Dónde veo el detalle de una incidencia?',
        a: 'En la pantalla «Mantenimiento» del portal, que muestra todas las incidencias de sus inmuebles.'
      },
      {
        q: '¿Puedo declarar una incidencia desde esta pantalla?',
        a: 'No, esta tarjeta es de solo lectura.'
      },
      {
        q: '¿Cuántas incidencias se muestran?',
        a: 'Las 5 más recientes, de cualquier estado.'
      }
    ],
    related: [{ label: 'Mantenimiento', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['mantenimiento', 'incidencia', 'ticket', 'reparación']
  },

  // ------------------------------------------------------------------ Biens
  {
    id: 'portails.proprietaire.biens',
    kind: 'page',
    title: 'Mis inmuebles',
    summary:
      'La lista de sus inmuebles en forma de tarjetas, con su estado, su tipo y, si lo hay, el contrato activo. Esta pantalla sirve para encontrar un inmueble y abrir su ficha.',
    purpose:
      'Aquí ve todos los inmuebles que la agencia ha vinculado a usted: inmuebles que le pertenecen, inmuebles con un mandato de gestión en curso o inmuebles alquilados mediante un contrato en el que es propietario.',
    steps: [
      {
        title: 'Leer las tarjetas de arriba',
        detail: 'Cuentan todos sus inmuebles, sea cual sea la búsqueda en curso.'
      },
      {
        title: 'Buscar un inmueble',
        detail:
          'Escriba en «Buscar» una parte de la dirección o del nombre del inquilino. Los filtros «Estado», «Tipo de inmueble» y «Tipo de operación» afinan la lista.'
      },
      { title: 'Abrir la ficha', detail: 'Haga clic en «Ver los detalles» en la parte inferior de la tarjeta.' },
      {
        title: 'Volver a la lista completa',
        detail: 'Use «Borrar los criterios» cuando ningún inmueble coincida.'
      }
    ],
    consequences: [
      'Esta pantalla es de solo lectura: no puede añadir, editar ni eliminar un inmueble.',
      'Las tarjetas se muestran de 12 en 12, con paginación para ver las siguientes.'
    ],
    faq: [
      {
        q: '¿Por qué un inmueble marcado como «Alquilado» aparece como «Disponible»?',
        a: 'La tarjeta se basa en el contrato: un inmueble sin contrato activo se muestra como «Disponible», aunque su estado registrado sea «Alquilado».'
      },
      {
        q: '¿Cómo añado o corrijo un inmueble?',
        a: 'Aquí no puede hacerlo. Póngase en contacto con su agencia, que gestiona la ficha de cada inmueble.'
      },
      {
        q: '¿Dónde veo el alquiler y los pagos de un inmueble?',
        a: 'Abra su ficha: las pestañas «Contrato activo» y «Estadísticas de ingresos» los detallan.'
      }
    ],
    permissions: { roles: ['Propietario'], note: 'Solo muestra los inmuebles vinculados a su cuenta.' },
    related: [
      { label: 'Ficha de un inmueble', helpId: 'portails.proprietaire.bien-detail' },
      { label: 'Mis contratos de alquiler', helpId: 'portails.proprietaire.baux' }
    ],
    keywords: ['inmuebles', 'propiedades', 'edificios', 'viviendas', 'patrimonio', 'tarjetas']
  },
  {
    id: 'portails.proprietaire.biens.indicateurs',
    kind: 'section',
    title: 'Indicadores de sus inmuebles',
    summary:
      'Cuatro tarjetas cuentan sus inmuebles: el total, los alquilados, los disponibles y los que están en mantenimiento.',
    howToRead: {
      notes: [
        'Total: todos sus inmuebles, incluso los que la búsqueda oculta.',
        'Alquilados: inmuebles con un contrato activo.',
        'Disponibles: inmuebles sin contrato activo, que no están en mantenimiento, ni vendidos, ni archivados, ni en borrador.',
        'En mantenimiento: inmuebles sin contrato activo cuyo estado es «En revisión».',
        'Un inmueble vendido, archivado o en borrador solo se cuenta en el total.'
      ]
    },
    faq: [
      {
        q: '¿Por qué el total es mayor que la suma de las otras tarjetas?',
        a: 'Un inmueble vendido, archivado o en borrador solo se cuenta en el total.'
      },
      {
        q: '¿Cuándo se cuenta un inmueble en «Disponibles»?',
        a: 'Cuando no tiene contrato activo y no está en mantenimiento, ni vendido, ni archivado, ni en borrador.'
      },
      {
        q: '¿Cambia el total cuando escribo una búsqueda?',
        a: 'No: el total cuenta todos sus inmuebles, incluso los que la búsqueda oculta.'
      }
    ],
    related: [{ label: 'Indicadores de inicio', helpId: 'portails.proprietaire.accueil.portefeuille' }],
    keywords: ['total', 'alquilados', 'disponibles', 'mantenimiento']
  },
  {
    id: 'portails.proprietaire.biens.liste',
    kind: 'section',
    title: 'Tarjetas de sus inmuebles',
    summary:
      'Una tarjeta por inmueble, con la dirección, el estado, el tipo, los tipos de operación y el contrato activo. La búsqueda y los filtros están arriba.',
    howToRead: {
      statuses: [
        { value: 'DRAFT', label: 'Borrador', description: 'La agencia está preparando el inmueble.' },
        {
          value: 'UNDER_REVIEW',
          label: 'En revisión',
          description: 'La agencia está verificando el inmueble.'
        },
        { value: 'AVAILABLE', label: 'Disponible', description: 'El inmueble está libre y puede alquilarse.' },
        { value: 'RESERVED', label: 'Reservado', description: 'El inmueble está reservado.' },
        { value: 'UNDER_OFFER', label: 'Con oferta', description: 'Hay una oferta en curso por el inmueble.' },
        { value: 'RENTED', label: 'Alquilado', description: 'El inmueble está alquilado.' },
        { value: 'SOLD', label: 'Vendido', description: 'El inmueble está vendido.' },
        { value: 'ARCHIVED', label: 'Archivado', description: 'El inmueble ya no está activo.' }
      ],
      notes: [
        'Tipos de inmueble: Apartamento, Casa / Villa, Estudio, Dúplex / Tríplex, Habitación / Vivienda compartida, Oficina, Tienda / Local comercial, Almacén / Industrial, Terreno, Edificio, Plaza de aparcamiento / Garaje, Unidad en promoción nueva.',
        'Tipos de operación: Venta, Alquiler, Alquiler de corta duración.',
        'El recuadro «Contrato activo» indica el inquilino y el alquiler mensual. Sin contrato activo, un inmueble disponible muestra «Inmueble disponible».',
        'El filtro «Estado» se basa en el estado registrado del inmueble, mientras que la tarjeta muestra «Disponible» para un inmueble marcado como «Alquilado» sin contrato activo.',
        'Los criterios de búsqueda son: dirección y nombre del inquilino, estado, tipo de inmueble y tipo de operación.'
      ]
    },
    faq: [
      {
        q: '¿Cómo encuentro un inmueble concreto?',
        a: 'Escriba en «Buscar» una parte de su dirección o el nombre del inquilino.'
      },
      {
        q: '¿Qué hace «Ver los detalles»?',
        a: 'Abre la ficha completa del inmueble, con sus pestañas.'
      },
      {
        q: '¿Por qué una tarjeta no tiene alquiler?',
        a: 'El alquiler procede del contrato activo. Si el inmueble no tiene contrato activo, no se muestra ningún alquiler.'
      }
    ],
    related: [{ label: 'Ficha de un inmueble', helpId: 'portails.proprietaire.bien-detail' }],
    keywords: ['tarjeta', 'búsqueda', 'filtro', 'estado del inmueble', 'tipo de inmueble']
  },

  // ------------------------------------------------------------ Fiche d'un bien
  {
    id: 'portails.proprietaire.bien-detail',
    kind: 'page',
    title: 'Ficha de un inmueble',
    summary:
      'La ficha completa de uno de sus inmuebles, en cinco pestañas: información, contrato activo, historial de contratos, estadísticas de ingresos e historial de mantenimiento.',
    purpose:
      'Aquí sigue un inmueble en particular: quién lo ocupa, cuánto produce y qué ha ocurrido en él. Las cifras proceden de los contratos y pagos registrados por la agencia.',
    steps: [
      { title: 'Elegir una pestaña', detail: 'La última pestaña abierta se conserva en la dirección de la página.' },
      {
        title: 'Leer el contrato activo',
        detail: 'La pestaña «Contrato activo» indica el inquilino, las fechas, el alquiler y los gastos.'
      },
      {
        title: 'Consultar los ingresos',
        detail: 'La pestaña «Estadísticas de ingresos» da el total recibido, el mes en curso y la media mensual.'
      },
      { title: 'Volver a la lista', detail: 'El botón «Volver» le devuelve a «Mis inmuebles».' }
    ],
    consequences: ['Esta pantalla es de solo lectura: no es posible modificar nada.'],
    faq: [
      {
        q: '¿Por qué está vacía la pestaña «Contrato activo»?',
        a: 'El inmueble no tiene ningún contrato en curso. Los contratos finalizados están en «Historial de contratos».'
      },
      {
        q: '¿Dónde veo las fotos y los documentos del inmueble?',
        a: 'Esta pantalla no los muestra. Los documentos de sus contratos están en la pantalla «Documentos» del portal.'
      },
      {
        q: 'Aparece el mensaje «Acceso no autorizado». ¿Por qué?',
        a: 'El inmueble no está vinculado a su cuenta. Póngase en contacto con su agencia.'
      }
    ],
    permissions: { roles: ['Propietario'], note: 'Reservado a los inmuebles vinculados a su cuenta.' },
    related: [
      { label: 'Mis inmuebles', helpId: 'portails.proprietaire.biens' },
      { label: 'Documentos', helpId: 'portails.proprietaire.documents' }
    ],
    keywords: ['ficha', 'detalle del inmueble', 'inmueble', 'pestañas']
  },
  {
    id: 'portails.proprietaire.bien-detail.informations',
    kind: 'section',
    title: 'Información del inmueble',
    summary: 'Las características del inmueble: dirección, tipo, estado, tipos de operación y descripción.',
    howToRead: {
      notes: [
        'Estado: Borrador, En estudio, Disponible, Reservado, Con oferta, Alquilado, Vendido o Archivado. Se trata del estado registrado, que puede diferir del de la tarjeta en «Mis inmuebles».',
        'Tipos de operación: Venta, Alquiler, Alquiler de corta duración.',
        'El título del inmueble aparece en la parte superior de la página, debajo del botón «Volver».'
      ]
    },
    faq: [
      {
        q: '¿Por qué el estado difiere del de la tarjeta?',
        a: 'Aquí aparece el estado registrado, que puede diferir del de la tarjeta en «Mis inmuebles».'
      },
      {
        q: '¿Qué estados puede tener un inmueble?',
        a: 'Borrador, En estudio, Disponible, Reservado, Con oferta, Alquilado, Vendido o Archivado.'
      },
      { q: '¿Dónde veo el título del inmueble?', a: 'En la parte superior de la página, debajo del botón «Volver».' }
    ],
    related: [{ label: 'Tarjetas de sus inmuebles', helpId: 'portails.proprietaire.biens.liste' }],
    keywords: ['dirección', 'tipo', 'descripción', 'características']
  },
  {
    id: 'portails.proprietaire.bien-detail.bail-actif',
    kind: 'section',
    title: 'Contrato activo del inmueble',
    summary: 'El contrato en curso de este inmueble: inquilino principal, fechas, alquiler, gastos y coinquilinos.',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: 'Activo', description: 'El contrato está en curso.' },
        { value: 'SUSPENDED', label: 'Suspendido', description: 'La agencia ha puesto el contrato en pausa.' },
        { value: 'DRAFT', label: 'Borrador', description: 'El contrato está preparado pero aún no está en vigor.' }
      ],
      notes: [
        '«Sin definir» en lugar de la fecha de fin significa que no hay ninguna fecha de fin registrada.',
        'Alquiler mensual y Gastos son los importes del contrato, en FCFA.',
        'Los coinquilinos, cuando los hay, aparecen debajo de la tabla.'
      ]
    },
    faq: [
      {
        q: '¿Qué significa «Sin definir» en lugar de la fecha de fin?',
        a: 'Que no hay ninguna fecha de fin registrada para este contrato.'
      },
      { q: '¿Dónde veo los coinquilinos?', a: 'Debajo de la tabla, cuando el contrato los tiene.' },
      {
        q: '¿En qué unidad están los importes?',
        a: 'En FCFA: «Alquiler mensual» y «Gastos» son los importes del contrato.'
      }
    ],
    related: [{ label: 'Ficha de un contrato', helpId: 'portails.proprietaire.bail-detail' }],
    keywords: ['contrato en curso', 'inquilino', 'alquiler', 'gastos', 'coinquilinos']
  },
  {
    id: 'portails.proprietaire.bien-detail.historique-baux',
    kind: 'section',
    title: 'Historial de contratos del inmueble',
    summary:
      'Los antiguos contratos de este inmueble, con el inquilino, el periodo y el alquiler. Se ofrece una búsqueda por nombre del inquilino.',
    howToRead: {
      notes: [
        'Solo aparecen los contratos finalizados, con el estado «Finalizado».',
        'Cada línea muestra el inquilino, el periodo «Del … al …» y el alquiler mensual.',
        'Si falta la fecha de fin, aparece «N/A».'
      ]
    },
    faq: [
      { q: '¿Qué contratos aparecen aquí?', a: 'Solo los contratos finalizados, con el estado «Finalizado».' },
      {
        q: '¿Por qué aparece «N/A» en lugar de la fecha de fin?',
        a: 'No hay ninguna fecha de fin registrada para este contrato.'
      },
      {
        q: '¿Cómo encuentro a un antiguo inquilino?',
        a: 'Use la búsqueda por nombre del inquilino que ofrece esta sección.'
      }
    ],
    related: [{ label: 'Mis contratos de alquiler', helpId: 'portails.proprietaire.baux' }],
    keywords: ['contratos antiguos', 'inquilinos anteriores', 'historial']
  },
  {
    id: 'portails.proprietaire.bien-detail.revenus',
    kind: 'section',
    title: 'Estadísticas de ingresos del inmueble',
    summary:
      'Tres cifras sobre los alquileres cobrados por este inmueble: el total recibido, el mes en curso y la media mensual.',
    howToRead: {
      notes: [
        'Total recibido: todos los pagos completados correctamente de este inmueble desde el principio, sin contar el depósito de garantía.',
        'Este mes: los pagos completados correctamente del mes en curso.',
        'Media mensual: el total recibido dividido por el número de meses transcurridos desde el primer pago (en periodos de 30 días, con un mínimo de un mes).',
        'Son sumas cobradas al inquilino, no transferencias de la agencia al propietario.'
      ]
    },
    faq: [
      {
        q: '¿Por qué es baja la media?',
        a: 'Reparte el total entre todos los meses desde el primer pago, incluidos los meses sin pago.'
      },
      {
        q: '¿Se cuenta el depósito de garantía?',
        a: 'No, nunca se cuenta en los ingresos.'
      },
      {
        q: '¿Dónde veo los ingresos de todos mis inmuebles?',
        a: 'En la pantalla «Ingresos» del menú.'
      }
    ],
    related: [{ label: 'Ingresos', helpId: 'portails.proprietaire.revenus' }],
    keywords: ['total recibido', 'media mensual', 'ingresos del inmueble']
  },
  {
    id: 'portails.proprietaire.bien-detail.maintenance',
    kind: 'section',
    title: 'Historial de mantenimiento del inmueble',
    summary:
      'Las incidencias declaradas en este inmueble, de la más reciente a la más antigua, con una búsqueda por título, categoría o estado.',
    howToRead: {
      notes: [
        'Cada línea muestra el título, el estado, la categoría, la prioridad y la fecha de creación.',
        'El estado, la categoría y la prioridad se muestran tal como el sistema los registra, sin traducción.',
        'Un ticket «RESOLVED» aparece en verde; los demás, en azul.'
      ]
    },
    faq: [
      {
        q: '¿Qué muestra cada línea?',
        a: 'El título, el estado, la categoría, la prioridad y la fecha de creación de la incidencia.'
      },
      {
        q: '¿Por qué algunas palabras no están traducidas?',
        a: 'El estado, la categoría y la prioridad se muestran tal como el sistema los registra, sin traducción.'
      },
      {
        q: '¿Cómo encuentro una incidencia concreta?',
        a: 'Busque por título, categoría o estado; las incidencias se ordenan de la más reciente a la más antigua.'
      }
    ],
    related: [{ label: 'Mantenimiento', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['incidencias', 'reparaciones', 'tickets', 'obras']
  },

  // ------------------------------------------------------------------- Baux
  {
    id: 'portails.proprietaire.baux',
    kind: 'page',
    title: 'Mis contratos de alquiler',
    summary:
      'La lista de los contratos de alquiler de sus inmuebles, con el inquilino, el periodo y el alquiler. Sirve para encontrar un contrato y abrir su ficha.',
    purpose:
      'Cada contrato vincula uno de sus inmuebles con un inquilino. Aquí ve todos los contratos de sus inmuebles, sea cual sea su estado, y los tres contadores de arriba.',
    steps: [
      {
        title: 'Leer los contadores',
        detail: 'Contratos activos, finalizados y suspendidos, entre todos los contratos, sea cual sea la búsqueda.'
      },
      {
        title: 'Buscar un contrato',
        detail:
          'Escriba el inmueble o el inquilino en «Buscar». Los filtros «Estado», «Inmueble» e «Inicio del contrato de alquiler» afinan la lista.'
      },
      { title: 'Abrir la ficha', detail: 'Haga clic en «Ver los detalles» a la derecha de la línea.' }
    ],
    consequences: ['Esta pantalla es de solo lectura: no puede crear, modificar ni resolver un contrato.'],
    faq: [
      {
        q: '¿Dónde está el contrato de mi inmueble?',
        a: 'Si el contrato no figura aquí, la agencia todavía no lo ha registrado para este inmueble. Póngase en contacto con ella.'
      },
      {
        q: '¿Qué quiere decir «Sin definir»?',
        a: 'El contrato no tiene fecha de fin registrada.'
      },
      {
        q: '¿Puedo modificar el alquiler?',
        a: 'No. Solo la agencia puede modificar un contrato.'
      }
    ],
    permissions: { roles: ['Propietario'], note: 'Solo muestra los contratos de sus inmuebles.' },
    related: [
      { label: 'Ficha de un contrato', helpId: 'portails.proprietaire.bail-detail' },
      { label: 'Mis inmuebles', helpId: 'portails.proprietaire.biens' }
    ],
    keywords: ['contratos', 'contratos de alquiler', 'inquilinos', 'alquiler']
  },
  {
    id: 'portails.proprietaire.baux.indicateurs',
    kind: 'section',
    title: 'Contadores de contratos',
    summary: 'Tres tarjetas cuentan sus contratos según su estado: activos, finalizados y suspendidos.',
    howToRead: {
      notes: [
        'Contratos de alquiler activos: contratos en curso.',
        'Contratos finalizados: contratos que han llegado a su término.',
        'Contratos suspendidos: contratos que la agencia ha puesto en pausa.',
        'Los contadores abarcan todos sus contratos, incluso los que la búsqueda oculta. Los contratos cancelados o en borrador no se cuentan aquí, pero figuran en la lista.'
      ]
    },
    faq: [
      {
        q: '¿Por qué un contrato cancelado no se cuenta en estas tarjetas?',
        a: 'Los contratos cancelados o en borrador no se cuentan aquí, pero figuran en la lista.'
      },
      {
        q: '¿La búsqueda cambia los contadores?',
        a: 'No: abarcan todos sus contratos, incluso los que la búsqueda oculta.'
      },
      { q: '¿Qué quiere decir «Contratos suspendidos»?', a: 'Son los contratos que la agencia ha puesto en pausa.' }
    ],
    related: [{ label: 'Lista de contratos', helpId: 'portails.proprietaire.baux.liste' }],
    keywords: ['contratos activos', 'contratos finalizados', 'contratos suspendidos']
  },
  {
    id: 'portails.proprietaire.baux.liste',
    kind: 'section',
    title: 'Lista de contratos',
    summary: 'Cada línea es un contrato: el inmueble, su estado, el inquilino, las fechas y el alquiler mensual.',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: 'Activo', description: 'El contrato está en curso.' },
        { value: 'ENDED', label: 'Finalizado', description: 'El contrato ha llegado a su término.' },
        { value: 'SUSPENDED', label: 'Suspendido', description: 'La agencia ha puesto el contrato en pausa.' },
        { value: 'CANCELED', label: 'Cancelado', description: 'El contrato ha sido cancelado.' },
        { value: 'DRAFT', label: 'Borrador', description: 'El contrato está preparado pero aún no está en vigor.' }
      ],
      notes: [
        'Cada línea indica «Inquilino: …», «Del … al …» (o «Sin definir») y «Alquiler: … / mes».',
        'Filtros: «Estado» (Activo, Finalizado, Suspendido, Cancelado), «Inmueble» e «Inicio del contrato de alquiler» (un periodo de fechas).',
        'Los contratos se ordenan del más reciente al más antiguo según su fecha de inicio.'
      ]
    },
    faq: [
      {
        q: '¿Cómo veo solo los contratos en curso?',
        a: 'Elija «Activo» en el filtro «Estado».'
      },
      {
        q: 'Dos contratos tienen la misma dirección. ¿Cómo distinguirlos?',
        a: 'Use el filtro «Inmueble», que reconoce cada inmueble, incluso cuando dos unidades de un edificio comparten la dirección.'
      },
      {
        q: '¿Dónde veo el detalle de los pagos de un contrato?',
        a: 'Haga clic en «Ver los detalles» y abra la pestaña «Historial de pagos».'
      }
    ],
    related: [{ label: 'Ficha de un contrato', helpId: 'portails.proprietaire.bail-detail' }],
    keywords: ['lista', 'búsqueda', 'filtro', 'estado del contrato']
  },

  // ------------------------------------------------------------ Fiche d'un bail
  {
    id: 'portails.proprietaire.bail-detail',
    kind: 'page',
    title: 'Ficha de un contrato',
    summary:
      'La ficha completa de un contrato, en seis pestañas: información, inquilinos, vencimientos, historial de pagos, saldo y depósito de garantía.',
    purpose:
      'Aquí sigue un contrato de alquiler: lo que debe el inquilino, lo que ha pagado y el depósito de garantía. Las cifras proceden de las cuotas y pagos registrados por la agencia.',
    steps: [
      {
        title: 'Leer la información',
        detail:
          'La pestaña «Información» indica el número, las fechas, el alquiler, los gastos y el depósito de garantía.'
      },
      {
        title: 'Ver lo que se debe',
        detail:
          'La pestaña «Vencimientos» muestra el calendario. La pestaña «Saldo» resume el total adeudado, el pagado y el saldo pendiente.'
      },
      {
        title: 'Comprobar los pagos',
        detail:
          'La pestaña «Historial de pagos» muestra cada pago completado correctamente y las cuotas que ha saldado.'
      },
      {
        title: 'Controlar el depósito',
        detail: 'La pestaña «Depósito de garantía» indica el importe objetivo, el retenido y el reembolsado.'
      }
    ],
    consequences: ['Esta pantalla es de solo lectura: nada en ella modifica el contrato, las cuotas ni los pagos.'],
    faq: [
      {
        q: '¿Por qué el «Saldo pendiente» es menor que el total de las cuotas?',
        a: 'Solo cuenta las cuotas cuya fecha ya ha llegado. Las cuotas próximas se indican aparte en un recuadro azul.'
      },
      {
        q: 'La pestaña «Depósito de garantía» está vacía. ¿Por qué?',
        a: 'No hay ningún depósito registrado en este contrato. Póngase en contacto con la agencia si esperaba uno.'
      },
      {
        q: '¿Se pueden modificar los nombres de los inquilinos?',
        a: 'No. Solo la agencia puede modificarlos.'
      }
    ],
    permissions: { roles: ['Propietario'], note: 'Reservado a los contratos de sus inmuebles.' },
    related: [
      { label: 'Mis contratos de alquiler', helpId: 'portails.proprietaire.baux' },
      { label: 'Depósitos de garantía', helpId: 'portails.proprietaire.cautions' }
    ],
    keywords: ['ficha del contrato', 'contrato', 'saldo', 'calendario de pagos', 'pestañas']
  },
  {
    id: 'portails.proprietaire.bail-detail.informations',
    kind: 'section',
    title: 'Información del contrato',
    summary: 'Las condiciones del contrato: inmueble, número, fechas, alquiler, gastos, depósito de garantía y estado.',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: 'Activo', description: 'El contrato está en curso.' },
        { value: 'ENDED', label: 'Finalizado', description: 'El contrato ha llegado a su término.' },
        { value: 'SUSPENDED', label: 'Suspendido', description: 'La agencia ha puesto el contrato en pausa.' },
        { value: 'CANCELED', label: 'Cancelado', description: 'El contrato ha sido cancelado.' },
        { value: 'DRAFT', label: 'Borrador', description: 'El contrato está preparado pero aún no está en vigor.' }
      ],
      notes: [
        '«Sin definir» en lugar de la fecha de fin significa que no hay ninguna fecha de fin registrada.',
        'El «Depósito de garantía» que aparece aquí es el importe previsto en el contrato. Las sumas realmente abonadas se consultan en la pestaña «Depósito de garantía».'
      ]
    },
    faq: [
      {
        q: '¿El «Depósito de garantía» mostrado es la suma que he abonado?',
        a: 'No: es el importe previsto en el contrato. Las sumas realmente abonadas se consultan en la pestaña «Depósito de garantía».'
      },
      {
        q: '¿Qué significa «Sin definir» en lugar de la fecha de fin?',
        a: 'Que no hay ninguna fecha de fin registrada para este contrato.'
      },
      { q: '¿Qué estados puede tener un contrato?', a: 'Activo, Finalizado, Suspendido, Cancelado o Borrador.' }
    ],
    keywords: ['número de contrato', 'alquiler mensual', 'gastos', 'fechas']
  },
  {
    id: 'portails.proprietaire.bail-detail.locataires',
    kind: 'section',
    title: 'Inquilinos del contrato',
    summary: 'El inquilino principal (nombre y correo electrónico) y, si los hay, los coinquilinos.',
    howToRead: {
      notes: [
        'El recuadro «Coinquilinos» solo aparece si el contrato los tiene.',
        'Solo se muestran el nombre y el correo electrónico.'
      ]
    },
    faq: [
      { q: '¿Qué datos se ven del inquilino?', a: 'Solo se muestran el nombre y el correo electrónico.' },
      {
        q: '¿Por qué no aparece el recuadro «Coinquilinos»?',
        a: 'Solo aparece si el contrato tiene coinquilinos.'
      },
      {
        q: '¿Dónde veo las cuotas y el depósito de garantía de este contrato?',
        a: 'En las demás partes de la ficha del contrato: el calendario de cuotas y la pestaña «Depósito de garantía».'
      }
    ],
    keywords: ['inquilino principal', 'coinquilinos', 'correo electrónico']
  },
  {
    id: 'portails.proprietaire.bail-detail.echeances',
    kind: 'table',
    title: 'Calendario de cuotas del contrato',
    summary:
      'Todas las cuotas del contrato, de la más reciente a la más antigua, con el importe adeudado, el importe pagado y el estado.',
    howToRead: {
      columns: [
        {
          key: 'period',
          label: 'Período',
          description: 'El mes correspondiente, escrito año-mes (por ejemplo, 2026-11).'
        },
        { key: 'due_date', label: 'Fecha de vencimiento', description: 'La fecha límite de pago de la cuota.' },
        {
          key: 'amount',
          label: 'Importe',
          description: 'El total de la cuota: alquiler, gastos, otros gastos y penalización, si la hay.'
        },
        { key: 'amount_paid', label: 'Pagado', description: 'La suma ya registrada como pagada en esta cuota.' },
        { key: 'status', label: 'Estado', description: 'La situación de la cuota.' }
      ],
      statuses: [
        { value: 'DRAFT', label: 'Borrador', description: 'La cuota está preparada pero aún no es exigible.' },
        { value: 'DUE', label: 'Fecha límite', description: 'La cuota está por pagar.' },
        { value: 'PARTIAL', label: 'Parcial', description: 'Solo se ha pagado una parte.' },
        { value: 'PAID', label: 'Pagado', description: 'La cuota está saldada.' },
        { value: 'OVERDUE', label: 'Vencido', description: 'La fecha ha pasado y queda un importe por pagar.' }
      ],
      notes: ['La tabla ofrece búsqueda por periodo, filtros y exportación.']
    },
    faq: [
      {
        q: '¿Por qué «Pagado» es menor que «Importe»?',
        a: 'El inquilino solo ha pagado una parte. El resto aún está por pagar.'
      },
      {
        q: '¿De dónde sale la penalización?',
        a: 'La añade la agencia en caso de demora y forma parte del «Importe».'
      },
      {
        q: '¿Cómo exporto el calendario?',
        a: 'Use el botón de exportación que está encima de la tabla.'
      }
    ],
    related: [{ label: 'Vencimientos de todos sus contratos', helpId: 'portails.proprietaire.echeances' }],
    keywords: ['calendario de pagos', 'calendario', 'alquileres adeudados', 'retrasos']
  },
  {
    id: 'portails.proprietaire.bail-detail.paiements',
    kind: 'section',
    title: 'Historial de pagos del contrato',
    summary:
      'Los pagos completados correctamente de este contrato, del más reciente al más antiguo, con las cuotas que han saldado.',
    howToRead: {
      notes: [
        'Cada línea muestra el importe, el método (Efectivo, Transferencia bancaria, Cheque, Mobile Money, Adeudo domiciliado, Tarjeta u Otro) y la fecha.',
        '«Asignaciones:» indica a qué cuotas se ha imputado el pago, con la forma «periodo (importe)».',
        'Encima de la lista se ofrece una búsqueda por método y por fecha.'
      ]
    },
    faq: [
      {
        q: '¿Qué es una asignación?',
        a: 'Es la parte de un pago imputada a una cuota. Un mismo pago puede saldar varias cuotas.'
      },
      {
        q: '¿Figura aquí un pago pendiente?',
        a: 'No, solo aparecen los pagos completados correctamente.'
      },
      {
        q: '¿Dónde veo los pagos de todos mis contratos?',
        a: 'En la pantalla «Pagos».'
      }
    ],
    related: [{ label: 'Pagos', helpId: 'portails.proprietaire.paiements' }],
    keywords: ['pagos del contrato', 'asignaciones', 'abonos']
  },
  {
    id: 'portails.proprietaire.bail-detail.solde',
    kind: 'section',
    title: 'Saldo del contrato',
    summary: 'Tres importes para saber cómo va el contrato: el total adeudado, el total pagado y el saldo pendiente.',
    howToRead: {
      notes: [
        'Total adeudado: todas las cuotas del contrato, pagadas o no, excepto las canceladas y los borradores sin pagar. Incluye las cuotas próximas.',
        'Total pagado: todo lo que los pagos completados correctamente han saldado en el contrato.',
        'Saldo pendiente: lo que aún se debe de las cuotas cuya fecha ya ha llegado. Se pone en verde cuando es cero.',
        'El recuadro «Cuotas próximas (aún no exigibles)» indica el importe de las cuotas futuras no saldadas. No se incluye en el saldo pendiente.',
        'El recuadro «Importe pendiente de pago» aparece cuando el saldo pendiente es superior a cero.'
      ]
    },
    faq: [
      {
        q: 'El saldo pendiente es cero, pero ¿el inquilino todavía debe alquileres?',
        a: 'Probablemente sean cuotas próximas: se indican aparte y serán exigibles en su fecha.'
      },
      {
        q: '¿La agencia me transfiere estos importes?',
        a: 'No, describen la relación entre el inquilino y el contrato, no las transferencias al propietario.'
      },
      {
        q: '¿El total pagado incluye el depósito de garantía?',
        a: 'No, el depósito se consulta en la pestaña «Depósito de garantía».'
      }
    ],
    keywords: ['saldo', 'total adeudado', 'total pagado', 'saldo pendiente', 'impagos']
  },
  {
    id: 'portails.proprietaire.bail-detail.depot',
    kind: 'section',
    title: 'Depósito de garantía del contrato',
    summary:
      'El depósito de garantía de este contrato: importe objetivo, importe retenido, importe reembolsado e historial de movimientos.',
    howToRead: {
      notes: [
        'Importe objetivo: el depósito previsto en el contrato.',
        'Importe retenido: el saldo actual del depósito, es decir, lo cobrado menos lo reembolsado o retenido definitivamente.',
        'Importe reembolsado: la suma ya devuelta al inquilino.',
        'Historial de movimientos: tipos Cobro, Tenencia, Liberación, Reembolso, Retención definitiva y Ajuste, con importe, fecha y nota, si la hay. El recuadro solo aparece si hay movimientos.'
      ]
    },
    faq: [
      {
        q: '¿El depósito es un ingreso?',
        a: 'No, es una suma que se guarda por cuenta del inquilino. No entra en ningún total de ingresos.'
      },
      {
        q: '¿Dónde veo todos mis depósitos?',
        a: 'En la pantalla «Depósitos de garantía» del portal.'
      },
      {
        q: 'No aparece nada. ¿Por qué?',
        a: 'No hay ningún depósito registrado en este contrato: «No hay ningún depósito de garantía registrado».'
      }
    ],
    related: [{ label: 'Depósitos de garantía', helpId: 'portails.proprietaire.cautions' }],
    keywords: ['fianza', 'depósito de garantía', 'reembolso', 'confiscación']
  },

  // ---------------------------------------------------------------- Revenus
  {
    id: 'portails.proprietaire.revenus',
    kind: 'page',
    title: 'Ingresos',
    summary:
      'El análisis de los alquileres cobrados por sus inmuebles: cuatro totales, un gráfico por mes y una tabla por inmueble.',
    purpose:
      'Aquí ve cuánto han producido sus inmuebles, mes a mes e inmueble por inmueble. Las cifras suman los pagos completados correctamente que ha registrado la agencia.',
    steps: [
      { title: 'Leer los totales', detail: 'Las cuatro tarjetas no dependen de los filtros.' },
      { title: 'Elegir un año', detail: 'El filtro «Año (ingresos mensuales)» cambia el gráfico por mes.' },
      {
        title: 'Elegir un periodo',
        detail: 'El filtro «Período» limita a esas fechas el gráfico y la tabla «Ingresos por inmueble».'
      },
      {
        title: 'Comparar sus inmuebles',
        detail: 'La tabla clasifica los ingresos por inmueble con el número de pagos.'
      }
    ],
    consequences: [
      'Esta pantalla es de solo lectura.',
      'El depósito de garantía nunca se cuenta en los ingresos.',
      'Son cobros a los inquilinos, no transferencias de la agencia al propietario.'
    ],
    faq: [
      {
        q: '¿Por qué el gráfico mensual no cambia cuando elijo un periodo?',
        a: 'El gráfico por mes solo sigue el año elegido. El periodo se aplica al gráfico y a la tabla por inmueble.'
      },
      {
        q: '¿Por qué mi total del mes difiere de la transferencia que recibo?',
        a: 'Estas cifras son cobros. La transferencia de la agencia puede seguir otras reglas, que esta pantalla no muestra.'
      },
      {
        q: '¿Se puede exportar la tabla?',
        a: 'Sí, con el botón de exportación que está encima de la tabla.'
      }
    ],
    permissions: { roles: ['Propietario'], note: 'Solo muestra los ingresos de sus inmuebles.' },
    related: [
      { label: 'Pagos', helpId: 'portails.proprietaire.paiements' },
      { label: 'Informes', helpId: 'portails.proprietaire.rapports' }
    ],
    keywords: ['ingresos', 'alquileres', 'gráfico', 'rentabilidad', 'cobros']
  },
  {
    id: 'portails.proprietaire.revenus.indicateurs',
    kind: 'section',
    title: 'Totales de ingresos',
    summary: 'Cuatro tarjetas resumen sus ingresos: este mes, este año, desde siempre y la media mensual.',
    howToRead: {
      notes: [
        'Este mes: pagos completados correctamente del mes en curso.',
        'Este año: pagos completados correctamente desde el 1 de enero.',
        'Desde siempre: todos los pagos completados correctamente de sus inmuebles.',
        'Media mensual: el total desde siempre dividido por el número de meses transcurridos desde el primer pago (en periodos de 30 días, con un mínimo de un mes).',
        'El depósito de garantía no se cuenta. Las tarjetas no cambian con los filtros.'
      ]
    },
    faq: [
      {
        q: '¿Por qué baja la media mensual cuando no tengo pagos?',
        a: 'El total se reparte entre un número de meses que aumenta cada mes, incluso sin pagos.'
      },
      {
        q: '¿Cambian estos totales con el filtro «Período»?',
        a: 'No, siempre abarcan todos sus inmuebles y todas las fechas.'
      },
      {
        q: '¿Dónde está el total del año pasado?',
        a: 'Elija el año deseado en el filtro «Año (ingresos mensuales)» para ver sus meses.'
      }
    ],
    keywords: ['este mes', 'este año', 'desde siempre', 'media mensual']
  },
  {
    id: 'portails.proprietaire.revenus.filtres',
    kind: 'section',
    title: 'Filtros de los ingresos',
    summary: 'Dos opciones: un periodo de fechas para los ingresos por inmueble y un año para los ingresos por mes.',
    howToRead: {
      notes: [
        'Período: dos fechas (día/mes/año). Limita la tabla y el gráfico «Ingresos por inmueble», según la fecha en que se completaron los pagos.',
        'Año (ingresos mensuales): el año en curso y los cuatro anteriores. Controla el gráfico «Ingresos por mes».',
        'Al cambiar un filtro se vuelve a cargar la pantalla.'
      ]
    },
    faq: [
      {
        q: '¿Sobre qué actúa el filtro «Período»?',
        a: 'Sobre la tabla y el gráfico «Ingresos por inmueble», según la fecha en que se completaron los pagos. No actúa sobre el gráfico «Ingresos por mes».'
      },
      { q: '¿Qué años puedo elegir?', a: 'El año en curso y los cuatro anteriores.' },
      { q: '¿Qué ocurre cuando cambio un filtro?', a: 'La pantalla se vuelve a cargar con la nueva opción.' }
    ],
    keywords: ['filtros', 'periodo', 'año']
  },
  {
    id: 'portails.proprietaire.revenus.graphique',
    kind: 'section',
    title: 'Gráfico de ingresos por mes',
    summary:
      'Una curva de sus ingresos mes a mes para el año elegido. Aparecen los 12 meses, incluso los que no tienen pagos.',
    howToRead: {
      notes: [
        'Abajo: los meses del año. A la izquierda: los importes en FCFA.',
        'Pase el ratón por un punto (o tóquelo) para ver el importe exacto del mes.',
        'La curva suma los pagos completados correctamente de cada mes, sin contar el depósito de garantía.',
        'Un mes sin pagos vale 0 FCFA.'
      ]
    },
    faq: [
      {
        q: '¿Cómo veo otro año?',
        a: 'Cambie el valor del filtro «Año (ingresos mensuales)».'
      },
      {
        q: 'La curva está plana. ¿Por qué?',
        a: 'No hay ningún pago completado correctamente registrado en el año elegido.'
      },
      {
        q: '¿Actúa aquí el filtro «Período»?',
        a: 'No, este gráfico solo sigue el año.'
      }
    ],
    keywords: ['curva', 'gráfico', 'mes', 'evolución']
  },
  {
    id: 'portails.proprietaire.revenus.par-bien',
    kind: 'section',
    title: 'Gráfico de ingresos por inmueble',
    summary: 'Un gráfico de barras que compara los ingresos de cada uno de sus inmuebles en el periodo elegido.',
    howToRead: {
      notes: [
        'Una barra por inmueble: su altura es el total de los pagos completados correctamente del inmueble.',
        'Si no se elige un periodo, el gráfico abarca todas las fechas.',
        'La tabla situada debajo da las mismas cifras y el número de pagos.'
      ]
    },
    faq: [
      {
        q: '¿Qué representa la altura de una barra?',
        a: 'El total de los pagos completados correctamente del inmueble.'
      },
      { q: '¿Qué muestra el gráfico si no elijo un periodo?', a: 'Abarca todas las fechas.' },
      { q: '¿Dónde veo el número de pagos de cada inmueble?', a: 'En la tabla situada debajo del gráfico.' }
    ],
    keywords: ['gráfico de barras', 'comparación', 'por inmueble']
  },
  {
    id: 'portails.proprietaire.revenus.tableau',
    kind: 'table',
    title: 'Tabla de ingresos por inmueble',
    summary: 'El ingreso y el número de pagos de cada inmueble en el periodo elegido.',
    howToRead: {
      columns: [
        {
          key: 'propertyAddress',
          label: 'Inmueble',
          description: 'El inmueble en cuestión, identificado por su dirección.'
        },
        {
          key: 'revenue',
          label: 'Ingresos',
          description: 'La suma de los pagos completados correctamente del inmueble, en FCFA.'
        },
        {
          key: 'paymentCount',
          label: 'Número de pagos',
          description: 'Cuántos pagos se han recibido por este inmueble.'
        }
      ],
      notes: [
        'La búsqueda se hace sobre el nombre del inmueble.',
        'Solo aparecen los inmuebles que han recibido al menos un pago en el periodo.'
      ]
    },
    faq: [
      {
        q: 'Falta un inmueble en la tabla. ¿Por qué?',
        a: 'No ha recibido ningún pago completado correctamente en el periodo elegido.'
      },
      {
        q: '¿Se puede exportar esta tabla?',
        a: 'Sí, con el botón de exportación que está encima de la tabla.'
      },
      {
        q: '¿Cómo cambio de periodo?',
        a: 'Use el filtro «Período» en la tarjeta «Filtros».'
      }
    ],
    keywords: ['ingresos por inmueble', 'pagos por inmueble', 'exportación']
  },

  // -------------------------------------------------------------- Échéances
  {
    id: 'portails.proprietaire.echeances',
    kind: 'page',
    title: 'Vencimientos',
    summary:
      'El seguimiento de las cuotas de alquiler de todos sus contratos: contadores, dos importes y una tabla con búsqueda y filtros.',
    purpose:
      'Una cuota es la suma que un inquilino debe pagar en una fecha determinada. Aquí ve cuáles están pagadas, por pagar o vencidas.',
    steps: [
      {
        title: 'Leer los contadores',
        detail: 'Abarcan todas las cuotas que coinciden con su búsqueda y sus filtros.'
      },
      {
        title: 'Buscar',
        detail: 'Use «Buscar» (inmueble, inquilino…) y después los filtros «Estado», «Inmueble» y «Período».'
      },
      {
        title: 'Ver el detalle de una línea',
        detail: 'Debajo del importe, «pagado» y «de lo cual, penalización» precisan lo que se ha abonado.'
      },
      { title: 'Exportar', detail: 'Use el botón de exportación que está encima de la tabla.' }
    ],
    consequences: ['Esta pantalla es de solo lectura: no puede cobrar ni modificar una cuota.'],
    faq: [
      {
        q: '¿Por qué una cuota «Por pagar» cuenta en «Vencido»?',
        a: 'Una cuota cuya fecha ha pasado y que no está saldada se cuenta como vencida, aunque la etiqueta de la línea siga siendo «Por pagar».'
      },
      {
        q: '¿Sobre qué actúa el filtro «Período»?',
        a: 'Sobre la fecha de vencimiento, no sobre la fecha de pago.'
      },
      {
        q: '¿Un inquilino ha pagado pero la cuota aparece como «Vencido»?',
        a: 'Quizá el pago esté pendiente de aprobación por la agencia. Póngase en contacto con ella si la situación persiste.'
      }
    ],
    permissions: { roles: ['Propietario'], note: 'Solo muestra las cuotas de sus contratos.' },
    related: [
      { label: 'Pagos', helpId: 'portails.proprietaire.paiements' },
      { label: 'Mis contratos de alquiler', helpId: 'portails.proprietaire.baux' }
    ],
    keywords: ['vencimientos', 'alquileres por pagar', 'retrasos', 'impagos', 'calendario de pagos']
  },
  {
    id: 'portails.proprietaire.echeances.indicateurs',
    kind: 'section',
    title: 'Contadores de cuotas',
    summary: 'Cuatro tarjetas cuentan sus cuotas: el total, las que están por pagar, las vencidas y las pagadas.',
    howToRead: {
      notes: [
        'Total: todas las cuotas que coinciden con la búsqueda y los filtros.',
        'Por pagar: cuotas por pagar cuya fecha aún no ha pasado.',
        'Vencido: cuotas vencidas, así como las que están por pagar y cuya fecha ha pasado.',
        'Pagadas: cuotas saldadas.',
        'Una cuota pagada parcialmente solo se cuenta en «Total».',
        'Las cifras se calculan sobre todas las líneas que coinciden, no solo sobre la página mostrada.'
      ]
    },
    faq: [
      {
        q: '¿Por qué una cuota pagada parcialmente no aparece en «Por pagar»?',
        a: 'Una cuota pagada parcialmente solo se cuenta en «Total».'
      },
      {
        q: '¿Una cuota cuya fecha ha pasado está «Vencido»?',
        a: 'Sí: «Vencido» cuenta también las cuotas por pagar cuya fecha ha pasado.'
      },
      {
        q: '¿Las cifras se refieren solo a la página mostrada?',
        a: 'No: se calculan sobre todas las líneas que coinciden con la búsqueda y los filtros.'
      }
    ],
    keywords: ['total', 'por pagar', 'vencido', 'pagadas']
  },
  {
    id: 'portails.proprietaire.echeances.montants',
    kind: 'section',
    title: 'Importes de las cuotas',
    summary: 'Dos tarjetas dan los importes: el total de las cuotas y lo que aún se debe.',
    howToRead: {
      notes: [
        'Importe total: la suma de los importes de todas las cuotas que coinciden (alquiler, gastos, otros gastos y penalizaciones).',
        'Importe adeudado: lo que queda por pagar de las cuotas por pagar, vencidas o parciales. Incluye las cuotas próximas.',
        'Los importes siguen la búsqueda y los filtros.'
      ]
    },
    faq: [
      {
        q: 'El importe adeudado es mayor que mis retrasos. ¿Por qué?',
        a: 'Incluye también las cuotas próximas no pagadas, no solo las vencidas.'
      },
      {
        q: '¿Se incluyen las penalizaciones?',
        a: 'Sí, forman parte del importe de cada cuota.'
      },
      {
        q: '¿Este importe es lo que debo recibir?',
        a: 'No, es lo que los inquilinos deben pagar.'
      }
    ],
    keywords: ['importe total', 'importe adeudado', 'penalizaciones']
  },
  {
    id: 'portails.proprietaire.echeances.tableau',
    kind: 'table',
    title: 'Lista de cuotas',
    summary:
      'Una línea por cuota, de la más reciente a la más antigua, con el inmueble, el inquilino, el periodo, el importe y el estado.',
    howToRead: {
      columns: [
        {
          key: 'propertyAddress',
          label: 'Inmueble',
          description: 'El título del inmueble o, en su defecto, su dirección.'
        },
        { key: 'tenantName', label: 'Inquilino', description: 'El inquilino principal del contrato.' },
        { key: 'period', label: 'Período', description: 'El mes correspondiente, escrito mes/año.' },
        { key: 'dueDate', label: 'Fecha de vencimiento', description: 'La fecha límite de pago.' },
        {
          key: 'amount',
          label: 'Importe',
          description: 'El total de la cuota, con la suma ya pagada y la parte de penalización debajo.'
        },
        {
          key: 'penaltyAmount',
          label: 'Penalización',
          description: 'La penalización añadida en caso de demora, o un guion si no la hay.'
        },
        { key: 'status', label: 'Estado', description: 'La situación de la cuota.' }
      ],
      statuses: [
        { value: 'DRAFT', label: 'Borrador', description: 'La cuota está preparada pero aún no es exigible.' },
        { value: 'DUE', label: 'Por pagar', description: 'La cuota está por pagar.' },
        { value: 'PARTIAL', label: 'Parcial', description: 'Solo se ha pagado una parte.' },
        { value: 'PAID', label: 'Pagado', description: 'La cuota está saldada.' },
        { value: 'OVERDUE', label: 'Vencido', description: 'La fecha ha pasado y queda un importe por pagar.' }
      ],
      notes: [
        'El estado se recalcula a partir de los pagos completados correctamente: si está todo pagado da «Pagado»; si está pagada una parte, da «Parcial».',
        'El filtro «Período» se aplica a la fecha de vencimiento. La búsqueda se hace sobre el inmueble y el inquilino.',
        'La tabla no se ordena por columnas.'
      ]
    },
    faq: [
      {
        q: '¿Cómo veo solo los retrasos?',
        a: 'Elija «Vencido» en el filtro «Estado».'
      },
      {
        q: '¿Qué significa «de lo cual, penalización»?',
        a: 'Es la parte del importe que corresponde a una penalización por demora.'
      },
      {
        q: '¿Cómo exporto la lista?',
        a: 'Con el botón de exportación. Incluye todas las líneas que corresponden a sus filtros, no solo la página mostrada.'
      }
    ],
    related: [{ label: 'Pagos', helpId: 'portails.proprietaire.paiements.tableau' }],
    keywords: ['vencimientos', 'tabla', 'retraso', 'penalización', 'estado']
  },

  // -------------------------------------------------------------- Paiements
  {
    id: 'portails.proprietaire.paiements',
    kind: 'page',
    title: 'Pagos',
    summary:
      'El historial de los pagos de alquiler recibidos por sus inmuebles: cuatro contadores y una tabla con búsqueda, filtros y detalle de cada pago.',
    purpose:
      'Aquí encuentra cada pago completado correctamente, con el inquilino, el método y la fecha, y puede ver a qué cuotas se ha destinado.',
    steps: [
      { title: 'Leer los contadores', detail: 'Siguen la búsqueda y los filtros elegidos.' },
      {
        title: 'Buscar un pago',
        detail: 'Use «Buscar» (inmueble, inquilino, referencia…) y después «Inmueble», «Método» y «Período».'
      },
      { title: 'Abrir el detalle', detail: 'Haga clic en «Detalles» a la derecha de la línea.' },
      { title: 'Exportar', detail: 'Use el botón de exportación que está encima de la tabla.' }
    ],
    consequences: [
      'Esta pantalla es de solo lectura: no puede registrar, modificar ni anular un pago.',
      'Solo aparecen los pagos completados correctamente. Los pagos que constituyen un depósito de garantía no figuran.'
    ],
    faq: [
      {
        q: '¿Por qué «Este mes» y «Este año» muestran un número y no un importe?',
        a: 'Estas dos tarjetas cuentan pagos. El importe total lo da la tarjeta «Importe total».'
      },
      {
        q: 'No encuentro un pago.',
        a: 'Quizá aún esté pendiente de aprobación o vinculado a un depósito de garantía. En ambos casos no aparece aquí.'
      },
      {
        q: '¿Son estos los importes que la agencia me ha transferido?',
        a: 'No, son los pagos recibidos de los inquilinos. Las transferencias al propietario no se muestran aquí.'
      }
    ],
    permissions: { roles: ['Propietario'], note: 'Solo muestra los pagos de sus contratos.' },
    related: [
      { label: 'Vencimientos', helpId: 'portails.proprietaire.echeances' },
      { label: 'Ingresos', helpId: 'portails.proprietaire.revenus' }
    ],
    keywords: ['pagos', 'cobros', 'alquileres recibidos', 'mobile money', 'historial']
  },
  {
    id: 'portails.proprietaire.paiements.indicateurs',
    kind: 'section',
    title: 'Contadores de pagos',
    summary: 'Cuatro tarjetas resumen sus pagos: su número, su importe total y cuántos ha habido este mes y este año.',
    howToRead: {
      notes: [
        'Total: el número de pagos que coinciden con la búsqueda y los filtros.',
        'Importe total: la suma de esos pagos, en FCFA.',
        'Este mes: el número de pagos cuya fecha cae en el mes en curso.',
        'Este año: el número de pagos cuya fecha cae en el año en curso.',
        '«Este mes» y «Este año» son números de pagos, no importes.',
        'Las cifras abarcan todas las líneas que coinciden, no solo la página mostrada.'
      ]
    },
    faq: [
      {
        q: '¿Es «Este mes» un importe?',
        a: 'No: «Este mes» y «Este año» son números de pagos, no importes.'
      },
      {
        q: '¿Qué cuenta la tarjeta «Total»?',
        a: 'El número de pagos que coinciden con la búsqueda y los filtros.'
      },
      {
        q: '¿Las cifras se refieren solo a la página mostrada?',
        a: 'No: abarcan todas las líneas que coinciden. El importe total se expresa en FCFA.'
      }
    ],
    keywords: ['total', 'importe total', 'este mes', 'este año']
  },
  {
    id: 'portails.proprietaire.paiements.tableau',
    kind: 'table',
    title: 'Historial de pagos',
    summary:
      'Una línea por pago completado correctamente, del más reciente al más antiguo, con el inmueble, el inquilino, el importe, la fecha, el método y el estado.',
    howToRead: {
      columns: [
        {
          key: 'propertyAddress',
          label: 'Inmueble',
          description: 'El título del inmueble o, en su defecto, su dirección.'
        },
        { key: 'tenantName', label: 'Inquilino', description: 'El inquilino principal del contrato.' },
        { key: 'amount', label: 'Importe', description: 'La suma recibida, en FCFA.' },
        {
          key: 'date',
          label: 'Fecha',
          description: 'La fecha y la hora en que se completó el pago (día/mes/año y hora).'
        },
        {
          key: 'method',
          label: 'Método',
          description: 'Mobile Money, Adeudo domiciliado, Transferencia bancaria, Efectivo, Cheque o Tarjeta bancaria.'
        },
        { key: 'status', label: 'Estado', description: 'La situación del pago.' },
        { key: 'actions', label: 'Acciones', description: 'El botón «Detalles» abre la ventana del pago.' }
      ],
      statuses: [
        { value: 'SUCCESS', label: 'Completado correctamente', description: 'El pago está registrado como recibido.' }
      ],
      notes: [
        'Solo aparecen los pagos completados correctamente: los pagos pendientes, fallidos o cancelados no se muestran aquí.',
        'Filtros: «Inmueble», «Método» y «Período» (fechas). La búsqueda se hace sobre el inmueble, el inquilino y la referencia.',
        'La tabla no se ordena por columnas.'
      ]
    },
    faq: [
      {
        q: '¿Cómo veo los pagos por Mobile Money?',
        a: 'Elija «Mobile Money» en el filtro «Método».'
      },
      {
        q: '¿Qué hace «Detalles»?',
        a: 'Abre una ventana que muestra la información del pago y las cuotas que ha saldado.'
      },
      {
        q: '¿Cómo exporto la lista?',
        a: 'Con el botón de exportación. Incluye todas las líneas que corresponden a sus filtros, no solo la página mostrada.'
      }
    ],
    related: [{ label: 'Detalle de un pago', helpId: 'portails.proprietaire.paiements.detail' }],
    keywords: ['pagos', 'historial', 'método', 'mobile money', 'exportación']
  },
  {
    id: 'portails.proprietaire.paiements.detail',
    kind: 'section',
    title: 'Detalle de un pago',
    summary: 'La ventana «Detalles del pago»: la información del pago y las cuotas que ha saldado.',
    howToRead: {
      notes: [
        'Información del pago: Importe, Estado, Método, Fecha, Inmueble.',
        'Si el pago se ha hecho en línea o por Mobile Money, pueden añadirse líneas: «ID de transacción PSP» y «Referencia PSP» (referencias facilitadas por el proveedor de pagos) y «Operador de Mobile Money». Solo aparecen si existe el dato.',
        'Asignaciones a las cuotas: una tabla indica, para cada cuota saldada, el periodo, el inmueble y el importe asignado.',
        '«No se encontró ninguna asignación para este pago.» aparece cuando el pago no se ha imputado a ninguna cuota.'
      ]
    },
    faq: [
      {
        q: '¿Puede un pago saldar varias cuotas?',
        a: 'Sí. Cada línea de la tabla de asignaciones indica la parte imputada a una cuota.'
      },
      {
        q: '¿Para qué sirve la referencia del proveedor?',
        a: 'Permite a la agencia localizar el pago en el operador en caso de consulta.'
      },
      {
        q: '¿Se puede modificar el pago?',
        a: 'No, la ventana es de solo lectura. Ciérrela con la cruz de arriba a la derecha.'
      }
    ],
    related: [{ label: 'Historial de pagos', helpId: 'portails.proprietaire.paiements.tableau' }],
    keywords: ['detalles del pago', 'asignaciones', 'referencia', 'operador']
  },
  {
    id: 'portails.proprietaire.paiements.allocations',
    kind: 'table',
    title: 'Asignaciones a las cuotas',
    summary: 'Las cuotas que ha saldado un pago, con el importe imputado a cada una.',
    howToRead: {
      columns: [
        { key: 'installment', label: 'Fecha límite', description: 'El periodo saldado, escrito «Cuota mes/año».' },
        { key: 'property', label: 'Inmueble', description: 'El inmueble afectado por esta cuota.' },
        {
          key: 'amount',
          label: 'Importe asignado',
          description: 'La parte del pago imputada a esta cuota, en FCFA.'
        }
      ],
      notes: ['La suma de los importes asignados corresponde al importe del pago cuando está imputado por completo.']
    },
    faq: [
      {
        q: '¿Por qué la suma es menor que el pago?',
        a: 'Quizá una parte del pago aún no se haya imputado a ninguna cuota.'
      },
      {
        q: '¿Dónde veo el estado de cada cuota?',
        a: 'En la pantalla «Vencimientos» o en la pestaña «Vencimientos» de la ficha del contrato.'
      },
      {
        q: '¿Se puede exportar esta tabla?',
        a: 'Sí, con el botón de exportación que está encima de la tabla.'
      }
    ],
    keywords: ['asignaciones', 'cuotas saldadas', 'imputación']
  }
];

export default entries;
