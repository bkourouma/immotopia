import type { HelpEntry } from '../../../types';

/** "contentieux" zone of the "locatif" module (en): non-payment and eviction cases, partners, occupancy indemnity. */
const LEGAL_AID =
  'The deadlines and articles quoted are an aid, not legal advice: have them validated by a court officer (commissaire de justice) or a lawyer before acting.';

const entries: HelpEntry[] = [
  {
    id: 'locatif.contentieux.liste',
    kind: 'page',
    title: 'Disputes and evictions',
    summary:
      'This screen tracks non-payment and eviction proceedings: one row per case, with its phase, its next due date and the claim at stake.',
    purpose:
      'An eviction requires a court decision executed by a court officer (commissaire de justice). The application prepares the case, calculates the dates, tracks the steps and archives the documents received. It encourages no self-help: no step suggests cutting off water or electricity, or changing the lock.',
    howToRead: {
      columns: [
        { key: 'reference', label: 'Reference', description: 'Case number, in the form CTX-year-number.' },
        {
          key: 'lease',
          label: 'Lease, property and tenant',
          description: 'The lease concerned, with a link to its page.'
        },
        {
          key: 'reason',
          label: 'Reason',
          description:
            '"Unpaid rent", "Holding over after the end of the lease", "Other tenant breach" or "Abandonment of the premises".'
        },
        {
          key: 'phase',
          label: 'Phase and step',
          description:
            '"Amicable phase", "Preparation", "Judicial phase", "Enforcement" or "Closing", and the current step.'
        },
        { key: 'nextDeadline', label: 'Next due date', description: 'Date of the next step or hearing.' },
        {
          key: 'claim',
          label: 'Current claim',
          description: 'Amount due now: rent, charges, penalties, occupancy indemnities and costs.'
        },
        {
          key: 'consent',
          label: 'Owner consent',
          description: '"Consent not required", "Owner consent pending", "granted" or "refused".'
        },
        { key: 'status', label: 'Status', description: 'Open or closed.' }
      ],
      notes: [
        'At the top: "Open cases" and "Claim in dispute".',
        'Filters: search "Reference, lease, property or tenant", "Status" ("Open", "Closed", "All"), "All phases" and "All reasons".'
      ]
    },
    consequences: ['A case is opened from the "Dispute" tab of a lease or from the "Lease endings" table.', LEGAL_AID],
    faq: [
      {
        q: 'I do not see this screen. Why?',
        a: 'It requires the "View rental litigation" right. Ask your agency administrator.'
      },
      {
        q: 'What does "Owner consent pending" mean?',
        a: 'The owner has not yet authorised the judicial phase. As long as their consent is not recorded, this phase is blocked.'
      },
      {
        q: 'Does the application evict the tenant?',
        a: 'No. It tracks the procedure led by a court officer (commissaire de justice) and offers no self-help step.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Viewing requires "View rental litigation". Opening and tracking a case requires "Manage rental litigation".'
    },
    related: [
      { label: '"Dispute" tab of the lease', helpId: 'locatif.contentieux.onglet' },
      { label: 'Case file', helpId: 'locatif.contentieux.dossier' },
      { label: 'Legal partners', helpId: 'locatif.contentieux.intervenants' }
    ],
    keywords: ['eviction', 'déguerpissement', 'unpaid rent', 'bailiff', 'court officer', 'procedure', 'court']
  },
  {
    id: 'locatif.contentieux.onglet',
    kind: 'section',
    title: '"Dispute" tab and opening a case',
    summary:
      "The tab lists the lease's cases and lets you open one. The reminder at the top says that an eviction requires a court decision executed by a court officer (commissaire de justice).",
    steps: [
      { title: 'Click "Open a dispute case"' },
      {
        title: 'Choose the "Reason"',
        detail:
          '"Unpaid rent", "Holding over after the end of the lease", "Other tenant breach" or "Abandonment of the premises".'
      },
      {
        title: 'Procedure track (optional)',
        detail:
          '"Residential lease", "Professional lease" or "Abandonment of the premises": by default, it follows the reason and the lease type.'
      },
      {
        title: 'Choose the partners (optional)',
        detail: '"Court officer (bailiff)" and "Lawyer", taken from the directory.'
      },
      { title: 'Click "Open the case"', detail: 'The case page opens.' }
    ],
    consequences: [
      'Only one open case per lease and per reason: otherwise "A case is already open for this lease and this reason".',
      'A closed lease is read-only.',
      LEGAL_AID
    ],
    faq: [
      {
        q: 'The button is greyed out. Why?',
        a: 'The "Manage rental litigation" right is required, and the lease must not be closed.'
      },
      {
        q: 'The list of partners is empty.',
        a: 'Add them first in "Legal partners", or choose them later.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Manage rental litigation".' },
    related: [{ label: 'Disputes and evictions', helpId: 'locatif.contentieux.liste' }],
    keywords: ['open a case', 'dispute', 'unpaid rent', 'holding over']
  },
  {
    id: 'locatif.contentieux.dossier',
    kind: 'page',
    title: 'Dispute case page',
    summary:
      'The page brings together the lease, the claim, the owner consent, the partners, the steps, the hearings, the costs, the amicable payment plan, the documents and the case journal. Under the title appears the word "Eviction (déguerpissement)".',
    purpose:
      'This is the working screen of the procedure. All your actions are dated in the journal; the documents received (served deed, court decision) are archived there as attachments.',
    howToRead: {
      notes: [
        '"Claim" card: "Rent", "Charges", "Penalties", "Occupancy indemnities", "Costs" and "Total", "At opening" and "Current". Tracking only: no accounting entry.',
        '"Partners and advance": "Court", "Case number", "Advance requested" and "Advance received".',
        'A closed case shows "Case closed" and its outcome: "Settled amicably", "Payment plan respected", "Voluntary departure", "Eviction carried out", "Request rejected", "Procedure abandoned" or "Claim written off".'
      ]
    },
    steps: [
      { title: 'Read the phase and the current step' },
      { title: 'Move the steps forward', detail: 'See the "Phases and steps" sheet.' },
      { title: 'Fill in hearings, costs, payment plan' },
      {
        title: 'Click "Close the case"',
        detail: 'Choose the "Outcome of the case", what happens to the exit file and a closing note.'
      }
    ],
    consequences: [
      'Closing a case makes it read-only. Depending on the outcome, an exit file is opened or completed.',
      'A lease cannot be closed while a dispute case is open.',
      LEGAL_AID
    ],
    faq: [
      {
        q: 'Why is everything read-only?',
        a: 'The case is closed, or you do not have the "Manage rental litigation" right.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Viewing requires "View rental litigation". Acting requires "Manage rental litigation".'
    },
    related: [
      { label: 'Phases and steps', helpId: 'locatif.contentieux.dossier.etapes' },
      { label: 'Hearings', helpId: 'locatif.contentieux.dossier.audiences' },
      { label: 'Procedure costs', helpId: 'locatif.contentieux.dossier.frais' },
      { label: 'Amicable payment plan', helpId: 'locatif.contentieux.dossier.echeancier' },
      { label: 'Owner consent', helpId: 'locatif.contentieux.dossier.accord' }
    ],
    keywords: ['case', 'procedure', 'claim', 'close', 'outcome', 'journal']
  },
  {
    id: 'locatif.contentieux.dossier.etapes',
    kind: 'section',
    title: 'Phases and steps of the procedure',
    summary:
      'The steps follow the legal reference chosen at opening: amicable, preparation, judicial, enforcement, closing. Each step calculates its deadlines and quotes its legal basis.',
    howToRead: {
      statuses: [
        { value: 'TODO', label: 'To do', description: 'Not started.' },
        { value: 'IN_PROGRESS', label: 'In progress', description: 'Started.' },
        { value: 'DONE', label: 'Done', description: 'Finished.' },
        { value: 'NOT_APPLICABLE', label: 'Not applicable', description: 'Only "Optional" steps can be.' }
      ],
      notes: [
        'Residential, according to the reference: formal notice to pay, settlement agreement (optional), owner consent, reasoned termination request letter (contestation 30 days), transmission to the court officer or lawyer, summons of the judge and hearings, decision, grace period (3 months at most), order to vacate (at least 8 days after service), departure or eviction, goods left behind (2 months), closing.',
        'Each step shows "Legal basis" and "Due date" when calculated.'
      ]
    },
    steps: [
      { title: 'Click "Start" or "Enter the data"' },
      {
        title: 'Enter the dates',
        detail: 'For example "Date of service of the order": the vacating cannot be dated less than 8 days after.'
      },
      { title: 'Click "Mark as done"' },
      { title: 'Add a document', detail: 'Served deed, court decision, acknowledgment of receipt…' }
    ],
    consequences: [
      'A grace period of more than 3 months is refused.',
      'Judicial-phase and enforcement steps are blocked until the owner consent is granted.',
      'Documents are generated according to the step: "Formal notice to pay", "Termination request", "Payment plan agreement", "Undertaking to vacate", "Transmission slip", "Case tracking sheet". Some carry "Template to be reviewed by a lawyer before distribution".',
      'The system by itself: the daily task reminds the manager of any step due within 3 days or overdue, and the end of a grace period.',
      "The application does not draft the court officer's deeds (summons, order, report): they establish them, you archive them.",
      LEGAL_AID
    ],
    faq: [
      {
        q: 'Why can I not start the judicial step?',
        a: 'The owner consent is pending or refused.'
      },
      {
        q: 'What should I do with the deeds received?',
        a: 'Upload them with "Add a document"; they are kept with the case.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Manage rental litigation".' },
    related: [
      { label: 'Case page', helpId: 'locatif.contentieux.dossier' },
      { label: 'Owner consent', helpId: 'locatif.contentieux.dossier.accord' }
    ],
    keywords: ['steps', 'phases', 'formal notice', 'order to vacate', 'grace period', 'summary proceedings', 'eviction']
  },
  {
    id: 'locatif.contentieux.dossier.audiences',
    kind: 'section',
    title: 'Hearings of the case',
    summary: 'The table lists the hearings with their date, court, purpose and result.',
    howToRead: {
      columns: [
        { key: 'scheduledAt', label: 'Date and time', description: 'Day and time of the hearing.' },
        { key: 'court', label: 'Court', description: 'Jurisdiction.' },
        { key: 'chamber', label: 'Chamber', description: 'Chamber seized.' },
        { key: 'purpose', label: 'Purpose', description: 'Reason for the hearing.' },
        { key: 'result', label: 'Result', description: '"Upcoming", "Postponed", "Judged" or "Struck off".' },
        { key: 'resultNote', label: 'Note', description: 'Detail on the result.' }
      ]
    },
    steps: [
      { title: 'Click "Add a hearing"' },
      { title: 'After the hearing, "Record the result"', detail: 'Or "Postpone" to defer it, or "Change the date".' }
    ],
    consequences: ['The system by itself: a reminder goes to the manager about 3 days before each upcoming hearing.'],
    faq: [
      {
        q: 'What does "Postpone" do?',
        a: 'It records the new date and keeps the link with the original hearing ("Postponement of the hearing of …").'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Manage rental litigation".' },
    related: [{ label: 'Case page', helpId: 'locatif.contentieux.dossier' }],
    keywords: ['hearing', 'postponement', 'court', 'judgment']
  },
  {
    id: 'locatif.contentieux.dossier.frais',
    kind: 'section',
    title: 'Procedure costs',
    summary:
      'The table tracks the costs incurred: court officer, lawyer, registry, safekeeping of goods. For each, who advanced it and whether it is to be recovered from the tenant.',
    howToRead: {
      columns: [
        {
          key: 'nature',
          label: 'Type',
          description:
            '"Court officer fees", "Lawyer fees", "Court costs", "Safekeeping of goods costs" or "Other cost".'
        },
        { key: 'label', label: 'Description', description: 'Description entered.' },
        { key: 'amount', label: 'Amount', description: 'Amount in FCFA.' },
        { key: 'incurredOn', label: 'Date', description: 'Date of the cost.' },
        { key: 'advancedBy', label: 'Advanced by', description: '"Agency" or "Owner".' },
        { key: 'recoverable', label: 'To be recovered from the tenant', description: 'Yes or no.' },
        { key: 'recovered', label: 'Recovered', description: 'Amount already recovered.' },
        { key: 'receipt', label: 'Supporting document', description: '"Attached" or "Missing".' }
      ],
      notes: ['At the top: "Incurred", "To be recovered from the tenant" and "Recovered".']
    },
    steps: [
      { title: 'Click "Add a cost"' },
      { title: 'Attach the supporting document', detail: 'Document of category "Cost receipt".' }
    ],
    consequences: [
      'Tracking only: no accounting entry, no invoice, no cash movement.',
      'Costs to be recovered are added to the current claim of the case.',
      'No scale is applied: enter the actual amounts.'
    ],
    faq: [{ q: 'Can a cost be deleted?', a: 'Yes, with "Delete"; it is removed from the case.' }],
    permissions: { feature: 'RENTAL', note: 'Requires "Manage rental litigation".' },
    related: [{ label: 'Case page', helpId: 'locatif.contentieux.dossier' }],
    keywords: ['costs', 'fees', 'bailiff', 'lawyer', 'recover', 'safekeeping of goods']
  },
  {
    id: 'locatif.contentieux.dossier.echeancier',
    kind: 'section',
    title: 'Amicable payment plan',
    summary:
      'The payment plan records a settlement agreement: repayment installments signed with the tenant, tracked one by one.',
    steps: [
      {
        title: 'Click "Create a payment plan"',
        detail: 'Give the "Start date", the "Grace period (days)" from 0 to 60 and the installments (increasing dates).'
      },
      { title: 'Record the signature', detail: '"Record the signature" keeps the signature date of the agreement.' }
    ],
    consequences: [
      'The system by itself: every day, the lease payments received since the start are allocated to the installments in order. An installment "Late" beyond the grace period breaks the plan: "Breach reported", with an in-app notification to the manager.',
      'All installments paid complete the plan ("Respected").',
      '"Cancel the plan" stops the tracking of upcoming installments.'
    ],
    faq: [
      {
        q: 'Where do I see the installments?',
        a: 'Columns "Installment", "Amount", "Paid" and "Status": "Upcoming", "Paid", "Partly paid", "Late".'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Manage rental litigation".' },
    related: [{ label: 'Final statement', helpId: 'locatif.sorties.decompte' }],
    keywords: ['payment plan', 'settlement agreement', 'instalments', 'breach', 'amicable']
  },
  {
    id: 'locatif.contentieux.dossier.accord',
    kind: 'section',
    title: 'Owner consent',
    summary:
      'Before the judicial phase, the owner must give their consent. You record it here, or they give it themselves from their portal.',
    steps: [
      { title: 'Click "Record the owner\'s consent"' },
      {
        title: 'Choose the "Decision"',
        detail: '"Consent granted" or "Consent refused", with the "Date", a "Supporting document" and a note.'
      }
    ],
    consequences: [
      'The judicial phase is blocked until the consent is granted.',
      'Owner portal, "Ongoing proceedings" screen: "Give my consent" or "Refuse", with a note. The mention "via the owner portal" is kept.',
      'A refusal means the agency does not pursue the procedure before the court.',
      'A case with no owner recorded shows "Consent not required".'
    ],
    faq: [
      {
        q: 'What does the owner see?',
        a: 'The current step, the next date, the claim, the recoverable costs, the hearings, and a tracking sheet to download.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Manage rental litigation".' },
    related: [{ label: 'Phases and steps', helpId: 'locatif.contentieux.dossier.etapes' }],
    keywords: ['consent', 'owner', 'agreement', 'owner portal', 'proceedings']
  },
  {
    id: 'locatif.contentieux.intervenants',
    kind: 'page',
    title: 'Legal partners',
    summary:
      'The agency directory: court officers (bailiffs), lawyers and other partners that you choose in your cases.',
    howToRead: {
      columns: [
        { key: 'name', label: 'Firm or office', description: 'Name of the firm or office.' },
        { key: 'kind', label: 'Type', description: '"Court officer (bailiff)", "Lawyer" or "Other partner".' },
        { key: 'contactName', label: 'Contact', description: 'Person to reach.' },
        { key: 'jurisdiction', label: 'Jurisdiction', description: 'Area of intervention.' },
        { key: 'phone', label: 'Phone', description: 'Number.' },
        { key: 'email', label: 'E-mail', description: 'Address.' },
        { key: 'openCases', label: 'Open cases', description: 'Open cases that use them.' },
        { key: 'status', label: 'Status', description: '"Active" or "Inactive".' }
      ]
    },
    steps: [
      { title: 'Click "Add a partner"' },
      {
        title: 'Deactivate a partner',
        detail: '"Deactivate" removes them from the choices; "Reactivate" puts them back.'
      }
    ],
    consequences: ['Deactivating deletes nothing: existing cases keep them.'],
    faq: [
      { q: 'Can I filter?', a: 'Yes: "All types", "Active", "Inactive", "All" and the search "Search for a partner".' }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Viewing requires "View rental litigation". Adding and editing require "Manage rental litigation".'
    },
    related: [{ label: 'Disputes and evictions', helpId: 'locatif.contentieux.liste' }],
    keywords: ['bailiff', 'court officer', 'lawyer', 'directory', 'firm']
  },
  {
    id: 'locatif.contentieux.indemnite',
    kind: 'section',
    title: 'Occupancy indemnity',
    summary:
      'When the tenant stays after the end of the lease, you can activate an occupancy indemnity equal to the last rent. It is invoiced like rent.',
    steps: [
      {
        title: 'Click "Activate the occupancy indemnity"',
        detail:
          'Give the "Monthly amount" (rent excluding charges at the end of the lease) and an optional "Start date".'
      },
      { title: 'When the tenant leaves, "Stop the occupancy indemnity"' }
    ],
    consequences: [
      'Never automatic: only your activation triggers it, on a completed lease whose keys have not been returned.',
      'The system by itself, once activated: each month started, it generates an installment labelled "Occupancy indemnity", with the same fees and the same payout as rent. Periods not invoiced are shown so that you can invoice them manually.',
      'The day of the key handover or of the stop is not invoiced. Installments already issued remain due.'
    ],
    faq: [{ q: 'Where do I see the installments?', a: 'With "See the lease installments".' }],
    permissions: { feature: 'RENTAL', note: 'Requires "Edit leases".' },
    related: [{ label: '"Lease ending" tab', helpId: 'locatif.finsdebail.onglet' }],
    keywords: ['occupancy indemnity', 'holding over', 'rent after end of lease']
  }
];

export default entries;
