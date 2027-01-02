import type { HelpEntry } from '../../../types';

/** Zona « proprietaire-suivi » del módulo « portails » (es). */
const entries: HelpEntry[] = [
  // ------------------------------------------------------------ Mi cuenta
  {
    id: 'portails.proprietaire.compte',
    kind: 'page',
    title: 'Mi cuenta',
    summary:
      'La cuenta corriente que la agencia lleva para usted: lo que le debe (o lo que usted le debe), de qué se compone ese saldo y las transferencias que le ha hecho. La pantalla es de solo lectura.',
    purpose:
      'La agencia cobra los alquileres de sus inmuebles, descuenta sus honorarios y los gastos y después le transfiere el resto. Esta pantalla le permite comprobar esos asientos sin llamar a la agencia. No permite solicitar una transferencia ni modificar un asiento.',
    steps: [
      {
        title: 'Leer el saldo',
        detail:
          'La frase de la parte superior de la página indica en qué sentido va el saldo: «La agencia le debe», «Usted debe a la agencia» o «Su cuenta está al día». El importe aparece debajo, salvo cuando la cuenta está al día.'
      },
      {
        title: 'Entender el saldo',
        detail:
          'Las tarjetas «Alquileres cobrados», «Honorarios de gestión», «IVA sobre honorarios», «Gastos» y «Transferencias recibidas» detallan de qué se compone.'
      },
      {
        title: 'Ver las transferencias',
        detail: 'Pestaña «Transferencias recibidas»: cada cantidad que la agencia le ha abonado.'
      },
      {
        title: 'Ver cada asiento',
        detail:
          'Pestaña «Detalle de los movimientos»: todos los asientos de la cuenta, con el saldo después de cada uno.'
      },
      {
        title: 'Buscar o exportar',
        detail: 'Utilice la búsqueda situada encima de cada lista o el botón de exportación de la lista.'
      },
      {
        title: 'Actualizar',
        detail: 'El botón «Actualizar» vuelve a cargar la cuenta.'
      }
    ],
    consequences: [
      'Esta pantalla es de solo lectura: nada de lo que haga en ella modifica su cuenta. Los asientos los registra la agencia.',
      'Una transferencia anulada sigue visible, con la marca «Cancelado», para que su historial esté completo.'
    ],
    faq: [
      {
        q: '¿Qué significa «Usted debe a la agencia»?',
        a: 'El saldo es negativo: los honorarios y gastos registrados superan los alquileres cobrados en su nombre. Póngase en contacto con la agencia para saber cómo proceder.'
      },
      {
        q: '¿Por qué no aparecen algunas tarjetas?',
        a: '«Retención en origen», «Depósito de garantía retenido» y «Otros movimientos» solo se muestran si su importe no es cero.'
      },
      {
        q: 'Una transferencia recibida no figura en la lista. ¿Qué hago?',
        a: 'Solo aparecen las transferencias registradas por la agencia. Pida a la agencia que la registre.'
      },
      {
        q: 'La cuenta no se carga.',
        a: 'Haga clic en «Reintentar». Si el mensaje vuelve a aparecer, póngase en contacto con su agencia.'
      }
    ],
    related: [
      { label: 'El saldo y sus tarjetas', helpId: 'portails.proprietaire.compte.solde' },
      { label: 'Transferencias recibidas', helpId: 'portails.proprietaire.compte.reversements' },
      { label: 'Detalle de los movimientos', helpId: 'portails.proprietaire.compte.mouvements' }
    ],
    keywords: ['cuenta', 'saldo', 'transferencia', 'honorarios', 'extracto', 'dinero', 'propietario', 'deuda']
  },
  {
    id: 'portails.proprietaire.compte.solde',
    kind: 'section',
    title: 'Saldo e indicadores de la cuenta',
    summary:
      'Una frase indica quién debe dinero a quién y, después, unas tarjetas muestran de qué se compone ese saldo. Cada tarjeta presenta un total en FCFA.',
    howToRead: {
      columns: [],
      notes: [
        '«La agencia le debe»: el saldo es positivo, es la cantidad que la agencia tiene que transferirle. «Usted debe a la agencia»: el saldo es negativo. «Su cuenta está al día»: el saldo es cero.',
        '«Alquileres cobrados»: los alquileres que la agencia ha recibido por sus inmuebles.',
        '«Honorarios de gestión» e «IVA sobre honorarios»: lo que la agencia retiene por su gestión, impuesto incluido.',
        '«Gastos»: los costes pagados por la agencia para sus inmuebles (reparaciones, por ejemplo).',
        '«Transferencias recibidas»: las cantidades ya abonadas por la agencia.',
        '«Retención en origen» disminuye el saldo; «Depósito de garantía retenido» lo aumenta; «Otros movimientos» agrupa cualquier otro asiento, con su signo. Estas tres tarjetas solo aparecen si su importe no es cero.'
      ]
    },
    consequences: ['Estas cifras son totales calculados por la agencia; aquí no puede modificarlos.'],
    faq: [
      {
        q: '¿Por qué el saldo no coincide con lo que esperaba recibir?',
        a: 'El saldo tiene en cuenta todos los totales: alquileres cobrados menos honorarios, impuesto, gastos, transferencias y retenciones. Revise el detalle de los movimientos para ver cada asiento.'
      },
      {
        q: '¿Dónde veo a qué corresponde un gasto?',
        a: 'En «Detalle de los movimientos»: la columna «Etiqueta» describe cada asiento y «Inmueble» indica el inmueble afectado.'
      },
      {
        q: '¿El depósito de garantía de mi inquilino está en mi saldo?',
        a: 'Solo la parte que la agencia ha conservado («Depósito de garantía retenido»). El resto se custodia en nombre del inquilino y se consulta en la pantalla «Depósitos de garantía».'
      }
    ],
    related: [
      { label: 'Depósitos de garantía', helpId: 'portails.proprietaire.cautions' },
      { label: 'Detalle de los movimientos', helpId: 'portails.proprietaire.compte.mouvements' }
    ],
    keywords: ['saldo', 'honorarios', 'iva', 'retención en origen', 'gastos', 'alquileres cobrados']
  },
  {
    id: 'portails.proprietaire.compte.reversements',
    kind: 'table',
    title: 'Transferencias recibidas',
    summary:
      'Cada fila es una cantidad que la agencia le ha abonado. La tabla indica la fecha, el número, el modo de pago, la referencia, el importe y, en su caso, la anulación.',
    howToRead: {
      columns: [
        { key: 'date', label: 'Fecha', description: 'El día en que se realizó la transferencia.' },
        { key: 'number', label: 'Número', description: 'El número de la transferencia, asignado por la agencia.' },
        {
          key: 'mode',
          label: 'Modo',
          description: 'Efectivo, Transferencia bancaria, Cheque, Mobile Money u Otro.'
        },
        {
          key: 'reference',
          label: 'Referencia',
          description:
            'Por ejemplo, un número de transferencia o de cheque. Un guion (—) significa que no hay ninguna referencia registrada.'
        },
        { key: 'montant', label: 'Importe', description: 'La cantidad abonada, en FCFA.' },
        {
          key: 'statut',
          label: 'Estado',
          description: 'Vacío en una transferencia válida; «Cancelado» en una transferencia anulada por la agencia.'
        }
      ],
      statuses: [
        { value: 'VALIDATED', label: '(sin etiqueta)', description: 'Transferencia válida.' },
        {
          value: 'VOIDED',
          label: 'Cancelado',
          description: 'Transferencia anulada por la agencia; se conserva en el historial.'
        }
      ],
      notes: ['En el teléfono, cada transferencia se muestra en forma de tarjeta.']
    },
    steps: [
      { title: 'Buscar', detail: 'Escriba un número o una referencia en la búsqueda.' },
      { title: 'Filtrar', detail: 'Acote la lista por Modo, Estado o Fecha.' },
      { title: 'Exportar', detail: 'El botón de exportación descarga la lista, con los filtros aplicados.' }
    ],
    faq: [
      {
        q: '¿Por qué una transferencia aparece como «Cancelado»?',
        a: 'La agencia la anuló después de registrarla, por ejemplo para corregir un error. Pídale los detalles.'
      },
      {
        q: 'La lista está vacía.',
        a: '«Todavía no se ha realizado ninguna transferencia»: la agencia aún no le ha transferido nada.'
      },
      {
        q: '¿Una transferencia anulada cuenta en mi saldo?',
        a: 'Pendiente de confirmar con su agencia: la pantalla muestra el estado, pero no detalla su efecto en el saldo.'
      }
    ],
    related: [{ label: 'Mi cuenta', helpId: 'portails.proprietaire.compte' }],
    keywords: ['transferencia', 'pago recibido', 'abono', 'mobile money', 'cheque']
  },
  {
    id: 'portails.proprietaire.compte.mouvements',
    kind: 'table',
    title: 'Detalle de los movimientos',
    summary:
      'Cada fila es un asiento de su cuenta: alquiler cobrado, honorarios, gasto, transferencia, etc. La última columna indica el saldo después del asiento.',
    howToRead: {
      columns: [
        { key: 'date', label: 'Fecha', description: 'La fecha del asiento.' },
        {
          key: 'type',
          label: 'Tipo',
          description:
            'Alquiler cobrado, Honorarios de gestión, IVA sobre honorarios, Gasto, Transferencia al propietario, Anulación, Retención en origen o Depósito de garantía retenido.'
        },
        { key: 'libelle', label: 'Etiqueta', description: 'El texto del asiento, introducido por la agencia.' },
        {
          key: 'bien',
          label: 'Inmueble',
          description:
            'El inmueble afectado o, en su defecto, el número del contrato de alquiler. Un guion (—) si no hay ninguno asociado.'
        },
        {
          key: 'montant',
          label: 'Importe',
          description:
            'Precedido de + cuando la cantidad entra en su cuenta, en rojo y con un signo menos cuando sale de ella.'
        },
        { key: 'solde', label: 'Saldo posterior', description: 'Su saldo justo después de este asiento.' }
      ],
      notes: ['En el teléfono, cada movimiento se muestra en forma de tarjeta.']
    },
    steps: [
      { title: 'Buscar', detail: 'Escriba una etiqueta, un inmueble o un número de contrato.' },
      { title: 'Filtrar', detail: 'Acote la lista por Tipo, Inmueble o Fecha.' },
      { title: 'Exportar', detail: 'El botón de exportación descarga la lista, con los filtros aplicados.' }
    ],
    faq: [
      {
        q: '¿Qué significa «Anulación»?',
        a: 'La agencia ha anulado un asiento anterior. Las dos filas siguen visibles para dejar constancia.'
      },
      {
        q: '¿Por qué un importe aparece en rojo?',
        a: 'Es una cantidad que sale de su cuenta (honorarios, gasto, transferencia…).'
      },
      {
        q: 'No entiendo una etiqueta.',
        a: 'La etiqueta la escribe la agencia. Póngase en contacto con ella indicando la fecha y el importe.'
      }
    ],
    related: [{ label: 'Saldo e indicadores', helpId: 'portails.proprietaire.compte.solde' }],
    keywords: ['movimiento', 'asiento', 'operación', 'alquiler cobrado', 'honorarios', 'gasto']
  },

  // -------------------------------------------------- Depósitos de garantía
  {
    id: 'portails.proprietaire.cautions',
    kind: 'page',
    title: 'Depósitos de garantía',
    summary:
      'El seguimiento de los depósitos de garantía entregados por los inquilinos de sus inmuebles: importe previsto, cantidad que custodia la agencia, cantidad retenida e historial de cada depósito. La pantalla es de solo lectura.',
    purpose:
      'Un depósito de garantía es una cantidad que el inquilino entrega al entrar y que la agencia custodia en su nombre. No es un ingreso: no se incluye en sus ingresos. Aquí puede ver en qué situación está.',
    steps: [
      {
        title: 'Leer los totales',
        detail:
          'Las tarjetas «Total» (número de depósitos), «Total retenido en depósito», «Total de retenciones» y «Total liberado» resumen el conjunto.'
      },
      {
        title: 'Recorrer la lista',
        detail: 'Cada fila es un depósito, con el inmueble, el inquilino, los importes y el estado.'
      },
      {
        title: 'Ver el historial de un depósito',
        detail: 'Haga clic en «Movimientos»: una ventana enumera cada operación (cobro, retención, reembolso…).'
      },
      { title: 'Actualizar', detail: 'El botón «Actualizar» vuelve a cargar la lista.' }
    ],
    consequences: [
      'Esta pantalla es de solo lectura: los depósitos los gestiona la agencia.',
      'El depósito nunca se cuenta en sus ingresos ni en el saldo de «Mi cuenta», salvo la parte que la agencia conserva («Depósito de garantía retenido»).'
    ],
    faq: [
      {
        q: '¿Qué diferencia hay entre «Importe en depósito» e «Importe retenido»?',
        a: 'La primera es lo que la agencia guarda para el inquilino (lo cobrado menos lo reembolsado y lo confiscado). La segunda reúne las retenciones en curso y las cantidades confiscadas.'
      },
      {
        q: '¿Por qué el estado es «Pendiente»?',
        a: 'Todavía no se ha cobrado nada de este depósito.'
      },
      {
        q: 'No veo ningún depósito.',
        a: 'No hay ningún depósito registrado para sus inmuebles: la pantalla muestra «No se encontró ningún depósito de garantía».'
      }
    ],
    related: [
      { label: 'Tabla de depósitos', helpId: 'portails.proprietaire.cautions.tableau' },
      { label: 'Mi cuenta', helpId: 'portails.proprietaire.compte' }
    ],
    keywords: ['depósito de garantía', 'fianza', 'garantía', 'reembolso', 'retención', 'inquilino']
  },
  {
    id: 'portails.proprietaire.cautions.indicateurs',
    kind: 'section',
    title: 'Totales de los depósitos de garantía',
    summary:
      'Cuatro tarjetas resumen sus depósitos de garantía: su número, la cantidad custodiada, la cantidad retenida y la cantidad liberada.',
    purpose:
      'Le muestran de un vistazo en qué situación están los depósitos de sus inquilinos, sin leer la lista fila por fila.',
    howToRead: {
      notes: [
        'Total: el número de depósitos de garantía de sus inmuebles.',
        'Total retenido en depósito: la cantidad que la agencia guarda para los inquilinos (lo cobrado, menos lo devuelto, menos lo confiscado).',
        'Total de retenciones: las retenciones en curso más las cantidades confiscadas.',
        'Total liberado: para los depósitos en estado «Reembolsado» o «Confiscado», el importe del depósito menos lo que la agencia todavía custodia.',
        'Los importes están en FCFA y abarcan todos sus depósitos, no solo la página mostrada.'
      ]
    },
    faq: [
      {
        q: '¿Estas cantidades forman parte de mis ingresos?',
        a: 'No. Un depósito de garantía se custodia en nombre del inquilino y no se incluye en sus ingresos.'
      },
      {
        q: '¿Por qué «Total liberado» está a cero?',
        a: 'Ninguno de sus depósitos está todavía en estado «Reembolsado» o «Confiscado».'
      },
      {
        q: '¿Dónde veo el detalle de cada depósito?',
        a: 'En la lista de abajo: la columna «Importe en depósito» y el botón «Movimientos» ofrecen el detalle.'
      }
    ],
    related: [{ label: 'Depósitos de garantía', helpId: 'portails.proprietaire.cautions' }],
    keywords: ['total retenido en depósito', 'total de retenciones', 'total liberado', 'depósito de garantía']
  },
  {
    id: 'portails.proprietaire.cautions.tableau',
    kind: 'table',
    title: 'Lista de depósitos de garantía',
    summary:
      'Una fila por cada depósito de garantía de sus inmuebles. En ella ve el importe previsto, lo que custodia la agencia, lo que ha retenido y el estado del depósito.',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: 'Inmueble', description: 'Dirección del inmueble alquilado.' },
        { key: 'tenantName', label: 'Inquilino', description: 'El inquilino principal del contrato de alquiler.' },
        {
          key: 'depositAmount',
          label: 'Importe del depósito',
          description: 'El importe previsto para este depósito, en FCFA.'
        },
        {
          key: 'currentHeldAmount',
          label: 'Importe en depósito',
          description: 'Lo que la agencia guarda para el inquilino: lo cobrado, menos lo devuelto, menos lo confiscado.'
        },
        {
          key: 'withheldAmount',
          label: 'Importe retenido',
          description:
            'Retenciones en curso más cantidades confiscadas. Cero en un depósito intacto. Haga clic en el encabezado para ordenar.'
        },
        { key: 'status', label: 'Estado', description: 'El estado del depósito (véase más abajo).' },
        {
          key: 'actions',
          label: 'Acciones',
          description: '«Movimientos» abre el historial del depósito.'
        }
      ],
      statuses: [
        { value: 'PENDING', label: 'Pendiente', description: 'Todavía no se ha cobrado nada.' },
        {
          value: 'COLLECTED',
          label: 'Recaudado',
          description: 'El depósito está cobrado y no hay ninguna retención ni reembolso registrado.'
        },
        { value: 'HELD', label: 'Retenido', description: 'Una parte del depósito está sometida a retención.' },
        { value: 'REFUNDED', label: 'Reembolsado', description: 'Se ha reembolsado una cantidad al inquilino.' },
        { value: 'FORFEITED', label: 'Confiscado', description: 'Se ha confiscado una cantidad.' }
      ],
      notes: [
        'El estado se deduce de los importes del depósito, en este orden: retenido, después reembolsado, después confiscado.'
      ]
    },
    steps: [
      { title: 'Abrir el historial', detail: 'Haga clic en «Movimientos» en la fila deseada.' },
      { title: 'Exportar', detail: 'El botón de exportación descarga la lista.' }
    ],
    faq: [
      {
        q: '¿Por qué un depósito «Reembolsado» todavía indica un importe retenido?',
        a: 'El reembolso puede ser parcial. El importe retenido sigue siendo lo que la agencia guarda.'
      },
      {
        q: '¿Quién decide la retención o el reembolso?',
        a: 'La agencia registra estas operaciones. Usted las consulta aquí sin poder modificarlas.'
      },
      {
        q: '¿Los importes se incluyen en mis ingresos?',
        a: 'No. Un depósito de garantía es una cantidad custodiada en nombre del inquilino, no un ingreso.'
      }
    ],
    related: [{ label: 'Historial de movimientos', helpId: 'portails.proprietaire.cautions.mouvements' }],
    keywords: ['depósito de garantía', 'depósito', 'retención', 'reembolsado', 'confiscado', 'retenido']
  },
  {
    id: 'portails.proprietaire.cautions.mouvements',
    kind: 'table',
    title: 'Historial de movimientos de un depósito',
    summary:
      'La lista de todas las operaciones registradas en un depósito de garantía, de la más reciente a la más antigua. Se abre con «Movimientos».',
    howToRead: {
      columns: [
        {
          key: 'type',
          label: 'Tipo',
          description: 'Cobro, Retención, Liberación, Reembolso, Retención definitiva o Ajuste.'
        },
        { key: 'amount', label: 'Importe', description: 'El importe de la operación, en FCFA.' },
        { key: 'createdAt', label: 'Fecha', description: 'Fecha y hora del registro.' },
        { key: 'note', label: 'Nota', description: 'El comentario de la agencia. Un guion (-) si no lo hay.' },
        { key: 'createdBy', label: 'Creado por', description: 'La persona de la agencia que registró la operación.' }
      ]
    },
    faq: [
      {
        q: '¿Qué significa «Liberación»?',
        a: 'Se libera una cantidad que estaba retenida. Esta denominación procede de la agencia; en caso de duda, pídale los detalles.'
      },
      {
        q: '¿Por qué la ventana está vacía?',
        a: 'No hay ninguna operación registrada en este depósito: «No se encontró ningún movimiento».'
      },
      {
        q: '¿Puedo corregir una operación?',
        a: 'No, solo la agencia puede hacerlo.'
      }
    ],
    related: [{ label: 'Lista de depósitos', helpId: 'portails.proprietaire.cautions.tableau' }],
    keywords: ['movimiento', 'historial', 'cobro', 'retención', 'reembolso', 'confiscación']
  },

  // -------------------------------------------------- Mantenimiento
  {
    id: 'portails.proprietaire.incidents',
    kind: 'page',
    title: 'Mantenimiento',
    summary:
      'El seguimiento de los tickets de mantenimiento abiertos sobre sus inmuebles: reparaciones, averías, obras. Puede ver en qué punto está cada ticket; la agencia es quien los tramita.',
    purpose:
      'Cuando un inquilino comunica un problema o la agencia lo registra, se crea un ticket. Esta pantalla le mantiene informado sin llamar a la agencia. No permite crear un ticket, responder a él ni cerrarlo.',
    steps: [
      {
        title: 'Leer los totales',
        detail:
          '«Total», «Abiertos» (tickets declarados), «En curso» (en curso o asignados) y «Resueltos» siguen sus filtros.'
      },
      {
        title: 'Buscar y filtrar',
        detail: 'Busque un título o un inmueble y después filtre por Estado, Prioridad, Categoría o Inmueble.'
      },
      { title: 'Abrir un ticket', detail: 'Haga clic en «Detalles» para ver su ficha completa.' },
      { title: 'Actualizar', detail: 'El botón «Actualizar» vuelve a cargar la lista.' }
    ],
    consequences: [
      'Esta pantalla es de solo lectura: no puede crear ni modificar un ticket.',
      'El coste de un ticket no se muestra aquí.'
    ],
    faq: [
      {
        q: '¿Cómo comunico una avería en mi inmueble?',
        a: 'No desde esta pantalla: póngase en contacto con la agencia o pida a su inquilino que la comunique desde su portal.'
      },
      {
        q: '¿Qué cuenta «Abiertos»?',
        a: 'Los tickets en estado «Declarado», todavía sin atender.'
      },
      {
        q: '¿Por qué cambian los totales cuando filtro?',
        a: 'Se calculan a partir de los tickets que coinciden con sus filtros.'
      }
    ],
    related: [
      { label: 'Tabla de tickets', helpId: 'portails.proprietaire.incidents.tableau' },
      { label: 'Ficha de un ticket', helpId: 'portails.proprietaire.incidents.detail' }
    ],
    keywords: ['mantenimiento', 'incidencia', 'avería', 'reparación', 'ticket', 'obras', 'fontanería', 'electricidad']
  },
  {
    id: 'portails.proprietaire.incidents.indicateurs',
    kind: 'section',
    title: 'Totales de los tickets',
    summary:
      'Cuatro tarjetas cuentan sus tickets de mantenimiento: el total, los abiertos, los que están en curso y los resueltos.',
    purpose: 'Muestran de un vistazo cuántos tickets esperan a la agencia y cuántos están solucionados.',
    howToRead: {
      notes: [
        'Total: todos los tickets que coinciden con la búsqueda y los filtros.',
        'Abiertos: los tickets en estado «Declarado», todavía sin atender.',
        'En curso: los tickets en tramitación o ya asignados.',
        'Resueltos: los tickets en estado «Resuelto».',
        'Los demás estados solo cuentan en «Total».',
        'Las cifras se calculan sobre todos los tickets que coinciden, no solo sobre la página mostrada.'
      ]
    },
    faq: [
      {
        q: '¿Por qué la suma de las tres tarjetas es inferior al total?',
        a: 'Un ticket que no está declarado, ni en curso, ni resuelto se cuenta solo en «Total».'
      },
      {
        q: 'Las cifras cambian cuando filtro. ¿Es normal?',
        a: 'Sí, las tarjetas siguen la búsqueda y los filtros que haya elegido.'
      },
      {
        q: '¿Dónde veo el coste de los tickets?',
        a: 'En ninguna parte de esta pantalla: el coste de un ticket no se muestra.'
      }
    ],
    related: [{ label: 'Mantenimiento', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['abiertos', 'en curso', 'resueltos', 'tickets', 'mantenimiento']
  },
  {
    id: 'portails.proprietaire.incidents.tableau',
    kind: 'table',
    title: 'Lista de tickets',
    summary:
      'Cada fila es un ticket de mantenimiento sobre uno de sus inmuebles, con su categoría, su prioridad, su estado y su fecha.',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: 'Inmueble', description: 'Dirección del inmueble afectado.' },
        { key: 'title', label: 'Título', description: 'El resumen del problema.' },
        { key: 'category', label: 'Categoría', description: 'Fontanería, Electricidad, Climatización u Otro.' },
        { key: 'priority', label: 'Prioridad', description: 'Baja, Media, Alta o Urgente.' },
        { key: 'status', label: 'Estado', description: 'El avance del ticket (véase más abajo).' },
        { key: 'createdAt', label: 'Fecha', description: 'La fecha de creación del ticket.' },
        { key: 'actions', label: 'Acciones', description: '«Detalles» abre la ficha del ticket.' }
      ],
      statuses: [
        { value: 'DECLARED', label: 'Declarado', description: 'El problema se ha comunicado, todavía sin atender.' },
        {
          value: 'ASSIGNED',
          label: 'Asignado',
          description: 'El ticket se ha encomendado a una persona o a un proveedor de servicios.'
        },
        { value: 'IN_PROGRESS', label: 'En curso', description: 'La tramitación ha comenzado.' },
        { value: 'RESOLVED', label: 'Resuelto', description: 'El problema está solucionado.' },
        { value: 'CANCELED', label: 'Cancelado', description: 'El ticket se ha anulado.' }
      ],
      notes: ['Los tickets más recientes aparecen primero.']
    },
    steps: [
      { title: 'Buscar', detail: 'Escriba un título o una dirección.' },
      { title: 'Filtrar', detail: 'Estado, Prioridad, Categoría o Inmueble.' },
      { title: 'Abrir', detail: 'Haga clic en «Detalles».' },
      { title: 'Exportar', detail: 'El botón de exportación descarga la lista, con los filtros aplicados.' }
    ],
    faq: [
      {
        q: 'No veo un ticket que conozco.',
        a: 'Compruebe sus filtros. Solo se muestran los tickets de sus propios inmuebles.'
      },
      {
        q: '¿Quién cambia el estado?',
        a: 'La agencia, a medida que avanza la tramitación.'
      },
      {
        q: '¿Por qué no aparece ningún coste?',
        a: 'Los costes de mantenimiento no se muestran en esta pantalla.'
      }
    ],
    related: [{ label: 'Ficha de un ticket', helpId: 'portails.proprietaire.incidents.detail' }],
    keywords: ['ticket', 'avería', 'prioridad', 'urgente', 'estado', 'mantenimiento']
  },
  {
    id: 'portails.proprietaire.incidents.detail',
    kind: 'section',
    title: 'Detalles del ticket',
    summary:
      'La ficha completa de un ticket: información, archivos adjuntos, comentarios e historial de estados. Se abre con «Detalles».',
    howToRead: {
      notes: [
        'Información: título, estado, categoría, prioridad, inmueble, fecha de creación, ubicación si la hay y descripción.',
        '«Proveedor asignado»: el proveedor de servicios designado, con su teléfono si se conoce, cuando lo hay. «Usuario asignado»: la persona de la agencia encargada del ticket, o «Sin asignar».',
        '«Archivos adjuntos»: los archivos vinculados al ticket, que se pueden descargar.',
        '«Comentarios»: los mensajes intercambiados sobre el ticket, con su autor y su fecha.',
        '«Historial de estados»: cada cambio, del estado anterior al nuevo, con la fecha, una nota si la hay y la persona.'
      ]
    },
    faq: [
      {
        q: '¿Por qué el historial muestra palabras en inglés (DECLARED, IN_PROGRESS)?',
        a: 'El historial recoge los estados tal como los registra la aplicación: DECLARED = Declarado, ASSIGNED = Asignado, IN_PROGRESS = En curso, RESOLVED = Resuelto, CANCELED = Cancelado.'
      },
      {
        q: '¿Puedo escribir un comentario?',
        a: 'No, esta ventana es de solo lectura.'
      },
      {
        q: '¿Dónde encuentro el coste de la reparación?',
        a: 'No se muestra aquí. Pídaselo a la agencia.'
      }
    ],
    related: [{ label: 'Lista de tickets', helpId: 'portails.proprietaire.incidents.tableau' }],
    keywords: ['ticket', 'detalle', 'comentario', 'archivo adjunto', 'historial', 'proveedor de servicios']
  },

  // -------------------------------------------------- Documentos
  {
    id: 'portails.proprietaire.documents',
    kind: 'page',
    title: 'Documentos',
    summary:
      'Los documentos de alquiler vinculados a sus inmuebles: contratos de alquiler, anexos, recibos, recibos de depósito y extractos. Puede buscarlos, filtrarlos y descargarlos.',
    purpose:
      'La agencia elabora estos documentos para la gestión de sus inmuebles. Aquí encuentra los asociados a un contrato de alquiler, a un vencimiento o a un pago de sus inmuebles, sin tener que pedírselos a la agencia.',
    steps: [
      { title: 'Buscar', detail: 'Escriba un título o un número de documento.' },
      { title: 'Filtrar', detail: 'Elija uno o varios Tipos, o un Inmueble.' },
      {
        title: 'Leer la lista',
        detail: 'Los documentos se agrupan en tarjetas por tipo, con su estado, el inmueble y la fecha de emisión.'
      },
      { title: 'Descargar', detail: 'Haga clic en «Descargar» en la fila del documento.' },
      { title: 'Recorrer las páginas', detail: 'Si la lista es larga, utilice la paginación al pie de la página.' }
    ],
    consequences: [
      'La descarga guarda el archivo en su dispositivo; no modifica nada.',
      'Solo son visibles los documentos de sus propios inmuebles. Los documentos anulados no aparecen.'
    ],
    faq: [
      {
        q: '¿Qué significa «Borrador»?',
        a: 'El documento todavía no es definitivo. «Definitivo» designa un documento aprobado; un documento anulado no se muestra.'
      },
      {
        q: 'La descarga falla.',
        a: 'Aparece un mensaje de error. Vuelva a intentarlo y, si persiste, póngase en contacto con la agencia: es posible que el archivo no se haya guardado.'
      },
      {
        q: '¿Dónde están los documentos de mi patrimonio (título de propiedad, planos)?',
        a: 'En la ficha de un inmueble de «Mi patrimonio», pestaña «Documentos», si su agencia ha activado esta vista.'
      }
    ],
    related: [{ label: 'Ficha de un inmueble del patrimonio', helpId: 'portails.proprietaire.patrimoine-detail' }],
    keywords: ['documento', 'contrato', 'recibo', 'anexo', 'extracto', 'descargar', 'pdf']
  },
  {
    id: 'portails.proprietaire.documents.liste',
    kind: 'section',
    title: 'Documentos por tipo',
    summary:
      'Los documentos de la página se agrupan por tipo y cada tipo tiene su tarjeta con el número de documentos. Cada fila muestra el título, el estado, el inmueble y la fecha.',
    howToRead: {
      statuses: [
        { value: 'DRAFT', label: 'Borrador', description: 'Documento todavía no definitivo.' },
        { value: 'FINAL', label: 'Definitivo', description: 'Documento aprobado.' },
        {
          value: 'VOID',
          label: 'Cancelado',
          description: 'Este estado existe, pero estos documentos no se muestran en el portal.'
        }
      ],
      notes: [
        'Tipos: Contrato de alquiler, Anexo, Recibo de alquiler, Recibo liberatorio, Recibo de depósito, Extracto, Otro.',
        'El número de la insignia es el de la página mostrada, no el del total.',
        '«Emitido el» es la fecha de emisión del documento; puede faltar.'
      ]
    },
    faq: [
      {
        q: '¿Por qué falta un tipo?',
        a: 'No existe ningún documento de ese tipo para sus inmuebles, o se encuentra en otra página o fuera de sus filtros.'
      },
      {
        q: '¿Qué diferencia hay entre «Recibo de alquiler» y «Recibo liberatorio»?',
        a: 'Son dos tipos distintos en la aplicación. En caso de duda, abra el documento.'
      },
      {
        q: 'Un documento no tiene título.',
        a: 'La pantalla muestra entonces su número o un identificador corto.'
      }
    ],
    related: [{ label: 'Documentos', helpId: 'portails.proprietaire.documents' }],
    keywords: ['tipo de documento', 'borrador', 'definitivo', 'recibo', 'contrato']
  },

  // -------------------------------------------------- Informes
  {
    id: 'portails.proprietaire.rapports',
    kind: 'page',
    title: 'Informes',
    summary:
      'Tres formularios para descargar un archivo: un informe de ingresos, un informe de ocupación o una exportación de datos (pagos, vencimientos, contratos de alquiler).',
    purpose:
      'Estos archivos sirven para su contabilidad o sus expedientes. Se refieren únicamente a sus inmuebles. No se envía nada a nadie: el archivo se descarga en su dispositivo.',
    steps: [
      {
        title: 'Elegir el formulario',
        detail: '«Informe de ingresos», «Informe de ocupación» o «Exportación de datos».'
      },
      {
        title: 'Rellenar los campos',
        detail: 'Los campos marcados como obligatorios deben rellenarse; los «opcional» pueden quedar vacíos.'
      },
      { title: 'Generar', detail: 'Haga clic en «Generar el informe» (o «Exportar los datos»).' },
      {
        title: 'Recuperar el archivo',
        detail: 'El navegador descarga el archivo; un mensaje confirma el éxito o el error.'
      }
    ],
    consequences: [
      'Generar un informe no modifica ningún dato.',
      'Los informes se descargan sin vista previa: abra el archivo desde sus descargas.'
    ],
    faq: [
      {
        q: '¿Por qué no he recibido nada?',
        a: 'Si la generación falla, aparece un mensaje de error, por ejemplo cuando no hay ningún inmueble asociado a su cuenta.'
      },
      {
        q: '¿Qué formato debo elegir?',
        a: 'PDF para leer o imprimir; CSV o Excel para trabajar las cifras en una hoja de cálculo.'
      },
      {
        q: '¿Los informes incluyen los inmuebles de otros propietarios?',
        a: 'No, únicamente los suyos.'
      }
    ],
    related: [
      { label: 'Informe de ingresos', helpId: 'portails.proprietaire.rapports.revenus' },
      { label: 'Informe de ocupación', helpId: 'portails.proprietaire.rapports.occupation' },
      { label: 'Exportación de datos', helpId: 'portails.proprietaire.rapports.export' }
    ],
    keywords: ['informe', 'exportación', 'pdf', 'excel', 'csv', 'ingresos', 'ocupación', 'descargar']
  },
  {
    id: 'portails.proprietaire.rapports.revenus',
    kind: 'section',
    title: 'Informe de ingresos',
    summary:
      'Un archivo que suma los alquileres cobrados en el periodo elegido, por inmueble y por mes. Se descarga en PDF, CSV o Excel.',
    howToRead: {
      notes: [
        'Período: obligatorio, desde el día de inicio hasta el día de fin. Solo se cuentan los pagos correctos de ese periodo.',
        'Inmueble: opcional. Si se deja vacío, el informe abarca todos sus inmuebles.',
        'Formato: PDF (por defecto), CSV o Excel.',
        'El archivo contiene el total de ingresos, el número de pagos y el detalle por inmueble y por mes.',
        'Un depósito de garantía cobrado no es un ingreso: no se cuenta.'
      ]
    },
    steps: [
      { title: 'Período', detail: 'Elija la fecha de inicio y la fecha de fin.' },
      { title: 'Inmueble', detail: 'Si lo necesita, limite el informe a un inmueble.' },
      { title: 'Formato', detail: 'PDF, CSV o Excel.' },
      { title: 'Generar', detail: 'Haga clic en «Generar el informe».' }
    ],
    consequences: ['El archivo se llama «revenue-report» seguido de la fecha del día.'],
    faq: [
      {
        q: 'El total no coincide con mi extracto de «Mi cuenta».',
        a: 'El informe cuenta los alquileres cobrados en el periodo, sin honorarios ni gastos. La cuenta, en cambio, tiene en cuenta las deducciones y las transferencias.'
      },
      {
        q: 'El formulario no se envía.',
        a: 'El periodo y el formato son obligatorios.'
      },
      {
        q: 'Al elegir un inmueble aparece un error.',
        a: 'Solo se aceptan sus propios inmuebles; un inmueble que no esté en su lista se trata como no encontrado.'
      }
    ],
    related: [{ label: 'Ingresos', to: '/owner/revenues' }],
    keywords: ['ingresos', 'alquileres cobrados', 'informe financiero', 'periodo']
  },
  {
    id: 'portails.proprietaire.rapports.occupation',
    kind: 'section',
    title: 'Informe de ocupación',
    summary:
      'Un archivo que indica, en la fecha elegida, qué inmuebles estaban alquilados o disponibles y la tasa de ocupación. Se descarga en PDF, CSV o Excel.',
    howToRead: {
      notes: [
        'Fecha: obligatoria, por defecto la de hoy. Un inmueble figura como «Alquilado» si tenía un contrato de alquiler activo o finalizado que abarque esa fecha; si no, como «Disponible».',
        'Formato: PDF (por defecto), CSV o Excel.',
        'El archivo indica el número de inmuebles, de inmuebles alquilados y disponibles, la tasa de ocupación y, para cada inmueble, el contrato en vigor (número, inquilino, fechas).'
      ]
    },
    steps: [
      { title: 'Fecha', detail: 'Elija la fecha que desea examinar (pasada o presente).' },
      { title: 'Formato', detail: 'PDF, CSV o Excel.' },
      { title: 'Generar', detail: 'Haga clic en «Generar el informe».' }
    ],
    consequences: ['El informe no se refiere a un inmueble concreto: abarca todos sus inmuebles.'],
    faq: [
      {
        q: '¿Se puede ver la ocupación en una fecha pasada?',
        a: 'Sí: elija esa fecha. El resultado refleja los contratos de entonces, no el estado actual del inmueble.'
      },
      {
        q: '¿Cómo se calcula la tasa de ocupación?',
        a: 'Número de inmuebles alquilados en la fecha, dividido por el número total de sus inmuebles.'
      },
      {
        q: '¿Por qué un inmueble figura como «Disponible» si está ocupado?',
        a: 'Ningún contrato activo o finalizado abarca la fecha elegida. Compruebe la fecha o el contrato con la agencia.'
      }
    ],
    related: [{ label: 'Informe de ingresos', helpId: 'portails.proprietaire.rapports.revenus' }],
    keywords: ['ocupación', 'tasa de ocupación', 'alquilado', 'disponible', 'vacante']
  },
  {
    id: 'portails.proprietaire.rapports.export',
    kind: 'section',
    title: 'Exportación de datos',
    summary:
      'Un archivo CSV o Excel con sus pagos, sus vencimientos o sus contratos de alquiler, que puede acotar por periodo y por inmueble.',
    howToRead: {
      notes: [
        'Tipo de datos: obligatorio, «Pagos», «Vencimientos» o «Contratos de alquiler».',
        'Formato: Excel (por defecto) o CSV. Esta exportación no ofrece PDF.',
        'Período e Inmueble: opcionales. Si se dejan vacíos, la exportación abarca todas las fechas y todos sus inmuebles.'
      ]
    },
    steps: [
      { title: 'Tipo de datos', detail: 'Pagos, Vencimientos o Contratos de alquiler.' },
      { title: 'Formato', detail: 'Excel o CSV.' },
      { title: 'Acotar', detail: 'Si lo necesita, elija un periodo y un inmueble.' },
      { title: 'Exportar', detail: 'Haga clic en «Exportar los datos».' }
    ],
    consequences: ['El nombre del archivo se forma con el tipo elegido, seguido de «export» y de la fecha del día.'],
    faq: [
      {
        q: '¿Para qué sirve el periodo en los contratos de alquiler?',
        a: 'Pendiente de confirmar: la pantalla lo ofrece para los tres tipos, pero no se detalla su efecto en los contratos.'
      },
      {
        q: '¿Puedo abrir el CSV en Excel?',
        a: 'Sí. Elija Excel si prefiere un archivo listo para usar.'
      },
      {
        q: '¿Los datos se limitan a mis inmuebles?',
        a: 'Sí, siempre.'
      }
    ],
    related: [
      { label: 'Pagos', to: '/owner/payments' },
      { label: 'Vencimientos', to: '/owner/installments' }
    ],
    keywords: ['exportación', 'excel', 'csv', 'pagos', 'vencimientos', 'contratos de alquiler', 'datos']
  },

  // -------------------------------------------------- Preferencias
  {
    id: 'portails.proprietaire.preferences',
    kind: 'page',
    title: 'Preferencias',
    summary:
      'Por ahora hay un único ajuste: recibir o no los boletines y comunicaciones de su agencia. Se guarda en cuanto hace clic.',
    purpose:
      'Su agencia puede escribirle para enviarle noticias, consejos u ofertas. Este ajuste indica si acepta esos mensajes. No afecta a los mensajes relacionados con la gestión de sus inmuebles.',
    steps: [
      { title: 'Abrir la página', detail: 'El botón muestra «Sí» o «No» según su elección actual.' },
      { title: 'Cambiar', detail: 'Haga clic en el interruptor para pasar de «No» a «Sí», o a la inversa.' },
      {
        title: 'Comprobar',
        detail: 'Un mensaje lo confirma: «Recibirá los boletines.» o «Ya no recibirá los boletines.»'
      }
    ],
    consequences: [
      'El cambio se guarda de inmediato, sin botón «Guardar».',
      'Con «Sí», la agencia puede incluirle en los envíos de boletines a sus propietarios. Con «No», usted no figura en ellos.',
      'Puede cambiar de opinión en cualquier momento.'
    ],
    faq: [
      {
        q: '¿Esto cambia los mensajes sobre mis alquileres o mis inmuebles?',
        a: 'Pendiente de confirmar: este ajuste solo afecta al boletín. No desactiva los mensajes de gestión.'
      },
      {
        q: 'No veo la confirmación.',
        a: 'Si no se puede guardar, aparece un mensaje de error. Vuelva a intentarlo.'
      },
      {
        q: '¿Quién ve mi elección?',
        a: 'Su agencia, que la utiliza para elaborar la lista de sus envíos.'
      }
    ],
    related: [{ label: 'Recibir el boletín', helpId: 'portails.proprietaire.preferences.newsletter' }],
    keywords: ['preferencias', 'boletín', 'newsletter', 'comunicaciones', 'suscripción', 'consentimiento']
  },
  {
    id: 'portails.proprietaire.preferences.newsletter',
    kind: 'section',
    title: 'Recibir el boletín',
    summary:
      'Un interruptor «Sí» / «No» que autoriza a su agencia a enviarle sus boletines y comunicaciones (noticias, consejos, ofertas).',
    howToRead: {
      notes: [
        '«Sí»: acepta recibir estos mensajes. «No»: los rechaza (valor por defecto mientras no haya elegido nada).'
      ]
    },
    consequences: [
      'El cambio se guarda de inmediato y es reversible.',
      'La agencia conserva su elección; la lista de envíos de su boletín solo incluye a los propietarios que han dicho «Sí».'
    ],
    faq: [
      {
        q: '¿Qué ocurre si digo «No»?',
        a: 'La agencia deja de incluirle en sus envíos de boletines.'
      },
      {
        q: '¿Cuántos mensajes voy a recibir?',
        a: 'Depende de su agencia; la pantalla no lo indica.'
      },
      {
        q: '¿Puedo elegir el canal (correo electrónico, WhatsApp)?',
        a: 'No, este ajuste no lo permite.'
      }
    ],
    keywords: ['boletín', 'newsletter', 'consentimiento', 'correo electrónico', 'comunicaciones']
  },

  // -------------------------------------------------- Patrimonio
  {
    id: 'portails.proprietaire.patrimoine',
    kind: 'page',
    title: 'Mi patrimonio',
    summary:
      'La vista de conjunto de sus inmuebles: valor estimado de su parte, plusvalía latente, rentabilidades y préstamos pendientes. La información mostrada depende de lo que su agencia haya decidido enseñarle.',
    purpose:
      'Esta pantalla le ayuda a medir cuánto valen sus inmuebles y cuánto rinden. Es de solo lectura: la agencia introduce las valoraciones, los préstamos y las obras.',
    steps: [
      {
        title: 'Leer las tarjetas',
        detail:
          '«Número de inmuebles» aparece siempre. «Valor estimado (su parte)», «Plusvalía latente» y «Capital pendiente» aparecen si su agencia las ha activado.'
      },
      {
        title: 'Recorrer «Sus inmuebles»',
        detail:
          'Cada fila indica el inmueble, su cuota y, según los ajustes, la valoración, la plusvalía, las rentabilidades y el capital pendiente.'
      },
      { title: 'Abrir un inmueble', detail: 'Haga clic en «Ver el detalle» para abrir la ficha del inmueble.' },
      { title: 'Actualizar', detail: 'El botón «Actualizar» vuelve a cargar la vista.' }
    ],
    consequences: [
      'Esta pantalla es de solo lectura.',
      'Si la agencia oculta la vista de patrimonio, la pantalla muestra «Vista no disponible».'
    ],
    faq: [
      {
        q: '¿Por qué no veo las rentabilidades ni los préstamos?',
        a: 'Su agencia elige lo que le muestra (valoración, rentabilidad, préstamos, obras, documentos). Pídale que lo active.'
      },
      {
        q: '¿Qué significa «Sin especificar»?',
        a: 'La agencia no ha introducido la información, por ejemplo ninguna valoración o ningún precio de adquisición. No equivale a cero.'
      },
      {
        q: '¿Qué significa «Inmueble completo» en «Cuota»?',
        a: 'Usted posee el inmueble en su totalidad. En caso contrario, un porcentaje indica su parte.'
      },
      {
        q: '¿Cómo se interpreta «Plusvalía latente»?',
        a: 'Es el valor estimado menos el coste total (precio de compra y gastos capitalizados). No se cobra mientras el inmueble no se venda.'
      }
    ],
    related: [
      { label: 'Tabla «Sus inmuebles»', helpId: 'portails.proprietaire.patrimoine.biens' },
      { label: 'Ficha de un inmueble', helpId: 'portails.proprietaire.patrimoine-detail' }
    ],
    keywords: ['patrimonio', 'valor', 'valoración', 'plusvalía', 'rentabilidad', 'préstamo', 'cuota']
  },
  {
    id: 'portails.proprietaire.patrimoine.indicateurs',
    kind: 'section',
    title: 'Cifras clave del patrimonio',
    summary:
      'Hasta cuatro tarjetas resumen sus inmuebles: su número, el valor estimado de su parte, la plusvalía latente y el capital pendiente. Su agencia elige cuáles ve usted.',
    purpose: 'Ofrecen una visión rápida de lo que valen sus inmuebles y de lo que le queda por devolver.',
    howToRead: {
      notes: [
        'Número de inmuebles: el número de inmuebles de su patrimonio. Esta tarjeta se muestra siempre.',
        'Valor estimado (su parte): la suma de las últimas valoraciones de sus inmuebles, cada una ajustada a su cuota. «Sin especificar» si ningún inmueble tiene valoración.',
        'Plusvalía latente: la suma de las plusvalías conocidas, ajustadas a su cuota. «Sin especificar» si no se puede calcular ninguna.',
        'Capital pendiente: la suma del capital por devolver de los préstamos en curso, ajustada a su cuota.',
        'Las tres últimas tarjetas solo aparecen si su agencia las ha activado (la valoración para las dos primeras, los préstamos para la última).',
        'Los importes están en FCFA.'
      ]
    },
    faq: [
      {
        q: '¿Por qué solo veo «Número de inmuebles»?',
        a: 'Su agencia no ha activado la visualización de la valoración ni la de los préstamos. Pídale que lo haga.'
      },
      {
        q: '¿Qué significa «Sin especificar»?',
        a: 'La agencia no ha introducido la información, por ejemplo ninguna valoración. No equivale a cero.'
      },
      {
        q: '¿La plusvalía latente es dinero recibido?',
        a: 'No. Es una diferencia estimada que solo se cobra si el inmueble se vende.'
      }
    ],
    related: [{ label: 'Mi patrimonio', helpId: 'portails.proprietaire.patrimoine' }],
    keywords: ['valor estimado', 'plusvalía latente', 'capital pendiente', 'número de inmuebles', 'patrimonio']
  },
  {
    id: 'portails.proprietaire.patrimoine.biens',
    kind: 'table',
    title: 'Sus inmuebles (patrimonio)',
    summary:
      'Una fila por inmueble: su cuota y, según los ajustes de su agencia, la última valoración, la plusvalía, las rentabilidades y el capital pendiente.',
    howToRead: {
      columns: [
        { key: 'title', label: 'Inmueble', description: 'El nombre del inmueble y su dirección.' },
        {
          key: 'ownerSharePercent',
          label: 'Cuota',
          description: 'Su parte en porcentaje, o «Inmueble completo» si lo posee todo.'
        },
        {
          key: 'valuation',
          label: 'Última valoración',
          description: 'El valor estimado más reciente del inmueble, en FCFA; un guion (—) si no hay ninguno.'
        },
        {
          key: 'latentCapitalGain',
          label: 'Plusvalía latente',
          description: 'Valor estimado menos coste total. «Sin especificar» si falta alguno de los dos.'
        },
        {
          key: 'grossYield',
          label: 'Rentabilidad bruta',
          description: 'Alquileres anuales divididos por el valor estimado.'
        },
        {
          key: 'netYield',
          label: 'Rentabilidad neta',
          description: 'Alquileres anuales menos gastos anuales, divididos por el valor estimado.'
        },
        {
          key: 'netNetYield',
          label: 'Rentabilidad neta-neta',
          description:
            'Alquileres menos gastos y cuotas del préstamo de los 12 próximos meses, divididos por el coste total. Solo se muestra si los préstamos son visibles.'
        },
        {
          key: 'loanSummary',
          label: 'Capital pendiente',
          description: 'Lo que queda por devolver de los préstamos activos del inmueble.'
        }
      ],
      notes: [
        'Las columnas de valoración, rentabilidad y préstamo solo aparecen si su agencia las ha activado.',
        'Las rentabilidades se calculan sobre el valor del inmueble completo; los totales de las tarjetas aplican su cuota.',
        'Una rentabilidad «Sin especificar» significa que no hay ningún valor estimado registrado.'
      ]
    },
    steps: [
      { title: 'Abrir un inmueble', detail: 'Haga clic en «Ver el detalle» al final de la fila.' },
      { title: 'Exportar', detail: 'El botón de exportación descarga la lista.' }
    ],
    faq: [
      {
        q: '¿Por qué mi rentabilidad figura como «Sin especificar»?',
        a: 'Sin un valor estimado no se puede calcular la rentabilidad. La agencia debe introducir una valoración.'
      },
      {
        q: '¿La rentabilidad tiene en cuenta mi cuota?',
        a: 'No, se calcula sobre el inmueble completo. Las tarjetas de totales sí aplican su cuota.'
      },
      {
        q: 'Falta un inmueble en la lista.',
        a: 'Solo aparecen los inmuebles asociados a usted. Pida a la agencia que compruebe la titularidad.'
      }
    ],
    related: [{ label: 'Mi patrimonio', helpId: 'portails.proprietaire.patrimoine' }],
    keywords: ['inmuebles', 'rentabilidad', 'valoración', 'plusvalía', 'cuota', 'capital pendiente']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail',
    kind: 'page',
    title: 'Ficha de un inmueble del patrimonio',
    summary:
      'Todo lo que la agencia ha registrado sobre uno de sus inmuebles: su cuota, la valoración, las rentabilidades, los préstamos, las obras y los documentos. Los bloques que se muestran dependen de los ajustes de su agencia.',
    purpose:
      'Aquí sigue el valor y la rentabilidad de un inmueble concreto. La pantalla es de solo lectura: la agencia introduce y actualiza estos datos.',
    steps: [
      {
        title: 'Comprobar su parte',
        detail: 'La tarjeta «Cuota» indica «Inmueble completo» o el porcentaje que usted posee.'
      },
      {
        title: 'Leer la valoración y la rentabilidad',
        detail: 'Tarjetas «Valoración» y «Rentabilidad», si son visibles.'
      },
      {
        title: 'Abrir una pestaña',
        detail: '«Historial de valoraciones», «Préstamos», «Obras» o «Documentos».'
      },
      { title: 'Descargar un documento', detail: 'En «Documentos», haga clic en «Descargar».' },
      { title: 'Volver', detail: 'El botón «Volver» regresa a «Mi patrimonio».' }
    ],
    consequences: [
      'Esta pantalla es de solo lectura.',
      'Descargar un documento lo guarda en su dispositivo y no modifica nada.'
    ],
    faq: [
      {
        q: '¿Por qué falta una pestaña?',
        a: 'Su agencia ha decidido no mostrarla, o no hay nada que enseñar (el historial de valoraciones solo aparece si existe alguna).'
      },
      {
        q: '¿Qué significa «Vista no disponible»?',
        a: 'La agencia ha ocultado la vista de patrimonio, o el inmueble no le pertenece.'
      },
      {
        q: 'Mis cambios no se tienen en cuenta.',
        a: 'Aquí no puede modificar nada; la agencia es quien introduce los datos.'
      }
    ],
    related: [{ label: 'Mi patrimonio', helpId: 'portails.proprietaire.patrimoine' }],
    keywords: ['inmueble', 'ficha', 'patrimonio', 'valoración', 'rentabilidad', 'préstamo', 'obras']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.quote-part',
    kind: 'section',
    title: 'Cuota',
    summary: 'Su parte en este inmueble: «Inmueble completo» si lo posee en su totalidad; si no, un porcentaje.',
    howToRead: {
      notes: [
        'Esta parte sirve para calcular los totales de la página «Mi patrimonio» (valor estimado, plusvalía, capital pendiente).',
        'Los importes de la ficha de un inmueble se refieren al inmueble completo, no a su parte.'
      ]
    },
    faq: [
      { q: 'Mi cuota es incorrecta.', a: 'Comuníqueselo a la agencia: es ella quien la registra.' },
      { q: '¿Qué significa «Inmueble completo»?', a: 'Usted posee el 100 % del inmueble.' },
      {
        q: '¿Mis ingresos son proporcionales a esta parte?',
        a: 'Pendiente de confirmar con su agencia: esta pantalla no detalla el reparto de los alquileres.'
      }
    ],
    keywords: ['cuota', 'proindiviso', 'parte', 'copropiedad']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.valorisation',
    kind: 'section',
    title: 'Valoración',
    summary:
      'El último valor estimado del inmueble, su fecha, el precio de adquisición y la plusvalía latente. Visible si su agencia ha activado la valoración.',
    howToRead: {
      notes: [
        '«Valor estimado»: el valor más reciente registrado, en FCFA.',
        '«Valorado el»: la fecha de esa estimación.',
        '«Precio de adquisición»: lo que costó el inmueble; «Sin especificar» si no se ha introducido.',
        '«Plusvalía latente»: valor estimado menos coste total. «Sin especificar» si se desconoce el precio de adquisición.'
      ]
    },
    faq: [
      {
        q: '¿Por qué aparece «No hay valoraciones registradas»?',
        a: 'La agencia todavía no ha introducido ninguna estimación para este inmueble.'
      },
      {
        q: '¿La plusvalía es una ganancia real?',
        a: 'No, es «latente»: solo se convierte en ganancia si el inmueble se vende a ese precio.'
      },
      {
        q: '¿Quién estima el valor?',
        a: 'La agencia lo registra; el historial indica el método (Manual, Estimación de mercado o Peritaje).'
      }
    ],
    keywords: ['valoración', 'valor estimado', 'plusvalía', 'precio de adquisición']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.rendement',
    kind: 'section',
    title: 'Rentabilidad',
    summary:
      'Las rentabilidades del inmueble en porcentaje, con sus alquileres y gastos anuales. Visible si su agencia ha activado las rentabilidades.',
    howToRead: {
      notes: [
        '«Rentabilidad bruta»: alquileres anuales divididos por el valor estimado.',
        '«Rentabilidad neta»: (alquileres anuales menos gastos anuales) divididos por el valor estimado.',
        '«Rentabilidad neta-neta»: tras restar también las cuotas del préstamo de los 12 próximos meses, en relación con el coste total. Solo se muestra si los préstamos son visibles.',
        '«Alquiler anual»: suma de los alquileres de los contratos activos del inmueble, llevada a un año. «Gastos anuales»: los gastos del año.',
        '«Sin especificar»: el cálculo no es posible, por ejemplo sin un valor estimado.'
      ]
    },
    faq: [
      {
        q: '¿Por qué cambian estas rentabilidades?',
        a: 'Siguen los contratos activos, los gastos y la última valoración registrados.'
      },
      {
        q: 'Mis cifras parecen bajas.',
        a: 'Compruebe con la agencia el valor estimado y los gastos registrados: intervienen directamente en el cálculo.'
      },
      {
        q: '¿Está garantizada una rentabilidad?',
        a: 'No, es un cálculo a partir de los datos registrados, no una promesa.'
      }
    ],
    keywords: ['rentabilidad bruta', 'rentabilidad neta', 'neta-neta', 'rentabilidad', 'alquiler anual']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.valorisations',
    kind: 'section',
    title: 'Historial de valoraciones',
    summary:
      'La lista de las sucesivas estimaciones del inmueble: fecha, valor estimado y método. Esta pestaña solo aparece si existe al menos una estimación.',
    howToRead: {
      columns: [
        { key: 'valuatedAt', label: 'Fecha', description: 'La fecha de la estimación.' },
        { key: 'estimatedValue', label: 'Valor estimado', description: 'El valor estimado en esa fecha, en FCFA.' },
        { key: 'method', label: 'Método', description: 'Manual, Estimación de mercado o Peritaje.' }
      ]
    },
    faq: [
      { q: '¿Qué estimación se tiene en cuenta?', a: 'La más reciente, que aparece en la tarjeta «Valoración».' },
      {
        q: '¿Qué significa «Peritaje»?',
        a: 'El valor procede de un peritaje, no de una estimación manual ni de mercado.'
      },
      { q: '¿Se puede añadir una estimación?', a: 'Aquí no: solo la agencia puede hacerlo.' }
    ],
    keywords: ['historial', 'valoración', 'peritaje', 'estimación']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.emprunts',
    kind: 'section',
    title: 'Préstamos',
    summary:
      'Los préstamos vinculados al inmueble: prestamista, capital, capital pendiente, tasa, cuota mensual, fechas y estado. Visible si su agencia ha activado los préstamos.',
    howToRead: {
      columns: [
        { key: 'lender', label: 'Prestamista', description: 'La entidad que concedió el préstamo.' },
        { key: 'capitalAmount', label: 'Capital prestado', description: 'La cantidad prestada al inicio.' },
        { key: 'remainingCapital', label: 'Capital pendiente', description: 'Lo que queda por devolver.' },
        { key: 'interestRate', label: 'Tasa', description: 'El tipo de interés, en porcentaje.' },
        { key: 'monthlyPayment', label: 'Cuota mensual', description: 'El importe que se devuelve cada mes.' },
        { key: 'startDate', label: 'Inicio', description: 'La fecha de inicio del préstamo.' },
        { key: 'endDate', label: 'Fin', description: 'La fecha de finalización prevista.' },
        { key: 'status', label: 'Estado', description: 'Activo, Cerrado o En mora.' }
      ],
      statuses: [
        { value: 'ACTIVE', label: 'Activo', description: 'El préstamo se está devolviendo.' },
        { value: 'CLOSED', label: 'Cerrado', description: 'El préstamo está liquidado o finalizado.' },
        { value: 'DEFAULTED', label: 'En mora', description: 'El préstamo presenta impagos.' }
      ],
      notes: ['Las tarjetas de totales solo cuentan los préstamos «Activo».']
    },
    faq: [
      {
        q: 'La pestaña dice «No hay préstamos registrados».',
        a: 'La agencia no ha introducido ningún préstamo para este inmueble.'
      },
      {
        q: '¿Dónde veo el total de todos mis inmuebles?',
        a: 'En «Mi patrimonio», tarjeta «Capital pendiente».'
      },
      {
        q: '¿La agencia cobra las cuotas mensuales?',
        a: 'La pantalla no lo dice: solo deja constancia de los datos del préstamo.'
      }
    ],
    keywords: ['préstamo', 'crédito', 'cuota mensual', 'capital pendiente', 'banco']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.travaux',
    kind: 'section',
    title: 'Obras',
    summary:
      'Los programas de obras del inmueble: concepto, estado, fechas y costes estimado y real. Visible si su agencia ha activado las obras.',
    howToRead: {
      columns: [
        { key: 'title', label: 'Obras', description: 'El concepto del programa.' },
        { key: 'status', label: 'Estado', description: 'Previsto, En curso, Finalizado o Cancelado.' },
        {
          key: 'plannedDate',
          label: 'Fecha prevista',
          description: 'Cuándo están previstas las obras; un guion (—) si se desconoce.'
        },
        {
          key: 'completedDate',
          label: 'Fecha de fin',
          description: 'Cuándo finalizaron; un guion (—) si están en curso.'
        },
        {
          key: 'estimatedCost',
          label: 'Coste estimado',
          description: 'El presupuesto previsto, en FCFA, o «Sin especificar».'
        },
        { key: 'actualCost', label: 'Coste real', description: 'El coste final, en FCFA, o «Sin especificar».' }
      ],
      statuses: [
        { value: 'PLANNED', label: 'Previsto', description: 'Las obras están planificadas.' },
        { value: 'IN_PROGRESS', label: 'En curso', description: 'Las obras han comenzado.' },
        { value: 'COMPLETED', label: 'Finalizado', description: 'Las obras han terminado.' },
        { value: 'CANCELLED', label: 'Cancelado', description: 'Las obras se han abandonado.' }
      ]
    },
    steps: [
      { title: 'Buscar', detail: 'Escriba un concepto en la búsqueda.' },
      { title: 'Filtrar', detail: 'Filtre por Estado.' }
    ],
    faq: [
      {
        q: '¿Por qué el coste real figura como «Sin especificar»?',
        a: 'Las obras no han terminado o la agencia todavía no ha introducido el coste final.'
      },
      {
        q: '¿Estas obras son los tickets de Mantenimiento?',
        a: 'No: son programas de obras del patrimonio, distintos de los tickets de la pantalla «Mantenimiento».'
      },
      {
        q: 'La pestaña dice «No hay ningún programa de obras».',
        a: 'No hay ningún programa registrado para este inmueble.'
      }
    ],
    related: [{ label: 'Mantenimiento', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['obras', 'reforma', 'obra', 'coste estimado', 'coste real']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.documents',
    kind: 'section',
    title: 'Documentos del inmueble',
    summary:
      'Los documentos del inmueble: título de propiedad, planos, seguros, etc. Cada documento se puede descargar si su agencia ha activado los documentos.',
    howToRead: {
      notes: [
        'Cada fila muestra el nombre del archivo, su tipo, la fecha en que se añadió y, si la tiene, su fecha de caducidad.',
        'Tipos posibles: Título de propiedad, Resolución de concesión definitiva (ACD), Escritura notarial, Licencia de obras, Plano, Diagnóstico técnico, Seguro, Documento fiscal, Mandato, Acta de la junta, Presupuesto de la comunidad, Contrato de la comunidad, Reglamento de copropiedad, Otro.'
      ]
    },
    steps: [
      { title: 'Buscar', detail: 'Escriba un nombre de archivo o un tipo.' },
      { title: 'Descargar', detail: 'Haga clic en «Descargar».' }
    ],
    consequences: ['La descarga guarda el archivo en su dispositivo y no modifica nada.'],
    faq: [
      {
        q: '¿Dónde están mis recibos y contratos de alquiler?',
        a: 'En la pantalla «Documentos» del menú: son documentos de alquiler.'
      },
      {
        q: '¿Qué significa «Caduca el»?',
        a: 'La fecha a partir de la cual el documento deja de ser válido, por ejemplo un seguro.'
      },
      { q: 'No puedo añadir ningún documento.', a: 'Es normal: los documentos los añade la agencia.' }
    ],
    related: [{ label: 'Documentos de alquiler', helpId: 'portails.proprietaire.documents' }],
    keywords: ['documentos', 'título de propiedad', 'acd', 'seguro', 'plano', 'mandato']
  }
];

export default entries;
