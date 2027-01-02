import type { HelpEntry } from '../../../types';

/** “portails”模块“proprietaire-suivi”区域（简体中文）。 */
const entries: HelpEntry[] = [
  // ------------------------------------------------------------ Mon compte
  {
    id: 'portails.proprietaire.compte',
    kind: 'page',
    title: '我的账户',
    summary:
      '机构为您记录的往来账户：机构应付给您多少（或您应付给机构多少）、该余额的构成，以及机构向您划付的款项。本页面为只读。',
    purpose:
      '机构收取您房产的租金，扣除服务费和支出后，将余款划付给您。您可以在本页面核对这些分录，无需致电机构。本页面不能用于申请划款，也不能修改任何分录。',
    steps: [
      {
        title: '查看余额',
        detail:
          '页面顶部的语句说明余额的方向：“机构应付给您”、“您应付给机构”或“您的账户无欠款”。金额显示在语句下方，账户无欠款时除外。'
      },
      {
        title: '了解余额构成',
        detail: '“已收租金”、“管理费”、“服务费增值税”、“支出”和“已收到的划款”卡片详细列出余额的组成部分。'
      },
      {
        title: '查看划款',
        detail: '“已收到的划款”选项卡：机构向您支付的每一笔款项。'
      },
      {
        title: '查看每笔分录',
        detail: '“账务变动明细”选项卡：账户的全部分录，以及每笔分录之后的余额。'
      },
      {
        title: '搜索或导出',
        detail: '使用每个列表上方的搜索框，或列表的导出按钮。'
      },
      {
        title: '刷新',
        detail: '“刷新”按钮会重新加载账户。'
      }
    ],
    consequences: [
      '本页面为只读：您在此进行的任何操作都不会更改您的账户。分录由机构登记。',
      '已取消的划款仍会显示，并标记为“已取消”，以便您的历史记录保持完整。'
    ],
    faq: [
      {
        q: '“您应付给机构”是什么意思？',
        a: '余额为负数：已登记的服务费和支出超过了为您收取的租金。请联系机构了解后续处理方式。'
      },
      {
        q: '为什么有些卡片没有显示？',
        a: '“源泉扣缴”、“扣留的保证金”和“其他变动”仅在金额不为零时显示。'
      },
      {
        q: '我已收到一笔转账，但列表中没有。怎么办？',
        a: '只有机构登记过的划款才会显示。请要求机构登记该笔划款。'
      },
      {
        q: '账户无法加载。',
        a: '请点击“重试”。如果该提示再次出现，请联系您的机构。'
      }
    ],
    related: [
      { label: '余额及其卡片', helpId: 'portails.proprietaire.compte.solde' },
      { label: '已收到的划款', helpId: 'portails.proprietaire.compte.reversements' },
      { label: '账务变动明细', helpId: 'portails.proprietaire.compte.mouvements' }
    ],
    keywords: ['账户', '余额', '划款', '转账', '服务费', '对账单', '款项', '业主', '应付']
  },
  {
    id: 'portails.proprietaire.compte.solde',
    kind: 'section',
    title: '账户余额与指标',
    summary: '一句话说明谁应向谁付款，卡片则显示余额的构成。每张卡片显示一个以 FCFA 计的合计金额。',
    howToRead: {
      columns: [],
      notes: [
        '“机构应付给您”：余额为正数，即机构应划付给您的金额。“您应付给机构”：余额为负数。“您的账户无欠款”：余额为零。',
        '“已收租金”：机构为您的房产收到的租金。',
        '“管理费”和“服务费增值税”：机构因管理而扣除的费用，含税款。',
        '“支出”：机构为您的房产支付的费用（例如维修费）。',
        '“已收到的划款”：机构已支付给您的款项。',
        '“源泉扣缴”会减少余额；“扣留的保证金”会增加余额；“其他变动”汇总所有其他分录，并带正负号。这三张卡片仅在金额不为零时显示。'
      ]
    },
    consequences: ['这些数字是机构计算的合计金额，您无法在此修改。'],
    faq: [
      {
        q: '为什么余额与我预期收到的金额不一致？',
        a: '余额计入了所有合计项：已收租金减去服务费、税款、支出、划款和扣缴款。请浏览账务变动明细，查看每一笔分录。'
      },
      {
        q: '在哪里查看某项支出对应什么？',
        a: '在“账务变动明细”中：“名称”列描述每笔分录，“房产”列指明相关房产。'
      },
      {
        q: '我租户的保证金包含在我的余额中吗？',
        a: '仅包含机构已扣留的部分（“扣留的保证金”）。其余部分为租户代管，请在“保证金”页面查看。'
      }
    ],
    related: [
      { label: '保证金', helpId: 'portails.proprietaire.cautions' },
      { label: '账务变动明细', helpId: 'portails.proprietaire.compte.mouvements' }
    ],
    keywords: ['余额', '服务费', '增值税', '源泉扣缴', '支出', '已收租金']
  },
  {
    id: 'portails.proprietaire.compte.reversements',
    kind: 'table',
    title: '已收到的划款',
    summary: '每一行是机构向您支付的一笔款项。表格列出日期、编号、支付方式、支付凭证号、金额以及是否取消。',
    howToRead: {
      columns: [
        { key: 'date', label: '日期', description: '划款执行的日期。' },
        { key: 'number', label: '编号', description: '机构为该笔划款分配的编号。' },
        {
          key: 'mode',
          label: '模式',
          description: '现金、银行转账、支票、Mobile Money 或其他。'
        },
        {
          key: 'reference',
          label: '编号',
          description: '例如转账号或支票号。短横线（—）表示未登记任何凭证号。'
        },
        { key: 'montant', label: '金额', description: '支付的金额，以 FCFA 计。' },
        {
          key: 'statut',
          label: '状态',
          description: '有效划款此处为空；“已取消”表示该划款已被机构取消。'
        }
      ],
      statuses: [
        { value: 'VALIDATED', label: '（无标签）', description: '有效划款。' },
        {
          value: 'VOIDED',
          label: '已取消',
          description: '划款已被机构取消，但仍保留在历史记录中。'
        }
      ],
      notes: ['在手机上，每笔划款以卡片形式显示。']
    },
    steps: [
      { title: '搜索', detail: '在搜索框中输入编号或凭证号。' },
      { title: '筛选', detail: '按模式、状态或日期缩小列表范围。' },
      { title: '导出', detail: '导出按钮会下载列表，并保留筛选条件。' }
    ],
    faq: [
      {
        q: '为什么某笔划款显示“已取消”？',
        a: '机构在登记之后取消了它，例如为了更正错误。请向机构询问详情。'
      },
      {
        q: '列表是空的。',
        a: '“尚未进行任何划款。”：机构还没有向您划付任何款项。'
      },
      {
        q: '已取消的划款是否计入我的余额？',
        a: '请向您的机构确认：页面只显示状态，未说明其对余额的影响。'
      }
    ],
    related: [{ label: '我的账户', helpId: 'portails.proprietaire.compte' }],
    keywords: ['划款', '转账', '收到付款', '汇款', 'Mobile Money', '支票']
  },
  {
    id: 'portails.proprietaire.compte.mouvements',
    kind: 'table',
    title: '账务变动明细',
    summary: '每一行是您账户中的一笔分录：已收租金、服务费、支出、划款等。最后一列显示该分录之后的余额。',
    howToRead: {
      columns: [
        { key: 'date', label: '日期', description: '分录的日期。' },
        {
          key: 'type',
          label: '类型',
          description: '已收租金、管理费、服务费增值税、支出、划款、冲销、源泉扣缴或扣留的保证金。'
        },
        { key: 'libelle', label: '名称', description: '分录的文字说明，由机构填写。' },
        {
          key: 'bien',
          label: '房产',
          description: '相关房产；如没有，则显示租约编号。短横线（—）表示未关联任何房产或租约。'
        },
        {
          key: 'montant',
          label: '金额',
          description: '款项进入您的账户时前面带 +，款项从账户支出时以红色带减号显示。'
        },
        { key: 'solde', label: '变动后余额', description: '该分录刚完成后您的余额。' }
      ],
      notes: ['在手机上，每笔变动以卡片形式显示。']
    },
    steps: [
      { title: '搜索', detail: '输入名称、房产或租约编号。' },
      { title: '筛选', detail: '按类型、房产或日期缩小列表范围。' },
      { title: '导出', detail: '导出按钮会下载列表，并保留筛选条件。' }
    ],
    faq: [
      {
        q: '“冲销”是什么意思？',
        a: '机构撤销了此前的一笔分录。两行记录都会保留显示，以便留痕。'
      },
      {
        q: '为什么某个金额显示为红色？',
        a: '这是从您账户支出的款项（服务费、支出、划款…）。'
      },
      {
        q: '我看不懂某条名称。',
        a: '名称由机构填写。请联系机构，并说明日期和金额。'
      }
    ],
    related: [{ label: '余额与指标', helpId: 'portails.proprietaire.compte.solde' }],
    keywords: ['账务变动', '分录', '操作', '已收租金', '服务费', '支出']
  },

  // -------------------------------------------------- Dépôts de garantie
  {
    id: 'portails.proprietaire.cautions',
    kind: 'page',
    title: '保证金',
    summary: '跟踪您房产租户缴纳的保证金：应收金额、机构持有的金额、扣留金额，以及每笔保证金的历史记录。本页面为只读。',
    purpose: '保证金是租户入住时缴纳、由机构代为保管的款项。它不是收入：不计入您的收入。您可以在此查看其当前情况。',
    steps: [
      {
        title: '查看合计',
        detail: '“总计”（保证金笔数）、“持有总额”、“扣留总额”和“已释放总额”卡片汇总整体情况。'
      },
      {
        title: '浏览列表',
        detail: '每一行是一笔保证金，包含房产、租户、金额和状态。'
      },
      {
        title: '查看某笔保证金的历史',
        detail: '点击“账务变动”：弹出窗口列出每一项操作（收取、扣留、退还…）。'
      },
      { title: '刷新', detail: '“刷新”按钮会重新加载列表。' }
    ],
    consequences: [
      '本页面为只读：保证金由机构管理。',
      '保证金绝不计入您的收入，也不计入“我的账户”余额，机构扣留的部分（“扣留的保证金”）除外。'
    ],
    faq: [
      {
        q: '“持有金额”和“扣留金额”有什么区别？',
        a: '“持有金额”是机构为租户保管的款项（已收取减去已退还和已没收）。“扣留金额”包括正在扣留中的款项和已没收的款项。'
      },
      {
        q: '为什么状态是“待处理”？',
        a: '该笔保证金尚未收取任何款项。'
      },
      {
        q: '我看不到任何保证金。',
        a: '您的房产没有登记任何保证金：页面显示“未找到保证金”。'
      }
    ],
    related: [
      { label: '保证金表格', helpId: 'portails.proprietaire.cautions.tableau' },
      { label: '我的账户', helpId: 'portails.proprietaire.compte' }
    ],
    keywords: ['保证金', '押金', '担保金', '退款', '扣留', '租户']
  },
  {
    id: 'portails.proprietaire.cautions.indicateurs',
    kind: 'section',
    title: '保证金合计',
    summary: '四张卡片汇总您的保证金：笔数、持有金额、扣留金额和释放金额。',
    purpose: '您无需逐行阅读列表，即可一眼了解租户保证金的情况。',
    howToRead: {
      notes: [
        '总计：您房产的保证金笔数。',
        '持有总额：机构为租户保管的款项（已收取，减去已退还，减去已没收）。',
        '扣留总额：正在扣留中的款项加上已没收的款项。',
        '已释放总额：对于状态为“已退款”或“已没收”的保证金，即保证金金额减去机构仍持有的部分。',
        '金额以 FCFA 计，统计您的全部保证金，而不仅是当前页面显示的部分。'
      ]
    },
    faq: [
      {
        q: '这些款项算在我的收入里吗？',
        a: '不算。保证金是为租户保管的款项，不计入您的收入。'
      },
      {
        q: '为什么“已释放总额”为零？',
        a: '您还没有任何保证金处于“已退款”或“已没收”状态。'
      },
      {
        q: '在哪里查看每笔保证金的详情？',
        a: '在下方列表中：“持有金额”列和“账务变动”按钮提供详细信息。'
      }
    ],
    related: [{ label: '保证金', helpId: 'portails.proprietaire.cautions' }],
    keywords: ['持有总额', '扣留总额', '已释放总额', '保证金', '押金']
  },
  {
    id: 'portails.proprietaire.cautions.tableau',
    kind: 'table',
    title: '保证金列表',
    summary: '您房产的每笔保证金占一行。您可以看到应收金额、机构持有和扣留的金额以及保证金的状态。',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: '房产', description: '出租房产的地址。' },
        { key: 'tenantName', label: '租户', description: '租约的主要租户。' },
        { key: 'depositAmount', label: '保证金金额', description: '该笔保证金的应收金额，以 FCFA 计。' },
        {
          key: 'currentHeldAmount',
          label: '持有金额',
          description: '机构为租户保管的款项：已收取，减去已退还，减去已没收。'
        },
        {
          key: 'withheldAmount',
          label: '扣留金额',
          description: '正在扣留中的款项加上已没收的款项。未动用的保证金为零。点击表头可排序。'
        },
        { key: 'status', label: '状态', description: '保证金的状态（见下文）。' },
        {
          key: 'actions',
          label: '操作',
          description: '“账务变动”打开该笔保证金的历史记录。'
        }
      ],
      statuses: [
        { value: 'PENDING', label: '待处理', description: '尚未收取任何款项。' },
        {
          value: 'COLLECTED',
          label: '已收取',
          description: '保证金已到账，且未登记任何扣留或退还。'
        },
        { value: 'HELD', label: '扣留中', description: '保证金的一部分已被扣留。' },
        { value: 'REFUNDED', label: '已退款', description: '已有款项退还给租户。' },
        { value: 'FORFEITED', label: '已没收', description: '已有款项被没收。' }
      ],
      notes: ['状态根据保证金的各项金额推定，顺序为：先扣留中，其次已退款，最后已没收。']
    },
    steps: [
      { title: '打开历史记录', detail: '在相应行点击“账务变动”。' },
      { title: '导出', detail: '导出按钮会下载列表。' }
    ],
    faq: [
      {
        q: '为什么一笔“已退款”的保证金仍显示持有金额？',
        a: '退款可能只是部分退款。持有金额是机构仍保管的部分。'
      },
      {
        q: '由谁决定扣留或退还？',
        a: '这些操作由机构登记。您可以在此查看，但不能修改。'
      },
      {
        q: '这些金额包含在我的收入中吗？',
        a: '不包含。保证金是为租户保管的款项，并非收入。'
      }
    ],
    related: [{ label: '账务变动历史', helpId: 'portails.proprietaire.cautions.mouvements' }],
    keywords: ['保证金', '押金', '扣留', '已退款', '已没收', '持有']
  },
  {
    id: 'portails.proprietaire.cautions.mouvements',
    kind: 'table',
    title: '单笔保证金的账务变动历史',
    summary: '一笔保证金上登记的全部操作列表，按从新到旧排列。通过“账务变动”打开。',
    howToRead: {
      columns: [
        {
          key: 'type',
          label: '类型',
          description: '收取、扣留、解冻、退还、没收或调整。'
        },
        { key: 'amount', label: '金额', description: '操作的金额，以 FCFA 计。' },
        { key: 'createdAt', label: '日期', description: '登记的日期和时间。' },
        { key: 'note', label: '备注', description: '机构的备注。短横线（-）表示没有备注。' },
        { key: 'createdBy', label: '创建人', description: '登记该操作的机构人员。' }
      ]
    },
    faq: [
      {
        q: '“解冻”是什么意思？',
        a: '一笔被扣留的款项获得释放。该名称来自机构；如有疑问，请向机构询问详情。'
      },
      {
        q: '为什么窗口是空的？',
        a: '该笔保证金上未登记任何操作：“未找到账务变动”。'
      },
      {
        q: '我可以更正某项操作吗？',
        a: '不可以，只有机构可以更正。'
      }
    ],
    related: [{ label: '保证金列表', helpId: 'portails.proprietaire.cautions.tableau' }],
    keywords: ['账务变动', '历史', '收取', '扣留', '退还', '没收']
  },

  // -------------------------------------------------- Maintenance
  {
    id: 'portails.proprietaire.incidents',
    kind: 'page',
    title: '维护',
    summary: '跟踪您房产上开立的维护工单：维修、故障、工程。您可以查看每张工单的进展；工单由机构处理。',
    purpose:
      '当租户报告问题或机构自行开立时，就会生成一张工单。本页面让您无需致电机构即可了解情况。本页面不能创建、回复或关闭工单。',
    steps: [
      {
        title: '查看合计',
        detail: '“总计”、“未关闭”（已上报的工单）、“进行中”（处理中或已指派）和“已解决”会随您的筛选条件变化。'
      },
      {
        title: '搜索和筛选',
        detail: '搜索标题或房产，然后按状态、优先级、类别或房产筛选。'
      },
      { title: '打开工单', detail: '点击“详情”查看完整信息。' },
      { title: '刷新', detail: '“刷新”按钮会重新加载列表。' }
    ],
    consequences: ['本页面为只读：您既不能创建也不能修改工单。', '工单的费用不在此显示。'],
    faq: [
      {
        q: '如何报告我房产中的故障？',
        a: '不能通过本页面：请联系机构，或请您的租户在其门户中报告。'
      },
      {
        q: '“未关闭”统计的是什么？',
        a: '状态为“已上报”、尚未受理的工单。'
      },
      {
        q: '为什么筛选时合计数会变化？',
        a: '合计数是根据符合筛选条件的工单计算的。'
      }
    ],
    related: [
      { label: '工单表格', helpId: 'portails.proprietaire.incidents.tableau' },
      { label: '工单详情', helpId: 'portails.proprietaire.incidents.detail' }
    ],
    keywords: ['维护', '故障', '报修', '维修', '工单', '工程', '管道', '电气']
  },
  {
    id: 'portails.proprietaire.incidents.indicateurs',
    kind: 'section',
    title: '工单合计',
    summary: '四张卡片统计您的维护工单：总数、未关闭、进行中和已解决。',
    purpose: '您可以一眼看出有多少工单在等待机构处理，有多少已经解决。',
    howToRead: {
      notes: [
        '总计：符合搜索和筛选条件的全部工单。',
        '未关闭：状态为“已上报”、尚未受理的工单。',
        '进行中：正在处理或已指派的工单。',
        '已解决：状态为“已解决”的工单。',
        '其他状态的工单仅计入“总计”。',
        '数字根据全部符合条件的工单计算，而不仅是当前页面显示的部分。'
      ]
    },
    faq: [
      {
        q: '为什么三张卡片之和小于总数？',
        a: '既非已上报、也非进行中或已解决的工单，仅计入“总计”。'
      },
      {
        q: '筛选时数字会变化，这正常吗？',
        a: '正常，卡片会随您选择的搜索和筛选条件变化。'
      },
      {
        q: '在哪里查看工单费用？',
        a: '本页面上任何位置都看不到：工单费用不显示。'
      }
    ],
    related: [{ label: '维护', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['未关闭', '进行中', '已解决', '工单', '维护']
  },
  {
    id: 'portails.proprietaire.incidents.tableau',
    kind: 'table',
    title: '工单列表',
    summary: '每一行是您某处房产的一张维护工单，包含类别、优先级、状态和日期。',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: '房产', description: '相关房产的地址。' },
        { key: 'title', label: '标题', description: '问题的概要。' },
        { key: 'category', label: '类别', description: '管道、电气、空调或其他。' },
        { key: 'priority', label: '优先级', description: '低、中、高或紧急。' },
        { key: 'status', label: '状态', description: '工单的进展（见下文）。' },
        { key: 'createdAt', label: '日期', description: '工单的创建日期。' },
        { key: 'actions', label: '操作', description: '“详情”打开工单信息。' }
      ],
      statuses: [
        { value: 'DECLARED', label: '已上报', description: '问题已报告，尚未受理。' },
        {
          value: 'ASSIGNED',
          label: '已指派',
          description: '工单已交给某位人员或服务商。'
        },
        { value: 'IN_PROGRESS', label: '进行中', description: '处理已经开始。' },
        { value: 'RESOLVED', label: '已解决', description: '问题已经解决。' },
        { value: 'CANCELED', label: '已取消', description: '工单已取消。' }
      ],
      notes: ['最新的工单排在最前面。']
    },
    steps: [
      { title: '搜索', detail: '输入标题或地址。' },
      { title: '筛选', detail: '状态、优先级、类别或房产。' },
      { title: '打开', detail: '点击“详情”。' },
      { title: '导出', detail: '导出按钮会下载列表，并保留筛选条件。' }
    ],
    faq: [
      {
        q: '我知道某张工单，但看不到它。',
        a: '请检查您的筛选条件。仅显示您自己房产的工单。'
      },
      {
        q: '由谁更改状态？',
        a: '由机构在处理过程中更改。'
      },
      {
        q: '为什么看不到任何费用？',
        a: '本页面不显示维护费用。'
      }
    ],
    related: [{ label: '工单详情', helpId: 'portails.proprietaire.incidents.detail' }],
    keywords: ['工单', '故障', '优先级', '紧急', '状态', '维护']
  },
  {
    id: 'portails.proprietaire.incidents.detail',
    kind: 'section',
    title: '工单详情',
    summary: '工单的完整信息：基本信息、附件、评论和状态历史。通过“详情”打开。',
    howToRead: {
      notes: [
        '基本信息：标题、状态、类别、优先级、房产、创建日期、位置（如有）和说明。',
        '“指派的服务商”：指定的服务商，如已知其电话则一并显示（仅在有服务商时出现）。“指派用户”：机构中负责该工单的人员，或“未指派”。',
        '“附件”：与工单相关的文件，可下载。',
        '“评论”：围绕工单交流的消息，附作者和日期。',
        '“状态历史”：每一次状态变更，从原状态到新状态，附日期、备注（如有）和操作人员。'
      ]
    },
    faq: [
      {
        q: '为什么历史记录中显示英文单词（DECLARED、IN_PROGRESS）？',
        a: '历史记录按应用存储的原值显示状态：DECLARED = 已上报，ASSIGNED = 已指派，IN_PROGRESS = 进行中，RESOLVED = 已解决，CANCELED = 已取消。'
      },
      {
        q: '我可以写评论吗？',
        a: '不可以，该窗口为只读。'
      },
      {
        q: '在哪里查看维修费用？',
        a: '此处不显示。请向机构询问。'
      }
    ],
    related: [{ label: '工单列表', helpId: 'portails.proprietaire.incidents.tableau' }],
    keywords: ['工单', '详情', '评论', '附件', '历史', '服务商']
  },

  // -------------------------------------------------- Documents
  {
    id: 'portails.proprietaire.documents',
    kind: 'page',
    title: '文档',
    summary: '与您房产相关的租赁文件：租赁合同、补充协议、收据、押金收据和结算单。您可以搜索、筛选和下载。',
    purpose:
      '机构为管理您的房产而生成这些文件。您可以在此找到与您房产的某份租约、某期应付款项或某笔付款相关联的文件，无需向机构索取。',
    steps: [
      { title: '搜索', detail: '输入文件标题或编号。' },
      { title: '筛选', detail: '选择一个或多个类型，或一处房产。' },
      {
        title: '阅读列表',
        detail: '文件按类型分卡片排列，并显示状态、房产和开具日期。'
      },
      { title: '下载', detail: '在文件所在行点击“下载”。' },
      { title: '翻页', detail: '如果列表较长，请使用页面底部的分页控件。' }
    ],
    consequences: [
      '下载会将文件保存到您的设备上，不会更改任何内容。',
      '仅显示您自己房产的文件。已取消的文件不会显示。'
    ],
    faq: [
      {
        q: '“草稿”是什么意思？',
        a: '文件尚未定稿。“终版”表示已确认的文件；已取消的文件不显示。'
      },
      {
        q: '下载失败。',
        a: '页面会显示错误消息。请重试，如问题持续请联系机构：该文件可能未被保存。'
      },
      {
        q: '我的资产文件（产权证书、图纸）在哪里？',
        a: '在“我的资产组合”中某处房产的详情页的“文档”选项卡中（前提是您的机构已启用该视图）。'
      }
    ],
    related: [{ label: '资产组合中的房产详情', helpId: 'portails.proprietaire.patrimoine-detail' }],
    keywords: ['文件', '合同', '收据', '补充协议', '结算单', '下载', 'PDF']
  },
  {
    id: 'portails.proprietaire.documents.liste',
    kind: 'section',
    title: '按类型分类的文件',
    summary: '页面上的文件按类型分组，每种类型有一张卡片并显示文件数量。每一行显示标题、状态、房产和日期。',
    howToRead: {
      statuses: [
        { value: 'DRAFT', label: '草稿', description: '尚未定稿的文件。' },
        { value: 'FINAL', label: '终版', description: '已确认的文件。' },
        {
          value: 'VOID',
          label: '已取消',
          description: '该状态存在，但此类文件不在门户中显示。'
        }
      ],
      notes: [
        '类型：租赁合同、补充协议、租金收据、收据、押金收据、结算单、其他。',
        '标记中的数字是当前页面显示的数量，而非总数。',
        '“开具日期”是文件的开具日期，可能缺失。'
      ]
    },
    faq: [
      {
        q: '为什么缺少某种类型？',
        a: '您的房产没有该类型的文件，或该文件位于其他页面，或不符合您的筛选条件。'
      },
      {
        q: '“租金收据”和“收据”有什么区别？',
        a: '它们在应用中是两种不同的类型。如有疑问，请打开文件查看。'
      },
      {
        q: '某个文件没有标题。',
        a: '此时页面显示其编号或一个简短标识符。'
      }
    ],
    related: [{ label: '文档', helpId: 'portails.proprietaire.documents' }],
    keywords: ['文件类型', '草稿', '终版', '收据', '合同']
  },

  // -------------------------------------------------- Rapports
  {
    id: 'portails.proprietaire.rapports',
    kind: 'page',
    title: '报告',
    summary: '用于下载文件的三个表单：收入报告、入住率报告，或数据导出（付款、应付款项、租约）。',
    purpose: '这些文件可用于您的记账或存档。内容仅涉及您的房产。不会向任何人发送任何内容：文件下载到您的设备上。',
    steps: [
      {
        title: '选择表单',
        detail: '“收入报告”、“入住率报告”或“数据导出”。'
      },
      {
        title: '填写字段',
        detail: '标有必填标记的字段必须填写；“选填”字段可以留空。'
      },
      { title: '生成', detail: '点击“生成报告”（或“导出数据”）。' },
      {
        title: '获取文件',
        detail: '浏览器会下载文件；系统会提示成功或失败。'
      }
    ],
    consequences: ['生成报告不会更改任何数据。', '报告直接下载，不提供预览：请从下载文件夹中打开。'],
    faq: [
      {
        q: '为什么我什么也没收到？',
        a: '如果生成失败（例如您的账户未关联任何房产），页面会显示错误消息。'
      },
      {
        q: '应选择哪种格式？',
        a: 'PDF 适合阅读或打印；CSV 或 Excel 适合在电子表格中处理数字。'
      },
      {
        q: '报告中会包含其他业主的房产吗？',
        a: '不会，仅包含您的房产。'
      }
    ],
    related: [
      { label: '收入报告', helpId: 'portails.proprietaire.rapports.revenus' },
      { label: '入住率报告', helpId: 'portails.proprietaire.rapports.occupation' },
      { label: '数据导出', helpId: 'portails.proprietaire.rapports.export' }
    ],
    keywords: ['报告', '导出', 'PDF', 'Excel', 'CSV', '收入', '入住率', '下载']
  },
  {
    id: 'portails.proprietaire.rapports.revenus',
    kind: 'section',
    title: '收入报告',
    summary: '按房产和月份汇总所选期间内已收租金的文件。可下载为 PDF、CSV 或 Excel。',
    howToRead: {
      notes: [
        '期间：必填，从开始日期到结束日期。仅统计该期间内成功的付款。',
        '房产：选填。留空时，报告涵盖您的全部房产。',
        '格式：PDF（默认）、CSV 或 Excel。',
        '文件包含收入总额、付款笔数，以及按房产和按月份的明细。',
        '收取的保证金不是收入：不计入。'
      ]
    },
    steps: [
      { title: '期间', detail: '选择开始日期和结束日期。' },
      { title: '房产', detail: '如有需要，将报告限定于某处房产。' },
      { title: '格式', detail: 'PDF、CSV 或 Excel。' },
      { title: '生成', detail: '点击“生成报告”。' }
    ],
    consequences: ['文件名为“revenue-report”后接当天日期。'],
    faq: [
      {
        q: '总额与我的“我的账户”对账单不一致。',
        a: '该报告统计期间内已收租金，不扣除服务费和支出。账户则会计入各项扣除和划款。'
      },
      {
        q: '表单无法提交。',
        a: '期间和格式为必填项。'
      },
      {
        q: '选择某处房产后出错。',
        a: '只接受您自己的房产；不在您列表中的房产会按找不到处理。'
      }
    ],
    related: [{ label: '收入', to: '/owner/revenues' }],
    keywords: ['收入', '已收租金', '财务报告', '期间']
  },
  {
    id: 'portails.proprietaire.rapports.occupation',
    kind: 'section',
    title: '入住率报告',
    summary: '说明所选日期哪些房产已出租或可用以及入住率的文件。可下载为 PDF、CSV 或 Excel。',
    howToRead: {
      notes: [
        '日期：必填，默认为今天。如果某房产有覆盖该日期的有效或已结束租约，则为“已出租”，否则为“可用”。',
        '格式：PDF（默认）、CSV 或 Excel。',
        '文件给出房产数量、已出租和可用房产数量、入住率，以及每处房产的当前租约（编号、租户、日期）。'
      ]
    },
    steps: [
      { title: '日期', detail: '选择要查看的日期（过去或当前）。' },
      { title: '格式', detail: 'PDF、CSV 或 Excel。' },
      { title: '生成', detail: '点击“生成报告”。' }
    ],
    consequences: ['该报告不针对某一处房产：它涵盖您的全部房产。'],
    faq: [
      {
        q: '能否查看过去某一日期的入住情况？',
        a: '可以：选择该日期即可。结果反映当时的租约，而非房产的当前状态。'
      },
      {
        q: '入住率是如何计算的？',
        a: '该日期已出租的房产数量除以您的房产总数。'
      },
      {
        q: '为什么某处有人居住的房产显示为“可用”？',
        a: '没有任何有效或已结束的租约覆盖所选日期。请与机构核对日期或租约。'
      }
    ],
    related: [{ label: '收入报告', helpId: 'portails.proprietaire.rapports.revenus' }],
    keywords: ['入住率', '出租率', '已出租', '可用', '空置']
  },
  {
    id: 'portails.proprietaire.rapports.export',
    kind: 'section',
    title: '数据导出',
    summary: '包含您的付款、应付款项或租约的 CSV 或 Excel 文件，可按期间和房产限定范围。',
    howToRead: {
      notes: [
        '数据类型：必填，“付款”、“应付款项”或“租约”。',
        '格式：Excel（默认）或 CSV。此导出不支持 PDF。',
        '期间和房产：选填。留空时，导出涵盖所有日期和您的全部房产。'
      ]
    },
    steps: [
      { title: '数据类型', detail: '付款、应付款项或租约。' },
      { title: '格式', detail: 'Excel 或 CSV。' },
      { title: '限定范围', detail: '如有需要，选择期间和房产。' },
      { title: '导出', detail: '点击“导出数据”。' }
    ],
    consequences: ['文件名以所选类型命名，后接“export”和当天日期。'],
    faq: [
      {
        q: '期间对租约有什么作用？',
        a: '待确认：页面对三种类型都提供该选项，但未说明其对租约的影响。'
      },
      {
        q: '我可以在 Excel 中打开 CSV 吗？',
        a: '可以。如果您希望得到开箱即用的文件，请选择 Excel。'
      },
      {
        q: '数据是否仅限于我的房产？',
        a: '是的，始终如此。'
      }
    ],
    related: [
      { label: '付款', to: '/owner/payments' },
      { label: '应付款项', to: '/owner/installments' }
    ],
    keywords: ['导出', 'Excel', 'CSV', '付款', '应付款项', '租约', '数据']
  },

  // -------------------------------------------------- Préférences
  {
    id: 'portails.proprietaire.preferences',
    kind: 'page',
    title: '偏好设置',
    summary: '目前只有一项设置：是否接收您机构的电子简报和通讯。点击后立即保存。',
    purpose: '您的机构可能会向您发送资讯、建议或优惠。此设置表明您是否接受这些消息。它与房产管理相关的消息无关。',
    steps: [
      { title: '打开页面', detail: '开关按您当前的选择显示“是”或“否”。' },
      { title: '更改', detail: '点击开关，从“否”切换为“是”，或反之。' },
      {
        title: '核实',
        detail: '系统会提示确认：“您将收到电子简报。”或“您将不再收到电子简报。”'
      }
    ],
    consequences: [
      '更改会立即保存，无需点击“保存”按钮。',
      '选择“是”时，机构可将您纳入向业主发送的电子简报名单。选择“否”时，您不会出现在名单中。',
      '您可以随时改变主意。'
    ],
    faq: [
      {
        q: '这会改变与我的租金或房产相关的消息吗？',
        a: '待确认：此设置仅针对电子简报。它不会停用管理类消息。'
      },
      {
        q: '我没有看到确认提示。',
        a: '如果保存失败，页面会显示错误消息。请重试。'
      },
      {
        q: '谁能看到我的选择？',
        a: '您的机构，它据此编制发送名单。'
      }
    ],
    related: [{ label: '接收电子简报', helpId: 'portails.proprietaire.preferences.newsletter' }],
    keywords: ['偏好设置', '电子简报', '通讯', '订阅', '同意']
  },
  {
    id: 'portails.proprietaire.preferences.newsletter',
    kind: 'section',
    title: '接收电子简报',
    summary: '一个“是”/“否”开关，用于授权您的机构向您发送电子简报和通讯（资讯、建议、优惠）。',
    howToRead: {
      notes: ['“是”：您同意接收这些消息。“否”：您拒绝接收（在您做出选择之前的默认值）。']
    },
    consequences: ['保存立即生效，且可随时撤销。', '机构会保存您的选择；其电子简报发送名单只包含选择了“是”的业主。'],
    faq: [
      {
        q: '如果我选择“否”会怎样？',
        a: '机构不再将您纳入电子简报的发送名单。'
      },
      {
        q: '我会收到多少条消息？',
        a: '这取决于您的机构；页面未作说明。'
      },
      {
        q: '我可以选择发送渠道（电子邮件、WhatsApp）吗？',
        a: '不可以，此设置不支持该功能。'
      }
    ],
    keywords: ['电子简报', '同意', '电子邮件', '通讯']
  },

  // -------------------------------------------------- Patrimoine
  {
    id: 'portails.proprietaire.patrimoine',
    kind: 'page',
    title: '我的资产组合',
    summary:
      '您房产的总览：您份额的估计价值、潜在资本收益、收益率和剩余借款。显示的信息取决于您的机构选择向您展示的内容。',
    purpose: '本页面帮助您衡量房产的价值及其带来的收益。本页面为只读：估值、借款和工程由机构录入。',
    steps: [
      {
        title: '查看卡片',
        detail: '“房产数量”始终显示。“估计价值（您的份额）”、“潜在资本收益”和“剩余本金”在您的机构启用后显示。'
      },
      {
        title: '浏览“您的房产”',
        detail: '每一行显示房产、您的份额，以及根据设置显示：估值、资本收益、收益率、剩余本金。'
      },
      { title: '打开房产', detail: '点击“查看详情”进入房产详情页。' },
      { title: '刷新', detail: '“刷新”按钮会重新加载视图。' }
    ],
    consequences: ['本页面为只读。', '如果机构隐藏资产组合视图，页面会显示“视图不可用”。'],
    faq: [
      {
        q: '为什么我看不到收益率或借款？',
        a: '由您的机构选择向您展示哪些内容（估值、收益率、借款、工程、文件）。请要求机构启用。'
      },
      {
        q: '“未填写”是什么意思？',
        a: '机构未录入该信息，例如没有任何估值或购置价格。它不等于零。'
      },
      {
        q: '“份额”中的“整套房产”是什么意思？',
        a: '您拥有该房产的全部产权。否则会以百分比显示您的份额。'
      },
      {
        q: '如何理解“潜在资本收益”？',
        a: '它是估计价值减去成本（购买价格和资本化支出）。在房产出售之前，该收益并未实际收到。'
      }
    ],
    related: [
      { label: '“您的房产”表格', helpId: 'portails.proprietaire.patrimoine.biens' },
      { label: '房产详情', helpId: 'portails.proprietaire.patrimoine-detail' }
    ],
    keywords: ['资产组合', '价值', '估值', '资本收益', '收益率', '借款', '份额']
  },
  {
    id: 'portails.proprietaire.patrimoine.indicateurs',
    kind: 'section',
    title: '资产组合关键数据',
    summary: '最多四张卡片汇总您的房产：数量、您份额的估计价值、潜在资本收益和剩余本金。由您的机构选择您能看到哪些。',
    purpose: '它们让您快速了解房产的价值以及尚需偿还的金额。',
    howToRead: {
      notes: [
        '房产数量：您资产组合中的房产数量。该卡片始终显示。',
        '估计价值（您的份额）：您各房产最近估值之和，每项按您的份额折算。如果没有任何房产有估值，则显示“未填写”。',
        '潜在资本收益：已知资本收益之和，按您的份额折算。如果无法计算任何一项，则显示“未填写”。',
        '剩余本金：进行中借款的剩余本金之和，按您的份额折算。',
        '后三张卡片仅在您的机构启用后显示（前两张取决于估值，最后一张取决于借款）。',
        '金额以 FCFA 计。'
      ]
    },
    faq: [
      {
        q: '为什么我只看到“房产数量”？',
        a: '您的机构既未启用估值显示，也未启用借款显示。请要求机构启用。'
      },
      {
        q: '“未填写”是什么意思？',
        a: '机构未录入该信息，例如没有任何估值。它不等于零。'
      },
      {
        q: '潜在资本收益是已收到的钱吗？',
        a: '不是。它是估算的差额，只有在房产出售时才会实际收到。'
      }
    ],
    related: [{ label: '我的资产组合', helpId: 'portails.proprietaire.patrimoine' }],
    keywords: ['估计价值', '潜在资本收益', '剩余本金', '房产数量', '资产组合']
  },
  {
    id: 'portails.proprietaire.patrimoine.biens',
    kind: 'table',
    title: '您的房产（资产组合）',
    summary: '每处房产一行：您的份额，以及根据机构设置显示的最近估值、资本收益、收益率和剩余本金。',
    howToRead: {
      columns: [
        { key: 'title', label: '房产', description: '房产名称及其地址。' },
        {
          key: 'ownerSharePercent',
          label: '份额',
          description: '以百分比表示的您的份额；如您拥有全部产权，则为“整套房产”。'
        },
        {
          key: 'valuation',
          label: '最近估值',
          description: '房产最新的估计价值，以 FCFA 计；没有则显示短横线（—）。'
        },
        {
          key: 'latentCapitalGain',
          label: '潜在资本收益',
          description: '估计价值减去成本。两者缺一时显示“未填写”。'
        },
        {
          key: 'grossYield',
          label: '毛收益率',
          description: '年租金除以估计价值。'
        },
        {
          key: 'netYield',
          label: '净收益率',
          description: '年租金减去年度费用，再除以估计价值。'
        },
        {
          key: 'netNetYield',
          label: '扣贷后净收益率',
          description: '租金减去费用和未来 12 个月的借款月供，再除以成本。仅在借款可见时显示。'
        },
        {
          key: 'loanSummary',
          label: '剩余本金',
          description: '该房产有效借款尚需偿还的金额。'
        }
      ],
      notes: [
        '估值、收益率和借款相关列仅在您的机构启用后显示。',
        '收益率按整套房产的价值计算；卡片合计则按您的份额折算。',
        '收益率显示“未填写”表示未登记任何估计价值。'
      ]
    },
    steps: [
      { title: '打开房产', detail: '点击行末的“查看详情”。' },
      { title: '导出', detail: '导出按钮会下载列表。' }
    ],
    faq: [
      {
        q: '为什么我的收益率显示“未填写”？',
        a: '没有估计价值就无法计算收益率。机构需要录入一项估值。'
      },
      {
        q: '收益率是否考虑了我的份额？',
        a: '没有，它按整套房产计算。合计卡片则按您的份额折算。'
      },
      {
        q: '列表中缺少某处房产。',
        a: '仅显示与您关联的房产。请要求机构核实产权归属。'
      }
    ],
    related: [{ label: '我的资产组合', helpId: 'portails.proprietaire.patrimoine' }],
    keywords: ['房产', '收益率', '估值', '资本收益', '份额', '剩余本金']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail',
    kind: 'page',
    title: '资产组合中的房产详情',
    summary:
      '机构就您某处房产登记的全部信息：您的份额、估值、收益率、借款、工程和文件。显示哪些区块取决于您的机构设置。',
    purpose: '您可以在此跟踪某处具体房产的价值和盈利情况。本页面为只读：数据由机构录入和更新。',
    steps: [
      {
        title: '核对您的份额',
        detail: '“份额”卡片显示“整套房产”或您持有的百分比。'
      },
      {
        title: '查看估值和收益率',
        detail: '“估值”和“收益率”卡片（如可见）。'
      },
      {
        title: '打开选项卡',
        detail: '“估值历史”、“借款”、“工程”或“文档”。'
      },
      { title: '下载文件', detail: '在“文档”中点击“下载”。' },
      { title: '返回', detail: '“返回”按钮带您回到“我的资产组合”。' }
    ],
    consequences: ['本页面为只读。', '下载文件会将其保存到您的设备上，不会更改任何内容。'],
    faq: [
      {
        q: '为什么缺少某个选项卡？',
        a: '您的机构选择不显示它，或没有可展示的内容（只有存在估值记录时才会显示估值历史）。'
      },
      {
        q: '“视图不可用”是什么意思？',
        a: '资产组合视图被机构隐藏，或该房产不属于您。'
      },
      {
        q: '我的修改没有生效。',
        a: '您无法在此修改任何内容；数据由机构录入。'
      }
    ],
    related: [{ label: '我的资产组合', helpId: 'portails.proprietaire.patrimoine' }],
    keywords: ['房产', '详情', '资产组合', '估值', '收益率', '借款', '工程']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.quote-part',
    kind: 'section',
    title: '份额',
    summary: '您在该房产中的份额：如拥有全部产权则为“整套房产”，否则为百分比。',
    howToRead: {
      notes: [
        '该份额用于计算“我的资产组合”页面的合计数（估计价值、资本收益、剩余本金）。',
        '房产详情页上的金额针对整套房产，而非您的份额。'
      ]
    },
    faq: [
      { q: '我的份额有误。', a: '请告知机构：该数据由机构登记。' },
      { q: '“整套房产”是什么意思？', a: '您拥有该房产的 100%。' },
      {
        q: '我的收入是否按此份额分配？',
        a: '请向您的机构确认：本页面未说明租金的分配方式。'
      }
    ],
    keywords: ['份额', '按份共有', '占比', '共有物业']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.valorisation',
    kind: 'section',
    title: '估值',
    summary: '房产的最近估计价值、估值日期、购置价格和潜在资本收益。在您的机构启用估值后可见。',
    howToRead: {
      notes: [
        '“估计价值”：最近一次登记的价值，以 FCFA 计。',
        '“估值日期”：该估值的日期。',
        '“购置价格”：购买该房产的花费；未录入时显示“未填写”。',
        '“潜在资本收益”：估计价值减去成本。购置价格未知时显示“未填写”。'
      ]
    },
    faq: [
      {
        q: '为什么显示“尚未登记任何估值。”？',
        a: '机构尚未录入该房产的估值。'
      },
      {
        q: '资本收益是实际收益吗？',
        a: '不是，它是“潜在”的：只有房产按该价格出售时才成为收益。'
      },
      {
        q: '由谁估价？',
        a: '由机构登记；历史记录中注明方式（手工、市场估价或专家评估）。'
      }
    ],
    keywords: ['估值', '估计价值', '资本收益', '购置价格']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.rendement',
    kind: 'section',
    title: '收益率',
    summary: '以百分比表示的房产收益率，以及年租金和年度支出。在您的机构启用收益率后可见。',
    howToRead: {
      notes: [
        '“毛收益率”：年租金除以估计价值。',
        '“净收益率”：（年租金减去年度支出）除以估计价值。',
        '“扣贷后净收益率”：再扣除未来 12 个月的借款月供，并与成本相比。仅在借款可见时显示。',
        '“年租金”：该房产有效租约的租金之和，折算为一年。“年度支出”：本年度的支出。',
        '“未填写”：无法计算，例如没有估计价值。'
      ]
    },
    faq: [
      {
        q: '为什么这些收益率会变化？',
        a: '它们随登记的有效租约、费用和最近估值而变化。'
      },
      {
        q: '我的数字看起来偏低。',
        a: '请与机构核对登记的估计价值和费用：它们直接参与计算。'
      },
      {
        q: '收益率有保证吗？',
        a: '没有，它只是根据登记数据计算的结果，并非承诺。'
      }
    ],
    keywords: ['毛收益率', '净收益率', '扣贷后净收益率', '盈利', '年租金']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.valorisations',
    kind: 'section',
    title: '估值历史',
    summary: '房产历次估值的列表：日期、估计价值和方式。仅当至少存在一项估值时才显示该选项卡。',
    howToRead: {
      columns: [
        { key: 'valuatedAt', label: '日期', description: '估值日期。' },
        { key: 'estimatedValue', label: '估计价值', description: '该日期的估计价值，以 FCFA 计。' },
        { key: 'method', label: '方式', description: '手工、市场估价或专家评估。' }
      ]
    },
    faq: [
      { q: '采用哪一项估值？', a: '最新的一项，显示在“估值”卡片中。' },
      {
        q: '“专家评估”是什么意思？',
        a: '该价值来自专家评估，而非手工或市场估价。'
      },
      { q: '可以添加估值吗？', a: '不能在此添加：只有机构可以操作。' }
    ],
    keywords: ['历史', '估值', '专家评估', '估价']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.emprunts',
    kind: 'section',
    title: '借款',
    summary: '与房产关联的借款：贷款人、本金、剩余本金、利率、月供、日期和状态。在您的机构启用借款后可见。',
    howToRead: {
      columns: [
        { key: 'lender', label: '贷款人', description: '发放贷款的机构。' },
        { key: 'capitalAmount', label: '借款本金', description: '最初借入的金额。' },
        { key: 'remainingCapital', label: '剩余本金', description: '尚需偿还的金额。' },
        { key: 'interestRate', label: '比率', description: '以百分比表示的利率。' },
        { key: 'monthlyPayment', label: '月供', description: '每月偿还的金额。' },
        { key: 'startDate', label: '开始', description: '贷款开始日期。' },
        { key: 'endDate', label: '结束', description: '预计结束日期。' },
        { key: 'status', label: '状态', description: '有效、已关闭或违约。' }
      ],
      statuses: [
        { value: 'ACTIVE', label: '有效', description: '贷款正在偿还中。' },
        { value: 'CLOSED', label: '已关闭', description: '贷款已结清或终止。' },
        { value: 'DEFAULTED', label: '违约', description: '贷款出现还款违约。' }
      ],
      notes: ['合计卡片只计算状态为“有效”的借款。']
    },
    faq: [
      { q: '选项卡显示“尚未登记任何借款。”', a: '机构未为该房产录入任何贷款。' },
      { q: '在哪里查看我全部房产的合计？', a: '在“我的资产组合”的“剩余本金”卡片中。' },
      {
        q: '月供是由机构扣取的吗？',
        a: '页面未作说明：它仅记录贷款数据。'
      }
    ],
    keywords: ['借款', '贷款', '信贷', '月供', '剩余本金', '银行']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.travaux',
    kind: 'section',
    title: '工程',
    summary: '房产的工程计划：名称、状态、日期以及预计成本和实际成本。在您的机构启用工程后可见。',
    howToRead: {
      columns: [
        { key: 'title', label: '工程', description: '工程计划的名称。' },
        { key: 'status', label: '状态', description: '计划中、进行中、已完成或已取消。' },
        {
          key: 'plannedDate',
          label: '计划日期',
          description: '工程计划实施的时间；未知时显示短横线（—）。'
        },
        {
          key: 'completedDate',
          label: '结束日期',
          description: '工程结束的时间；进行中时显示短横线（—）。'
        },
        { key: 'estimatedCost', label: '预计成本', description: '计划预算，以 FCFA 计，或“未填写”。' },
        { key: 'actualCost', label: '实际成本', description: '最终成本，以 FCFA 计，或“未填写”。' }
      ],
      statuses: [
        { value: 'PLANNED', label: '计划中', description: '工程已列入计划。' },
        { value: 'IN_PROGRESS', label: '进行中', description: '工程已经开始。' },
        { value: 'COMPLETED', label: '已完成', description: '工程已经结束。' },
        { value: 'CANCELLED', label: '已取消', description: '工程已放弃。' }
      ]
    },
    steps: [
      { title: '搜索', detail: '在搜索框中输入名称。' },
      { title: '筛选', detail: '按状态筛选。' }
    ],
    faq: [
      {
        q: '为什么实际成本显示“未填写”？',
        a: '工程尚未完成，或机构尚未录入最终成本。'
      },
      {
        q: '这些工程就是“维护”工单吗？',
        a: '不是：它们是资产组合的工程计划，与“维护”页面的工单不同。'
      },
      { q: '选项卡显示“暂无工程计划。”', a: '该房产未登记任何工程计划。' }
    ],
    related: [{ label: '维护', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['工程', '翻新', '施工', '预计成本', '实际成本']
  },
  {
    id: 'portails.proprietaire.patrimoine-detail.documents',
    kind: 'section',
    title: '房产文档',
    summary: '房产的资料：产权证书、图纸、保险等。在您的机构启用文件后，每份文件均可下载。',
    howToRead: {
      notes: [
        '每一行显示文件名、类型、添加日期，以及到期日期（如有）。',
        '可能的类型：产权证书、最终特许令 (ACD)、公证书、建筑许可证、图纸、技术诊断、保险、税务文件、委托、大会会议纪要、共管物业预算、共管物业合同、共有物业规约、其他。'
      ]
    },
    steps: [
      { title: '搜索', detail: '输入文件名或类型。' },
      { title: '下载', detail: '点击“下载”。' }
    ],
    consequences: ['下载会将文件保存到您的设备上，不会更改任何内容。'],
    faq: [
      {
        q: '我的收据和租赁合同在哪里？',
        a: '在菜单的“文档”页面中：它们是租赁文件。'
      },
      {
        q: '“到期日期”是什么意思？',
        a: '超过该日期后文件不再有效，例如保险单。'
      },
      { q: '我无法添加文件。', a: '这是正常的：文件由机构添加。' }
    ],
    related: [{ label: '租赁文件', helpId: 'portails.proprietaire.documents' }],
    keywords: ['文件', '产权证书', 'ACD', '保险', '图纸', '委托']
  }
];

export default entries;
