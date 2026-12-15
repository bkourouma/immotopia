import type { HelpEntry } from '../../../types';

/** "cloture" zone of the "locatif" module (en): closing, read-only, archiving, reopening, retention, export, lease documents. */
const entries: HelpEntry[] = [
  {
    id: 'locatif.cloture.clore',
    kind: 'section',
    title: 'Close a lease',
    summary:
      "Closing a lease shuts it for good: no more changes, but everything remains viewable. It is the last step after the tenant's move-out.",
    steps: [
      { title: 'Open the completed lease', detail: 'A banner says "This lease is completed but not yet closed."' },
      {
        title: 'Click "Close the lease"',
        detail:
          'The window says "The lease can be closed." or "The lease cannot be closed yet." with the list of "Blockers".'
      },
      { title: 'Add a note (optional)' },
      { title: 'Keep or untick "Also archive the lease"', detail: 'Ticked by default.' },
      { title: 'Confirm' }
    ],
    consequences: [
      'Conditions: the lease is "Completed", the exit file is completed, no dispute case is open and the lease balance is zero.',
      'If the tenant still owes money, you can tick "Claim written off as irrecoverable" provided the last dispute case closed with that outcome.',
      'The end-of-retention date is calculated: closing date plus the configured period (10 years originally).',
      'Once closed, the lease becomes read-only. The system never closes a lease by itself: it is a decision of the agency.'
    ],
    faq: [
      {
        q: 'Why is "Close the lease" refused?',
        a: 'A blocker is listed: move-out not completed, dispute case open, balance not zero, or lease not yet "Completed".'
      },
      {
        q: 'Who can close a lease?',
        a: 'Profiles with the "Close, archive and reopen leases" right.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Close, archive and reopen leases".' },
    related: [
      { label: 'Closed lease, archiving and reopening', helpId: 'locatif.cloture.lecture-seule' },
      { label: 'Exit file', helpId: 'locatif.sorties.onglet' }
    ],
    keywords: ['close', 'closing', 'shut the lease', 'balance', 'retention']
  },
  {
    id: 'locatif.cloture.lecture-seule',
    kind: 'section',
    title: 'Closed lease, archiving and reopening',
    summary:
      'A closed lease is read-only and can be archived to disappear from the current lists. The administrator can reopen it by giving a reason.',
    howToRead: {
      notes: [
        'The banner "This lease is closed: it is read-only." shows the label "Archived" if needed, "Closed on …" and "Kept until …".',
        'Buttons: "Export the file", "Archive" or "Unarchive", "Reopen the lease".',
        'In the lease list, the "Archived" filter offers "Archived only" or "Include archived". Without it, archived leases are hidden; a search finds them.'
      ]
    },
    steps: [
      { title: 'Archive or unarchive', detail: 'Buttons "Archive" and "Unarchive".' },
      { title: 'Reopen', detail: 'Click "Reopen the lease" and fill in the "Reason for reopening" (required).' }
    ],
    consequences: [
      'Archiving deletes nothing: the lease stays in the database.',
      'Reopening is reserved for the agency administrator (closing right and right to edit settings). It lifts the closing, the archiving and the retention date.',
      'The reopening is recorded in the audit log, with its reason.',
      'Every tab of the lease is view-only while it is closed, including "Lease documents".'
    ],
    faq: [
      {
        q: 'I cannot find a lease in the list anymore.',
        a: 'It is archived: turn on the "Archived" filter or search for it by its number.'
      },
      {
        q: 'I do not see "Reopen the lease".',
        a: 'It requires the closing right and the right to edit the agency settings, so the administrator.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Archiving requires "Close, archive and reopen leases". Reopening also requires being the agency administrator.'
    },
    related: [
      { label: 'Close a lease', helpId: 'locatif.cloture.clore' },
      { label: 'Lease retention', helpId: 'locatif.cloture.conservation' },
      { label: 'Export of the file', helpId: 'locatif.cloture.export' }
    ],
    keywords: ['archive', 'unarchive', 'reopen', 'read-only', 'closed lease', 'archived']
  },
  {
    id: 'locatif.cloture.conservation',
    kind: 'page',
    title: 'Lease retention',
    summary:
      'Closed leases are kept for the period set for the agency, with no automatic deletion. This screen tells you which ones have exceeded their retention period.',
    purpose:
      'It helps you decide what to do with an old file. Nothing is deleted by the application: a file with "Retention expired" is only flagged. The screen has no menu entry: it opens through its address "…/rental/lease-retention".',
    howToRead: {
      columns: [
        { key: 'lease', label: 'Lease', description: 'Lease number.' },
        { key: 'property', label: 'Property', description: 'Property title.' },
        { key: 'renter', label: 'Tenant', description: 'Main tenant.' },
        { key: 'closedAt', label: 'Closing date', description: 'Day of closing.' },
        { key: 'retentionUntil', label: 'End of retention', description: 'Date until which the file must be kept.' },
        {
          key: 'purge',
          label: 'Deletion',
          description: '"No automatic purge", or "Dispute case open" which forbids any deletion.'
        }
      ],
      notes: ['"Retention" filter: "Retention expired", "Upcoming" or "All".']
    },
    steps: [
      { title: 'Filter on "Retention expired"' },
      {
        title: 'Export the file',
        detail:
          '"Export the file" button on the row: a ZIP archive to keep outside the application if you decide to purge manually.'
      }
    ],
    consequences: [
      'The system by itself: every day, it counts the leases whose retention has expired and writes it to the log. No notification, no deletion.',
      'The default 10-year period is set in "Lease ending settings".',
      'Legal retention periods vary: the legal framework is presented as an aid: have it validated by a court officer (commissaire de justice) or a lawyer before any destruction.'
    ],
    faq: [
      {
        q: 'Can a lease be deleted here?',
        a: 'No. The screen has no deletion action.'
      },
      {
        q: 'I do not see this screen.',
        a: 'It requires the "Close, archive and reopen leases" right.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Close, archive and reopen leases".' },
    related: [
      { label: 'Lease ending settings', helpId: 'locatif.finsdebail.reglages' },
      { label: 'Export of the file', helpId: 'locatif.cloture.export' }
    ],
    keywords: ['retention', 'archives', 'ten years', 'purge', 'retention period', 'retention expired']
  },
  {
    id: 'locatif.cloture.export',
    kind: 'section',
    title: 'Export of a closed lease file',
    summary:
      'The "Export the file" button produces a ZIP archive: a summary and the lease documents, to keep a complete copy outside the application.',
    consequences: [
      'The archive includes the private files of the lease. It is limited to 500 MB and 2,000 files.',
      'Without the "View rental litigation" right, the procedure documents are left out of the archive.',
      'The inspection report photos are not included.',
      'Every export is recorded in the audit log.',
      'An exported file leaves the protection of the application: keep it in a safe place.'
    ],
    faq: [
      {
        q: 'Why is the button missing?',
        a: 'It requires being able to view leases and their documents, and the lease must be closed.'
      },
      {
        q: 'Where is the summary?',
        a: 'At the root of the ZIP, with the list of documents and their origin.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "View leases" and "View documents".' },
    related: [{ label: 'Lease retention', helpId: 'locatif.cloture.conservation' }],
    keywords: ['export', 'zip', 'archive', 'file', 'backup']
  },
  {
    id: 'locatif.cloture.pieces',
    kind: 'section',
    title: '"Lease documents" tab',
    summary:
      'The tab brings together the documents generated by the application and the documents you upload: acknowledgments of receipt, served deeds, court decisions, photos.',
    howToRead: {
      columns: [
        { key: 'origin', label: 'Origin', description: '"Generated" or "Uploaded".' },
        { key: 'category', label: 'Category', description: 'Type of document.' },
        { key: 'title', label: 'Title', description: 'Heading.' },
        { key: 'documentDate', label: 'Document date', description: 'Date carried by the document.' },
        { key: 'size', label: 'Size', description: 'File weight.' },
        { key: 'hash', label: 'Fingerprint', description: 'File integrity check.' },
        { key: 'uploadedBy', label: 'Uploaded by', description: 'Author of the upload.' },
        { key: 'uploadedAt', label: 'Upload date', description: 'Day of the upload.' },
        { key: 'visibility', label: 'Visibility', description: '"Tenant", "Owner" or internal.' },
        { key: 'actions', label: 'Actions', description: '"Download" and "Edit".' }
      ],
      notes: [
        'Categories: "Served deed", "Court decision", "Acknowledgment of receipt", "Proof of delivery", "Letter received", "Photo", "Owner consent", "Cost receipt", "Signed copy" and "Other".',
        '"Origin" filter: "All", "Generated" or "Uploaded".'
      ]
    },
    steps: [
      { title: 'Click "Upload a document"' },
      { title: 'Choose the file', detail: 'PDF, DOC, DOCX, JPEG, PNG or TIFF, 10 MB at most.' },
      {
        title: 'Choose the category and the visibility',
        detail: 'Boxes "Visible to the tenant" and "Visible to the owner": unticked, the document stays internal.'
      }
    ],
    consequences: [
      'The documents of a procedure should only be shared knowingly.',
      'The file is private: it can only be downloaded by an authorised user.',
      'A closed lease is read-only: no more uploads.'
    ],
    faq: [
      {
        q: 'My file is refused.',
        a: 'Check the format and the weight: 10 MB at most.'
      },
      {
        q: 'Does the tenant see my documents?',
        a: 'Only if you ticked "Visible to the tenant".'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Viewing requires "View documents". Uploading requires "Edit leases".' },
    related: [{ label: 'Lease documents', helpId: 'locatif.documents.liste' }],
    keywords: ['documents', 'file upload', 'proof of delivery', 'served deed', 'supporting document', 'visibility']
  }
];

export default entries;
