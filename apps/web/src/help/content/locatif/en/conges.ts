import type { HelpEntry } from '../../../types';

/** "conges" zone of the "locatif" module (en): register, lease tab, entry, follow-up, professional renewal, online notice. */
const entries: HelpEntry[] = [
  {
    id: 'locatif.conges.registre',
    kind: 'page',
    title: 'Notices',
    summary:
      'The register lists all notices, termination notices and renewal requests of the agency, across all leases. A click on "Open the lease" leads to the "Notices" tab of the lease.',
    purpose:
      'It keeps the proof of each step (who served what, when, with which effective date) and shows those awaiting a decision. You only consult it here: a notice is entered from the lease page.',
    howToRead: {
      columns: [
        { key: 'lease', label: 'Lease', description: 'Lease number.' },
        { key: 'property', label: 'Property', description: 'Property title.' },
        { key: 'renter', label: 'Tenant', description: 'Main tenant.' },
        {
          key: 'kind',
          label: 'Type',
          description:
            '"Landlord notice", "Tenant notice", "Renewal request", "Landlord reply to the renewal request" or "Termination request letter".'
        },
        { key: 'status', label: 'Status', description: 'See the statuses below.' },
        {
          key: 'requestedEffectiveDate',
          label: 'Requested effective date',
          description: 'Date wished by the party serving the notice.'
        },
        {
          key: 'effectiveDate',
          label: 'Retained effective date',
          description: 'Date calculated by the application. "None" for a late notice: the lease will be renewed.'
        },
        { key: 'isLate', label: 'Late', description: 'Red label when the step is out of time.' },
        { key: 'receivedAt', label: 'Received on', description: 'Date of receipt.' },
        { key: 'createdAt', label: 'Created on', description: 'Date of entry in the application.' },
        { key: 'documentsCount', label: 'Documents', description: 'Number of attached documents.' }
      ],
      statuses: [
        { value: 'DRAFT', label: 'Draft', description: 'Entered, not yet served.' },
        {
          value: 'NOTIFIED',
          label: 'Served',
          description: 'Handed to the other party, waiting for its effective date.'
        },
        {
          value: 'CONTESTED',
          label: 'Contested',
          description: 'A contestation is recorded: the system applies nothing by itself.'
        },
        { value: 'WITHDRAWN', label: 'Withdrawn', description: 'Abandoned, without effect.' },
        { value: 'EFFECTIVE', label: 'Effective', description: 'Applied to the lease.' }
      ],
      notes: [
        'Filters: search "Lease number, property, tenant…", "Type", "Status" and "Created between". The table can be exported.'
      ]
    },
    consequences: ['Viewing the register changes nothing.'],
    faq: [
      {
        q: 'How do I record a notice?',
        a: 'Open the lease, "Notices" tab, then "New notice".'
      },
      {
        q: 'What does "None" in "Retained effective date" mean?',
        a: 'The notice is late: the deadline has passed, the lease will be renewed.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Viewing the register requires "View leases".' },
    related: [
      { label: '"Notices" tab', helpId: 'locatif.conges.onglet' },
      { label: 'Record a notice', helpId: 'locatif.conges.nouveau' },
      { label: 'Lease endings', helpId: 'locatif.finsdebail.liste' }
    ],
    keywords: ['notice', 'termination', 'register', 'serving', 'renewal']
  },
  {
    id: 'locatif.conges.onglet',
    kind: 'section',
    title: '"Notices" tab of the lease page',
    summary:
      'The tab lists the notices of the lease, each with its status, dates and actions. "New notice" creates one.',
    howToRead: {
      notes: [
        'Each row shows the type, the status, the "Late" label if needed, the "Reason", the "Retained effective date" and the "Delivery" (mode, sending date, receipt date, or "Not yet delivered").',
        '"Show details" opens the timeline ("Notice created", "Served", "Contested", "Withdrawn", "Became effective") and the milestones: "Retained effective date", "End of the contestation period", "Occupation deadline".',
        'Depending on the type, buttons generate the letter: "Notice for repossession", "Notification of non-renewal", "Acknowledgment of receipt of notice", "Reply to the renewal request", "Termination request letter".',
        'Below the list is the "Early relisting" card.'
      ]
    },
    steps: [
      { title: 'Create', detail: 'Click "New notice" (see the entry sheet).' },
      { title: 'Serve', detail: 'On a draft, "Edit" or "Serve".' },
      { title: 'Follow up', detail: '"Record a contestation", "Make effective" or "Withdraw" depending on the status.' }
    ],
    consequences: [
      'What the system does by itself: on the effective date, a "Served", non-late notice is applied by the daily task (lease "Completed", exit file opened, manager informed).',
      'What stays manual: any "Contested" or "Late" notice, to be made effective or withdrawn by you. The system reminds you every week of those whose date has been reached.',
      '"Serve" records the delivery: no e-mail is sent to the tenant or the owner.'
    ],
    faq: [
      {
        q: 'I cannot create a notice. Why?',
        a: 'The "Edit leases" right is required. A closed lease is read-only.'
      },
      {
        q: 'When can a notice be withdrawn?',
        a: 'As long as it is "Draft", "Served" or "Contested". A reason is requested.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Viewing requires "View leases". Creating and acting require "Edit leases".'
    },
    related: [
      { label: 'Record a notice', helpId: 'locatif.conges.nouveau' },
      { label: 'Serve, contest, withdraw, make effective', helpId: 'locatif.conges.suites' },
      { label: 'Early relisting', helpId: 'locatif.sorties.relocation' },
      { label: 'Notices (register)', helpId: 'locatif.conges.registre' }
    ],
    keywords: ['notice', 'termination', 'serve', 'contestation', 'withdraw', 'effective date']
  },
  {
    id: 'locatif.conges.nouveau',
    kind: 'section',
    title: 'Record a notice',
    summary:
      'The "New notice" form records the step: type, reason, delivery, effective date. It checks the deadline without ever refusing the entry.',
    howToRead: {
      notes: [
        '"Type": landlord notice, tenant notice, renewal request, landlord reply or termination request letter.',
        '"Reason": list specific to the lease type. For residential, for a landlord notice: "Repossession for own use", "Tenant breach", "Serious and legitimate reason" and "Sale". For professional: "Refusal with eviction indemnity", "Demolition and reconstruction", "Serious and legitimate reason", "Tenant breach".',
        'A "Repossession for own use" requires the "Beneficiary of the repossession" and their "Relationship with the landlord".',
        'The "Sale" reason is accepted but flagged: the sale of the building is not a ground to oppose the renewal of a residential lease.',
        '"Delivery mode": "Court officer (bailiff)", "Hand delivery against receipt", "Registered letter with acknowledgment of receipt", "Accepted e-mail" or "Portal", with "Sending date" and "Receipt date".',
        '"Requested effective date", then the application shows "Retained effective date", "End of the contestation period" and "Occupation deadline after repossession".'
      ]
    },
    steps: [
      { title: 'Choose the type and the reason' },
      {
        title: 'Fill in the delivery',
        detail: 'Mode, sending date and receipt date: the receipt is used to calculate the deadline.'
      },
      { title: 'Enter the requested effective date' },
      { title: 'Read the warnings', detail: 'They quote the article concerned.' },
      { title: 'Click "Save"', detail: 'The notice is created as a "Draft".' },
      {
        title: 'Upload the proof',
        detail: 'In the "Lease documents" tab, category "Proof of delivery" or "Acknowledgment of receipt".'
      }
    ],
    consequences: [
      'A landlord notice served too late is accepted, marked "Late": "Notice out of time: the lease will be renewed". It then has no effective date.',
      'A tenant notice shorter than the minimum is accepted, marked "Late", and the departure date is pushed back to the end of the notice period.',
      'For residential leases, contestation runs for 30 days after service; for professional leases, until the effective date.',
      'These rules and articles are an aid, not legal advice: have them validated by a court officer (commissaire de justice) or a lawyer.'
    ],
    faq: [
      {
        q: 'Why is my reason not offered?',
        a: 'The list depends on the lease type and on the type of notice. Check the type in the "Lease ending" tab.'
      },
      {
        q: 'Is the notice refused if it is out of time?',
        a: 'No: it is recorded with a warning, and the lease will be renewed.'
      },
      {
        q: 'Where does the notice period come from?',
        a: 'From the lease, otherwise from the agency settings: 3 months for residential, 6 for professional originally.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Edit leases".' },
    related: [
      { label: 'Serve, contest, withdraw, make effective', helpId: 'locatif.conges.suites' },
      { label: 'Renewal of a professional lease', helpId: 'locatif.conges.renouvellement' },
      { label: '"Notices" tab', helpId: 'locatif.conges.onglet' }
    ],
    keywords: ['new notice', 'repossession', 'reason', 'delivery', 'late', 'tenant notice', 'bailiff']
  },
  {
    id: 'locatif.conges.suites',
    kind: 'section',
    title: 'Serve, contest, withdraw, make effective',
    summary:
      'Four actions move a notice forward: "Serve", "Record a contestation", "Withdraw" and "Make effective". A non-late, uncontested notice also applies by itself on its effective date.',
    steps: [
      { title: 'Serve', detail: 'Set the "Delivery mode", the "Sending date" and the "Receipt date".' },
      { title: 'Record a contestation', detail: 'Give the "Contestation date" and a "Note" (required).' },
      { title: 'Withdraw', detail: 'Enter the "Reason for withdrawal" (required).' },
      {
        title: 'Make effective',
        detail: 'An "Effective date" (required if the notice is late) and the box "Open the exit file".'
      }
    ],
    consequences: [
      'Making a notice effective terminates the lease: future installments are cancelled and the proration is calculated.',
      'The system by itself: every day, a "Served", non-late notice whose effective date has been reached is made effective, the exit file opens and the manager is informed.',
      'Manual: a "Contested" or "Late" notice has no automatic effect. The system reminds the manager every week to decide.',
      'While a notice is in progress, the tacit renewal of the lease is suspended.',
      'These rules are an aid, not legal advice: have a contestation validated by a court officer (commissaire de justice) or a lawyer.'
    ],
    faq: [
      {
        q: 'Can a contested notice be made effective?',
        a: 'Yes, manually, once your decision is taken.'
      },
      {
        q: 'What happens to the property?',
        a: 'It becomes "Available" again only at the key handover, not on the effective date.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Edit leases".' },
    related: [
      { label: 'Exit file', helpId: 'locatif.sorties.onglet' },
      { label: '"Notices" tab', helpId: 'locatif.conges.onglet' }
    ],
    keywords: ['make effective', 'contest', 'withdraw', 'effect of the notice', 'lease completed']
  },
  {
    id: 'locatif.conges.renouvellement',
    kind: 'section',
    title: 'Renewal of a professional lease',
    summary:
      'In a professional lease, the tenant requests the renewal, then the landlord replies. Both steps are entered like notices.',
    howToRead: {
      notes: [
        '"Renewal request" type: the request must arrive at the latest 3 months before the term, otherwise "The right to renewal is lost".',
        '"Landlord reply to the renewal request" type: choose the "Related renewal request", the reason ("Renewal accepted", "Renewal accepted on new terms", "Renewal refused", "Refusal with eviction indemnity"…), "Proposed rent" and "Proposed duration (months)".',
        'The reply must be sent at the latest 1 month before the term, otherwise the landlord is deemed to have agreed to the principle of renewal.',
        'In "Lease endings", the expected action becomes "Renewal request expected from the tenant before …", then "Reply to the request before …".'
      ]
    },
    consequences: [
      'Making an accepted reply effective applies the renewal of the lease.',
      'A reply "Renewal refused" or "accepted on new terms" blocks the automatic renewal: the manager is alerted.',
      'Deadlines and articles are an aid, not legal advice: have them validated by a court officer (commissaire de justice) or a lawyer.'
    ],
    faq: [
      {
        q: 'The request arrived late. What should I do?',
        a: "It is recorded with a warning. The decision remains yours, with a lawyer's opinion."
      },
      {
        q: 'And for a residential lease?',
        a: 'Tracking by request and reply applies to professional leases. For residential, the lease is renewed unless the landlord serves a reasoned notice within the deadlines.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Edit leases".' },
    related: [
      { label: 'Record a notice', helpId: 'locatif.conges.nouveau' },
      { label: 'Lease endings', helpId: 'locatif.finsdebail.liste' }
    ],
    keywords: ['professional lease', 'renewal', 'tenant', 'eviction indemnity', 'OHADA']
  },
  {
    id: 'locatif.conges.preavis-en-ligne',
    kind: 'section',
    title: 'Online notice from the tenant (portal)',
    summary:
      'The tenant can give notice from their portal, "My departure" screen. The notice arrives already served in the agency register.',
    steps: [
      {
        title: 'The tenant chooses their "Desired departure date"',
        detail: 'At the earliest tomorrow, with an optional reason and attachment.'
      },
      {
        title: 'They confirm',
        detail:
          'They read "This submission commits your departure" and tick "I confirm that I want to leave the home on this date".'
      },
      {
        title: 'You receive it',
        detail: 'The notice appears in the "Notices" tab of the lease with the delivery mode "Portal".'
      }
    ],
    consequences: [
      'An acknowledgment of receipt is generated for the tenant, and the managers receive the notification "Tenant notice received".',
      'If the requested date respects the notice period, the system applies it by itself on the effective date. Otherwise the notice is "Late": the date is pushed back and you make it effective manually.',
      'One notice at a time. The portal becomes read-only when the lease is no longer active.'
    ],
    faq: [
      {
        q: 'Does the tenant see the retained date?',
        a: 'Yes, as "Retained effective date", with the status: "Being prepared", "Received", "Contested", "Withdrawn" or "Taken into account".'
      }
    ],
    related: [
      { label: '"Notices" tab', helpId: 'locatif.conges.onglet' },
      { label: 'My departure (tenant portal)', helpId: 'locatif.sorties.mon-depart' }
    ],
    keywords: ['tenant portal', 'online notice', 'my departure', 'acknowledgment of receipt']
  }
];

export default entries;
