import type { HelpEntry } from '../../../types';

/** "finsdebail" zone of the "locatif" module (en): lease endings table, lease tab, settings, calendar and indicators. */
const entries: HelpEntry[] = [
  {
    id: 'locatif.finsdebail.liste',
    kind: 'page',
    title: 'Lease endings',
    summary:
      'This screen lists the leases that expire over a period and tells you, for each one, what to do and by when. Expired leases that have not been handled always appear, whatever the period.',
    purpose:
      'It replaces manual tracking of end dates. At a glance you see the leases that will renew by themselves, those that need a decision and those past their term. It is in the "Leases" menu, under "Lease endings".',
    howToRead: {
      notes: [
        'The six counters at the top are clickable: "Expired, to be regularised", "Action required before the term", "Tacit renewal planned", "Notices in progress", "Move-outs in progress" and "In dispute". One click filters the table, a second click removes the filter.',
        'The default period is "90 days". With "Custom dates", fill in "From" and "To": without both dates, the table stays empty.',
        'If the selection is too large, the screen asks you to shorten the period or add a filter.',
        'The "Lease endings" block of the dashboard shows the same counters, with the link "See all lease endings".'
      ]
    },
    steps: [
      {
        title: 'Choose the period',
        detail: '"30 days", "60 days", "90 days", "Current quarter", "Next quarter", "Year" or "Custom dates".'
      },
      { title: 'Read the counters', detail: 'Click a counter to keep only the leases concerned.' },
      {
        title: 'Refine',
        detail:
          'Filters "Renewal", "Type", "Situation", "Owner: all", "Property: all", "Manager: all", or the search "Lease no., property, tenant, owner…".'
      },
      {
        title: 'Act on a lease',
        detail:
          'The "Actions for the lease" button opens a menu: "Open the lease", "Renew", "Record a notice", "Record a notice received", "Open the exit file", "Open a dispute case", "Generate the letter". Each choice opens the matching tab of the lease page.'
      },
      {
        title: 'Handle several leases',
        detail:
          'Tick the leases, then "Qualify the renewal" (see the "Qualify the renewal" sheet) or "Generate the due-date notices of the selection": up to 500 leases at a time, the result lists the notices generated and the failures with their reason. "Deselect all" empties the selection.'
      },
      {
        title: 'Export',
        detail: 'The table export button produces the whole filtered result, not only the displayed page.'
      }
    ],
    consequences: [
      'Viewing the screen changes nothing.',
      'What the system does by itself, every day: it renews "Tacit" leases that have reached their term (same duration, same rent, new installments) unless a notice is in progress, the setting is off or the lease overlaps another lease of the property; it sends the alerts at the configured thresholds; it sets a lease to "Completed" when the effective date of a notice is reached.',
      'What stays manual: a "By express agreement", "Non-renewable" or "To be specified" lease that passes its term stays "Active", is marked "Expired, to be regularised" and gets no new rent. It is up to you to renew it, serve a notice or end it.',
      'The articles and deadlines quoted by the application are a decision aid, not legal advice: have them validated by a court officer (commissaire de justice) or a lawyer before acting.'
    ],
    faq: [
      {
        q: 'A lease does not appear in the list. Why?',
        a: 'Its term is outside the chosen period, or a filter hides it. A lease with no end date has the situation "Open-ended". Try "Year" or remove the filters.'
      },
      {
        q: 'What does "Expired, to be regularised" mean?',
        a: 'The term has passed and no decision is recorded. Renew the lease, serve a notice or end it: the application does not do it for you.'
      },
      {
        q: 'I do not see the tick boxes or "Renew". Why?',
        a: 'They require the "Edit leases" right. Ask your agency administrator.'
      },
      {
        q: 'Where is "Open a dispute case"?',
        a: 'This choice only appears with the "View rental litigation" right.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Viewing the screen requires "View leases". The tick boxes, "Renew", "Record a notice", "Record a notice received" and "Generate the letter" require "Edit leases".'
    },
    related: [
      { label: 'The lease endings table', helpId: 'locatif.finsdebail.liste.tableau' },
      { label: 'Qualify the renewal', helpId: 'locatif.finsdebail.liste.qualification' },
      { label: '"Lease ending" tab of the lease', helpId: 'locatif.finsdebail.onglet' },
      { label: 'Due dates calendar', helpId: 'locatif.finsdebail.calendrier' },
      { label: 'Lease ending indicators', helpId: 'locatif.finsdebail.indicateurs' },
      { label: 'Lease ending settings', helpId: 'locatif.finsdebail.reglages' }
    ],
    keywords: [
      'lease ending',
      'due date',
      'term',
      'renewal',
      'tacit renewal',
      'leases ending',
      'expired lease',
      'deadline'
    ]
  },
  {
    id: 'locatif.finsdebail.liste.tableau',
    kind: 'table',
    title: 'Lease endings table',
    summary:
      'One row per lease, with its term, what must be done, the deadline to do it and the lease situation. Clicking a column header sorts the table.',
    howToRead: {
      columns: [
        {
          key: 'leaseNumber',
          label: 'Lease and property',
          description: 'Lease number (link to the lease page) and property title.'
        },
        { key: 'renter', label: 'Tenant', description: 'Main tenant.' },
        { key: 'owner', label: 'Owner', description: 'Owner of the property.' },
        { key: 'leaseType', label: 'Type', description: '"Residential", "Professional" or "Other".' },
        { key: 'endDate', label: 'Term', description: 'End date provided in the lease.' },
        {
          key: 'daysRemaining',
          label: 'Days remaining',
          description: 'Number of days before the term. In red, "… days late" once the term has passed.'
        },
        {
          key: 'renewalMode',
          label: 'Renewal',
          description: '"Tacit", "By express agreement", "Non-renewable" or "To be specified".'
        },
        {
          key: 'noticeDeadline',
          label: 'Notice deadline',
          description: 'Last day to serve a notice without the lease being renewed: the term minus the notice period.'
        },
        {
          key: 'expectedAction',
          label: 'Expected action',
          description:
            'What you must do, with its deadline: "Serve the notice before …", "Will be renewed on …", "Decide: renew or give notice", "Renewal request expected from the tenant before …", "Reply to the request before …", "Organise the move-out", "Regularise" or "Renewal to be specified".'
        },
        {
          key: 'situation',
          label: 'Situation',
          description: 'Where the lease stands regarding its end (see the statuses).'
        },
        { key: 'balanceDue', label: 'Balance due', description: 'Amount the tenant still owes on this lease.' },
        { key: 'manager', label: 'Manager', description: 'Manager of the lease.' },
        { key: 'actions', label: 'Actions', description: 'Menu of the actions available on the lease.' }
      ],
      statuses: [
        { value: 'UPCOMING', label: 'Upcoming', description: 'The term is ahead and nothing is decided.' },
        {
          value: 'TACIT_RENEWAL_PLANNED',
          label: 'Tacit renewal planned',
          description: 'The lease will renew by itself at the term: "Tacit" renewal, nothing blocking.'
        },
        {
          value: 'NOTICE_IN_PROGRESS',
          label: 'Notice in progress',
          description:
            'A served (or contested) notice is waiting for its effective date, or a termination is dated in the future.'
        },
        {
          value: 'OVERDUE',
          label: 'Expired, to be regularised',
          description: 'The term has passed and no decision is recorded. No new rent is generated.'
        },
        {
          value: 'ENDED',
          label: 'Completed',
          description: 'The lease is completed and the keys are returned.'
        },
        {
          value: 'HOLDING_OVER',
          label: 'Holding over',
          description: 'The lease is completed but the key handover is not recorded.'
        },
        {
          value: 'EXIT_IN_PROGRESS',
          label: 'Move-out in progress',
          description: 'The keys are returned and the exit file remains open.'
        },
        { value: 'IN_LITIGATION', label: 'In dispute', description: 'A dispute case is open on this lease.' },
        { value: 'CLOSED', label: 'Closed', description: 'The lease is closed: it is read-only.' },
        { value: 'OPEN_ENDED', label: 'Open-ended', description: 'The lease has no end date.' }
      ],
      notes: [
        'When several situations apply, the most advanced one wins: "Closed", then "In dispute", "Move-out in progress", "Holding over", "Completed", "Notice in progress", "Expired, to be regularised".',
        'The "Notice deadline" column cannot be sorted; "Expected action" sorts by its deadline.',
        'Ticked leases can receive the bulk action "Generate the due-date notices of the selection" (500 leases at most): the result lists the notices generated and the failures with their reason.'
      ]
    },
    consequences: ['The table is calculated each time it is opened: no situation is stored in the lease.'],
    faq: [
      {
        q: 'What should I do with a lease marked "Renewal to be specified"?',
        a: 'Enter its renewal mode in the "Lease ending" tab of the lease, or qualify several leases at once with "Qualify the renewal".'
      },
      {
        q: 'Why is "Expected action" "Decide: renew or give notice"?',
        a: 'The lease is "By express agreement", or its tacit renewal is blocked. The deadline is the notice deadline: without a decision, it will not renew by itself.'
      },
      {
        q: 'Is the balance due up to date?',
        a: 'It shows the lease balance at the moment you open the screen.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Viewing the table requires "View leases".' },
    related: [{ label: 'Lease endings', helpId: 'locatif.finsdebail.liste' }],
    keywords: ['columns', 'situation', 'expected action', 'days remaining', 'balance due', 'notice deadline', 'export']
  },
  {
    id: 'locatif.finsdebail.liste.qualification',
    kind: 'section',
    title: 'Qualify the renewal of several leases',
    summary:
      'Leases entered before this feature have a renewal set to "To be specified". This window sets the renewal mode of all ticked leases in one go.',
    purpose:
      'The application invents nothing about your old leases: you say whether a lease renews by itself ("Tacit"), only by agreement ("By express agreement") or never ("Non-renewable"). Until then, the expected action stays "Renewal to be specified".',
    steps: [
      { title: 'Tick the leases', detail: 'Tick the table rows, or the header box for the whole page.' },
      { title: 'Click "Qualify the renewal"', detail: 'The "Bulk actions" bar appears as soon as a lease is ticked.' },
      {
        title: 'Choose the "Renewal mode"',
        detail:
          '"Tacit", "By express agreement" or "Non-renewable". You can add a "Renewal duration (months), optional".'
      },
      {
        title: 'Click "Apply"',
        detail: 'The result shows the number of leases updated and those skipped, with the reason.'
      }
    ],
    consequences: [
      'Up to 500 leases at a time.',
      'A lease that is not found, closed or inactive is skipped, without blocking the others.',
      'Choosing "Tacit" allows these leases to renew automatically at their term, if the agency setting is on.'
    ],
    faq: [
      {
        q: 'What should I choose for a residential lease?',
        a: 'The law renews a residential lease even if the contract says otherwise, in favour of a tenant acting in good faith: "Tacit" is the choice suggested by default. Have your choice validated by a court officer (commissaire de justice) or a lawyer.'
      },
      {
        q: 'And for a professional lease?',
        a: 'The choice suggested by default is "By express agreement": it is up to the tenant to request the renewal within the deadlines.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Requires "Edit leases".' },
    related: [
      { label: 'Lease endings', helpId: 'locatif.finsdebail.liste' },
      { label: '"Lease ending" tab of the lease', helpId: 'locatif.finsdebail.onglet' }
    ],
    keywords: ['to be specified', 'qualify', 'renewal', 'existing leases', 'bulk', 'bulk actions']
  },
  {
    id: 'locatif.finsdebail.onglet',
    kind: 'section',
    title: '"Lease ending" tab of the lease page',
    summary:
      "This tab brings together the lease duration, its renewal mode, the notice periods and the situation of the term. It is used to qualify a lease and to record the owner's decision.",
    purpose:
      'This is where you say how the lease ends or continues. The application derives from it the notice deadline and the expected action of the "Lease endings" table.',
    howToRead: {
      notes: [
        '"Term situation" card: "Situation", "Expected action", "Days remaining", "Notice deadline", "Renewals already made", "Key handover" and "Legal reference". For a professional lease, "Renewal request deadline" and "Landlord reply deadline" are added.',
        '"Duration and end of the lease" card: "Lease type", "Duration (months)", "Renewal", "Duration of each renewal (months)", "Landlord notice (months)", "Tenant notice (months)". For a professional lease: "Termination clause by operation of law" and "Start of operation".',
        '"Owner instruction" card: "Renew", "Take back" or "Let the agency decide", with an optional note. The owner can also give it from the portal.',
        'A warning appears if a notice or a renewal duration is below the legal minimum. It quotes the article and does not block saving, to allow for older contracts.',
        'Below these cards, the "Occupancy indemnity" card: see its sheet.'
      ]
    },
    steps: [
      {
        title: 'Check the lease type',
        detail: 'It selects the default periods. If empty, it is deduced from the property type.'
      },
      { title: 'Choose the "Renewal"', detail: '"Tacit", "By express agreement" or "Non-renewable".' },
      { title: 'Set the notice periods', detail: 'Leave "Default value" to use the agency settings.' },
      { title: 'Click "Save"', detail: 'The button becomes active as soon as a field changes.' }
    ],
    consequences: [
      'The duration is calculated from the lease dates; with no end date, the lease is "Open-ended".',
      'What the system does by itself: at the end date of a "Tacit" lease, the daily task renews it for the same duration at the same rent, generates the installments and informs the manager.',
      'What stays manual: renewing a "By express agreement" lease, serving a notice, qualifying a "To be specified" lease.',
      'Legal periods and articles are an aid, not legal advice: have them validated by a court officer (commissaire de justice) or a lawyer.'
    ],
    faq: [
      {
        q: 'Why is the "Save" button greyed out?',
        a: 'No field has changed, or you do not have the "Edit leases" right: the tab is then read-only.'
      },
      {
        q: 'What is the owner instruction for?',
        a: 'It keeps the owner\'s decision for this term. With "Take back" on a tacit lease, the expected action becomes serving the notice before the deadline: the lease is no longer announced as renewed.'
      },
      {
        q: 'What happens for a "Non-renewable" lease?',
        a: 'The expected action is "Organise the move-out". No automatic renewal is made.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'Viewing the tab requires "View leases". Editing its fields requires "Edit leases".'
    },
    related: [
      { label: 'Lease endings', helpId: 'locatif.finsdebail.liste' },
      { label: 'Lease ending settings', helpId: 'locatif.finsdebail.reglages' },
      { label: 'Occupancy indemnity', helpId: 'locatif.contentieux.indemnite' },
      { label: 'The tabs of the lease page', helpId: 'locatif.baux.fiche.onglets' }
    ],
    keywords: ['lease duration', 'renewal', 'notice', 'tacit', 'termination clause', 'owner instruction', 'lease type']
  },
  {
    id: 'locatif.finsdebail.reglages',
    kind: 'page',
    title: 'Lease ending settings',
    summary:
      'This screen sets, for the whole agency, the automatic renewal, the alerts, the retention period and the default notice periods. It is in the agency settings, under "Lease ending".',
    howToRead: {
      notes: [
        '"Automatic tacit renewal": when on, "Tacit" leases that have reached their term are renewed without any action from the manager. When off, they stay "Expired, to be regularised" and the manager is alerted.',
        '"Alert thresholds before the term": from 1 to 10 distinct values between 0 and 365 days (0 = the same day). Original values: 120, 90, 60, 30, 7 days before the term and the same day.',
        '"Weekly alert for expired leases": one reminder per week to the manager as long as the lease is expired or holding over.',
        '"Alert before the notice deadline": from 0 to 120 days before (15 originally), once per term.',
        '"Alert the tenant" and "Alert the owner": enable sending the due-date notice to each. The tenant receives it by e-mail or WhatsApp depending on their consents; without consent, nothing is sent.',
        '"Weekly summary" and "Summary day": one e-mail per manager, on the chosen day (Monday originally), listing the leases expired or due within 90 days awaiting a decision. No e-mail when the list is empty.',
        '"Retention period": 1 to 50 years after closing (10 originally). "Formal notice period": 1 to 90 days (8 originally). "Alert before the deposit refund": 0 to 30 days (7 originally).',
        '"Default notice (in months)": a "Landlord" notice and a "Tenant" notice for "Residential", "Professional" and "Other", applied when the lease does not set its own (from 0 to 60 months).'
      ]
    },
    steps: [
      { title: 'Set the renewal', detail: 'Turn "Automatic tacit renewal" on or off.' },
      {
        title: 'Set the alerts',
        detail: 'Add or remove thresholds with "Add a threshold", then choose who is alerted.'
      },
      {
        title: 'Set retention and notices',
        detail: 'Complete "Exit file and retention" and "Default notice (in months)".'
      },
      { title: 'Click "Save"', detail: 'The message "Settings saved" confirms it.' }
    ],
    consequences: [
      'Each alert is sent only once per threshold, per term and per recipient. A renewed lease changes term: its alerts start again.',
      'A notice set below the legal minimum can still be saved: a warning quotes the article.',
      'The settings apply to future leases as well as current ones.',
      'None of these settings deletes a lease or a document.'
    ],
    faq: [
      {
        q: 'I cannot change the settings. Why?',
        a: 'Only profiles that can "Close, archive and reopen leases" change them. Others see them read-only.'
      },
      {
        q: 'What does "Default values" at the top of the screen mean?',
        a: 'Your agency has not saved anything yet: these are the original values.'
      },
      {
        q: 'Is the tenant always informed?',
        a: 'No. The due-date notice is sent by e-mail or WhatsApp only if the tenant has a saved contact and has given consent.'
      }
    ],
    permissions: {
      feature: 'RENTAL',
      note: 'The screen requires the "Close, archive and reopen leases" right.'
    },
    related: [
      { label: 'Lease endings', helpId: 'locatif.finsdebail.liste' },
      { label: '"Lease ending" tab of the lease', helpId: 'locatif.finsdebail.onglet' },
      { label: 'Lease retention', helpId: 'locatif.cloture.conservation' }
    ],
    keywords: ['settings', 'alerts', 'thresholds', 'retention', 'default notice', 'automatic renewal', 'summary']
  },
  {
    id: 'locatif.finsdebail.calendrier',
    kind: 'page',
    title: 'Due dates calendar',
    summary:
      'The calendar places on a month the lease terms, notice deadlines, deposit refunds and, with the required right, hearings. You can export part of it to your calendar.',
    howToRead: {
      notes: [
        'Types of due dates: "Lease term and effect of notices", "Notice deadline", "Renewal (request or reply)", "Deposit refund", "Move-out (key handover, inspection)", "Hearings" and "Procedure deadlines".',
        'The "Hearings" and "Procedure deadlines" types only appear with the "View rental litigation" right.',
        'The links "See the lease endings table" and "See the indicators" are at the top of the page.'
      ]
    },
    steps: [
      { title: 'Choose the month', detail: 'Use the arrows "Previous month" and "Next month", or "Today".' },
      { title: 'Filter', detail: 'The "Types of due dates" menu limits the display to the chosen types.' },
      {
        title: 'Export',
        detail:
          '"Export to my calendar (.ics)" downloads the file "fins-de-bail.ics" for the month and the types displayed.'
      }
    ],
    consequences: [
      'The file contains the lease due dates (lease number and property), without any tenant name or dispute detail.',
      'Hearings and procedure deadlines are never exported: with no other type displayed, the button is greyed out.',
      'It is a file to import into your calendar: it does not update by itself.'
    ],
    faq: [
      {
        q: 'The calendar is empty. Is that normal?',
        a: 'The message "No due date this month" means no due date falls on this month for the chosen types. Change the month or the types.'
      },
      {
        q: 'Why do I not see the hearings?',
        a: 'They require the "View rental litigation" right.'
      },
      {
        q: 'Can I send the calendar to a colleague?',
        a: 'The .ics file contains no tenant or dispute data: you can share it, but keep it within the agency.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Viewing the calendar requires "View leases".' },
    related: [
      { label: 'Lease endings', helpId: 'locatif.finsdebail.liste' },
      { label: 'Lease ending indicators', helpId: 'locatif.finsdebail.indicateurs' }
    ],
    keywords: ['calendar', 'agenda', 'ics', 'due dates', 'hearings', 'deadlines', 'export']
  },
  {
    id: 'locatif.finsdebail.indicateurs',
    kind: 'page',
    title: 'Lease ending indicators',
    summary:
      'This screen summarises in figures the rent at risk, the expected vacancy, the fate of deposits and, with the required right, the cost of proceedings. Each "To follow" counter opens the lease endings table.',
    howToRead: {
      notes: [
        '"Rent at risk at 90 days": rent from leases that expire within 90 days.',
        '"Renewal rate over 12 months": leases renewed among those that reached their term over the last 12 months.',
        '"Expected vacancy at 90 days": number of vacant days expected; "No vacancy expected" when there is none.',
        '"Average deposit refund time": days between the key handover and the deposit refund, over the last 12 months.',
        '"Proceedings" block, restricted to the "View rental litigation" right: "Open cases by stage", "Claim in dispute", "Average duration of a proceeding" and "Average cost of a proceeding" (on cases closed over the last 12 months).',
        '"Not enough data" appears when the history is too short to calculate a figure.',
        '"To follow" block: the six table counters for 90 days; a click opens the table already filtered.'
      ]
    },
    consequences: ['These figures are calculated when the screen opens. They change nothing.'],
    faq: [
      {
        q: 'Why is the "Proceedings" block missing?',
        a: 'It requires the "View rental litigation" right.'
      },
      {
        q: 'What does "Not enough data" mean?',
        a: 'No lease or closed case yet allows this 12-month average to be calculated.'
      }
    ],
    permissions: { feature: 'RENTAL', note: 'Viewing the screen requires "View leases".' },
    related: [
      { label: 'Lease endings', helpId: 'locatif.finsdebail.liste' },
      { label: 'Due dates calendar', helpId: 'locatif.finsdebail.calendrier' }
    ],
    keywords: ['indicators', 'renewal rate', 'vacancy', 'rent at risk', 'statistics', 'claim']
  }
];

export default entries;
