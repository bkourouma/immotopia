import type { HelpEntry } from '../../../types';

/** « portails » 模块（zh）的 « proprietaire-biens » 区域：业主的房产、租约、收入、应付款项和付款。 */
const entries: HelpEntry[] = [
  // ---------------------------------------------------------------- 首页
  {
    id: 'portails.proprietaire.accueil',
    kind: 'page',
    title: '业主门户首页',
    summary:
      '您的业主仪表板：房产状况、收入、即将到期的应付款项、最近收到的付款和最近的故障。这是跟踪您委托给机构的资产组合的起始页面。',
    purpose:
      '通过该门户，您无需致电机构即可跟踪房产。数据来自机构为您登记的房产、租约和付款：您只能看到与您关联的房产。',
    steps: [
      {
        title: '查看房产状况',
        detail: '顶部的卡片统计您的房产数量，以及其中已出租、可用或维修中的房产数量，还有出租率。'
      },
      {
        title: '查看收入',
        detail: '“本月收入”“本年收入”和“上月收入”卡片汇总已收到的付款。'
      },
      {
        title: '提前了解即将到来的付款',
        detail: '“即将到来的付款”卡片列出接下来 5 笔待付的应付款项。'
      },
      {
        title: '核对已到账的款项',
        detail: '“近期付款”卡片列出最近收到的 5 笔付款，“近期维修工单”列出最近的 5 起故障。'
      },
      {
        title: '刷新',
        detail: '“刷新”按钮重新加载页面上的全部数据。'
      }
    ],
    consequences: [
      '此页面为只读：您在此进行的任何操作都不会修改您的房产、租约或付款。',
      '这些金额是向租户收取的款项，并不表示机构已向您划款多少。'
    ],
    faq: [
      {
        q: '为什么我的仪表板上缺少某处房产？',
        a: '只有机构与您关联的房产才会显示：属于您的房产、正在生效的管理委托下的房产，或租约中注明您为业主的已出租房产。如果缺少某处房产，请联系您的机构。'
      },
      {
        q: '收入是否包含保证金？',
        a: '不包含。保证金是代租户保管的款项，从不计入您的收入。您可以在“保证金”页面中查看。'
      },
      {
        q: '某个数字有误，怎么办？',
        a: '您无法自行更正：请联系您的机构，由机构管理您的租约和付款数据。'
      }
    ],
    permissions: {
      roles: ['业主'],
      note: '业主门户页面。仅显示机构与您账户关联的房产。'
    },
    related: [
      { label: '我的房产', helpId: 'portails.proprietaire.biens' },
      { label: '收入', helpId: 'portails.proprietaire.revenus' },
      { label: '应付款项', helpId: 'portails.proprietaire.echeances' },
      { label: '付款', helpId: 'portails.proprietaire.paiements' }
    ],
    keywords: ['仪表板', '首页', '业主', '资产组合', '收入', '出租率', '门户'],
    tour: {
      autoStart: true,
      steps: [
        {
          target: 'proprietaire-portefeuille',
          title: '房产一览',
          description: '此卡片统计与您关联的所有房产。旁边可以看到已出租、可用或维修中的房产数量。'
        },
        {
          target: 'proprietaire-occupation',
          title: '出租率',
          description: '即您的房产中有进行中租约的房产所占比例。越接近 100%，空置房产越少。'
        },
        {
          target: 'proprietaire-revenus-mois',
          title: '本月收入',
          description: '此金额汇总本月您房产上已收到的租金付款。不包含保证金。'
        },
        {
          target: 'proprietaire-prochains-paiements',
          title: '即将到期的应付款项',
          description: '这里是接下来 5 笔待付的应付款项，附有房产、租户和日期。完整明细见“应付款项”。'
        },
        {
          target: 'proprietaire-paiements-recents',
          title: '最近收到的付款',
          description: '每一行是一笔成功的付款，附有金额、方式和日期。完整历史记录见“付款”。'
        }
      ]
    }
  },
  {
    id: 'portails.proprietaire.accueil.portefeuille',
    kind: 'section',
    title: '资产组合指标',
    summary: '五张卡片概括您的房产状况：总数、已出租、可用或维修中的房产数量，以及出租率。',
    howToRead: {
      notes: [
        '房产总数：机构与您关联的所有房产。',
        '已出租：有生效中租约的房产。以租约为准：标为“已出租”但没有生效中租约的房产不计为已出租。',
        '维修中：没有生效中租约且状态为“审核中”的房产。',
        '可用：没有生效中租约，且不处于维修中、已售出、已归档或草稿状态的房产。',
        '出租率：已出租房产数除以房产总数，以百分比表示，保留一位小数（例如 66.7%）。',
        '已售出、已归档或草稿状态的房产计入总数，但不计入其他三张卡片：因此三者之和可能小于总数。'
      ]
    },
    faq: [
      {
        q: '为什么“已出租”和“可用”相加不等于总数？',
        a: '维修中、已售出、已归档或草稿状态的房产单独统计或不统计。只有“房产总数”包含全部房产。'
      },
      {
        q: '我的房产已出租，却显示为可用。为什么？',
        a: '页面以租约为准：如果房产没有关联生效中的租约，就不计为已出租。请让机构核实租约。'
      },
      {
        q: '在哪里查看我的房产列表？',
        a: '打开菜单中的“我的房产”。'
      }
    ],
    related: [{ label: '我的房产', helpId: 'portails.proprietaire.biens' }],
    keywords: ['总数', '已出租', '可用', '维修', '出租率', '资产组合']
  },
  {
    id: 'portails.proprietaire.accueil.revenus',
    kind: 'section',
    title: '收入指标',
    summary: '三张卡片汇总您房产上已收到的租金：本月、本年和上月。',
    howToRead: {
      notes: [
        '本月收入：日期在当月内的成功付款。',
        '本年收入：自当年 1 月 1 日起的成功付款。',
        '上月收入：上一个月的成功付款。',
        '用于缴纳保证金的付款不计算在内：它不是收入。',
        '这些是租户支付的金额，按登记数据显示，并不表示机构向您划款了多少。'
      ]
    },
    faq: [
      {
        q: '本月的一笔付款没有出现在“本月收入”中。为什么？',
        a: '只有成功的付款才计入，并以付款成功的日期为准。待确认的付款尚未计入。'
      },
      {
        q: '在哪里查看按月和按房产划分的明细？',
        a: '打开菜单中的“收入”：那里提供月度图表和按房产划分的表格。'
      },
      {
        q: '为什么这里没有往年的收入？',
        a: '此页面只显示三个近期时段。“收入”页面提供有史以来的总额以及最近五年各月的数据。'
      }
    ],
    related: [{ label: '收入', helpId: 'portails.proprietaire.revenus' }],
    keywords: ['收入', '已收租金', '月份', '年份']
  },
  {
    id: 'portails.proprietaire.accueil.prochains-paiements',
    kind: 'section',
    title: '即将到来的付款',
    summary: '您房产上接下来 5 笔待付的租金应付款项，从最近到最远排列。',
    howToRead: {
      notes: [
        '每一行显示应付款项的金额、状态“截止日期”、房产、租户、期间（年-月）和到期日。',
        '该金额是应付款项的总额：租金、分摊费用、其他费用和可能产生的罚金。',
        '这里仅列出日期尚未过去的“待付”应付款项。逾期或已部分支付的应付款项不在此列：请在“应付款项”页面中查看。',
        '没有任何应付款项时，显示“没有即将到期的应付款项”。'
      ]
    },
    faq: [
      {
        q: '在哪里查看逾期的应付款项？',
        a: '在“应付款项”中：“已逾期”卡片统计其数量，表格可按该状态筛选。'
      },
      {
        q: '此列表会显示超过 5 笔应付款项吗？',
        a: '不会，仅显示最近的 5 笔。如需完整列表，请打开“应付款项”。'
      },
      {
        q: '该金额是我将收到的金额吗？',
        a: '不是，它是租户就该应付款项应支付的金额，并未考虑机构向您划款的情况。'
      }
    ],
    related: [{ label: '应付款项', helpId: 'portails.proprietaire.echeances' }],
    keywords: ['即将到期', '待付租金', '下一笔应付款']
  },
  {
    id: 'portails.proprietaire.accueil.paiements-recents',
    kind: 'section',
    title: '近期付款',
    summary: '您房产上最近收到的 5 笔租金付款，从最新到最早排列。',
    howToRead: {
      notes: [
        '每一行显示金额、方式（现金、银行转账、支票、Mobile Money、银行代扣、银行卡或其他）、房产、租户和日期。',
        '仅列出成功的付款，不含保证金。',
        '没有任何付款时，显示“没有近期付款”。'
      ]
    },
    faq: [
      {
        q: '在哪里查看所有付款？',
        a: '在“付款”页面中，该页面提供搜索、筛选、导出以及每笔付款的详情。'
      },
      {
        q: '租户支付的一笔款项没有出现在这里。为什么？',
        a: '它很可能正在等待机构确认。当它被登记为成功后，就会显示在这里。'
      },
      {
        q: '为什么日期包含完整的某一天？',
        a: '这是付款成功的日期，以完整文字形式显示。'
      }
    ],
    related: [{ label: '付款', helpId: 'portails.proprietaire.paiements' }],
    keywords: ['收到的付款', '最近付款', '收款']
  },
  {
    id: 'portails.proprietaire.accueil.incidents',
    kind: 'section',
    title: '近期维修工单',
    summary: '您房产上最近申报的 5 起故障，从最新到最早排列。',
    howToRead: {
      notes: [
        '每一行显示工单标题、状态、相关房产和创建日期。',
        '“进行中”和“已解决”状态已翻译。其他状态可能按系统登记的原样显示。',
        '没有任何工单时，显示“没有近期工单”。'
      ]
    },
    faq: [
      {
        q: '在哪里查看某起故障的详情？',
        a: '在门户的“维护”页面中，其中列出了您房产的所有故障。'
      },
      {
        q: '我能在此页面申报故障吗？',
        a: '不能，此卡片为只读。'
      },
      {
        q: '显示多少起故障？',
        a: '最近的 5 起，不限状态。'
      }
    ],
    related: [{ label: '维护', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['维修', '故障', '工单', '报修']
  },

  // ------------------------------------------------------------------ 房产
  {
    id: 'portails.proprietaire.biens',
    kind: 'page',
    title: '我的房产',
    summary: '以卡片形式展示您的房产列表，包含状态、类型以及生效中的租约（如有）。此页面用于查找房产并打开其详情页。',
    purpose:
      '您可以在此看到机构与您关联的所有房产：属于您的房产、正在生效的管理委托下的房产，或租约中注明您为业主的已出租房产。',
    steps: [
      {
        title: '查看顶部卡片',
        detail: '这些卡片统计您的全部房产，与当前搜索条件无关。'
      },
      {
        title: '查找房产',
        detail: '在“搜索”中输入部分地址或租户姓名。“状态”“房产类型”和“交易方式”筛选条件可缩小列表范围。'
      },
      { title: '打开详情页', detail: '点击房产卡片底部的“查看详情”。' },
      {
        title: '返回完整列表',
        detail: '当没有房产匹配时，使用“清除条件”。'
      }
    ],
    consequences: ['此页面为只读：您不能新增、修改或删除房产。', '卡片每页显示 12 张，通过分页查看后续房产。'],
    faq: [
      {
        q: '为什么标为“已出租”的房产显示为“可用”？',
        a: '卡片以租约为准：没有生效中租约的房产显示为“可用”，即使其登记状态为“已出租”。'
      },
      {
        q: '如何新增或更正房产？',
        a: '您无法在此操作。请联系您的机构，由机构管理每处房产的详情页。'
      },
      {
        q: '在哪里查看某处房产的租金和付款？',
        a: '打开其详情页：“生效中的租约”和“收入统计”标签页提供详细信息。'
      }
    ],
    permissions: { roles: ['业主'], note: '仅显示与您账户关联的房产。' },
    related: [
      { label: '房产详情页', helpId: 'portails.proprietaire.bien-detail' },
      { label: '我的租约', helpId: 'portails.proprietaire.baux' }
    ],
    keywords: ['房产', '楼宇', '住房', '资产组合', '卡片']
  },
  {
    id: 'portails.proprietaire.biens.indicateurs',
    kind: 'section',
    title: '房产指标',
    summary: '四张卡片统计您的房产：总数、已出租、可用和维修中的数量。',
    howToRead: {
      notes: [
        '总计：您的全部房产，包括被搜索条件隐藏的房产。',
        '已出租：有生效中租约的房产。',
        '可用：没有生效中租约，且不处于维修中、已售出、已归档或草稿状态的房产。',
        '维修中：没有生效中租约且状态为“审核中”的房产。',
        '已售出、已归档或草稿状态的房产仅计入总数。'
      ]
    },
    faq: [
      {
        q: '为什么总数大于其他卡片之和？',
        a: '已售出、已归档或草稿状态的房产仅计入总数。'
      },
      {
        q: '房产何时计入“可用”？',
        a: '当它没有生效中的租约，且不处于维修中、已售出、已归档或草稿状态时。'
      },
      {
        q: '输入搜索词时总数会改变吗？',
        a: '不会：总数统计您的全部房产，包括被搜索条件隐藏的房产。'
      }
    ],
    related: [{ label: '首页指标', helpId: 'portails.proprietaire.accueil.portefeuille' }],
    keywords: ['总数', '已出租', '可用', '维修']
  },
  {
    id: 'portails.proprietaire.biens.liste',
    kind: 'section',
    title: '房产卡片',
    summary: '每处房产一张卡片，包含地址、状态、类型、交易方式和生效中的租约。搜索和筛选位于上方。',
    howToRead: {
      statuses: [
        { value: 'DRAFT', label: '草稿', description: '房产在机构处准备中。' },
        {
          value: 'UNDER_REVIEW',
          label: '审核中',
          description: '房产正在由机构核实。'
        },
        { value: 'AVAILABLE', label: '可用', description: '房产空置，可以出租。' },
        { value: 'RESERVED', label: '已预订', description: '房产已被预订。' },
        { value: 'UNDER_OFFER', label: '已收到报价', description: '房产上有正在处理的报价。' },
        { value: 'RENTED', label: '已出租', description: '房产已出租。' },
        { value: 'SOLD', label: '已售出', description: '房产已售出。' },
        { value: 'ARCHIVED', label: '已归档', description: '房产已不再有效。' }
      ],
      notes: [
        '房产类型：公寓、住宅 / 别墅、开间公寓、复式 / 三层住宅、单间 / 合租、办公室、商铺 / 商业用房、仓库 / 工业用房、地块、楼宇、车位 / 车库、新楼盘单元。',
        '交易方式：出售、租赁、短期租赁。',
        '“生效中的租约”区块显示租户和月租金。没有生效中租约时，可用的房产显示“房产可用”。',
        '“状态”筛选条件依据房产的登记状态，而对于标为“已出租”但没有生效中租约的房产，卡片显示“可用”。',
        '搜索条件包括：地址和租户姓名、状态、房产类型和交易方式。'
      ]
    },
    faq: [
      {
        q: '如何找到某处特定房产？',
        a: '在“搜索”中输入其部分地址或租户姓名。'
      },
      {
        q: '“查看详情”有什么作用？',
        a: '它打开该房产的完整详情页及其各个标签页。'
      },
      {
        q: '为什么某张卡片没有租金？',
        a: '租金来自生效中的租约。如果房产没有生效中的租约，就不显示租金。'
      }
    ],
    related: [{ label: '房产详情页', helpId: 'portails.proprietaire.bien-detail' }],
    keywords: ['卡片', '搜索', '筛选', '房产状态', '房产类型']
  },

  // ------------------------------------------------------------ 房产详情页
  {
    id: 'portails.proprietaire.bien-detail',
    kind: 'page',
    title: '房产详情页',
    summary: '您某处房产的完整详情页，分为五个标签页：信息、生效中的租约、租约历史、收入统计和维修历史。',
    purpose: '您可以在此跟踪某一处房产：谁在使用、带来多少收入以及发生过什么。数据来自机构登记的租约和付款。',
    steps: [
      { title: '选择标签页', detail: '上次打开的标签页会保留在页面地址中。' },
      {
        title: '查看生效中的租约',
        detail: '“生效中的租约”标签页显示租户、日期、租金和分摊费用。'
      },
      {
        title: '查看收入',
        detail: '“收入统计”标签页显示收款总额、当月金额和月平均值。'
      },
      { title: '返回列表', detail: '“返回”按钮带您回到“我的房产”。' }
    ],
    consequences: ['此页面为只读：无法进行任何修改。'],
    faq: [
      {
        q: '为什么“生效中的租约”标签页是空的？',
        a: '该房产没有进行中的租约。已结束的租约请见“租约历史”。'
      },
      {
        q: '在哪里查看房产的照片和文档？',
        a: '本页面不显示。您租约的文档请见门户的“文档”页面。'
      },
      {
        q: '出现“无权访问”提示。为什么？',
        a: '该房产未与您的账户关联。请联系您的机构。'
      }
    ],
    permissions: { roles: ['业主'], note: '仅限与您账户关联的房产。' },
    related: [
      { label: '我的房产', helpId: 'portails.proprietaire.biens' },
      { label: '文档', helpId: 'portails.proprietaire.documents' }
    ],
    keywords: ['详情页', '房产详情', '房产', '标签页']
  },
  {
    id: 'portails.proprietaire.bien-detail.informations',
    kind: 'section',
    title: '房产信息',
    summary: '房产的特征：地址、类型、状态、交易方式和描述。',
    howToRead: {
      notes: [
        '状态：草稿、审核中、可用、已预订、已收到报价、已出租、已售出或已归档。这是登记状态，可能与“我的房产”中卡片显示的状态不同。',
        '交易方式：出售、租赁、短期租赁。',
        '房产标题显示在页面顶部、“返回”按钮下方。'
      ]
    },
    faq: [
      {
        q: '为什么状态与卡片上的不一致？',
        a: '这里显示的是登记状态，可能与“我的房产”中卡片显示的状态不同。'
      },
      {
        q: '房产可以有哪些状态？',
        a: '草稿、审核中、可用、已预订、已收到报价、已出租、已售出或已归档。'
      },
      { q: '在哪里查看房产标题？', a: '在页面顶部、“返回”按钮下方。' }
    ],
    related: [{ label: '房产卡片', helpId: 'portails.proprietaire.biens.liste' }],
    keywords: ['地址', '类型', '描述', '特征']
  },
  {
    id: 'portails.proprietaire.bien-detail.bail-actif',
    kind: 'section',
    title: '房产的生效中租约',
    summary: '该房产上进行中的租约：主租户、日期、租金、分摊费用和合租人。',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: '有效', description: '租约正在进行。' },
        { value: 'SUSPENDED', label: '已暂停', description: '租约已被机构暂停。' },
        { value: 'DRAFT', label: '草稿', description: '租约已拟定但尚未生效。' }
      ],
      notes: [
        '结束日期处显示“未设定”表示未登记任何结束日期。',
        '月租金和分摊费用是租约中的金额，单位为 FCFA。',
        '如有合租人，会列在表格下方。'
      ]
    },
    faq: [
      {
        q: '结束日期处的“未设定”是什么意思？',
        a: '表示该租约未登记任何结束日期。'
      },
      { q: '在哪里查看合租人？', a: '当租约包含合租人时，显示在表格下方。' },
      {
        q: '金额的单位是什么？',
        a: '单位为 FCFA：“月租金”和“分摊费用”是租约中的金额。'
      }
    ],
    related: [{ label: '租约详情页', helpId: 'portails.proprietaire.bail-detail' }],
    keywords: ['进行中的租约', '租户', '租金', '分摊费用', '合租人']
  },
  {
    id: 'portails.proprietaire.bien-detail.historique-baux',
    kind: 'section',
    title: '房产的租约历史',
    summary: '该房产以往的租约，包含租户、期间和租金。提供按租户姓名搜索。',
    howToRead: {
      notes: [
        '仅列出已结束的租约，状态为“已完成”。',
        '每一行显示租户、期间“自 … 至 …”和月租金。',
        '缺少结束日期时显示“N/A”。'
      ]
    },
    faq: [
      { q: '这里列出哪些租约？', a: '仅列出已结束的租约，状态为“已完成”。' },
      { q: '为什么结束日期处显示“N/A”？', a: '该租约未登记任何结束日期。' },
      {
        q: '如何找到以前的租户？',
        a: '使用本部分提供的按租户姓名搜索功能。'
      }
    ],
    related: [{ label: '我的租约', helpId: 'portails.proprietaire.baux' }],
    keywords: ['以往租约', '前租户', '历史']
  },
  {
    id: 'portails.proprietaire.bien-detail.revenus',
    kind: 'section',
    title: '房产收入统计',
    summary: '关于该房产已收租金的三个数字：收款总额、当月金额和月平均值。',
    howToRead: {
      notes: [
        '收款总额：该房产自始以来的全部成功付款，不含保证金。',
        '本月：当月的成功付款。',
        '月平均：收款总额除以自首笔付款以来经过的月数（按每 30 天计，至少一个月）。',
        '这些是向租户收取的款项，而非机构的划款。'
      ]
    },
    faq: [
      {
        q: '为什么平均值偏低？',
        a: '它将总额分摊到自首笔付款以来的所有月份，包括没有付款的月份。'
      },
      {
        q: '是否计入保证金？',
        a: '不计入，保证金从不计入收入。'
      },
      {
        q: '在哪里查看我全部房产的收入？',
        a: '在菜单中的“收入”页面。'
      }
    ],
    related: [{ label: '收入', helpId: 'portails.proprietaire.revenus' }],
    keywords: ['收款总额', '月平均', '房产收入']
  },
  {
    id: 'portails.proprietaire.bien-detail.maintenance',
    kind: 'section',
    title: '房产维修历史',
    summary: '该房产上申报的故障，从最新到最早排列，可按标题、类别或状态搜索。',
    howToRead: {
      notes: [
        '每一行显示标题、状态、类别、优先级和创建日期。',
        '状态、类别和优先级按系统登记的原样显示，未经翻译。',
        '“RESOLVED”工单以绿色显示，其他工单以蓝色显示。'
      ]
    },
    faq: [
      {
        q: '每一行显示什么？',
        a: '故障的标题、状态、类别、优先级和创建日期。'
      },
      {
        q: '为什么有些词没有翻译？',
        a: '状态、类别和优先级按系统登记的原样显示，未经翻译。'
      },
      {
        q: '如何找到某起特定故障？',
        a: '按标题、类别或状态搜索；故障按从最新到最早排列。'
      }
    ],
    related: [{ label: '维护', helpId: 'portails.proprietaire.incidents' }],
    keywords: ['故障', '修理', '工单', '工程']
  },

  // ------------------------------------------------------------------- 租约
  {
    id: 'portails.proprietaire.baux',
    kind: 'page',
    title: '我的租约',
    summary: '您房产的租赁合同列表，包含租户、期间和租金。用于查找租约并打开其详情页。',
    purpose:
      '每份租约将您的一处房产与一位租户关联起来。您可以在此看到您房产的所有租约（不限状态）以及顶部的三个计数器。',
    steps: [
      {
        title: '查看计数器',
        detail: '有效、已结束和已暂停的租约数量，涵盖全部租约，与搜索条件无关。'
      },
      {
        title: '查找租约',
        detail: '在“搜索”中输入房产或租户。“状态”“房产”和“租约开始”筛选条件可缩小列表范围。'
      },
      { title: '打开详情页', detail: '点击该行右侧的“查看详情”。' }
    ],
    consequences: ['此页面为只读：您不能创建、修改或解约租约。'],
    faq: [
      {
        q: '我房产的租约在哪里？',
        a: '如果租约未出现在这里，说明机构尚未为该房产登记租约。请联系机构。'
      },
      {
        q: '“未设定”是什么意思？',
        a: '该租约未登记结束日期。'
      },
      {
        q: '我能修改租金吗？',
        a: '不能。只有机构可以修改租约。'
      }
    ],
    permissions: { roles: ['业主'], note: '仅显示您房产的租约。' },
    related: [
      { label: '租约详情页', helpId: 'portails.proprietaire.bail-detail' },
      { label: '我的房产', helpId: 'portails.proprietaire.biens' }
    ],
    keywords: ['租约', '租赁合同', '租户', '租金']
  },
  {
    id: 'portails.proprietaire.baux.indicateurs',
    kind: 'section',
    title: '租约计数器',
    summary: '三张卡片按状态统计您的租约：有效、已结束和已暂停。',
    howToRead: {
      notes: [
        '有效租约：进行中的租约。',
        '已结束的租约：已到期的租约。',
        '已暂停的租约：被机构暂停的租约。',
        '计数器涵盖您的全部租约，包括被搜索条件隐藏的租约。已取消或草稿状态的租约不在此计数，但会出现在列表中。'
      ]
    },
    faq: [
      {
        q: '为什么已取消的租约不计入这些卡片？',
        a: '已取消或草稿状态的租约不在此计数，但会出现在列表中。'
      },
      {
        q: '搜索会改变计数器吗？',
        a: '不会：它们涵盖您的全部租约，包括被搜索条件隐藏的租约。'
      },
      { q: '“已暂停的租约”是什么意思？', a: '即被机构暂停的租约。' }
    ],
    related: [{ label: '租约列表', helpId: 'portails.proprietaire.baux.liste' }],
    keywords: ['有效租约', '已结束租约', '暂停租约']
  },
  {
    id: 'portails.proprietaire.baux.liste',
    kind: 'section',
    title: '租约列表',
    summary: '每一行是一份租约：房产、状态、租户、日期和月租金。',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: '有效', description: '租约正在进行。' },
        { value: 'ENDED', label: '已完成', description: '租约已到期。' },
        { value: 'SUSPENDED', label: '已暂停', description: '租约已被机构暂停。' },
        { value: 'CANCELED', label: '已取消', description: '租约已取消。' },
        { value: 'DRAFT', label: '草稿', description: '租约已拟定但尚未生效。' }
      ],
      notes: [
        '每一行显示“租户：…”、“自 … 至 …”（或“未设定”）和“租金：… / 月”。',
        '筛选条件：“状态”（有效、已完成、已暂停、已取消）、“房产”和“租约开始”（日期范围）。',
        '租约按开始日期从最新到最早排列。'
      ]
    },
    faq: [
      {
        q: '如何只查看进行中的租约？',
        a: '在“状态”筛选条件中选择“有效”。'
      },
      {
        q: '两份租约地址相同，如何区分？',
        a: '使用“房产”筛选条件，即使同一楼宇的两个单元地址相同，它也能区分每处房产。'
      },
      {
        q: '在哪里查看某份租约的付款明细？',
        a: '点击“查看详情”，然后打开“付款历史”标签页。'
      }
    ],
    related: [{ label: '租约详情页', helpId: 'portails.proprietaire.bail-detail' }],
    keywords: ['列表', '搜索', '筛选', '租约状态']
  },

  // ------------------------------------------------------------ 租约详情页
  {
    id: 'portails.proprietaire.bail-detail',
    kind: 'page',
    title: '租约详情页',
    summary: '一份租约的完整详情页，分为六个标签页：信息、租户、应付款项、付款历史、余额和保证金。',
    purpose: '您可以在此跟踪一份租赁合同：租户应付什么、已付什么以及保证金。数据来自机构登记的应付款项和付款。',
    steps: [
      {
        title: '查看信息',
        detail: '“信息”标签页显示编号、日期、租金、分摊费用和保证金。'
      },
      {
        title: '查看应付内容',
        detail: '“应付款项”标签页列出应付款项计划。“余额”标签页汇总欠款总额、已付总额和待缴金额。'
      },
      {
        title: '核对付款',
        detail: '“付款历史”标签页显示每笔成功的付款及其结清的应付款项。'
      },
      {
        title: '检查保证金',
        detail: '“保证金”标签页显示目标金额、持有金额和已退还金额。'
      }
    ],
    consequences: ['此页面为只读：这里的任何内容都不会修改租约、应付款项或付款。'],
    faq: [
      {
        q: '为什么“待缴金额”小于应付款项总额？',
        a: '它只计算日期已到的应付款项。即将到期的应付款项另行显示在一个蓝色提示框中。'
      },
      {
        q: '“保证金”标签页是空的。为什么？',
        a: '该租约上未登记任何保证金。如果您认为应当有，请联系机构。'
      },
      {
        q: '租户姓名可以修改吗？',
        a: '不能。只有机构可以修改。'
      }
    ],
    permissions: { roles: ['业主'], note: '仅限您房产的租约。' },
    related: [
      { label: '我的租约', helpId: 'portails.proprietaire.baux' },
      { label: '保证金', helpId: 'portails.proprietaire.cautions' }
    ],
    keywords: ['租约详情', '合同', '余额', '付款计划', '标签页']
  },
  {
    id: 'portails.proprietaire.bail-detail.informations',
    kind: 'section',
    title: '租约信息',
    summary: '租约条款：房产、编号、日期、租金、分摊费用、保证金和状态。',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: '有效', description: '租约正在进行。' },
        { value: 'ENDED', label: '已完成', description: '租约已到期。' },
        { value: 'SUSPENDED', label: '已暂停', description: '租约已被机构暂停。' },
        { value: 'CANCELED', label: '已取消', description: '租约已取消。' },
        { value: 'DRAFT', label: '草稿', description: '租约已拟定但尚未生效。' }
      ],
      notes: [
        '结束日期处显示“未设定”表示未登记任何结束日期。',
        '此处显示的“保证金”是租约约定的金额。实际缴纳的款项请在“保证金”标签页中查看。'
      ]
    },
    faq: [
      {
        q: '显示的“保证金”是我缴纳的金额吗？',
        a: '不是：它是租约约定的金额。实际缴纳的款项请在“保证金”标签页中查看。'
      },
      {
        q: '结束日期处的“未设定”是什么意思？',
        a: '表示该租约未登记任何结束日期。'
      },
      { q: '租约可以有哪些状态？', a: '有效、已完成、已暂停、已取消或草稿。' }
    ],
    keywords: ['租约编号', '月租金', '分摊费用', '日期']
  },
  {
    id: 'portails.proprietaire.bail-detail.locataires',
    kind: 'section',
    title: '租约的租户',
    summary: '主租户（姓名和电子邮件）以及合租人（如有）。',
    howToRead: {
      notes: ['“合租人”区块仅在租约包含合租人时显示。', '仅显示姓名和电子邮件。']
    },
    faq: [
      { q: '可以看到租户的哪些信息？', a: '仅显示姓名和电子邮件。' },
      {
        q: '为什么没有“合租人”区块？',
        a: '仅当租约包含合租人时才会显示。'
      },
      {
        q: '在哪里查看该租约的应付款项和保证金？',
        a: '在租约详情页的其他部分：应付款项计划和“保证金”标签页。'
      }
    ],
    keywords: ['主租户', '合租人', '电子邮件']
  },
  {
    id: 'portails.proprietaire.bail-detail.echeances',
    kind: 'table',
    title: '租约的应付款项计划',
    summary: '该租约的全部应付款项，从最新到最早排列，包含应付金额、已付金额和状态。',
    howToRead: {
      columns: [
        { key: 'period', label: '期间', description: '所涉月份，以年-月表示（例如 2026-11）。' },
        { key: 'due_date', label: '到期日', description: '应付款项的付款截止日期。' },
        {
          key: 'amount',
          label: '金额',
          description: '应付款项总额：租金、分摊费用、其他费用和可能产生的罚金。'
        },
        { key: 'amount_paid', label: '已付款', description: '该应付款项上已登记为已付的金额。' },
        { key: 'status', label: '状态', description: '应付款项的状态。' }
      ],
      statuses: [
        { value: 'DRAFT', label: '草稿', description: '应付款项已拟定但尚未到应付时间。' },
        { value: 'DUE', label: '截止日期', description: '应付款项待支付。' },
        { value: 'PARTIAL', label: '部分支付', description: '仅支付了部分金额。' },
        { value: 'PAID', label: '已付款', description: '应付款项已结清。' },
        { value: 'OVERDUE', label: '已逾期', description: '日期已过且仍有金额待付。' }
      ],
      notes: ['表格提供按期间搜索、筛选和导出功能。']
    },
    faq: [
      {
        q: '为什么“已付款”小于“金额”？',
        a: '租户仅支付了一部分。剩余部分仍需支付。'
      },
      {
        q: '罚金从何而来？',
        a: '它由机构在逾期时添加，并包含在“金额”中。'
      },
      {
        q: '如何导出应付款项计划？',
        a: '使用表格上方的导出按钮。'
      }
    ],
    related: [{ label: '您全部租约的应付款项', helpId: 'portails.proprietaire.echeances' }],
    keywords: ['付款计划', '时间表', '应付租金', '逾期']
  },
  {
    id: 'portails.proprietaire.bail-detail.paiements',
    kind: 'section',
    title: '租约的付款历史',
    summary: '该租约上成功的付款，从最新到最早排列，并附有其结清的应付款项。',
    howToRead: {
      notes: [
        '每一行显示金额、方式（现金、银行转账、支票、Mobile Money、银行代扣、银行卡或其他）和日期。',
        '“分配：”指明该付款分配到哪些应付款项，格式为“期间（金额）”。',
        '列表上方提供按方式和日期搜索。'
      ]
    },
    faq: [
      {
        q: '什么是分配？',
        a: '即一笔付款中分配给某笔应付款项的部分。同一笔付款可以结清多笔应付款项。'
      },
      {
        q: '待确认的付款会显示在这里吗？',
        a: '不会，仅列出成功的付款。'
      },
      {
        q: '在哪里查看我全部租约的付款？',
        a: '在“付款”页面中。'
      }
    ],
    related: [{ label: '付款', helpId: 'portails.proprietaire.paiements' }],
    keywords: ['租约付款', '分配', '结算']
  },
  {
    id: 'portails.proprietaire.bail-detail.solde',
    kind: 'section',
    title: '租约余额',
    summary: '三个金额说明租约的进展：欠款总额、已付总额和待缴金额。',
    howToRead: {
      notes: [
        '欠款总额：该租约的全部应付款项，无论是否已支付，但不含已取消的应付款项和未支付的草稿。即将到期的应付款项包含在内。',
        '已付总额：成功付款在该租约上结清的全部金额。',
        '待缴金额：日期已到的应付款项中仍未支付的部分。为零时变为绿色。',
        '“即将到期的款项（尚未应付）”提示框显示未结清的未来应付款项金额。该金额不包含在待缴金额中。',
        '当待缴金额大于零时，会出现“待支付金额”提示框。'
      ]
    },
    faq: [
      {
        q: '待缴金额为零，但租户是否仍欠租金？',
        a: '很可能是即将到期的应付款项：它们单独列示，到期日当天即应支付。'
      },
      {
        q: '这些金额由机构划款给我吗？',
        a: '不是，它们反映租户与租约之间的关系，而非向业主的划款。'
      },
      {
        q: '已付总额是否包含保证金？',
        a: '不包含，保证金请在“保证金”标签页中查看。'
      }
    ],
    keywords: ['余额', '欠款总额', '已付总额', '待缴金额', '欠款']
  },
  {
    id: 'portails.proprietaire.bail-detail.depot',
    kind: 'section',
    title: '租约的保证金',
    summary: '该租约的保证金：目标金额、持有金额、已退还金额和账务变动历史。',
    howToRead: {
      notes: [
        '目标金额：租约约定的保证金。',
        '持有金额：保证金当前余额，即已收取金额减去已退还或已没收的金额。',
        '已退还金额：已归还给租户的款项。',
        '账务变动历史：类型包括收取、持有、解冻、退还、没收和调整，附有金额、日期以及可能的备注。仅当存在变动时才显示该区块。'
      ]
    },
    faq: [
      {
        q: '保证金是收入吗？',
        a: '不是，它是代租户保管的款项，不计入任何收入总额。'
      },
      {
        q: '在哪里查看我的全部保证金？',
        a: '在门户的“保证金”页面中。'
      },
      {
        q: '什么都没有显示。为什么？',
        a: '该租约上未登记任何保证金：“未登记任何保证金”。'
      }
    ],
    related: [{ label: '保证金', helpId: 'portails.proprietaire.cautions' }],
    keywords: ['押金', '保证金', '退还', '没收']
  },

  // ---------------------------------------------------------------- 收入
  {
    id: 'portails.proprietaire.revenus',
    kind: 'page',
    title: '收入',
    summary: '您房产已收租金的分析：四个总额、一张月度图表和一张按房产划分的表格。',
    purpose: '您可以在此按月、按房产查看您的房产带来了多少收入。数字汇总机构登记的成功付款。',
    steps: [
      { title: '查看总额', detail: '四张卡片不受筛选条件影响。' },
      { title: '选择年份', detail: '“年份（月度收入）”筛选条件改变月度图表。' },
      {
        title: '选择期间',
        detail: '“期间”筛选条件将图表和“各房产收入”表格限定在这些日期内。'
      },
      {
        title: '比较您的房产',
        detail: '表格按房产列出收入及付款笔数。'
      }
    ],
    consequences: ['此页面为只读。', '保证金从不计入收入。', '这些是向租户收取的款项，而非机构的划款。'],
    faq: [
      {
        q: '为什么选择期间后月度图表没有变化？',
        a: '月度图表仅随所选年份变化。期间适用于按房产划分的图表和表格。'
      },
      {
        q: '为什么我的当月总额与银行转账不一致？',
        a: '这些数字是收款额。机构的银行转账可能遵循其他规则，本页面不显示。'
      },
      {
        q: '可以导出表格吗？',
        a: '可以，使用表格上方的导出按钮。'
      }
    ],
    permissions: { roles: ['业主'], note: '仅显示您房产的收入。' },
    related: [
      { label: '付款', helpId: 'portails.proprietaire.paiements' },
      { label: '报告', helpId: 'portails.proprietaire.rapports' }
    ],
    keywords: ['收入', '租金', '图表', '收益率', '收款']
  },
  {
    id: 'portails.proprietaire.revenus.indicateurs',
    kind: 'section',
    title: '收入总额',
    summary: '四张卡片概括您的收入：本月、今年、全部时间和月平均。',
    howToRead: {
      notes: [
        '本月：当月的成功付款。',
        '今年：自 1 月 1 日起的成功付款。',
        '全部时间：您房产上的全部成功付款。',
        '月平均：全部时间总额除以自首笔付款以来经过的月数（按每 30 天计，至少一个月）。',
        '不计入保证金。卡片不随筛选条件变化。'
      ]
    },
    faq: [
      {
        q: '为什么没有付款时月平均值会下降？',
        a: '总额分摊到逐月增加的月数上，即使没有付款也是如此。'
      },
      {
        q: '这些总额会随“期间”筛选条件变化吗？',
        a: '不会，它们始终涵盖您的全部房产和全部日期。'
      },
      {
        q: '去年的总额在哪里？',
        a: '在“年份（月度收入）”筛选条件中选择所需年份即可查看其各月数据。'
      }
    ],
    keywords: ['本月', '今年', '全部时间', '月平均']
  },
  {
    id: 'portails.proprietaire.revenus.filtres',
    kind: 'section',
    title: '收入筛选条件',
    summary: '两个选项：用于按房产收入的日期期间，以及用于月度收入的年份。',
    howToRead: {
      notes: [
        '期间：两个日期（年-月-日）。它按付款成功日期限定“各房产收入”的表格和图表。',
        '年份（月度收入）：当年及之前四年。它控制“月度收入”图表。',
        '更改筛选条件会重新加载页面。'
      ]
    },
    faq: [
      {
        q: '“期间”筛选条件作用于什么？',
        a: '按付款成功日期作用于“各房产收入”的表格和图表。它不影响“月度收入”图表。'
      },
      { q: '我可以选择哪些年份？', a: '当年及之前四年。' },
      { q: '更改筛选条件时会发生什么？', a: '页面会按新选择重新加载。' }
    ],
    keywords: ['筛选', '期间', '年份']
  },
  {
    id: 'portails.proprietaire.revenus.graphique',
    kind: 'section',
    title: '月度收入图表',
    summary: '所选年份的逐月收入曲线。12 个月全部列出，包括没有付款的月份。',
    howToRead: {
      notes: [
        '下方：一年中的各月份。左侧：以 FCFA 为单位的金额。',
        '将鼠标悬停在某个点上（或触摸该点）即可查看该月的确切金额。',
        '曲线汇总每个月的成功付款，不含保证金。',
        '没有付款的月份为 0 FCFA。'
      ]
    },
    faq: [
      {
        q: '如何查看其他年份？',
        a: '更改“年份（月度收入）”筛选条件的值。'
      },
      {
        q: '曲线是平的。为什么？',
        a: '所选年份没有登记任何成功的付款。'
      },
      {
        q: '“期间”筛选条件在这里起作用吗？',
        a: '不起作用，此图表仅随年份变化。'
      }
    ],
    keywords: ['曲线', '图表', '月份', '趋势']
  },
  {
    id: 'portails.proprietaire.revenus.par-bien',
    kind: 'section',
    title: '各房产收入图表',
    summary: '柱状图，比较您各处房产在所选期间内的收入。',
    howToRead: {
      notes: [
        '每处房产一根柱子：高度为该房产成功付款的总额。',
        '未选择期间时，图表涵盖全部日期。',
        '下方的表格给出相同的数字和付款笔数。'
      ]
    },
    faq: [
      { q: '柱子的高度代表什么？', a: '该房产成功付款的总额。' },
      { q: '如果不选择期间，图表显示什么？', a: '涵盖全部日期。' },
      { q: '在哪里查看每处房产的付款笔数？', a: '在图表下方的表格中。' }
    ],
    keywords: ['柱状图', '比较', '按房产']
  },
  {
    id: 'portails.proprietaire.revenus.tableau',
    kind: 'table',
    title: '各房产收入表格',
    summary: '所选期间内每处房产的收入和付款笔数。',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: '房产', description: '所涉房产，以地址标识。' },
        { key: 'revenue', label: '收入', description: '该房产成功付款的总额，单位为 FCFA。' },
        {
          key: 'paymentCount',
          label: '付款笔数',
          description: '该房产收到的付款笔数。'
        }
      ],
      notes: ['搜索依据房产名称。', '仅显示在该期间内至少收到一笔付款的房产。']
    },
    faq: [
      {
        q: '表格中缺少某处房产。为什么？',
        a: '它在所选期间内没有收到任何成功的付款。'
      },
      {
        q: '可以导出此表格吗？',
        a: '可以，使用表格上方的导出按钮。'
      },
      {
        q: '如何更改期间？',
        a: '使用“筛选条件”卡片中的“期间”筛选条件。'
      }
    ],
    keywords: ['按房产收入', '按房产付款', '导出']
  },

  // -------------------------------------------------------------- 应付款项
  {
    id: 'portails.proprietaire.echeances',
    kind: 'page',
    title: '应付款项',
    summary: '跟踪您全部租约的租金应付款项：计数器、两个金额以及带搜索和筛选的表格。',
    purpose: '应付款项是租户在特定日期应支付的金额。您可以在此查看哪些已支付、待付或已逾期。',
    steps: [
      {
        title: '查看计数器',
        detail: '它们涵盖符合您搜索和筛选条件的全部应付款项。'
      },
      {
        title: '搜索',
        detail: '使用“搜索”（房产、租户…），然后使用“状态”“房产”和“期间”筛选条件。'
      },
      {
        title: '查看某一行的明细',
        detail: '金额下方的“已付”和“其中罚金”说明已支付的部分。'
      },
      { title: '导出', detail: '使用表格上方的导出按钮。' }
    ],
    consequences: ['此页面为只读：您不能收款，也不能修改应付款项。'],
    faq: [
      {
        q: '为什么标为“待付”的应付款项计入“已逾期”？',
        a: '日期已过且未结清的应付款项计为逾期，即使该行的标签仍为“待付”。'
      },
      {
        q: '“期间”筛选条件针对什么？',
        a: '针对到期日，而非付款日期。'
      },
      {
        q: '租户已付款，但应付款项仍显示“已逾期”？',
        a: '付款可能正在等待机构确认。如果持续如此，请联系机构。'
      }
    ],
    permissions: { roles: ['业主'], note: '仅显示您租约的应付款项。' },
    related: [
      { label: '付款', helpId: 'portails.proprietaire.paiements' },
      { label: '我的租约', helpId: 'portails.proprietaire.baux' }
    ],
    keywords: ['应付款项', '待付租金', '逾期', '欠款', '付款计划']
  },
  {
    id: 'portails.proprietaire.echeances.indicateurs',
    kind: 'section',
    title: '应付款项计数器',
    summary: '四张卡片统计您的应付款项：总计、待付、已逾期和已支付。',
    howToRead: {
      notes: [
        '总计：符合搜索和筛选条件的全部应付款项。',
        '待付：日期尚未过去的待付应付款项。',
        '已逾期：逾期的应付款项，以及日期已过的待付应付款项。',
        '已支付：已结清的应付款项。',
        '部分支付的应付款项仅计入“总计”。',
        '数字基于所有匹配的行计算，而非仅当前显示的页面。'
      ]
    },
    faq: [
      {
        q: '为什么部分支付的应付款项不出现在“待付”中？',
        a: '部分支付的应付款项仅计入“总计”。'
      },
      {
        q: '日期已过的应付款项算“已逾期”吗？',
        a: '是的：“已逾期”还包括日期已过的待付应付款项。'
      },
      {
        q: '数字仅针对当前显示的页面吗？',
        a: '不是：它们基于符合搜索和筛选条件的所有行计算。'
      }
    ],
    keywords: ['总计', '待付', '已逾期', '已支付']
  },
  {
    id: 'portails.proprietaire.echeances.montants',
    kind: 'section',
    title: '应付款项金额',
    summary: '两张卡片给出金额：应付款项总额和仍欠金额。',
    howToRead: {
      notes: [
        '总金额：所有匹配应付款项的金额之和（租金、分摊费用、其他费用和罚金）。',
        '应付金额：待付、逾期或部分支付的应付款项中仍未支付的部分。包含即将到期的应付款项。',
        '金额随搜索和筛选条件变化。'
      ]
    },
    faq: [
      {
        q: '应付金额大于我的逾期金额。为什么？',
        a: '它还包括即将到期但未支付的应付款项，而不仅是逾期部分。'
      },
      {
        q: '是否包含罚金？',
        a: '是的，罚金属于每笔应付款项金额的一部分。'
      },
      {
        q: '这个金额是我应当收到的吗？',
        a: '不是，它是租户应支付的金额。'
      }
    ],
    keywords: ['总金额', '应付金额', '罚金']
  },
  {
    id: 'portails.proprietaire.echeances.tableau',
    kind: 'table',
    title: '应付款项列表',
    summary: '每笔应付款项一行，从最新到最早排列，包含房产、租户、期间、金额和状态。',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: '房产', description: '房产标题，若无则为其地址。' },
        { key: 'tenantName', label: '租户', description: '租约的主租户。' },
        { key: 'period', label: '期间', description: '所涉月份，以月/年表示。' },
        { key: 'dueDate', label: '到期日', description: '付款截止日期。' },
        {
          key: 'amount',
          label: '金额',
          description: '应付款项总额，下方附有已付金额和罚金部分。'
        },
        {
          key: 'penaltyAmount',
          label: '罚金',
          description: '逾期时添加的罚金；如无则显示短横线。'
        },
        { key: 'status', label: '状态', description: '应付款项的状态。' }
      ],
      statuses: [
        { value: 'DRAFT', label: '草稿', description: '应付款项已拟定但尚未到应付时间。' },
        { value: 'DUE', label: '待付', description: '应付款项待支付。' },
        { value: 'PARTIAL', label: '部分支付', description: '仅支付了部分金额。' },
        { value: 'PAID', label: '已付款', description: '应付款项已结清。' },
        { value: 'OVERDUE', label: '已逾期', description: '日期已过且仍有金额待付。' }
      ],
      notes: [
        '状态根据成功的付款重新计算：全部付清显示“已付款”，部分支付显示“部分支付”。',
        '“期间”筛选条件针对到期日。搜索针对房产和租户。',
        '表格不支持按列排序。'
      ]
    },
    faq: [
      {
        q: '如何只查看逾期项？',
        a: '在“状态”筛选条件中选择“已逾期”。'
      },
      {
        q: '“其中罚金”是什么意思？',
        a: '即金额中对应逾期罚金的部分。'
      },
      {
        q: '如何导出列表？',
        a: '使用导出按钮。它包含符合您筛选条件的所有行，而非仅当前显示的页面。'
      }
    ],
    related: [{ label: '付款', helpId: 'portails.proprietaire.paiements.tableau' }],
    keywords: ['应付款项', '表格', '逾期', '罚金', '状态']
  },

  // -------------------------------------------------------------- 付款
  {
    id: 'portails.proprietaire.paiements',
    kind: 'page',
    title: '付款',
    summary: '您房产收到的租金付款历史：四个计数器，以及带搜索、筛选和每笔付款详情的表格。',
    purpose: '您可以在此找到每笔成功的付款，包括租户、方式和日期，并查看它用于哪些应付款项。',
    steps: [
      { title: '查看计数器', detail: '它们随所选搜索和筛选条件变化。' },
      {
        title: '查找付款',
        detail: '使用“搜索”（房产、租户、编号…），然后使用“房产”“方式”和“期间”。'
      },
      { title: '打开详情', detail: '点击该行右侧的“详情”。' },
      { title: '导出', detail: '使用表格上方的导出按钮。' }
    ],
    consequences: ['此页面为只读：您不能登记、修改或取消付款。', '仅列出成功的付款。用于缴纳保证金的付款不在其中。'],
    faq: [
      {
        q: '为什么“本月”和“今年”显示的是数量而非金额？',
        a: '这两张卡片统计付款笔数。总金额由“总金额”卡片给出。'
      },
      {
        q: '找不到某笔付款。',
        a: '它可能仍在等待确认，或与保证金关联。这两种情况下都不会显示在这里。'
      },
      {
        q: '这些金额是机构划款给我的金额吗？',
        a: '不是，它们是从租户收到的付款。这里不显示划款。'
      }
    ],
    permissions: { roles: ['业主'], note: '仅显示您租约的付款。' },
    related: [
      { label: '应付款项', helpId: 'portails.proprietaire.echeances' },
      { label: '收入', helpId: 'portails.proprietaire.revenus' }
    ],
    keywords: ['付款', '收款', '收到的租金', 'Mobile Money', '历史']
  },
  {
    id: 'portails.proprietaire.paiements.indicateurs',
    kind: 'section',
    title: '付款计数器',
    summary: '四张卡片概括您的付款：笔数、总金额，以及本月和今年发生的笔数。',
    howToRead: {
      notes: [
        '总计：符合搜索和筛选条件的付款笔数。',
        '总金额：这些付款的总和，单位为 FCFA。',
        '本月：日期在当月的付款笔数。',
        '今年：日期在当年的付款笔数。',
        '“本月”和“今年”是付款笔数，而非金额。',
        '数字基于所有匹配的行计算，而非仅当前显示的页面。'
      ]
    },
    faq: [
      {
        q: '“本月”是金额吗？',
        a: '不是：“本月”和“今年”是付款笔数，而非金额。'
      },
      {
        q: '“总计”卡片统计什么？',
        a: '符合搜索和筛选条件的付款笔数。'
      },
      {
        q: '数字仅针对当前显示的页面吗？',
        a: '不是：它们基于所有匹配的行计算。总金额以 FCFA 表示。'
      }
    ],
    keywords: ['总计', '总金额', '本月', '今年']
  },
  {
    id: 'portails.proprietaire.paiements.tableau',
    kind: 'table',
    title: '付款历史',
    summary: '每笔成功付款一行，从最新到最早排列，包含房产、租户、金额、日期、方式和状态。',
    howToRead: {
      columns: [
        { key: 'propertyAddress', label: '房产', description: '房产标题，若无则为其地址。' },
        { key: 'tenantName', label: '租户', description: '租约的主租户。' },
        { key: 'amount', label: '金额', description: '收到的款项，单位为 FCFA。' },
        {
          key: 'date',
          label: '日期',
          description: '付款成功的日期和时间（年-月-日及时间）。'
        },
        {
          key: 'method',
          label: '方式',
          description: 'Mobile Money、银行代扣、银行转账、现金、支票或银行卡。'
        },
        { key: 'status', label: '状态', description: '付款的状态。' },
        { key: 'actions', label: '操作', description: '“详情”按钮打开付款窗口。' }
      ],
      statuses: [{ value: 'SUCCESS', label: '成功', description: '该付款已登记为已收到。' }],
      notes: [
        '仅列出成功的付款：待处理、失败或已取消的付款不会显示在这里。',
        '筛选条件：“房产”“方式”和“期间”（日期）。搜索针对房产、租户和编号。',
        '表格不支持按列排序。'
      ]
    },
    faq: [
      {
        q: '如何查看 Mobile Money 付款？',
        a: '在“方式”筛选条件中选择“Mobile Money”。'
      },
      {
        q: '“详情”有什么作用？',
        a: '它打开一个窗口，显示付款信息及其结清的应付款项。'
      },
      {
        q: '如何导出列表？',
        a: '使用导出按钮。它包含符合您筛选条件的所有行，而非仅当前显示的页面。'
      }
    ],
    related: [{ label: '付款详情', helpId: 'portails.proprietaire.paiements.detail' }],
    keywords: ['付款', '历史', '付款方式', 'Mobile Money', '导出']
  },
  {
    id: 'portails.proprietaire.paiements.detail',
    kind: 'section',
    title: '付款详情',
    summary: '“付款详情”窗口：付款信息及其结清的应付款项。',
    howToRead: {
      notes: [
        '付款信息：金额、状态、方式、日期、房产。',
        '如果付款是在线完成或通过 Mobile Money 完成的，可能会增加以下行：“PSP 交易 ID”和“PSP 参考号”（支付服务商提供的编号）以及“移动支付运营商”。仅当信息存在时显示。',
        '应付款项分配：表格列出每笔已结清应付款项的期间、房产和已分配金额。',
        '当付款未分配到任何应付款项时，显示“未找到该笔付款的分配记录。”。'
      ]
    },
    faq: [
      {
        q: '一笔付款可以结清多笔应付款项吗？',
        a: '可以。分配表的每一行给出分配给某笔应付款项的部分。'
      },
      {
        q: '服务商编号有什么用？',
        a: '如有疑问，机构可借此在运营商处查找该付款。'
      },
      {
        q: '可以修改付款吗？',
        a: '不能，该窗口为只读。请点击右上角的叉号关闭。'
      }
    ],
    related: [{ label: '付款历史', helpId: 'portails.proprietaire.paiements.tableau' }],
    keywords: ['付款详情', '分配', '编号', '运营商']
  },
  {
    id: 'portails.proprietaire.paiements.allocations',
    kind: 'table',
    title: '应付款项分配',
    summary: '一笔付款所结清的应付款项，以及分配给每一笔的金额。',
    howToRead: {
      columns: [
        { key: 'installment', label: '截止日期', description: '已结清的期间，写作“应付款项 月/年”。' },
        { key: 'property', label: '房产', description: '该应付款项涉及的房产。' },
        {
          key: 'amount',
          label: '已分配金额',
          description: '付款中分配给该应付款项的部分，单位为 FCFA。'
        }
      ],
      notes: ['当付款全部分配完时，已分配金额之和等于付款金额。']
    },
    faq: [
      {
        q: '为什么总和小于付款金额？',
        a: '付款的一部分可能尚未分配到任何应付款项。'
      },
      {
        q: '在哪里查看每笔应付款项的状态？',
        a: '在“应付款项”页面或租约详情页的“应付款项”标签页。'
      },
      {
        q: '可以导出此表格吗？',
        a: '可以，使用表格上方的导出按钮。'
      }
    ],
    keywords: ['分配', '已结清款项', '指派']
  }
];

export default entries;
