import type { HelpEntry } from '../../../types';

/** Zona «locataire» del módulo «portails» (es): el portal del inquilino. */
const entries: HelpEntry[] = [
  // ---------------------------------------------------------------- Inicio
  {
    id: 'portails.locataire.accueil',
    kind: 'page',
    title: 'Inicio del portal del inquilino',
    summary:
      'Su panel de inquilino: su contrato de alquiler, sus retrasos, su próximo vencimiento, su depósito de garantía, sus últimos pagos y sus solicitudes por incidencias. Es la pantalla de partida para saber en qué situación se encuentra.',
    purpose:
      'El portal le permite seguir su alquiler sin llamar a la agencia: cuánto debe, cuándo, qué ha pagado ya y en qué punto están sus solicitudes de reparación. Las cifras proceden de la agencia que gestiona su contrato.',
    steps: [
      {
        title: 'Mirar los retrasos',
        detail: 'La tarjeta «Retraso de las cuotas» cuenta las cuotas sin saldar cuya fecha ya ha pasado.'
      },
      {
        title: 'Localizar el próximo vencimiento',
        detail:
          'La tarjeta «Próximo vencimiento» muestra la cuota sin saldar más antigua, con su saldo pendiente y su fecha.'
      },
      {
        title: 'Pagar',
        detail:
          'Abra «Pagar» en el menú. El botón «Pagar en línea» de esa pantalla solo aparece si su agencia ha activado el pago en línea y le queda un importe pendiente.'
      },
      {
        title: 'Comprobar sus pagos',
        detail: 'Los 5 últimos pagos completados figuran en «Pagos recientes».'
      }
    ],
    consequences: [
      'Esta pantalla es de solo lectura: nada de lo que haga en ella modifica su contrato ni sus pagos.',
      'Si tiene varios contratos activos, la tarjeta «Sus contratos» indica el saldo y los retrasos de cada uno, y las cifras de las demás tarjetas suman el conjunto.'
    ],
    faq: [
      {
        q: '¿Por qué no aparece el botón «Pagar en línea»?',
        a: 'Solo aparece si su agencia ha activado el pago en línea y le queda un importe por pagar. Si no, utilice la pantalla «Pagar» para ver los datos de pago de la agencia y declarar su pago.'
      },
      {
        q: '¿Qué significa el importe de «Próximo vencimiento»?',
        a: 'Es lo que queda por pagar de la cuota sin saldar más antigua. Si ya ha abonado una parte, la línea «Saldo pendiente» indica la suma ya pagada sobre el total.'
      },
      {
        q: 'Un pago que acabo de hacer no se ve. ¿Es normal?',
        a: 'Sí, mientras la agencia no lo haya registrado. Un pago declarado permanece como «Pendiente de aprobación» en la pantalla «Pagar» y no cambia su saldo antes de la aprobación.'
      }
    ],
    related: [
      { label: 'Pagar o declarar un pago', helpId: 'portails.locataire.paiements' },
      { label: 'Mi contrato de alquiler', helpId: 'portails.locataire.bail' },
      { label: 'Comunicar una incidencia', helpId: 'portails.locataire.incidents' }
    ],
    keywords: ['panel', 'inicio', 'saldo', 'retraso', 'alquiler', 'vencimiento', 'cuota', 'inquilino', 'portal'],
    tour: {
      autoStart: true,
      steps: [
        {
          target: 'locataire-retard',
          title: 'Sus retrasos',
          description:
            'Esta cifra cuenta sus cuotas sin saldar cuya fecha ya ha pasado. Vale 0 cuando está al corriente.'
        },
        {
          target: 'locataire-prochaine-echeance',
          title: 'La próxima cuota por pagar',
          description:
            'Esta es la cuota sin saldar más antigua, con su saldo pendiente. Para pagarla, abra «Pagar» en el menú.'
        },
        {
          target: 'locataire-paiements-recents',
          title: 'Comprobar el resultado',
          description: 'Una vez confirmado el pago, aparece en esta lista de sus 5 últimos pagos.'
        }
      ]
    }
  },
  {
    id: 'portails.locataire.accueil.indicateurs',
    kind: 'section',
    title: 'Indicadores de la pantalla de inicio',
    summary:
      'Tres tarjetas resumen su situación: las cuotas vencidas, el próximo vencimiento y su depósito de garantía.',
    howToRead: {
      notes: [
        'Retraso de las cuotas: número de cuotas sin saldar cuya fecha ya ha pasado. La cifra se pone en rojo en cuanto hay una.',
        'Próximo vencimiento: la cuota sin saldar más antigua (pendiente de vencer, pagada en parte o vencida). El importe mostrado es el saldo pendiente, seguido de la fecha y del período. Cuando una parte ya está pagada, una línea «Saldo pendiente» indica la suma pagada sobre el total.',
        'Depósito de garantía: el importe ya abonado, seguido del importe total esperado (por ejemplo, 300.000 FCFA / 450.000 FCFA). «Depósito realizado» aparece cuando está completo; «Ningún depósito configurado» si su contrato no prevé ningún depósito.',
        'Si ya no quedan cuotas por pagar, la tarjeta «Próximo vencimiento» muestra 0 y «No hay cuotas próximas».'
      ]
    },
    faq: [
      {
        q: '¿Por qué una cuota que aún no ha vencido puede contar como «Vencido»?',
        a: 'No cuenta: solo se consideran vencidas las cuotas cuya fecha ya ha pasado. Una cuota que aún no ha vencido aparece únicamente en «Próximo vencimiento».'
      },
      {
        q: '¿Dónde veo el detalle de mi depósito de garantía?',
        a: 'La pantalla «Depósito de garantía» del portal muestra el importe abonado, retenido y reembolsado, así como el historial de movimientos.'
      },
      {
        q: '¿Este importe incluye los gastos?',
        a: 'El saldo pendiente corresponde a la cuota completa tal como la ha establecido la agencia: alquiler, gastos y posibles cargos. Abra «Detalles» en la pantalla «Pagar» para ver su composición.'
      }
    ],
    related: [
      { label: 'Detalle del depósito de garantía', helpId: 'portails.locataire.caution' },
      { label: 'Cuotas y pagos', helpId: 'portails.locataire.paiements.echeances' }
    ],
    keywords: ['retraso', 'próximo vencimiento', 'depósito de garantía', 'fianza', 'saldo pendiente']
  },
  {
    id: 'portails.locataire.accueil.bail',
    kind: 'section',
    title: 'Información del contrato (inicio)',
    summary:
      'Un recordatorio de su contrato de alquiler: la dirección del inmueble, el alquiler mensual, los gastos, las fechas de inicio y de fin y el estado.',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: 'Activo', description: 'Su contrato está en vigor.' },
        { value: 'DRAFT', label: 'Borrador', description: 'El contrato está preparado, pero aún no está en vigor.' },
        { value: 'SUSPENDED', label: 'Suspendido', description: 'La agencia ha dejado el contrato en pausa.' },
        { value: 'ENDED', label: 'Finalizado', description: 'El contrato ha llegado a su término.' },
        { value: 'CANCELED', label: 'Cancelado', description: 'El contrato ha sido anulado.' }
      ],
      notes: [
        '«Sin definir» en lugar de la fecha de fin significa que su contrato no tiene ninguna fecha de fin registrada.',
        'Si tiene varios contratos activos, encima aparece una tarjeta «Sus contratos» con el número, la dirección, el saldo y el número de cuotas vencidas de cada uno.'
      ]
    },
    faq: [
      {
        q: '¿Dónde veo todas las condiciones de mi contrato?',
        a: 'Abra «Mi contrato de alquiler» en el menú: allí encontrará el número, las partes, el depósito, la frecuencia de facturación y sus documentos.'
      },
      {
        q: 'Un dato es erróneo. ¿Qué hago?',
        a: 'No puede corregirlo usted mismo: póngase en contacto con su agencia, que gestiona los datos de su contrato.'
      },
      {
        q: '¿Qué quiere decir «Suspendido»?',
        a: 'La agencia ha dejado su contrato en pausa. Puede reactivarlo o darlo por finalizado; consulte con ella.'
      }
    ],
    related: [{ label: 'Mi contrato de alquiler', helpId: 'portails.locataire.bail' }],
    keywords: ['contrato', 'alquiler', 'dirección', 'alquiler mensual', 'gastos', 'estado del contrato']
  },
  {
    id: 'portails.locataire.accueil.paiements',
    kind: 'section',
    title: 'Pagos recientes',
    summary: 'La lista de sus 5 últimos pagos completados, con el importe, el método de pago y la fecha.',
    howToRead: {
      notes: [
        'Aquí solo aparecen los pagos registrados como completados; un pago declarado pero aún no aprobado por la agencia no figura.',
        'El método se indica junto al importe: Efectivo, Transferencia bancaria, Cheque, Mobile Money, Adeudo domiciliado, Tarjeta u Otro.',
        'Para ver el historial completo, abra la pantalla «Pagar», pestaña «Historial de pagos».'
      ]
    },
    faq: [
      {
        q: 'He pagado, pero mi pago no aparece.',
        a: 'Si lo ha declarado, está pendiente de la aprobación de la agencia. Lo encontrará en «Mis declaraciones», en la pantalla «Pagar».'
      },
      {
        q: '¿Por qué solo 5 pagos?',
        a: 'Esta pantalla solo muestra los cinco más recientes. El historial completo está en la pantalla «Pagar».'
      },
      {
        q: '¿Dónde encuentro mi recibo?',
        a: 'Los documentos que la agencia ha emitido para su contrato están en la tarjeta «Documentos» de la pantalla «Mi contrato de alquiler».'
      }
    ],
    related: [{ label: 'Historial de pagos', helpId: 'portails.locataire.paiements.historique' }],
    keywords: ['pagos recientes', 'últimos pagos', 'historial']
  },
  {
    id: 'portails.locataire.accueil.maintenance',
    kind: 'section',
    title: 'Resumen de mantenimiento',
    summary: 'El número de sus solicitudes por incidencias, en total y según su avance.',
    howToRead: {
      notes: [
        'Total: todas sus solicitudes, incluidas las canceladas.',
        'Abiertos: las solicitudes con el estado «Declarado», de las que aún no se ha hecho cargo nadie.',
        'En curso: las solicitudes con el estado «En curso» o «Asignado».',
        'Resueltos: las solicitudes con el estado «Resuelto».'
      ]
    },
    faq: [
      {
        q: '¿Cómo creo una solicitud?',
        a: 'Abra «Incidencias» en el menú y, después, «Nueva solicitud».'
      },
      {
        q: '¿Por qué Total es mayor que la suma de los otros tres?',
        a: 'Las solicitudes con el estado «Cancelado» se cuentan en el total, pero en ninguna de las otras tres casillas.'
      },
      {
        q: '¿Dónde hago el seguimiento de una solicitud concreta?',
        a: 'En la pantalla «Incidencias»: «Detalles» abre la ficha con los comentarios de la agencia.'
      }
    ],
    related: [{ label: 'Incidencias', helpId: 'portails.locataire.incidents' }],
    keywords: ['mantenimiento', 'incidencia', 'reparación', 'ticket', 'avería']
  },

  // ---------------------------------------------------------------- Mi contrato de alquiler
  {
    id: 'portails.locataire.bail',
    kind: 'page',
    title: 'Mi contrato de alquiler',
    summary:
      'Toda la información de su contrato de alquiler: el inmueble, las fechas, los importes, las personas implicadas y sus documentos.',
    purpose:
      'Esta pantalla recoge lo que la agencia ha registrado sobre su contrato. Puede volver a consultarlo en cualquier momento y descargar sus documentos (contrato, recibos de alquiler y otros recibos).',
    steps: [
      {
        title: 'Elegir el contrato',
        detail:
          'Si tiene varios contratos activos, un selector en la parte superior de la pantalla permite pasar de uno a otro.'
      },
      {
        title: 'Leer la información',
        detail:
          'La tarjeta «Información del contrato» indica el número, la dirección, las fechas, el alquiler, los gastos y el depósito de garantía.'
      },
      {
        title: 'Ver las personas',
        detail:
          'Las tarjetas «Inquilino principal», «Propietario» y «Coinquilinos» recuerdan quién está implicado en el contrato.'
      },
      {
        title: 'Descargar un documento',
        detail: 'En la tarjeta «Documentos», haga clic en «Descargar» a la derecha del documento que quiera.'
      }
    ],
    consequences: [
      'Esta pantalla es de solo lectura: no puede modificar nada. Para corregir un dato, póngase en contacto con su agencia.',
      'Un documento cuyo botón «Descargar» está atenuado no tiene ningún archivo disponible por el momento.'
    ],
    faq: [
      {
        q: 'Quiero cambiar un dato de mi contrato.',
        a: 'Solo la agencia puede modificar un contrato. Póngase en contacto con ella.'
      },
      {
        q: '¿Qué significa «Sin definir» en la fecha de fin?',
        a: 'Su contrato no tiene registrada ninguna fecha de fin.'
      },
      {
        q: 'No veo la tarjeta «Propietario» ni «Coinquilinos».',
        a: 'Estas tarjetas solo aparecen si la agencia ha registrado un propietario o coinquilinos en su contrato.'
      }
    ],
    related: [
      { label: 'Sus documentos', helpId: 'portails.locataire.bail.documents' },
      { label: 'Depósito de garantía', helpId: 'portails.locataire.caution' }
    ],
    keywords: [
      'contrato de alquiler',
      'contrato',
      'arrendamiento',
      'alquiler',
      'dirección',
      'propietario',
      'coinquilino'
    ]
  },
  {
    id: 'portails.locataire.bail.informations',
    kind: 'section',
    title: 'Información del contrato',
    summary:
      'Los datos de su contrato: número, dirección, estado, fechas, alquiler, gastos, depósito y ritmo de facturación.',
    howToRead: {
      notes: [
        'Número de contrato y Nombre del contrato: el nombre solo aparece si está indicado.',
        'Estado: Activo, Borrador, Suspendido, Finalizado o Cancelado.',
        'Fecha de entrada: un guion (-) significa que no hay ninguna fecha registrada.',
        'Alquiler mensual, Gastos y Depósito de garantía: importes en FCFA tal como se fijaron en el contrato.',
        'Frecuencia de facturación: Mensual, Trimestral, Semestral o Anual.',
        'Día de vencimiento: el día del mes en que vencen sus cuotas, por ejemplo «El 5 de cada mes».'
      ]
    },
    faq: [
      {
        q: '¿El alquiler mostrado incluye los gastos?',
        a: 'No: el alquiler mensual y los gastos son dos líneas separadas. El detalle de cada cuota se ve en la pantalla «Pagar» con «Detalles».'
      },
      {
        q: '¿Por qué no aparece el selector de contrato?',
        a: 'Solo aparece si tiene varios contratos activos.'
      },
      {
        q: '¿Quién puede modificar estos datos?',
        a: 'Únicamente la agencia.'
      }
    ],
    related: [{ label: 'Mi contrato de alquiler', helpId: 'portails.locataire.bail' }],
    keywords: [
      'número de contrato',
      'fecha de fin',
      'día de vencimiento',
      'frecuencia de facturación',
      'depósito de garantía'
    ]
  },
  {
    id: 'portails.locataire.bail.parties',
    kind: 'section',
    title: 'Inquilino, propietario y coinquilinos',
    summary:
      'Las personas vinculadas a su contrato: el inquilino principal, el propietario y los posibles coinquilinos, con su dirección de correo electrónico.',
    howToRead: {
      notes: [
        'Inquilino principal: la persona a cuyo nombre está el contrato. Un «Sin especificar» significa que falta su nombre en el expediente.',
        'Propietario: solo se muestra si la agencia lo ha registrado en el contrato.',
        'Coinquilinos: solo se muestran si los hay.'
      ]
    },
    faq: [
      {
        q: '¿Cómo añado un coinquilino?',
        a: 'No puede hacerlo desde el portal: diríjase a su agencia.'
      },
      {
        q: 'Mi nombre está mal escrito.',
        a: 'Póngase en contacto con la agencia para que corrija su ficha.'
      },
      {
        q: '¿Por qué se ve el correo electrónico del propietario?',
        a: 'El correo registrado en su cuenta se muestra tal cual en esta tarjeta, junto con su nombre.'
      }
    ],
    related: [{ label: 'Mi contrato de alquiler', helpId: 'portails.locataire.bail' }],
    keywords: ['coinquilino', 'propietario', 'inquilino principal', 'arrendador']
  },
  {
    id: 'portails.locataire.bail.documents',
    kind: 'section',
    title: 'Documentos del contrato de alquiler',
    summary:
      'Los documentos de su contrato, clasificados por tipo, con su fecha de emisión y un botón para descargarlos.',
    howToRead: {
      notes: [
        'Tipos posibles: Contrato de alquiler, Anexo, Recibo de alquiler, Recibo liberatorio, Recibo de depósito, Extracto, Otro. El número junto al tipo es la cantidad de documentos.',
        'Sin título ni número, un documento se llama «Documento» seguido de un código corto.',
        '«Fecha no disponible» significa que la agencia no ha indicado ninguna fecha de emisión.',
        'Los documentos anulados por la agencia no se muestran.'
      ]
    },
    steps: [
      {
        title: 'Descargar',
        detail: 'Haga clic en «Descargar» a la derecha del documento; el archivo se guarda en su dispositivo.'
      }
    ],
    faq: [
      {
        q: 'El botón «Descargar» está atenuado.',
        a: 'Por ahora no hay ningún archivo disponible para este documento. Póngase en contacto con su agencia.'
      },
      {
        q: 'No encuentro mi recibo.',
        a: 'Aparece aquí cuando la agencia lo ha emitido para su contrato. Si falta, pídaselo a la agencia.'
      },
      {
        q: '¿Se puede buscar un documento?',
        a: 'Sí, en la pantalla «Documentos» del portal hay una búsqueda por nombre, número o tipo.'
      }
    ],
    related: [{ label: 'Pantalla Documentos', helpId: 'portails.locataire.documents' }],
    keywords: ['recibo', 'recibo de alquiler', 'contrato de alquiler', 'anexo', 'descargar']
  },

  // ---------------------------------------------------------------- Pagar
  {
    id: 'portails.locataire.paiements',
    kind: 'page',
    title: 'Pagos y cuotas',
    summary:
      'La pantalla donde sigue sus cuotas de alquiler, paga en línea si su agencia lo ofrece, declara un pago ya realizado y consulta su historial y su extracto.',
    purpose:
      'Una cuota es una suma que hay que pagar en una fecha concreta (alquiler, gastos, cargos). Aquí ve lo que está pagado, adeudado o vencido, y avisa a la agencia cuando ha pagado.',
    steps: [
      {
        title: 'Ver cómo pagar',
        detail: 'Si la agencia lo ha configurado, la tarjeta «Pagar a la agencia» indica sus datos de pago.'
      },
      {
        title: 'Elegir su forma de pagar',
        detail:
          'En línea: marque las cuotas y después «Pagar en línea» (si está disponible). Fuera de línea: pague por su cuenta y después haga clic en «Declarar un pago».'
      },
      {
        title: 'Seguir sus cuotas',
        detail:
          'La pestaña «Vencimientos» enumera cada período con su estado; «Detalles» abre la composición de la cuota.'
      },
      {
        title: 'Seguir sus declaraciones',
        detail: '«Mis declaraciones» muestra si la agencia ha aprobado, rechazado o aún no ha tratado cada declaración.'
      },
      {
        title: 'Revisar sus pagos',
        detail: 'Las pestañas «Historial de pagos» y «Mi extracto» conservan el rastro de todo lo que se ha pagado.'
      }
    ],
    consequences: [
      'El botón «Pagar» de una línea no cobra nada: abre el formulario para declarar un pago que usted ya ha enviado.',
      'Una declaración no es un pago aprobado: su saldo solo cambia tras la aprobación de la agencia.',
      'El pago en línea le envía a la página de pago segura del operador y después le devuelve a esta pantalla, donde un aviso sigue la confirmación.'
    ],
    faq: [
      {
        q: '¿Qué diferencia hay entre «Pagar en línea» y «Declarar un pago»?',
        a: 'Con «Pagar en línea», paga en la página segura que propone la agencia. Con «Declarar un pago», ya ha pagado por otro medio (Mobile Money, efectivo, cheque, transferencia) y se lo comunica a la agencia.'
      },
      {
        q: '¿Por qué no puedo marcar una cuota?',
        a: 'Solo se pueden marcar las cuotas «Adeudado», «Vencido» o «Parcial» con un saldo por pagar, y todas deben pertenecer al mismo contrato.'
      },
      {
        q: 'Mi pago ha salido, pero mi saldo no ha cambiado.',
        a: 'En una declaración es normal: la agencia debe comprobarla primero. En un pago en línea, espere la confirmación que muestra el aviso.'
      },
      {
        q: 'No tengo el botón «Pagar en línea».',
        a: 'Su agencia no lo ha activado. Pague con los datos indicados por la agencia y después declare su pago.'
      }
    ],
    related: [
      { label: 'Lista de cuotas', helpId: 'portails.locataire.paiements.echeances' },
      { label: 'Declarar un pago', helpId: 'portails.locataire.paiements.declaration' },
      { label: 'Mis declaraciones', helpId: 'portails.locataire.paiements.declarations' },
      { label: 'Inicio del portal', to: '/tenant' }
    ],
    keywords: [
      'pagar',
      'pago',
      'alquiler',
      'cuota',
      'vencimiento',
      'mobile money',
      'orange money',
      'wave',
      'mtn',
      'moov',
      'declarar',
      'extracto'
    ],
    tour: {
      autoStart: false,
      steps: [
        {
          target: 'paiements-declarer',
          title: 'Declarar un pago',
          description:
            'Después de pagar por Mobile Money, en efectivo, con cheque o por transferencia, este botón abre el formulario para avisar a la agencia.'
        },
        {
          target: 'paiements-tableau',
          title: 'Sus cuotas',
          description:
            'Cada línea es una cuota. «Pagar» abre la declaración de esa cuota y «Detalles» muestra su composición.'
        },
        {
          target: 'paiements-en-ligne',
          title: 'Pagar en línea',
          description:
            'Marque en la tabla una o varias cuotas del mismo contrato: el total aparece aquí y, después, «Pagar en línea» abre la página de pago.'
        },
        {
          target: 'paiements-declarations',
          title: 'Seguir sus declaraciones',
          description:
            'Despliegue esta sección para ver si la agencia ha aprobado su declaración y para cancelarla mientras esté pendiente.'
        }
      ]
    }
  },
  {
    id: 'portails.locataire.paiements.payer-agence',
    kind: 'section',
    title: 'Pagar a la agencia',
    summary:
      'Los datos de pago de la agencia (entidad, alias, nombre del beneficiario), con los pasos para pagar desde su aplicación.',
    purpose:
      'Esta tarjeta solo aparece si la agencia ha registrado al menos una cuenta receptora activa. ImmoTopia no genera ningún código QR ni rellena ningún importe en su lugar.',
    howToRead: {
      notes: [
        'Entidad: el nombre del banco o del operador; «Para escanear con» enumera las aplicaciones que leen el código QR, si lo hay.',
        'Alias que debe introducir: lo que escribe en su aplicación. «Copiar el alias» se lo copia.',
        'Nombre esperado del beneficiario: el nombre que debe aparecer antes de que confirme. Si es distinto, no pague.',
        'Concepto sugerido para copiar: por lo general, «Alquiler» seguido del período de su cuota sin saldar más antigua; «Copiar el concepto» lo copia.'
      ]
    },
    steps: [
      { title: 'Abrir su aplicación', detail: 'Abra su aplicación de pago o de su banco.' },
      { title: 'Escanear o escribir', detail: 'Escanee el código QR o introduzca el alias.' },
      { title: 'Introducir el importe', detail: 'Introduzca usted mismo el importe que va a pagar.' },
      {
        title: 'Comprobar el nombre',
        detail: 'El nombre mostrado debe coincidir con el nombre esperado del beneficiario.'
      },
      {
        title: 'Confirmar y declarar',
        detail: 'Confirme el pago y después haga clic en «He pagado: declarar mi pago» para avisar a la agencia.'
      }
    ],
    consequences: [
      'Un pago instantáneo es irrevocable: no se puede anular.',
      'Pagar aquí no abona el importe en su cuenta automáticamente: la agencia debe registrar su pago, por eso hay que declararlo.'
    ],
    faq: [
      {
        q: '¿Por qué no se muestra esta tarjeta?',
        a: 'La agencia no ha registrado ninguna cuenta receptora activa o la lectura ha fallado. Póngase en contacto con la agencia para conocer sus datos de pago.'
      },
      {
        q: '¿El importe viene ya rellenado?',
        a: 'No, usted introduce el importe en su aplicación.'
      },
      {
        q: 'El nombre mostrado no es el esperado.',
        a: 'No pague. Compruebe el alias y después pida confirmación a la agencia.'
      }
    ],
    related: [{ label: 'Declarar un pago', helpId: 'portails.locataire.paiements.declaration' }],
    keywords: ['alias', 'qr', 'datos de pago', 'beneficiario', 'concepto', 'copiar']
  },
  {
    id: 'portails.locataire.paiements.indicateurs',
    kind: 'section',
    title: 'Indicadores de las cuotas',
    summary: 'Cuatro cifras resumen sus cuotas: el total, las pagadas, las pendientes y las vencidas.',
    howToRead: {
      notes: [
        'Total de cuotas: todas sus cuotas facturadas, incluidas las ya pagadas.',
        'Pagadas: las cuotas totalmente saldadas.',
        'Pendiente: las cuotas cuya fecha aún no ha pasado (incluidas las pagadas en parte).',
        'Vencido: las cuotas sin saldar cuya fecha ya ha pasado (incluidas las pagadas en parte).',
        'Una cuota que aún está en borrador (no facturada todavía) o cancelada no se cuenta en ningún sitio; un borrador cuya fecha ha pasado cuenta como vencido.',
        'Estas cifras se muestran en la pestaña «Vencimientos».'
      ]
    },
    faq: [
      {
        q: '¿Por qué la suma de las tres últimas no coincide con el total?',
        a: 'Las cifras cuentan cuotas, no importes, y una cuota solo entra en una de las tres casillas Pagadas, Pendiente o Vencido.'
      },
      {
        q: '¿Estas cifras tienen en cuenta mis filtros?',
        a: 'No, se refieren a todas sus cuotas, sea cual sea el filtro aplicado a la tabla.'
      },
      {
        q: '¿Dónde veo los importes?',
        a: 'En la tabla «Lista de cuotas»: columnas Importe total, Pagado y Saldo.'
      }
    ],
    related: [{ label: 'Lista de cuotas', helpId: 'portails.locataire.paiements.echeances' }],
    keywords: ['total de cuotas', 'pagadas', 'pendiente', 'vencido']
  },
  {
    id: 'portails.locataire.paiements.declarations',
    kind: 'section',
    title: 'Mis declaraciones',
    summary:
      'La lista de los pagos que ha declarado a la agencia, con su estado. Mientras una declaración esté pendiente, puede cancelarla.',
    purpose:
      'Declarar un pago comunica a la agencia que ha pagado fuera de línea. La agencia lo comprueba y después lo aprueba o lo rechaza. La sección se abre sola si hay una declaración pendiente.',
    howToRead: {
      statuses: [
        {
          value: 'PENDING',
          label: 'Pendiente de aprobación',
          description: 'La agencia aún no ha tratado la declaración. Su saldo no cambia antes de su decisión.'
        },
        {
          value: 'APPROVED',
          label: 'Validada',
          description: 'La agencia ha aceptado el pago. Si ha corregido el importe, «Importe retenido» lo indica.'
        },
        {
          value: 'REJECTED',
          label: 'Rechazada',
          description: 'La agencia ha rechazado la declaración; se muestran el motivo y un posible comentario.'
        },
        { value: 'CANCELED', label: 'Cancelada', description: 'Usted ha cancelado la declaración.' }
      ],
      notes: [
        'Motivos de rechazo posibles: Pago no localizado, Importe que no coincide, Referencia ya utilizada, Número de recepción erróneo, Otro.',
        'Cada tarjeta indica el importe, la fecha y la hora del pago, la referencia, el número de recepción utilizado y la cuota correspondiente.',
        'El filtro «Filtrar por estado» permite ver solo las declaraciones pendientes, aprobadas, rechazadas o canceladas; la lista se pagina de 10 en 10.'
      ]
    },
    steps: [
      { title: 'Abrir la sección', detail: 'Haga clic en «Mis declaraciones» para desplegarla.' },
      {
        title: 'Filtrar',
        detail: 'Elija un estado en la lista desplegable si busca una declaración concreta.'
      },
      {
        title: 'Cancelar si es necesario',
        detail: 'En una declaración pendiente, haga clic en «Cancelar la declaración» y confirme.'
      }
    ],
    consequences: [
      'La cancelación solo es posible mientras la declaración esté pendiente; después, ya no hay nada que hacer por su parte.',
      'Cancelar no elimina la línea: sigue visible con el estado «Cancelada».',
      'Mientras haya una declaración pendiente sobre una cuota, se rechaza el pago en línea de esa cuota, para evitar un pago doble.'
    ],
    faq: [
      {
        q: '¿Cuánto tarda la agencia en aprobarla?',
        a: 'Depende de la agencia: la aplicación no garantiza ningún plazo.'
      },
      {
        q: 'Mi declaración ha sido rechazada. ¿Qué hago?',
        a: 'Lea el motivo, corrija si es necesario (importe, referencia) y vuelva a declarar, o póngase en contacto con la agencia.'
      },
      {
        q: '¿Por qué el importe retenido es distinto del mío?',
        a: 'La agencia ha podido corregir el importe al aprobar. La línea «Importe retenido» indica la suma que se ha tenido en cuenta.'
      }
    ],
    related: [{ label: 'Declarar un pago', helpId: 'portails.locataire.paiements.declaration' }],
    keywords: ['declaración', 'aprobación', 'cancelar', 'rechazada', 'pendiente']
  },
  {
    id: 'portails.locataire.paiements.paiement-en-ligne',
    kind: 'section',
    title: 'Pagar en línea',
    summary:
      'Marque las cuotas que quiere pagar, compruebe el total y después haga clic en «Pagar en línea» para pagar en la página segura del operador de pago.',
    purpose:
      'Este bloque solo aparece si su agencia ha activado el pago en línea. Está encima de la tabla de la pestaña «Vencimientos».',
    steps: [
      {
        title: 'Marcar las cuotas',
        detail: 'Marque una o varias líneas que quiera pagar. Deben ser del mismo contrato.'
      },
      {
        title: 'Comprobar el total',
        detail: '«Total a pagar» y el número de cuotas seleccionadas se actualizan.'
      },
      { title: 'Pagar', detail: 'Haga clic en «Pagar en línea»: se le envía a la página de pago.' },
      {
        title: 'Volver a la pantalla',
        detail: 'A su regreso, un aviso sigue la confirmación durante 1 minuto como máximo.'
      }
    ],
    howToRead: {
      statuses: [
        { value: 'SUCCESS', label: 'Pago confirmado.', description: 'El pago está registrado.' },
        {
          value: 'PENDING',
          label: 'Confirmando…',
          description:
            'El operador aún no ha respondido; la pantalla lo comprueba cada 3 segundos durante 1 minuto como máximo y después deja el pago pendiente de confirmación.'
        },
        {
          value: 'REVIEW',
          label: 'En verificación por la agencia.',
          description: 'La agencia debe revisar este pago.'
        },
        {
          value: 'FAILED',
          label: 'El pago ha fallado.',
          description: 'El motivo aparece en el aviso cuando el operador lo facilita.'
        },
        {
          value: 'CANCELED',
          label: 'El pago se ha cancelado.',
          description: 'Ha cancelado en la página de pago.'
        },
        { value: 'EXPIRED', label: 'El plazo de pago ha vencido.', description: 'Hay que volver a iniciar el pago.' }
      ],
      notes: [
        '«Modo de demostración» indica una prueba: no se carga dinero real.',
        'Si la agencia ha previsto gastos a su cargo, una mención indica que pueden sumarse al importe gastos del agregador de pagos.',
        'El número de cuotas por pago está limitado; un mensaje lo indica cuando se alcanza el límite.'
      ]
    },
    consequences: [
      'Sale de ImmoTopia hacia la página del operador de pago; después regresa a esta pantalla.',
      'Si ya hay un pago en línea en curso desde hace menos de 15 minutos sobre alguna de sus cuotas, se le dirige a ese pago en lugar de crear un segundo.',
      'Una declaración de pago pendiente sobre la misma cuota bloquea el pago en línea: cancélela en «Mis declaraciones» o espere la decisión de la agencia.'
    ],
    faq: [
      {
        q: 'El botón «Pagar en línea» sigue atenuado.',
        a: 'No hay ninguna cuota marcada. Marque al menos una línea que se pueda pagar.'
      },
      {
        q: '¿Puedo pagar juntas cuotas de contratos distintos?',
        a: 'No: una vez marcada una cuota, las de otro contrato quedan atenuadas.'
      },
      {
        q: 'Mi pago muestra «Confirmando…» durante mucho tiempo.',
        a: 'Aparecerá automáticamente en su historial en cuanto se confirme. No tiene que hacer nada más.'
      }
    ],
    related: [{ label: 'Lista de cuotas', helpId: 'portails.locataire.paiements.echeances' }],
    keywords: ['pagar en línea', 'tarjeta', 'paysecurehub', 'pago en línea', 'gastos']
  },
  {
    id: 'portails.locataire.paiements.echeances',
    kind: 'table',
    title: 'Lista de cuotas',
    summary:
      'Cada línea es una cuota de su contrato: su período, su fecha, su importe, lo que ha pagado, lo que queda y su estado.',
    howToRead: {
      columns: [
        { key: 'period', label: 'Período', description: 'El mes o el período que cubre la cuota.' },
        {
          key: 'leaseNumber',
          label: 'Contrato de alquiler',
          description:
            'Número del contrato correspondiente. Esta columna solo aparece si tiene varios contratos activos.'
        },
        { key: 'dueDate', label: 'Fecha de vencimiento', description: 'La fecha límite de pago.' },
        {
          key: 'amount',
          label: 'Importe total',
          description: 'El total de la cuota en FCFA: alquiler, gastos y posibles cargos.'
        },
        { key: 'paid', label: 'Pagado', description: 'La suma ya pagada de esta cuota.' },
        {
          key: 'balance',
          label: 'Saldo',
          description: 'Lo que queda por pagar. En rojo mientras quede un importe y en verde cuando todo está pagado.'
        },
        {
          key: 'status',
          label: 'Estado',
          description:
            'La situación de la cuota. Se añade una etiqueta «Declaración pendiente de aprobación» si ha declarado un pago en esta línea.'
        },
        {
          key: 'actions',
          label: 'Acciones',
          description:
            '«Pagar» abre la declaración de pago (solo si la cuota se puede pagar); «Detalles» abre su composición.'
        }
      ],
      statuses: [
        { value: 'PAID', label: 'Pagado', description: 'La cuota está totalmente saldada.' },
        { value: 'DUE', label: 'Adeudado', description: 'Está por pagar y su fecha no ha pasado.' },
        { value: 'OVERDUE', label: 'Vencido', description: 'Su fecha ha pasado y no está saldada.' },
        { value: 'PARTIAL', label: 'Parcial', description: 'Se ha pagado una parte y queda un saldo.' },
        { value: 'DRAFT', label: 'Borrador', description: 'Aún no facturada: no se puede pagar.' },
        { value: 'CANCELED', label: 'Cancelado', description: 'La cuota está anulada.' }
      ],
      notes: [
        'La búsqueda abarca el período y la etiqueta; los filtros son Estado y Fecha de vencimiento. Los criterios quedan recogidos en la dirección de la página.',
        'El botón «Exportar» genera un archivo con todas las cuotas que corresponden a sus filtros, no solo la página mostrada.',
        'Cuando el pago en línea está disponible, aparece una casilla al principio de la línea en las cuotas que se pueden pagar.'
      ]
    },
    steps: [
      { title: 'Encontrar una cuota', detail: 'Utilice la búsqueda o los filtros Estado y Fecha de vencimiento.' },
      {
        title: 'Ver su composición',
        detail: 'Haga clic en «Detalles» para ver el alquiler, los gastos, las penalizaciones y los pagos recibidos.'
      },
      {
        title: 'Comunicar un pago',
        detail: 'Haga clic en «Pagar» en la línea para declarar un pago ya realizado.'
      }
    ],
    consequences: [
      '«Pagar» no cobra nada: abre un formulario de declaración que la agencia deberá aprobar.',
      'Consultar o filtrar no modifica nada en su expediente.'
    ],
    faq: [
      {
        q: '¿Por qué algunas líneas no tienen el botón «Pagar»?',
        a: 'Solo aparece en las cuotas «Adeudado», «Vencido» o «Parcial» con un saldo por pagar.'
      },
      {
        q: '¿Qué significa «Declaración pendiente de aprobación»?',
        a: 'Ha declarado un pago de esta cuota y la agencia aún no lo ha tratado. El saldo no cambia antes de su decisión.'
      },
      {
        q: '¿Por qué aparece una cuota en «Borrador»?',
        a: 'La agencia la ha preparado, pero aún no la ha facturado. No se puede pagar; mientras su fecha no haya pasado, no se cuenta en los indicadores.'
      }
    ],
    related: [
      { label: 'Detalle de una cuota', helpId: 'portails.locataire.paiements.detail-echeance' },
      { label: 'Declarar un pago', helpId: 'portails.locataire.paiements.declaration' }
    ],
    keywords: ['cuota', 'alquiler', 'saldo', 'estado', 'pagar', 'detalles', 'exportar']
  },
  {
    id: 'portails.locataire.paiements.historique',
    kind: 'table',
    title: 'Historial de pagos',
    summary:
      'La lista de sus pagos y de sus declaraciones no aprobadas, de la más reciente a la más antigua, con lo que se ha asignado a sus cuotas.',
    howToRead: {
      columns: [
        {
          key: 'date',
          label: 'Fecha',
          description: 'La fecha del pago; «(declaración)» indica una declaración que todavía no es un pago registrado.'
        },
        { key: 'amount', label: 'Importe', description: 'El importe en FCFA.' },
        {
          key: 'method',
          label: 'Método',
          description:
            'Efectivo, Transferencia bancaria, Mobile Money, Adeudo domiciliado, Cheque, Tarjeta bancaria u Otro.'
        },
        {
          key: 'reference',
          label: 'Referencia',
          description: 'La referencia de la transacción, si la hay; si no, un guion (-).'
        },
        {
          key: 'status',
          label: 'Estado',
          description:
            'Completado correctamente, Pendiente, Rechazada, Fallido o Cancelado. En una declaración rechazada, el motivo aparece debajo.'
        },
        { key: 'allocated', label: 'Asignado', description: 'La parte del pago ya asignada a sus cuotas.' },
        {
          key: 'unallocated',
          label: 'No asignado',
          description: 'La parte aún no asignada a ninguna cuota; un importe se muestra en naranja.'
        }
      ],
      statuses: [
        { value: 'SUCCESS', label: 'Completado correctamente', description: 'Pago registrado por la agencia.' },
        { value: 'PENDING', label: 'Pendiente', description: 'Declaración aún sin tratar.' },
        { value: 'REJECTED', label: 'Rechazada', description: 'Declaración rechazada por la agencia.' },
        { value: 'FAILED', label: 'Fallido', description: 'Pago que no ha llegado a completarse.' },
        { value: 'CANCELED', label: 'Cancelado', description: 'Declaración que usted ha cancelado.' }
      ],
      notes: [
        'Despliegue una línea con la flecha de la izquierda para ver a qué cuotas se ha asignado el pago; una línea sin asignación no se puede desplegar.',
        'Las declaraciones aprobadas no se repiten: las sustituye el pago correspondiente.',
        'Debajo de la tabla, «Total pagado (todos los pagos)» suma todos sus pagos completados, con filtros o sin ellos.',
        'La búsqueda abarca la referencia y las notas; los filtros son Método de pago y Fecha. El botón «Exportar» extrae toda la lista filtrada.'
      ]
    },
    faq: [
      {
        q: '¿Qué quiere decir «No asignado»?',
        a: 'El pago se ha recibido, pero aún no se ha imputado por completo a una cuota. La agencia se encarga de ello.'
      },
      {
        q: '¿Por qué veo aquí mis declaraciones?',
        a: 'Para que conserve el rastro de lo que ha comunicado mientras no estén aprobadas.'
      },
      {
        q: '¿Dónde encuentro mi justificante de pago?',
        a: 'Los recibos emitidos por la agencia están en «Mi contrato de alquiler», tarjeta «Documentos».'
      }
    ],
    related: [{ label: 'Mis declaraciones', helpId: 'portails.locataire.paiements.declarations' }],
    keywords: ['historial', 'pagos', 'referencia', 'asignado', 'total pagado']
  },
  {
    id: 'portails.locataire.paiements.releve',
    kind: 'table',
    title: 'Mi extracto',
    summary:
      'Su cuenta de cliente en solo lectura: todo lo que se le ha facturado y todo lo que ha pagado, con el saldo después de cada línea.',
    purpose:
      'Es el mismo documento que utiliza la agencia para su cuenta. No permite ninguna acción ni impresión y solo muestra su cuenta.',
    howToRead: {
      columns: [
        { key: 'date', label: 'Fecha', description: 'La fecha del movimiento.' },
        {
          key: 'nature',
          label: 'Clase',
          description:
            'El tipo de movimiento: Alquiler, Pago, Anticipo recibido, Anticipo imputado, Penalización, Condonación, Ajuste, Saldo inicial o Anulación.'
        },
        { key: 'libelle', label: 'Etiqueta', description: 'El texto del movimiento.' },
        { key: 'facture', label: 'Facturado', description: 'El importe que esta línea pone a su cargo.' },
        { key: 'regle', label: 'Liquidado', description: 'El importe que ha pagado con esta línea.' },
        { key: 'solde', label: 'Saldo posterior', description: 'El saldo de su cuenta una vez aplicada esta línea.' }
      ],
      notes: [
        'En la parte superior, una tarjeta indica la cuenta, el «Saldo de apertura» y el «Saldo de cierre».',
        'La búsqueda abarca la etiqueta y la clase; los filtros son Clase y Fecha. «Exportar» extrae la lista.',
        'Si su perfil no está vinculado a una cuenta de inquilino, la pantalla muestra «Ninguna cuenta vinculada»; si no hay nada que mostrar, «No hay movimientos registrados».'
      ]
    },
    faq: [
      {
        q: '¿Qué quiere decir «Anticipo imputado»?',
        a: 'Un anticipo que usted había abonado se ha utilizado para pagar una cuota.'
      },
      {
        q: '¿Puedo corregir una línea?',
        a: 'No, el extracto es de solo lectura. Póngase en contacto con la agencia si detecta un error.'
      },
      {
        q: '¿Por qué aparece un ajuste?',
        a: 'A veces la agencia corrige una cuenta (condonación, corrección). Cada corrección se ve en su propia línea.'
      }
    ],
    related: [{ label: 'Historial de pagos', helpId: 'portails.locataire.paiements.historique' }],
    keywords: ['extracto', 'cuenta', 'saldo', 'facturado', 'liquidado', 'anticipo']
  },
  {
    id: 'portails.locataire.paiements.detail-echeance',
    kind: 'section',
    title: 'Detalles de la cuota',
    summary:
      'La ventana que se abre con «Detalles»: la composición de la cuota, sus datos, sus posibles penalizaciones y los pagos recibidos.',
    howToRead: {
      notes: [
        'Información financiera: Alquiler, Gastos de servicios, Otros gastos, Penalizaciones, Total adeudado, Importe pagado y Saldo pendiente.',
        'Información: período (mes/año), fecha de vencimiento, estado, número de contrato y dirección del inmueble.',
        'Detalle de los conceptos: cada línea de la cuota (Alquiler, Gastos de servicios, Consumos, Conservación, Gastos de gestión del expediente, Otros gastos) con su importe y un total.',
        'Penalizaciones aplicadas: importe, días de atraso y fecha de aplicación; esta tabla solo aparece si las hay.',
        'Historial de pagos: los pagos recibidos para esta cuota, con la parte asignada; si no, «No hay pagos registrados para esta cuota».'
      ]
    },
    faq: [
      {
        q: '¿Por qué el total es superior a mi alquiler?',
        a: 'El total incluye los gastos de servicios, los posibles cargos y, en su caso, las penalizaciones por demora.'
      },
      {
        q: '¿De dónde vienen las penalizaciones?',
        a: 'Las aplica la agencia en caso de retraso, según las reglas de su contrato. Se indican los días de atraso y la fecha de aplicación.'
      },
      {
        q: 'Mi pago no figura en la ventana.',
        a: 'Solo aparecen los pagos registrados por la agencia y asignados a esta cuota.'
      }
    ],
    related: [{ label: 'Lista de cuotas', helpId: 'portails.locataire.paiements.echeances' }],
    keywords: ['detalles', 'penalización', 'composición', 'alquiler', 'gastos']
  },
  {
    id: 'portails.locataire.paiements.declaration',
    kind: 'section',
    title: 'Declarar un pago',
    summary:
      'El formulario para comunicar a la agencia un pago que ya ha hecho (Mobile Money, efectivo, cheque, transferencia, tarjeta...). No realiza ningún pago.',
    purpose:
      'Este formulario se abre desde «Declarar un pago», desde «Pagar» en una línea de cuota (en ese caso, la cuota y el saldo pendiente vienen ya rellenados) o desde «He pagado: declarar mi pago».',
    steps: [
      {
        title: 'Elegir el contrato',
        detail: 'Solo si tiene varios contratos y no parte de una cuota.'
      },
      {
        title: 'Elegir el modo de pago',
        detail:
          'La lista solo propone los modos que acepta su agencia. Mobile Money aparece en primer lugar cuando está permitido.'
      },
      {
        title: 'Mobile Money: indicar la transferencia',
        detail:
          'Elija el número de recepción de la agencia que ha utilizado, el operador, su número (opcional) y la referencia de la transacción recibida por SMS.'
      },
      {
        title: 'Introducir el importe y la fecha',
        detail:
          'Importe entero en FCFA, fecha y hora del pago. La fecha no puede ser futura ni tener más de 90 días de antigüedad.'
      },
      {
        title: 'Adjuntar la captura',
        detail:
          'Imagen JPEG, PNG, WebP o PDF de 5 MB como máximo. Es obligatoria si su agencia la exige. Si la lectura automática está disponible, el formulario se rellena solo y usted conserva el control de cada campo.'
      },
      { title: 'Añadir una nota', detail: 'Opcional, 500 caracteres como máximo.' },
      { title: 'Enviar', detail: 'Haga clic en «Declarar el pago».' }
    ],
    consequences: [
      'La declaración se crea como «Pendiente de aprobación»: su saldo no cambia antes de la decisión de la agencia.',
      'La agencia recibe un aviso por correo electrónico si tiene activada esa notificación.',
      'La referencia de una transacción de Mobile Money solo se puede declarar una vez; una referencia ya utilizada se rechaza.',
      'Si ya existe un pago muy parecido, un mensaje le avisa de que la agencia lo comprobará.',
      'Puede cancelar la declaración mientras esté pendiente, desde «Mis declaraciones».'
    ],
    faq: [
      {
        q: 'El formulario dice que la declaración no está activada.',
        a: 'Su agencia no ha activado la declaración de pagos o no ha indicado ningún número de recepción: póngase en contacto con ella.'
      },
      {
        q: '¿Qué importe puedo declarar?',
        a: 'Un importe entero en FCFA, positivo, que no supere el límite de su agencia (5.000.000 FCFA de forma predeterminada). Para un pago parcial, modifique el importe propuesto.'
      },
      {
        q: 'La referencia se rechaza.',
        a: 'Debe tener entre 4 y 40 caracteres (letras, cifras, punto, guion). Si ya se ha declarado, compruébela o consulte «Mis declaraciones».'
      },
      {
        q: 'La lectura automática ha fallado.',
        a: 'No impide continuar: rellene usted mismo los campos.'
      }
    ],
    permissions: {
      note: 'La declaración solo está disponible si su agencia la ha activado y, en el caso de Mobile Money, ha registrado al menos un número de recepción.'
    },
    related: [
      { label: 'Números de recepción de Mobile Money', helpId: 'portails.locataire.paiements.numeros-reception' },
      { label: 'Mis declaraciones', helpId: 'portails.locataire.paiements.declarations' }
    ],
    keywords: [
      'declarar',
      'declaración',
      'mobile money',
      'referencia',
      'captura',
      'comprobante',
      'orange money',
      'wave',
      'mtn',
      'moov'
    ]
  },
  {
    id: 'portails.locataire.paiements.numeros-reception',
    kind: 'section',
    title: 'Números para pagar con mobile money',
    summary:
      'Los números de Mobile Money de la agencia a los que debe enviar su transferencia, con una posible instrucción de la agencia.',
    howToRead: {
      notes: [
        'Cada número indica el operador (Orange Money, MTN MoMo, Moov Money, Wave u Otro operador) y, si la agencia la ha indicado, una etiqueta.',
        '«Copiar el número» copia el número en su formato de 10 cifras.',
        '«Instrucción de la agencia» es un texto libre de la agencia, que se muestra tal cual.'
      ]
    },
    steps: [
      { title: 'Hacer la transferencia', detail: 'Desde su teléfono, envíe el importe a uno de estos números.' },
      { title: 'Anotar la referencia', detail: 'Conserve la referencia de la transacción recibida por SMS.' },
      { title: 'Declarar', detail: 'Después, rellene el formulario que aparece debajo con el número utilizado.' }
    ],
    consequences: [
      'Este bloque no inicia ningún pago: solo le facilita los números.',
      'ImmoTopia no puede recuperar una transferencia de Mobile Money enviada a un número equivocado.'
    ],
    faq: [
      {
        q: 'No veo ningún número.',
        a: 'La agencia no ha registrado ningún número de recepción activo: póngase en contacto con ella o pague de otra forma.'
      },
      {
        q: '¿Qué número elijo?',
        a: 'Cualquiera, siempre que después indique en el formulario el que ha utilizado realmente.'
      },
      {
        q: 'He enviado el dinero a un número equivocado.',
        a: 'Póngase en contacto de inmediato con su operador y con su agencia.'
      }
    ],
    related: [{ label: 'Declarar un pago', helpId: 'portails.locataire.paiements.declaration' }],
    keywords: ['número', 'mobile money', 'orange money', 'wave', 'mtn', 'moov', 'recepción']
  },

  // ---------------------------------------------------------------- Depósito de garantía
  {
    id: 'portails.locataire.caution',
    kind: 'page',
    title: 'Depósito de garantía',
    summary:
      'El seguimiento de su depósito de garantía (fianza): el importe esperado, lo que se ha abonado, retenido, reembolsado o confiscado, y el historial de cada movimiento.',
    purpose:
      'El depósito de garantía es una suma que se abona al inicio del contrato para cubrir posibles impagos o daños. Esta pantalla le permite comprobar lo que conserva la agencia y lo que ha ocurrido.',
    steps: [
      {
        title: 'Elegir el contrato',
        detail:
          'Si tiene varios contratos activos, un selector en la parte superior de la pantalla elige aquel cuyo depósito quiere ver.'
      },
      {
        title: 'Leer las cifras',
        detail: 'Las cuatro tarjetas indican el importe objetivo, cobrado, retenido y disponible.'
      },
      {
        title: 'Ver el detalle',
        detail: 'La tarjeta «Detalles del depósito» recoge también los importes reembolsado y confiscado.'
      },
      {
        title: 'Revisar los movimientos',
        detail: 'La tabla «Historial de movimientos» enumera cada abono, retención, reembolso o ajuste.'
      }
    ],
    consequences: [
      'Esta pantalla es de solo lectura: los movimientos los registra la agencia.',
      'Si su contrato no tiene ningún depósito registrado, la pantalla muestra «No se encontró ningún depósito de garantía».'
    ],
    faq: [
      {
        q: '¿Qué quiere decir «Importe disponible»?',
        a: 'Es lo que la agencia aún conserva: el importe cobrado menos lo que se ha reembolsado y lo que se ha confiscado.'
      },
      {
        q: '¿Qué diferencia hay entre «Retenido» y «Confiscado»?',
        a: 'Una suma retenida se aparta a la espera de una decisión; una suma confiscada se descuenta definitivamente del depósito.'
      },
      {
        q: '¿Cuándo me devolverán el depósito?',
        a: 'La agencia decide y registra los reembolsos; la aplicación no indica ninguna fecha.'
      }
    ],
    related: [
      { label: 'Historial de movimientos', helpId: 'portails.locataire.caution.mouvements' },
      { label: 'Mi contrato de alquiler', helpId: 'portails.locataire.bail' }
    ],
    keywords: ['fianza', 'depósito de garantía', 'reembolso', 'retención', 'garantía']
  },
  {
    id: 'portails.locataire.caution.indicateurs',
    kind: 'section',
    title: 'Importes del depósito',
    summary: 'Cuatro tarjetas: el importe objetivo, el importe cobrado, el importe retenido y el importe disponible.',
    howToRead: {
      notes: [
        'Importe objetivo: el depósito esperado según su contrato.',
        'Importe cobrado: lo que ya se ha abonado y registrado.',
        'Importe retenido: la parte que la agencia ha apartado (retenciones aún no liberadas).',
        'Importe disponible: lo cobrado, menos lo reembolsado y menos lo confiscado. Se pone en rojo al llegar a cero.'
      ]
    },
    faq: [
      {
        q: 'El importe cobrado es inferior al importe objetivo.',
        a: 'Queda por abonar una parte del depósito. Consulte con la agencia cómo pagarla.'
      },
      {
        q: '¿El importe retenido se descuenta del disponible?',
        a: 'No: el disponible solo resta lo reembolsado o confiscado. Una retención es una suma apartada, no un descuento todavía.'
      },
      {
        q: '¿Dónde veo los importes reembolsado y confiscado?',
        a: 'En la tarjeta «Detalles del depósito».'
      }
    ],
    related: [{ label: 'Detalles del depósito', helpId: 'portails.locataire.caution.details' }],
    keywords: ['importe objetivo', 'cobrado', 'retenido', 'disponible']
  },
  {
    id: 'portails.locataire.caution.details',
    kind: 'section',
    title: 'Detalles del depósito',
    summary:
      'El resumen completo de su depósito: contrato, moneda y todos los importes, incluidos el reembolsado y el confiscado.',
    howToRead: {
      notes: [
        'Número de contrato y Nombre del contrato (solo se muestra si existe), Moneda.',
        'Importe objetivo, cobrado, retenido, reembolsado, confiscado y disponible, en FCFA (o en la moneda del contrato).',
        'Reembolsado: lo que se le ha devuelto. Confiscado: lo que la agencia ha descontado definitivamente.'
      ]
    },
    faq: [
      {
        q: '¿Por qué se ha confiscado una suma?',
        a: 'La nota del movimiento, en el historial, suele indicar la razón. Si no, pida aclaraciones a la agencia.'
      },
      {
        q: '¿Puedo impugnar un importe?',
        a: 'La aplicación no permite impugnaciones: diríjase a la agencia con la información de esta pantalla.'
      },
      {
        q: '¿Qué contiene «Moneda»?',
        a: 'La moneda en la que se lleva el depósito, en principio el FCFA.'
      }
    ],
    related: [{ label: 'Historial de movimientos', helpId: 'portails.locataire.caution.mouvements' }],
    keywords: ['reembolsado', 'confiscado', 'moneda', 'detalles']
  },
  {
    id: 'portails.locataire.caution.mouvements',
    kind: 'table',
    title: 'Historial de movimientos del depósito',
    summary:
      'Cada línea es un movimiento de su depósito de garantía: abono, retención, liberación, reembolso, retención definitiva o ajuste.',
    howToRead: {
      columns: [
        {
          key: 'date',
          label: 'Fecha',
          description: 'Fecha y hora del movimiento; haga clic en el encabezado para ordenar.'
        },
        { key: 'type', label: 'Tipo', description: 'El tipo de movimiento (véanse los tipos más abajo).' },
        {
          key: 'amount',
          label: 'Importe',
          description:
            'El importe precedido de + (verde) en un abono o un ajuste, o de - (rojo) en los demás movimientos. Se puede ordenar.'
        },
        {
          key: 'payment',
          label: 'Pago asociado',
          description: 'El método y el importe del pago vinculado al movimiento, o un guion (-).'
        },
        {
          key: 'installment',
          label: 'Cuota asociada',
          description: 'El período de la cuota vinculada, o un guion (-).'
        },
        { key: 'note', label: 'Nota', description: 'El comentario de la agencia, o un guion (-).' }
      ],
      statuses: [
        { value: 'COLLECT', label: 'Cobro', description: 'Un abono al depósito.' },
        { value: 'HOLD', label: 'Retención', description: 'Una suma apartada por la agencia.' },
        { value: 'RELEASE', label: 'Liberación', description: 'Una retención levantada.' },
        { value: 'REFUND', label: 'Reembolso', description: 'Una suma devuelta al inquilino.' },
        {
          value: 'FORFEIT',
          label: 'Retención definitiva',
          description: 'Una suma descontada definitivamente por la agencia.'
        },
        { value: 'ADJUSTMENT', label: 'Ajuste', description: 'Una corrección del importe cobrado.' }
      ],
      notes: [
        'La búsqueda abarca la nota, el pago y la cuota; los filtros son Tipo y Fecha.',
        'El botón «Exportar» extrae todos los movimientos, con los importes con signo.'
      ]
    },
    faq: [
      {
        q: '¿Por qué un ajuste aparece con el signo +?',
        a: 'La pantalla trata los ajustes como incorporaciones al depósito. La nota de la línea explica la corrección.'
      },
      {
        q: 'No veo ningún movimiento.',
        a: 'La pantalla muestra «No hay movimientos registrados» mientras la agencia no haya introducido ninguno.'
      },
      {
        q: '¿Qué quiere decir la columna «Pago asociado»?',
        a: 'Muestra el pago que ha alimentado el depósito, cuando lo hay.'
      }
    ],
    related: [{ label: 'Importes del depósito', helpId: 'portails.locataire.caution.indicateurs' }],
    keywords: ['movimiento', 'cobro', 'retención', 'reembolso', 'confiscación', 'ajuste']
  },

  // ---------------------------------------------------------------- Incidencias
  {
    id: 'portails.locataire.incidents',
    kind: 'page',
    title: 'Incidencias y mantenimiento',
    summary:
      'La pantalla para comunicar un problema en su vivienda (fuga, avería, climatización...) y seguir cómo lo trata la agencia.',
    purpose:
      'Cada solicitud se convierte en un «ticket» del que se encarga la agencia. Usted lo sigue por su estado y se comunica con ella mediante comentarios.',
    steps: [
      {
        title: 'Elegir el contrato',
        detail: 'Si tiene varios contratos activos, elija el de la vivienda afectada antes de crear la solicitud.'
      },
      { title: 'Crear una solicitud', detail: 'Haga clic en «Nueva solicitud» y rellene el formulario.' },
      {
        title: 'Seguir la lista',
        detail:
          'La tabla «Lista de tickets» indica el estado de cada solicitud; filtre por estado, prioridad o categoría.'
      },
      {
        title: 'Abrir una solicitud',
        detail: '«Detalles» muestra la ficha, las fotos y los comentarios; puede añadir un comentario.'
      }
    ],
    consequences: [
      'Al crear una solicitud, se registra de inmediato; la agencia recibe un aviso por correo electrónico si tiene activada esa notificación.',
      'Puede recibir un correo electrónico cuando cambie el estado de su solicitud.',
      'Una solicitud no se puede modificar ni eliminar desde el portal: para corregirla, añada un comentario.'
    ],
    faq: [
      {
        q: '¿Qué prioridad elijo?',
        a: 'Baja, Media, Alta o Urgente. La prioridad predeterminada es Media; reserve Urgente para los casos graves (fuga importante, corte total de electricidad).'
      },
      {
        q: '¿Cómo corrijo mi solicitud?',
        a: 'Abra «Detalles» y añada un comentario. Las solicitudes no se pueden modificar desde el portal.'
      },
      {
        q: '¿Quién ve mis solicitudes?',
        a: 'Usted y la agencia. Usted solo ve las solicitudes de su propio contrato.'
      },
      {
        q: '¿Qué significa «Asignado»?',
        a: 'La agencia ha encargado la solicitud a un proveedor de servicios; en las cifras cuenta como «En curso».'
      }
    ],
    related: [
      { label: 'Nueva solicitud', helpId: 'portails.locataire.incidents.nouvelle-demande' },
      { label: 'Lista de tickets', helpId: 'portails.locataire.incidents.liste' }
    ],
    keywords: [
      'incidencia',
      'avería',
      'fuga',
      'reparación',
      'mantenimiento',
      'ticket',
      'fontanería',
      'electricidad',
      'climatización'
    ]
  },
  {
    id: 'portails.locataire.incidents.indicateurs',
    kind: 'section',
    title: 'Indicadores de mantenimiento',
    summary: 'Cuatro tarjetas cuentan sus solicitudes: el total, las abiertas, las que están en curso y las resueltas.',
    howToRead: {
      notes: [
        'Total de tickets: todas sus solicitudes, incluidas las canceladas.',
        'Abiertos: estado «Declarado».',
        'En curso: estado «En curso» o «Asignado».',
        'Resueltos: estado «Resuelto».',
        'Estas cifras no tienen en cuenta los filtros de la tabla: se refieren a todas sus solicitudes (del contrato elegido si tiene varios).'
      ]
    },
    faq: [
      {
        q: '¿Por qué el total no coincide con la suma de los otros tres?',
        a: 'Las solicitudes con el estado «Cancelado» solo se cuentan en el total.'
      },
      {
        q: '¿Las cifras siguen mi filtro?',
        a: 'No, son las mismas sea cual sea el filtro.'
      },
      {
        q: '¿Cómo hago bajar «Abiertos»?',
        a: 'Este contador baja cuando la agencia se hace cargo de la solicitud: es ella quien cambia el estado.'
      }
    ],
    related: [{ label: 'Lista de tickets', helpId: 'portails.locataire.incidents.liste' }],
    keywords: ['total de tickets', 'abiertos', 'en curso', 'resueltos']
  },
  {
    id: 'portails.locataire.incidents.liste',
    kind: 'table',
    title: 'Lista de tickets',
    summary:
      'Cada línea es una de sus solicitudes de mantenimiento, con su categoría, su prioridad, su estado y su fecha de creación.',
    howToRead: {
      columns: [
        { key: 'title', label: 'Título', description: 'El título que ha dado a la solicitud.' },
        { key: 'category', label: 'Categoría', description: 'Fontanería, Electricidad, Climatización u Otro.' },
        { key: 'priority', label: 'Prioridad', description: 'Baja, Media, Alta o Urgente.' },
        { key: 'status', label: 'Estado', description: 'La situación del tratamiento de la solicitud.' },
        { key: 'created_at', label: 'Fecha de creación', description: 'Fecha y hora de creación.' },
        { key: 'actions', label: 'Acciones', description: '«Detalles» abre la ficha de la solicitud.' }
      ],
      statuses: [
        {
          value: 'DECLARED',
          label: 'Declarado',
          description: 'Su solicitud está registrada; la agencia aún no se ha hecho cargo de ella.'
        },
        {
          value: 'ASSIGNED',
          label: 'Asignado',
          description: 'La agencia la ha encargado a un proveedor de servicios.'
        },
        { value: 'IN_PROGRESS', label: 'En curso', description: 'La solicitud se está tratando.' },
        { value: 'RESOLVED', label: 'Resuelto', description: 'El problema está solucionado.' },
        { value: 'CANCELED', label: 'Cancelado', description: 'La solicitud está anulada.' }
      ],
      notes: [
        'La búsqueda abarca el título y la descripción; los filtros son Estado, Prioridad y Categoría.',
        'Las solicitudes más recientes aparecen arriba.',
        '«Exportar» extrae todas las solicitudes que corresponden a sus filtros.'
      ]
    },
    faq: [
      {
        q: '¿Por qué mi solicitud sigue como «Declarado»?',
        a: 'La agencia aún no la ha tratado. Añada un comentario en «Detalles» para recordárselo.'
      },
      {
        q: '¿Dónde veo las fotos que he adjuntado?',
        a: 'En «Detalles», sección «Archivos adjuntos».'
      },
      {
        q: '¿Puedo cancelar una solicitud?',
        a: 'Desde el portal no: pídaselo a la agencia mediante un comentario.'
      }
    ],
    related: [{ label: 'Detalle de un ticket', helpId: 'portails.locataire.incidents.detail' }],
    keywords: ['tickets', 'solicitudes', 'estado', 'prioridad', 'categoría']
  },
  {
    id: 'portails.locataire.incidents.nouvelle-demande',
    kind: 'section',
    title: 'Nueva solicitud de mantenimiento',
    summary: 'El formulario para comunicar un problema en su vivienda, con una descripción y fotos.',
    steps: [
      { title: 'Poner un título', detail: 'Obligatorio, por ejemplo «Fuga de agua en el cuarto de baño».' },
      { title: 'Elegir la categoría', detail: 'Obligatorio: Fontanería, Electricidad, Climatización u Otro.' },
      { title: 'Elegir la prioridad', detail: 'Baja, Media (predeterminada), Alta o Urgente.' },
      { title: 'Describir el problema', detail: 'Obligatorio: descríbalo con detalle.' },
      {
        title: 'Precisar el lugar',
        detail: 'Opcional, 500 caracteres como máximo (por ejemplo, «Dormitorio principal, lado de la ventana»).'
      },
      { title: 'Añadir fotos', detail: 'Solo imágenes, 10 archivos como máximo y 5 MB cada uno.' },
      { title: 'Crear el ticket', detail: 'Haga clic en «Crear el ticket».' }
    ],
    consequences: [
      'La solicitud se crea enseguida; aparece en la lista con el estado «Declarado».',
      'La agencia recibe un aviso por correo electrónico si tiene activada esa notificación.',
      'Si tiene varios contratos, la solicitud se vincula al contrato elegido en la parte superior de la pantalla.'
    ],
    faq: [
      {
        q: '¿Por qué se rechaza mi foto?',
        a: 'Solo se aceptan imágenes y cada una debe pesar menos de 5 MB.'
      },
      {
        q: '¿Puedo enviar un documento PDF?',
        a: 'No, solo imágenes.'
      },
      {
        q: '¿Puedo modificar la solicitud después de enviarla?',
        a: 'No: añada un comentario en «Detalles».'
      }
    ],
    related: [{ label: 'Lista de tickets', helpId: 'portails.locataire.incidents.liste' }],
    keywords: ['nueva solicitud', 'crear un ticket', 'fotos', 'prioridad', 'categoría']
  },
  {
    id: 'portails.locataire.incidents.detail',
    kind: 'section',
    title: 'Detalle de un ticket',
    summary:
      'La ficha de una solicitud: su estado, su descripción, sus fotos y los comentarios intercambiados con la agencia.',
    howToRead: {
      notes: [
        'Arriba: Estado, Prioridad, Categoría, Fecha de creación, Inmueble, Descripción y, si existen, Detalles de ubicación.',
        'Archivos adjuntos: sus fotos, que se pueden descargar; la sección solo aparece si las hay.',
        'Comentarios: el título indica cuántos hay. Un comentario de la agencia lleva el nombre del gestor o «Gestor»; el suyo lleva su nombre o «Inquilino».'
      ]
    },
    steps: [
      { title: 'Leer los comentarios', detail: 'Los intercambios se muestran del más antiguo al más reciente.' },
      { title: 'Escribir', detail: 'Escriba su mensaje en «Añada un comentario...».' },
      {
        title: 'Enviar',
        detail: 'Haga clic en «Añadir un comentario»; el botón sigue atenuado mientras el campo esté vacío.'
      }
    ],
    consequences: [
      'Un comentario enviado ya no se puede modificar ni eliminar desde el portal.',
      'La lista y los contadores se actualizan después del envío.'
    ],
    faq: [
      {
        q: '¿La agencia verá mi comentario?',
        a: 'Sí, se añade al ticket que sigue la agencia.'
      },
      {
        q: '¿Puedo añadir una foto más tarde?',
        a: 'Desde esta ventana no: las fotos se adjuntan al crear la solicitud.'
      },
      {
        q: 'Mi comentario contiene un error.',
        a: 'Envíe un nuevo comentario para corregirlo.'
      }
    ],
    related: [{ label: 'Lista de tickets', helpId: 'portails.locataire.incidents.liste' }],
    keywords: ['comentario', 'ticket', 'archivos adjuntos', 'fotos']
  },

  // ---------------------------------------------------------------- Documentos
  {
    id: 'portails.locataire.documents',
    kind: 'page',
    title: 'Documentos de alquiler',
    summary:
      'Todos los documentos emitidos para su contrato (contrato, anexos, recibos de alquiler, recibos de depósito, extractos), clasificados por tipo y descargables.',
    purpose:
      'Aquí encuentra los documentos que la agencia ha elaborado para sus contratos. Son útiles para acreditar su domicilio o sus pagos.',
    steps: [
      {
        title: 'Buscar',
        detail: 'Escriba un nombre, un número o un tipo en el campo de búsqueda (solo se muestra si hay documentos).'
      },
      { title: 'Localizar el tipo', detail: 'Cada tarjeta agrupa un tipo de documento e indica cuántos hay.' },
      { title: 'Descargar', detail: 'Haga clic en «Descargar» a la derecha del documento que quiera.' }
    ],
    consequences: [
      'La pantalla es de solo lectura: no puede añadir ni eliminar documentos.',
      'Los documentos anulados por la agencia no se muestran.'
    ],
    faq: [
      {
        q: 'No encuentro mi recibo.',
        a: 'Aparece aquí cuando la agencia lo ha emitido. Si no, pídaselo a la agencia.'
      },
      {
        q: 'El botón «Descargar» está atenuado.',
        a: 'Por ahora, el documento no tiene ningún archivo disponible.'
      },
      {
        q: '¿Qué quiere decir «Definitivo» o «Borrador»?',
        a: '«Definitivo» es un documento final; «Borrador» es un documento que la agencia aún no ha dado por cerrado.'
      }
    ],
    related: [{ label: 'Mi contrato de alquiler', helpId: 'portails.locataire.bail' }],
    keywords: ['documentos', 'recibo', 'contrato', 'anexo', 'justificante', 'descargar']
  },
  {
    id: 'portails.locataire.documents.liste',
    kind: 'section',
    title: 'Documentos por tipo',
    summary: 'Una tarjeta por tipo de documento, con la lista de sus documentos, su estado y su fecha de emisión.',
    howToRead: {
      statuses: [
        { value: 'DRAFT', label: 'Borrador', description: 'El documento aún no es definitivo.' },
        { value: 'FINAL', label: 'Definitivo', description: 'El documento es definitivo.' },
        { value: 'VOID', label: 'Cancelado', description: 'Documento anulado: no se muestra en el portal.' }
      ],
      notes: [
        'Tipos: Contrato de alquiler, Anexo, Recibo de alquiler, Recibo liberatorio, Recibo de depósito, Extracto, Otro. El número junto al título es la cantidad de documentos de ese tipo.',
        'Un documento sin título ni número se llama «Documento» seguido de un código corto.',
        'La búsqueda abarca el nombre, el número y el tipo. Si nada coincide, aparece «Ningún resultado», con una forma de borrar la búsqueda.'
      ]
    },
    faq: [
      {
        q: '¿Por qué ha desaparecido la búsqueda?',
        a: 'Solo se muestra cuando hay al menos un documento.'
      },
      {
        q: '¿El archivo tiene siempre el mismo formato?',
        a: 'No: el archivo se guarda en su formato original (por ejemplo, PDF o Word).'
      },
      {
        q: 'Mi documento aparece dos veces.',
        a: 'Puede tratarse de dos documentos distintos (por ejemplo, un recibo y su duplicado). Compruebe su número y su fecha.'
      }
    ],
    related: [
      { label: 'Documentos de la página Mi contrato de alquiler', helpId: 'portails.locataire.bail.documents' }
    ],
    keywords: ['documentos', 'tipo', 'estado', 'búsqueda']
  }
];

export default entries;
