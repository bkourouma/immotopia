import type { HelpEntry } from '../../../types';

/** "sorties" zone of the "locatif" module (en): tenant exit file, from the announcement of departure to the certificate. */
const entries: HelpEntry[] = [
  {
    id: 'locatif.sorties.liste',
    kind: 'page',
    title: 'Move-outs',
    summary:
      "This screen lists the tenants' exit files, from the announcement of departure to the end-of-lease certificate. A file is opened from a lease page.",
    howToRead: {
      columns: [
        { key: 'lease', label: 'Lease', description: 'Lease number.' },
        { key: 'property', label: 'Property', description: 'Property title.' },
        { key: 'renter', label: 'Tenant', description: 'Main tenant.' },
        { key: 'currentStep', label: 'Current step', description: 'First step of the file that remains to be done.' },
        { key: 'keys', label: 'Key handover', description: 'Key handover date, if recorded.' },
        { key: 'deposit', label: 'Deposit refund', description: 'Deadline for refunding the security deposit.' },
        { key: 'status', label: 'Status', description: '"Open", "Completed" or "Cancelled".' }
      ],
      notes: [
        'Filters: "Status", "Current step", the box "Deposit refund overdue" and the search "Lease no., property or tenant".',
        'The "Open" button leads to the file inside the lease page.'
      ]
    },
    consequences: ['Viewing the list changes nothing.'],
    faq: [
      {
        q: 'How do I open a move-out?',
        a: 'From the lease page, "Move-out" tab, or by making a notice effective with the box "Open the exit file".'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Viewing the list requires "View leases".' },
    related: [
      { label: 'Exit file of a lease', helpId: 'locatif.sorties.onglet' },
      { label: 'Lease endings', helpId: 'locatif.finsdebail.liste' }
    ],
    keywords: ['move-out', 'tenant departure', 'exit file', 'deposit refund', 'key handover']
  },
  {
    id: 'locatif.sorties.onglet',
    kind: 'section',
    title: '"Move-out" tab: the exit file',
    summary:
      "The exit file guides the tenant's departure in nine steps. It keeps the date, the author, a note and the documents of each step.",
    howToRead: {
      statuses: [
        { value: 'TODO', label: 'To do', description: 'Step not started yet.' },
        { value: 'IN_PROGRESS', label: 'In progress', description: 'Step started.' },
        { value: 'DONE', label: 'Done', description: 'Step finished, with date and author.' },
        { value: 'NOT_APPLICABLE', label: 'Not applicable', description: 'Step that does not concern this departure.' }
      ],
      notes: [
        'The nine steps: "Announcement of departure", "Pre-visit", "Relisting", "Move-out inspection report", "Key handover", "Final statement", "Security deposit refund", "End-of-lease certificate" and "Closing".',
        'At the top: "Reason", "Status" ("Open", "Completed", "Cancelled"), "Planned departure", "Key handover" and "Deposit refund deadline".',
        'Opening reasons: "Landlord notice", "Tenant notice", "Termination", "Term reached", "Eviction", "Abandonment of the premises", "Amicable agreement".'
      ]
    },
    steps: [
      { title: 'Open the move-out', detail: 'Choose the "Reason for the move-out", then "Open the move-out".' },
      {
        title: 'Announce the departure',
        detail: 'The step picks up the related notice and generates the acknowledgment of receipt.'
      },
      { title: 'Pre-visit (optional)', detail: 'List the "Repairs requested" from the tenant.' },
      {
        title: 'Move-out inspection report',
        detail:
          '"Open the move-out inspection report"; the invitation is generated here. The step can only be marked done once the inspection report is finalised.'
      },
      { title: 'Key handover, statement, refund, certificate', detail: 'See the following sheets.' },
      { title: 'Click "Complete the move-out"', detail: 'The five mandatory steps must be done or not applicable.' }
    ],
    consequences: [
      '"Complete the move-out" closes the file, but does not close the lease (see the "Close a lease" sheet).',
      '"Cancel the move-out" requires a reason and is no longer possible once the keys are handed over.',
      'Mandatory steps: move-out inspection report, key handover, final statement, deposit refund, end-of-lease certificate.',
      'What the system does by itself: it opens the file when a notice applies on its effective date, calculates the provisional statement, the refund deadline and the alert. The rest is to be done manually, step by step.'
    ],
    faq: [
      {
        q: 'Can a completed move-out be reopened?',
        a: 'The button "Open a new move-out" appears on a cancelled move-out; a completed move-out stays in the history.'
      },
      {
        q: 'Why can a step not be marked done?',
        a: 'The steps "Key handover", "Final statement", "Security deposit refund" and "Closing" have their own button.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Viewing requires "View leases". Acting requires "Edit leases".' },
    related: [
      { label: 'Key handover', helpId: 'locatif.sorties.cles' },
      { label: 'Final statement', helpId: 'locatif.sorties.decompte' },
      { label: 'Deposit refund and certificate', helpId: 'locatif.sorties.restitution' },
      { label: 'Early relisting', helpId: 'locatif.sorties.relocation' },
      { label: 'Move-outs (list)', helpId: 'locatif.sorties.liste' }
    ],
    keywords: ['move-out', 'departure', 'inspection report', 'keys', 'exit file', 'steps']
  },
  {
    id: 'locatif.sorties.cles',
    kind: 'section',
    title: 'Key handover',
    summary:
      'This step records the day the tenant returns the keys. It sets the deposit refund deadline and makes the property available again.',
    steps: [
      { title: 'Click "Record the key handover"' },
      {
        title: 'Fill in the "Key handover" window',
        detail:
          '"Date and time of the handover" (tomorrow at the latest), "Number of keys returned", electricity, water and gas meter readings, "Tenant\'s new address".'
      },
      { title: 'Click "Save the handover"', detail: 'The key handover report can then be generated.' }
    ],
    consequences: [
      'The deposit refund deadline is set to one calendar month after the handover.',
      'The system by itself: the property becomes "Available" again if no other active lease occupies it. An archived or sold property is never put back on the market automatically.',
      'The handover can be corrected as long as the statement is not locked.'
    ],
    faq: [
      {
        q: 'The property stayed unavailable. Why?',
        a: 'Another active lease occupies it, or the property is archived or sold. If the handover failed, the screen offers "Try again".'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Edit leases".' },
    related: [{ label: 'Exit file', helpId: 'locatif.sorties.onglet' }],
    keywords: ['keys', 'meters', 'report', 'available property', 'holding over']
  },
  {
    id: 'locatif.sorties.decompte',
    kind: 'section',
    title: 'Final statement',
    summary:
      'The statement compares the deposit held, the arrears and the deductions. It stays "Provisional" until you lock it: it is then frozen.',
    howToRead: {
      notes: [
        'Lines: "Security deposit held", "Rent and charges arrears", the deductions, "Total deductions" and "Balance".',
        'Deductions carry the label "Inspection report" (from the move-out inspection report) or "Entered" (added by you).',
        'Result: "To be refunded to the tenant", "Owed by the tenant" or "Settled".'
      ]
    },
    steps: [
      {
        title: 'Add a deduction',
        detail: '"Reason for the deduction" (200 characters) and "Amount"; 50 deductions at most.'
      },
      { title: 'Click "Lock the statement"', detail: 'The keys must already be handed over.' }
    ],
    consequences: [
      'No calculation is invented: no penalty or interest is added.',
      'Once locked, the key handover can no longer be corrected. "Relock" remains possible as long as the deposit is not refunded.',
      'The exit statement can be generated as a document.'
    ],
    faq: [
      {
        q: 'The tenant still owes money. What should I do?',
        a: 'The certificate is blocked. You can "Set up a payment plan" or "Open a dispute case" from the step.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Edit leases".' },
    related: [
      { label: 'Deposit refund and certificate', helpId: 'locatif.sorties.restitution' },
      { label: 'Amicable payment plan', helpId: 'locatif.contentieux.dossier.echeancier' }
    ],
    keywords: ['statement', 'final settlement', 'deductions', 'arrears', 'lock']
  },
  {
    id: 'locatif.sorties.restitution',
    kind: 'section',
    title: 'Deposit refund and end-of-lease certificate',
    summary:
      'Once the statement is locked, you refund the deposit within the month following the key handover, then generate the end-of-lease certificate.',
    steps: [
      { title: 'Watch the deadline', detail: 'The step shows "… day(s) left", "Due today" or "Overdue by … day(s)".' },
      {
        title: 'Click "Refund the deposit"',
        detail:
          'Fill in "Amount refunded to the tenant", "Amount kept (deduction)", "Payment date", "Payment method" and the reference.'
      },
      { title: 'Click "Confirm the refund"' },
      {
        title: 'Generate the "End-of-lease certificate"',
        detail: 'Possible when the balance is zero and the deposit refunded.'
      }
    ],
    consequences: [
      'The amounts cannot exceed the balance of the locked statement or the deposit held. They create movements in the "Security deposit" tab.',
      'The system by itself: every day, it alerts the manager when the deadline approaches (7 days before originally) or has passed and an amount remains held. One alert per deadline.',
      'The one-month period is a legal reference point, not legal advice: have it confirmed by a court officer (commissaire de justice) or a lawyer.'
    ],
    faq: [
      {
        q: 'I cannot refund the deposit. Why?',
        a: 'The statement must be locked and you must have the "Edit security deposits" right.'
      },
      {
        q: 'What if there is no deposit?',
        a: 'The window offers "Record the absence of a deposit".'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Edit leases" and "Edit security deposits".' },
    related: [
      { label: 'Security deposit of the lease', helpId: 'locatif.depots.onglet' },
      { label: 'Final statement', helpId: 'locatif.sorties.decompte' }
    ],
    keywords: ['refund', 'security deposit', 'certificate', 'one month', 'countdown']
  },
  {
    id: 'locatif.sorties.relocation',
    kind: 'section',
    title: 'Early relisting',
    summary:
      'As soon as a notice is served or a move-out is open, you can announce the property as "available soon" with its date.',
    steps: [
      { title: 'Choose "Available from"' },
      { title: 'Click "Announce the property as "available soon""' },
      { title: 'If needed, "Cancel the announcement"' }
    ],
    consequences: [
      'The property only becomes "Available" at the key handover.',
      'The date can no longer be changed once the keys are returned; a closed lease is read-only.',
      'The "Relisting" step of the exit file records the same date.'
    ],
    faq: [
      {
        q: 'The announcement is greyed out. Why?',
        a: 'No notice is served and no move-out is open, or you do not have the right to edit properties.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Edit leases" and the right to edit properties.' },
    related: [{ label: 'Exit file', helpId: 'locatif.sorties.onglet' }],
    keywords: ['available soon', 'vacancy', 'relisting', 'announcement']
  },
  {
    id: 'locatif.sorties.mon-depart',
    kind: 'section',
    title: '"My departure" (tenant portal)',
    summary:
      'The tenant follows the end of their lease from their portal: end date, notice, move-out in progress and certificate to download.',
    howToRead: {
      notes: [
        '"My lease" card: "Lease end date", "Renewal", "Notice period" and "Last date to give notice and leave at the term".',
        '"My move-out" card: "Status" ("In progress" or "Completed"), "Move-out inspection report", "Key handover" and "Security deposit refund deadline".',
        '"My notices" card: the notices submitted with their status.'
      ]
    },
    consequences: ['The tenant downloads the "end-of-lease certificate" as soon as the agency generates it.'],
    faq: [
      {
        q: 'Can the tenant act on their move-out?',
        a: 'They can give notice. The rest of the file is handled by the agency.'
      }
    ],
    related: [{ label: 'Online notice from the tenant', helpId: 'locatif.conges.preavis-en-ligne' }],
    keywords: ['tenant portal', 'my departure', 'certificate', 'refund']
  }
];

export default entries;
