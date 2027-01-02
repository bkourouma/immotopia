import type { HelpEntry } from '../../../types';

/** Zone « locataire » du module « portails » (zh) : le portail du locataire. */
const entries: HelpEntry[] = [
  // ---------------------------------------------------------------- Accueil
  {
    id: 'portails.locataire.accueil',
    kind: 'page',
    title: '租户门户首页',
    summary:
      '您作为租户的仪表板：您的租约、逾期情况、下次到期日、保证金、近期付款以及故障报修申请。这是了解自身状况的起始页面。',
    purpose:
      '通过门户，您无需致电机构即可跟进自己的租赁情况：应付多少、何时支付、已经付了什么，以及维修申请进展到哪一步。这些数字来自管理您租约的机构。',
    steps: [
      {
        title: '查看逾期情况',
        detail: '“应付款项逾期”卡片统计日期已过且尚未结清的应付款项数量。'
      },
      {
        title: '找到下次到期日',
        detail: '“下次到期日”卡片显示最早的未结清应付款项，以及其未付余额和日期。'
      },
      {
        title: '付款',
        detail: '在菜单中打开“付款”。只有当您的机构已启用在线支付且您仍有应付金额时，该页面上的“在线支付”按钮才会出现。'
      },
      {
        title: '核对您的付款',
        detail: '最近 5 笔成功的付款列在“近期付款”中。'
      }
    ],
    consequences: [
      '此页面为只读：您在这里的任何操作都不会改动您的租约或付款记录。',
      '如果您有多份有效租约，“您的租约”卡片会分别显示每份租约的余额和逾期情况，其他卡片中的数字则是所有租约的合计。'
    ],
    faq: [
      {
        q: '为什么没有“在线支付”按钮？',
        a: '只有当您的机构已启用在线支付且您仍有应付金额时，该按钮才会出现。否则，请使用“付款”页面查看机构的收款信息并申报您的付款。'
      },
      {
        q: '“下次到期日”中的金额是什么意思？',
        a: '这是最早的未结清应付款项中尚待支付的金额。如果您已经支付了一部分，“未付余额”一行会显示总额中已支付的部分。'
      },
      {
        q: '我刚刚付的款没有显示，这正常吗？',
        a: '正常，在机构登记之前不会显示。您申报的付款在“付款”页面中会保持“待确认”状态，确认之前不会改变您的余额。'
      }
    ],
    related: [
      { label: '支付或申报付款', helpId: 'portails.locataire.paiements' },
      { label: '我的租约', helpId: 'portails.locataire.bail' },
      { label: '报告故障', helpId: 'portails.locataire.incidents' }
    ],
    keywords: ['仪表板', '首页', '余额', '逾期', '租金', '应付款项', '租户', '门户'],
    tour: {
      autoStart: true,
      steps: [
        {
          target: 'locataire-retard',
          title: '您的逾期情况',
          description: '这个数字统计您日期已过且尚未结清的应付款项。当您没有欠款时显示为 0。'
        },
        {
          target: 'locataire-prochaine-echeance',
          title: '下一笔应付款项',
          description: '这里是最早的未结清应付款项及其未付余额。如需支付，请在菜单中打开“付款”。'
        },
        {
          target: 'locataire-paiements-recents',
          title: '核对结果',
          description: '付款确认后，会出现在您最近 5 笔付款的列表中。'
        }
      ]
    }
  },
  {
    id: 'portails.locataire.accueil.indicateurs',
    kind: 'section',
    title: '首页指标',
    summary: '三张卡片概括您的状况：逾期的应付款项、下次到期日和保证金。',
    howToRead: {
      notes: [
        '应付款项逾期：日期已过且尚未结清的应付款项数量。只要有一笔，数字就会变为红色。',
        '下次到期日：最早的未结清应付款项（未到期、部分支付或已逾期）。显示的金额为未付余额，后面是日期和期间。如果已经支付了一部分，“未付余额”一行会显示总额中已支付的金额。',
        '保证金：已缴纳的金额，后面是应缴总额（例如 300,000 FCFA / 450,000 FCFA）。缴足后显示“保证金已缴”；如果您的租约未约定保证金，则显示“未设置保证金”。',
        '如果没有待付的应付款项，“下次到期日”卡片显示 0 和“没有即将到期的应付款项”。'
      ]
    },
    faq: [
      {
        q: '为什么尚未到期的应付款项会算作“已逾期”？',
        a: '并不会：只有日期已过的应付款项才计为逾期。尚未到期的应付款项只会出现在“下次到期日”中。'
      },
      {
        q: '在哪里查看保证金的明细？',
        a: '门户的“保证金”页面显示已缴、扣留、退还的金额以及账务变动历史。'
      },
      {
        q: '这个金额包含分摊费用吗？',
        a: '未付余额针对的是机构开列的整笔应付款项：租金、分摊费用以及可能的其他费用。在“付款”页面中打开“详情”即可查看构成。'
      }
    ],
    related: [
      { label: '保证金明细', helpId: 'portails.locataire.caution' },
      { label: '应付款项与付款', helpId: 'portails.locataire.paiements.echeances' }
    ],
    keywords: ['逾期', '下次到期日', '保证金', '押金', '未付余额']
  },
  {
    id: 'portails.locataire.accueil.bail',
    kind: 'section',
    title: '租约信息（首页）',
    summary: '您的租约概要：房产地址、月租金、分摊费用、起止日期和状态。',
    howToRead: {
      statuses: [
        { value: 'ACTIVE', label: '有效', description: '您的租约正在履行中。' },
        { value: 'DRAFT', label: '草稿', description: '租约已拟好，但尚未生效。' },
        { value: 'SUSPENDED', label: '已暂停', description: '租约被机构暂停。' },
        { value: 'ENDED', label: '已完成', description: '租约已到期结束。' },
        { value: 'CANCELED', label: '已取消', description: '租约已被取消。' }
      ],
      notes: [
        '结束日期处显示“未设定”表示您的租约未登记结束日期。',
        '如果您有多份有效租约，上方会显示“您的租约”卡片，列出每份租约的编号、地址、余额和逾期应付款项数量。'
      ]
    },
    faq: [
      {
        q: '在哪里查看我租约的全部条款？',
        a: '在菜单中打开“我的租约”：您可以看到编号、相关各方、保证金、开票周期和您的文档。'
      },
      {
        q: '某项信息有误，该怎么办？',
        a: '您无法自行更正：请联系您的机构，租约数据由机构管理。'
      },
      {
        q: '“已暂停”是什么意思？',
        a: '机构暂停了您的租约。机构可以重新启用或终止它，请向机构咨询。'
      }
    ],
    related: [{ label: '我的租约', helpId: 'portails.locataire.bail' }],
    keywords: ['租约', '地址', '月租金', '分摊费用', '租约状态']
  },
  {
    id: 'portails.locataire.accueil.paiements',
    kind: 'section',
    title: '近期付款',
    summary: '您最近 5 笔成功付款的列表，包括金额、支付方式和日期。',
    howToRead: {
      notes: [
        '这里只显示已登记为成功的付款；已申报但机构尚未确认的付款不会出现在此处。',
        '支付方式显示在金额旁：现金、银行转账、支票、Mobile Money、银行代扣、银行卡或其他。',
        '如需查看完整记录，请打开“付款”页面的“付款历史”标签页。'
      ]
    },
    faq: [
      {
        q: '我已付款，但付款没有显示。',
        a: '如果您已申报，它正在等待机构确认。您可以在“付款”页面的“我的申报”中找到它。'
      },
      {
        q: '为什么只显示 5 笔付款？',
        a: '此页面只显示最近的五笔。完整记录位于“付款”页面。'
      },
      {
        q: '在哪里找到我的收据？',
        a: '机构为您的租约开具的文件位于“我的租约”页面的“文档”卡片中。'
      }
    ],
    related: [{ label: '付款历史', helpId: 'portails.locataire.paiements.historique' }],
    keywords: ['近期付款', '最近付款', '历史']
  },
  {
    id: 'portails.locataire.accueil.maintenance',
    kind: 'section',
    title: '维修概要',
    summary: '您的故障报修申请总数以及按处理进度统计的数量。',
    howToRead: {
      notes: [
        '总计：您的全部申请，包括已取消的申请。',
        '未关闭：状态为“已上报”、尚未受理的申请。',
        '进行中：状态为“进行中”或“已指派”的申请。',
        '已解决：状态为“已解决”的申请。'
      ]
    },
    faq: [
      {
        q: '如何创建申请？',
        a: '在菜单中打开“故障事件”，然后点击“重新申请”。'
      },
      {
        q: '为什么总计大于其他三项之和？',
        a: '“已取消”的申请计入总计，但不计入其他三格中的任何一格。'
      },
      {
        q: '在哪里跟进某一项申请？',
        a: '在“故障事件”页面：点击“详情”打开申请页面，其中包含机构的评论。'
      }
    ],
    related: [{ label: '故障事件', helpId: 'portails.locataire.incidents' }],
    keywords: ['维修', '故障', '报修', '工单']
  },

  // ---------------------------------------------------------------- Mon bail
  {
    id: 'portails.locataire.bail',
    kind: 'page',
    title: '我的租约',
    summary: '您租赁合同的全部信息：房产、日期、金额、相关人员和您的文档。',
    purpose: '此页面显示机构为您的租约登记的内容。您可以随时查阅，并下载您的文件（合同、租金收据、收款凭据）。',
    steps: [
      {
        title: '选择租约',
        detail: '如果您有多份有效租约，页面顶部的选择框可让您在租约之间切换。'
      },
      {
        title: '阅读信息',
        detail: '“租约信息”卡片显示编号、地址、日期、租金、分摊费用和保证金。'
      },
      {
        title: '查看相关人员',
        detail: '“主租户”“业主”和“合租人”卡片列出与租约相关的人员。'
      },
      {
        title: '下载文件',
        detail: '在“文档”卡片中，点击所需文件右侧的“下载”。'
      }
    ],
    consequences: [
      '此页面为只读：您无法做任何修改。如需更正信息，请联系您的机构。',
      '“下载”按钮呈灰色的文件目前没有可用的文件。'
    ],
    faq: [
      {
        q: '我想更改租约中的某项信息。',
        a: '只有机构可以修改租约。请联系机构。'
      },
      {
        q: '结束日期显示“未设定”是什么意思？',
        a: '您的租约未登记结束日期。'
      },
      {
        q: '我看不到“业主”或“合租人”卡片。',
        a: '只有当机构在您的租约上登记了业主或合租人时，这些卡片才会出现。'
      }
    ],
    related: [
      { label: '您的文档', helpId: 'portails.locataire.bail.documents' },
      { label: '保证金', helpId: 'portails.locataire.caution' }
    ],
    keywords: ['租约', '合同', '租赁', '租金', '地址', '业主', '合租人']
  },
  {
    id: 'portails.locataire.bail.informations',
    kind: 'section',
    title: '租约信息',
    summary: '您合同的数据：编号、地址、状态、日期、租金、分摊费用、保证金和开票周期。',
    howToRead: {
      notes: [
        '租约编号和租约名称：只有填写了名称时才显示名称。',
        '状态：有效、草稿、已暂停、已完成或已取消。',
        '入住日期：短横线（-）表示未登记日期。',
        '月租金、分摊费用和保证金：按租约约定的 FCFA 金额。',
        '开票周期：每月、每季度、每半年或每年。',
        '到期日（每月几号）：您的应付款项在每月的哪一天到期，例如“每月 5 日”。'
      ]
    },
    faq: [
      {
        q: '显示的租金是否包含分摊费用？',
        a: '不包含：月租金和分摊费用是两个单独的项目。每笔应付款项的明细可在“付款”页面中点击“详情”查看。'
      },
      {
        q: '为什么没有租约选择框？',
        a: '只有当您有多份有效租约时才会出现。'
      },
      {
        q: '谁可以修改这些信息？',
        a: '只有机构可以。'
      }
    ],
    related: [{ label: '我的租约', helpId: 'portails.locataire.bail' }],
    keywords: ['租约编号', '结束日期', '到期日', '开票周期', '保证金']
  },
  {
    id: 'portails.locataire.bail.parties',
    kind: 'section',
    title: '租户、业主和合租人',
    summary: '与您租约相关的人员：主租户、业主以及可能的合租人，附其电子邮件地址。',
    howToRead: {
      notes: [
        '主租户：租约的签订对象。“未填写”表示档案中缺少其姓名。',
        '业主：仅当机构在租约上登记了业主时显示。',
        '合租人：仅当存在合租人时显示。'
      ]
    },
    faq: [
      {
        q: '如何添加合租人？',
        a: '无法通过门户添加：请联系您的机构。'
      },
      {
        q: '我的姓名写错了。',
        a: '请联系机构更正您的资料。'
      },
      {
        q: '为什么能看到业主的电子邮件？',
        a: '其账户中登记的电子邮件会连同姓名原样显示在该卡片上。'
      }
    ],
    related: [{ label: '我的租约', helpId: 'portails.locataire.bail' }],
    keywords: ['合租人', '业主', '主租户', '出租人']
  },
  {
    id: 'portails.locataire.bail.documents',
    kind: 'section',
    title: '租约文档',
    summary: '您租约的文件，按类型分类，附开具日期和下载按钮。',
    howToRead: {
      notes: [
        '可能的类型：租赁合同、补充协议、租金收据、收据、押金收据、结算单、其他。类型旁的数字是文件数量。',
        '既无标题也无编号的文件命名为“文件”，后跟一个简短代码。',
        '“日期不可用”表示机构未填写开具日期。',
        '被机构作废的文件不显示。'
      ]
    },
    steps: [
      {
        title: '下载',
        detail: '点击文件右侧的“下载”，文件会保存到您的设备上。'
      }
    ],
    faq: [
      {
        q: '“下载”按钮呈灰色。',
        a: '该文件目前没有可用的文件。请联系您的机构。'
      },
      {
        q: '我找不到我的收据。',
        a: '机构为您的租约开具后，收据会显示在这里。如果缺失，请向机构索取。'
      },
      {
        q: '可以搜索文件吗？',
        a: '可以，门户的“文档”页面支持按名称、编号或类型搜索。'
      }
    ],
    related: [{ label: '文档页面', helpId: 'portails.locataire.documents' }],
    keywords: ['收据', '租赁合同', '补充协议', '押金收据', '下载']
  },

  // ---------------------------------------------------------------- Payer
  {
    id: 'portails.locataire.paiements',
    kind: 'page',
    title: '付款与应付款项',
    summary: '在此页面跟进您的租金应付款项、在机构提供时在线支付、申报已完成的付款，并查看您的付款历史和结算单。',
    purpose:
      '应付款项是指在特定日期需要支付的一笔款项（租金、分摊费用、其他费用）。在这里，您可以看到哪些已支付、应付或已逾期，并在付款后通知机构。',
    steps: [
      {
        title: '查看付款方式',
        detail: '如果机构已配置，“向机构付款”卡片会显示其收款信息。'
      },
      {
        title: '选择付款方式',
        detail: '线上：勾选应付款项后点击“在线支付”（如可用）。线下：自行付款后点击“申报付款”。'
      },
      {
        title: '跟进应付款项',
        detail: '“应付款项”标签页列出每个期间及其状态；点击“详情”可查看该笔应付款项的构成。'
      },
      {
        title: '跟进您的申报',
        detail: '“我的申报”显示机构是已确认、已拒绝还是尚未处理每一项申报。'
      },
      {
        title: '回顾您的付款',
        detail: '“付款历史”和“我的结算单”标签页记录所有已支付的款项。'
      }
    ],
    consequences: [
      '某一行的“付款”按钮不会扣款：它只打开表单，用于申报您已经汇出的款项。',
      '申报并不等于已确认的付款：只有机构确认后您的余额才会改变。',
      '在线支付会将您带到运营商的安全支付页面，然后返回此页面，由提示条跟进确认结果。'
    ],
    faq: [
      {
        q: '“在线支付”和“申报付款”有什么区别？',
        a: '使用“在线支付”时，您在机构提供的安全页面上付款。使用“申报付款”时，您已通过其他方式付款（Mobile Money、现金、支票、银行转账），并告知机构。'
      },
      {
        q: '为什么我无法勾选某笔应付款项？',
        a: '只有状态为“应付”“已逾期”或“部分支付”且仍有待付金额的应付款项可以勾选，并且所有勾选项必须属于同一份租约。'
      },
      {
        q: '款项已汇出，但余额没有变化。',
        a: '如果是申报，这属于正常情况：机构须先核实。如果是在线支付，请等待提示条中显示确认结果。'
      },
      {
        q: '我没有“在线支付”按钮。',
        a: '您的机构未启用该功能。请按机构提供的收款信息付款，然后申报您的付款。'
      }
    ],
    related: [
      { label: '应付款项列表', helpId: 'portails.locataire.paiements.echeances' },
      { label: '申报付款', helpId: 'portails.locataire.paiements.declaration' },
      { label: '我的申报', helpId: 'portails.locataire.paiements.declarations' },
      { label: '门户首页', to: '/tenant' }
    ],
    keywords: [
      '付款',
      '支付',
      '租金',
      '应付款项',
      'mobile money',
      'orange money',
      'wave',
      'mtn',
      'moov',
      '申报',
      '结算单'
    ],
    tour: {
      autoStart: false,
      steps: [
        {
          target: 'paiements-declarer',
          title: '申报付款',
          description: '通过 Mobile Money、现金、支票或银行转账付款后，点击此按钮打开表单通知机构。'
        },
        {
          target: 'paiements-tableau',
          title: '您的应付款项',
          description: '每一行是一笔应付款项。“付款”打开该笔应付款项的申报表单，“详情”显示其构成。'
        },
        {
          target: 'paiements-en-ligne',
          title: '在线支付',
          description: '在表格中勾选同一租约的一笔或多笔应付款项：总额显示在此处，然后点击“在线支付”打开支付页面。'
        },
        {
          target: 'paiements-declarations',
          title: '跟进您的申报',
          description: '展开此部分，查看机构是否已确认您的申报，并可在待确认期间取消申报。'
        }
      ]
    }
  },
  {
    id: 'portails.locataire.paiements.payer-agence',
    kind: 'section',
    title: '向机构付款',
    summary: '机构的收款信息（机构名称、别名、收款人姓名），以及通过您的应用付款的步骤。',
    purpose:
      '只有当机构登记了至少一个启用中的收款账户时，此卡片才会出现。ImmoTopia 不生成任何二维码，也不会代您填写任何金额。',
    howToRead: {
      notes: [
        '机构名称：银行或运营商的名称；如有二维码，“请使用以下应用扫描”会列出可读取它的应用。',
        '需输入的别名：您在应用中输入的内容。“复制别名”可为您复制。',
        '预期收款人姓名：确认付款前应显示的姓名。如果不一致，请不要付款。',
        '建议复制填写的付款附言：通常是“租金”加上您最早的未结清应付款项所属期间；“复制付款备注”可复制它。'
      ]
    },
    steps: [
      { title: '打开您的应用', detail: '打开您的支付应用或银行应用。' },
      { title: '扫码或输入', detail: '扫描二维码或输入别名。' },
      { title: '输入金额', detail: '自行输入要支付的金额。' },
      { title: '核对姓名', detail: '显示的姓名应与预期收款人姓名一致。' },
      {
        title: '确认后申报',
        detail: '确认付款，然后点击“我已付款：申报我的付款”以通知机构。'
      }
    ],
    consequences: [
      '即时支付不可撤销：无法取消。',
      '在此付款不会自动记入您的账户：机构必须登记您的付款，因此需要进行申报。'
    ],
    faq: [
      {
        q: '为什么此卡片没有显示？',
        a: '机构未登记启用中的收款账户，或读取失败。请联系机构了解其收款信息。'
      },
      {
        q: '金额是否已预先填好？',
        a: '没有，您需要自己在应用中输入金额。'
      },
      {
        q: '显示的姓名与预期不一致。',
        a: '请不要付款。核对别名，然后向机构确认。'
      }
    ],
    related: [{ label: '申报付款', helpId: 'portails.locataire.paiements.declaration' }],
    keywords: ['别名', '二维码', 'qr', '收款信息', '收款人', '附言', '复制']
  },
  {
    id: 'portails.locataire.paiements.indicateurs',
    kind: 'section',
    title: '应付款项指标',
    summary: '四个数字概括您的应付款项：总数、已支付、待处理和已逾期。',
    howToRead: {
      notes: [
        '应付款项总数：您所有已开票的应付款项，包括已支付的。',
        '已支付：全部结清的应付款项。',
        '待处理：日期尚未过去的应付款项（包括部分支付的）。',
        '已逾期：日期已过且未结清的应付款项（包括部分支付的）。',
        '仍为草稿（尚未开票）或已取消的应付款项不计入任何一项；日期已过的草稿计为逾期。',
        '这些数字显示在“应付款项”标签页上。'
      ]
    },
    faq: [
      {
        q: '为什么后三项之和不等于总数？',
        a: '这些数字统计的是应付款项的笔数而非金额，每笔应付款项只会归入已支付、待处理或已逾期三格之一。'
      },
      {
        q: '这些数字会受我的筛选条件影响吗？',
        a: '不会，它们针对您所有的应付款项，与表格应用的筛选条件无关。'
      },
      {
        q: '在哪里查看金额？',
        a: '在“应付款项列表”表格中：总金额、已付款和余额列。'
      }
    ],
    related: [{ label: '应付款项列表', helpId: 'portails.locataire.paiements.echeances' }],
    keywords: ['应付款项总数', '已支付', '待处理', '已逾期']
  },
  {
    id: 'portails.locataire.paiements.declarations',
    kind: 'section',
    title: '我的申报',
    summary: '您向机构申报过的付款列表及其状态。只要申报仍在待确认，您就可以取消它。',
    purpose: '申报付款是告知机构您已在线下付款。机构核实后予以确认或拒绝。如果有待确认的申报，该部分会自动展开。',
    howToRead: {
      statuses: [
        {
          value: 'PENDING',
          label: '待确认',
          description: '机构尚未处理该申报。在机构作出决定前，您的余额不会变化。'
        },
        {
          value: 'APPROVED',
          label: '已确认',
          description: '机构已认可该付款。如果机构更正了金额，“核定金额”会显示出来。'
        },
        {
          value: 'REJECTED',
          label: '已拒绝',
          description: '机构拒绝了该申报；会显示原因以及可能的备注。'
        },
        { value: 'CANCELED', label: '已取消', description: '您已取消该申报。' }
      ],
      notes: [
        '可能的拒绝原因：查无此付款、金额不符、编号已被使用、收款号码错误、其他。',
        '每张卡片显示金额、付款日期和时间、参考号、所用收款号码以及相关应付款项。',
        '“按状态筛选”可只查看待确认、已确认、已拒绝或已取消的申报；列表每页 10 条。'
      ]
    },
    steps: [
      { title: '打开该部分', detail: '点击“我的申报”将其展开。' },
      {
        title: '筛选',
        detail: '如需查找某项申报，请在下拉列表中选择状态。'
      },
      {
        title: '必要时取消',
        detail: '在待确认的申报上点击“取消申报”，然后确认。'
      }
    ],
    consequences: [
      '只有在申报处于待确认状态时才能取消；之后您这边就无法再做任何操作。',
      '取消不会删除该行：它仍以“已取消”状态显示。',
      '只要某笔应付款项有待确认的申报，该笔应付款项就不能在线支付，以避免重复付款。'
    ],
    faq: [
      {
        q: '机构需要多长时间确认？',
        a: '取决于机构：应用中不保证任何时限。'
      },
      {
        q: '我的申报被拒绝了，该怎么办？',
        a: '阅读拒绝原因，必要时更正（金额、参考号），然后重新申报，或联系机构。'
      },
      {
        q: '为什么核定金额与我填写的不同？',
        a: '机构在确认时可能更正了金额。“核定金额”一行显示实际认定的款项。'
      }
    ],
    related: [{ label: '申报付款', helpId: 'portails.locataire.paiements.declaration' }],
    keywords: ['申报', '确认', '取消', '已拒绝', '待确认']
  },
  {
    id: 'portails.locataire.paiements.paiement-en-ligne',
    kind: 'section',
    title: '在线支付',
    summary: '勾选要支付的应付款项，核对总额，然后点击“在线支付”，在支付运营商的安全页面上付款。',
    purpose: '只有当您的机构启用了在线支付时，此区块才会出现。它位于“应付款项”标签页表格的上方。',
    steps: [
      {
        title: '勾选应付款项',
        detail: '勾选一行或多行要支付的项目。它们必须属于同一份租约。'
      },
      {
        title: '核对总额',
        detail: '“应付总额”和已选应付款项数量会随之更新。'
      },
      { title: '付款', detail: '点击“在线支付”：您将被带到支付页面。' },
      {
        title: '返回本页面',
        detail: '返回后，提示条会跟进确认结果，最长 1 分钟。'
      }
    ],
    howToRead: {
      statuses: [
        { value: 'SUCCESS', label: '付款已确认。', description: '付款已登记。' },
        {
          value: 'PENDING',
          label: '正在确认…',
          description: '运营商尚未回复；页面每 3 秒查询一次，最长 1 分钟，之后该付款保持等待确认状态。'
        },
        {
          value: 'REVIEW',
          label: '机构正在核实。',
          description: '机构需要核查该笔付款。'
        },
        {
          value: 'FAILED',
          label: '付款失败。',
          description: '如运营商提供原因，提示条中会显示。'
        },
        {
          value: 'CANCELED',
          label: '付款已取消。',
          description: '您在支付页面上取消了付款。'
        },
        { value: 'EXPIRED', label: '付款时限已过。', description: '需要重新发起付款。' }
      ],
      notes: [
        '“演示模式”表示这是测试：不会扣除任何真实款项。',
        '如果机构规定费用由您承担，会有提示说明支付聚合服务商的手续费可能会加到金额中。',
        '每次付款可包含的应付款项数量有上限；达到上限时会有提示。'
      ]
    },
    consequences: [
      '您将离开 ImmoTopia 前往支付运营商的页面，之后返回此页面。',
      '如果您的某笔应付款项在 15 分钟内已有在线支付正在进行，您会被引导回该笔付款，而不是发起第二笔。',
      '同一应付款项上待确认的付款申报会阻止在线支付：请在“我的申报”中取消它，或等待机构的决定。'
    ],
    faq: [
      {
        q: '“在线支付”按钮一直呈灰色。',
        a: '没有勾选任何应付款项。请至少勾选一行可支付的项目。'
      },
      {
        q: '可以一起支付不同租约的应付款项吗？',
        a: '不可以：勾选某笔应付款项后，其他租约的应付款项会变为灰色。'
      },
      {
        q: '我的付款长时间显示“正在确认…”。',
        a: '确认后它会自动出现在您的付款历史中。您无需重新操作。'
      }
    ],
    related: [{ label: '应付款项列表', helpId: 'portails.locataire.paiements.echeances' }],
    keywords: ['在线支付', '银行卡', 'paysecurehub', '网上付款', '手续费']
  },
  {
    id: 'portails.locataire.paiements.echeances',
    kind: 'table',
    title: '应付款项列表',
    summary: '每一行是您租约的一笔应付款项：期间、日期、金额、已支付部分、剩余部分和状态。',
    howToRead: {
      columns: [
        { key: 'period', label: '期间', description: '该应付款项涵盖的月份或期间。' },
        {
          key: 'leaseNumber',
          label: '租约',
          description: '相关租约的编号。只有当您有多份有效租约时才显示此列。'
        },
        { key: 'dueDate', label: '到期日', description: '付款截止日期。' },
        {
          key: 'amount',
          label: '总金额',
          description: '应付款项的 FCFA 总额：租金、分摊费用以及可能的其他费用。'
        },
        { key: 'paid', label: '已付款', description: '该应付款项已支付的金额。' },
        {
          key: 'balance',
          label: '余额',
          description: '尚待支付的金额。仍有欠款时为红色，全部付清后为绿色。'
        },
        {
          key: 'status',
          label: '状态',
          description: '应付款项的状态。如果您已在该行申报过付款，会增加“待确认的申报”标签。'
        },
        {
          key: 'actions',
          label: '操作',
          description: '“付款”打开付款申报表单（仅当该应付款项可支付时）；“详情”打开其构成。'
        }
      ],
      statuses: [
        { value: 'PAID', label: '已付款', description: '该应付款项已全部结清。' },
        { value: 'DUE', label: '应付', description: '需要支付，且日期尚未过去。' },
        { value: 'OVERDUE', label: '已逾期', description: '日期已过且尚未结清。' },
        { value: 'PARTIAL', label: '部分支付', description: '已支付一部分，仍有余额。' },
        { value: 'DRAFT', label: '草稿', description: '尚未开票：无法支付。' },
        { value: 'CANCELED', label: '已取消', description: '该应付款项已取消。' }
      ],
      notes: [
        '搜索范围为期间和名称；筛选项为状态和到期日。条件会写入页面地址。',
        '“导出”按钮生成的文件包含符合筛选条件的全部应付款项，而不仅是当前页面显示的部分。',
        '当在线支付可用时，可支付的应付款项行首会出现复选框。'
      ]
    },
    steps: [
      { title: '查找应付款项', detail: '使用搜索或状态、到期日筛选项。' },
      {
        title: '查看构成',
        detail: '点击“详情”查看租金、分摊费用、罚金以及已收到的付款。'
      },
      {
        title: '告知付款',
        detail: '点击该行的“付款”以申报已完成的付款。'
      }
    ],
    consequences: ['“付款”不会扣款：它打开申报表单，之后须由机构确认。', '查看或筛选不会改变您的任何资料。'],
    faq: [
      {
        q: '为什么有些行没有“付款”按钮？',
        a: '只有状态为“应付”“已逾期”或“部分支付”且有待付余额的应付款项才显示该按钮。'
      },
      {
        q: '“待确认的申报”是什么意思？',
        a: '您已为该应付款项申报付款，机构尚未处理。在机构作出决定前，余额不会变化。'
      },
      {
        q: '为什么会出现“草稿”应付款项？',
        a: '机构已编制但尚未开票。它无法支付；只要日期未过，就不计入指标。'
      }
    ],
    related: [
      { label: '应付款项详情', helpId: 'portails.locataire.paiements.detail-echeance' },
      { label: '申报付款', helpId: 'portails.locataire.paiements.declaration' }
    ],
    keywords: ['应付款项', '租金', '余额', '状态', '付款', '详情', '导出']
  },
  {
    id: 'portails.locataire.paiements.historique',
    kind: 'table',
    title: '付款历史',
    summary: '您的付款和尚未确认的申报列表，按从新到旧排列，并显示分配到应付款项的情况。',
    howToRead: {
      columns: [
        {
          key: 'date',
          label: '日期',
          description: '付款日期；“（申报）”表示尚未成为已登记付款的申报。'
        },
        { key: 'amount', label: '金额', description: 'FCFA 金额。' },
        {
          key: 'method',
          label: '方式',
          description: '现金、银行转账、Mobile Money、银行代扣、支票、银行卡或其他。'
        },
        {
          key: 'reference',
          label: '编号',
          description: '交易参考号（如有）；否则显示短横线（-）。'
        },
        {
          key: 'status',
          label: '状态',
          description: '成功、待处理、已拒绝、失败或已取消。被拒绝的申报会在下方显示原因。'
        },
        { key: 'allocated', label: '已分配', description: '付款中已分配到应付款项的部分。' },
        {
          key: 'unallocated',
          label: '未分配',
          description: '尚未分配到任何应付款项的部分；有金额时以橙色显示。'
        }
      ],
      statuses: [
        { value: 'SUCCESS', label: '成功', description: '付款已由机构登记。' },
        { value: 'PENDING', label: '待处理', description: '申报尚未处理。' },
        { value: 'REJECTED', label: '已拒绝', description: '申报被机构拒绝。' },
        { value: 'FAILED', label: '失败', description: '付款未成功。' },
        { value: 'CANCELED', label: '已取消', description: '您已取消的申报。' }
      ],
      notes: [
        '点击左侧箭头展开某一行，可查看付款分配到了哪些应付款项；没有分配记录的行无法展开。',
        '已确认的申报不会重复显示：它们由对应的付款替代。',
        '表格下方的“已付总额（全部付款）”合计您所有成功的付款，与筛选条件无关。',
        '搜索范围为参考号和备注；筛选项为支付方式和日期。“导出”按钮导出筛选后的完整列表。'
      ]
    },
    faq: [
      {
        q: '“未分配”是什么意思？',
        a: '款项已收到，但尚未全部冲抵到应付款项上。机构会处理。'
      },
      {
        q: '为什么这里能看到我的申报？',
        a: '以便在申报被确认之前，您能保留已告知内容的记录。'
      },
      {
        q: '在哪里找到我的付款凭证？',
        a: '机构开具的收据位于“我的租约”的“文档”卡片中。'
      }
    ],
    related: [{ label: '我的申报', helpId: 'portails.locataire.paiements.declarations' }],
    keywords: ['历史', '付款', '参考号', '已分配', '已付总额']
  },
  {
    id: 'portails.locataire.paiements.releve',
    kind: 'table',
    title: '我的结算单',
    summary: '您的客户账户（只读）：向您开列的所有款项和您已支付的所有款项，并显示每一行之后的余额。',
    purpose: '它与机构管理您账户时使用的是同一份文件。它不支持任何操作，也不能打印，且只显示您本人的账户。',
    howToRead: {
      columns: [
        { key: 'date', label: '日期', description: '账务变动日期。' },
        {
          key: 'nature',
          label: '性质',
          description: '账务变动的种类：租金、付款、收到预付款、预付款冲抵、罚金、减免、调整、初始余额或冲销。'
        },
        { key: 'libelle', label: '名称', description: '账务变动的说明文字。' },
        { key: 'facture', label: '已开票', description: '该行记入您应付的金额。' },
        { key: 'regle', label: '已结算', description: '该行中您支付的金额。' },
        { key: 'solde', label: '变动后余额', description: '该行记账后您账户的余额。' }
      ],
      notes: [
        '顶部卡片显示账户、“期初余额”和“期末余额”。',
        '搜索范围为名称和性质；筛选项为性质和日期。“导出”可导出列表。',
        '如果您的资料未关联任何租户账户，页面显示“未关联任何账户”；如果没有可显示的内容，则显示“未登记任何账务变动”。'
      ]
    },
    faq: [
      {
        q: '“预付款冲抵”是什么意思？',
        a: '您此前支付的一笔预付款被用于结清应付款项。'
      },
      {
        q: '我可以更正某一行吗？',
        a: '不可以，结算单为只读。如发现错误，请联系机构。'
      },
      {
        q: '为什么会出现调整？',
        a: '机构有时会更正账户（减免、修正）。每次更正都单独显示一行。'
      }
    ],
    related: [{ label: '付款历史', helpId: 'portails.locataire.paiements.historique' }],
    keywords: ['结算单', '账户', '余额', '已开票', '已结算', '预付款']
  },
  {
    id: 'portails.locataire.paiements.detail-echeance',
    kind: 'section',
    title: '应付款项详情',
    summary: '点击“详情”打开的窗口：应付款项的构成、相关信息、可能的罚金和已收到的付款。',
    howToRead: {
      notes: [
        '财务信息：租金、服务费、其他费用、罚金、欠款总额、已付金额和待缴金额。',
        '信息：期间（月/年）、到期日、状态、租约编号和房产地址。',
        '项目明细：应付款项的每一项（租金、服务费、水电等用量费、维护、手续费、其他费用）及其金额和合计。',
        '已计罚金：金额、逾期天数和计罚日期；仅当存在罚金时显示该表格。',
        '付款历史：该应付款项收到的付款及已分配部分；否则显示“该应付款项未登记任何付款”。'
      ]
    },
    faq: [
      {
        q: '为什么总额高于我的租金？',
        a: '总额包括服务费、可能的其他费用，以及逾期时的罚金。'
      },
      {
        q: '罚金从何而来？',
        a: '逾期时由机构按照您租约的规则计收。逾期天数和计罚日期均有标明。'
      },
      {
        q: '我的付款没有出现在窗口中。',
        a: '只有机构已登记并分配到该应付款项的付款才会显示在这里。'
      }
    ],
    related: [{ label: '应付款项列表', helpId: 'portails.locataire.paiements.echeances' }],
    keywords: ['详情', '罚金', '构成', '租金', '分摊费用', '服务费']
  },
  {
    id: 'portails.locataire.paiements.declaration',
    kind: 'section',
    title: '申报付款',
    summary: '用于向机构告知您已完成付款（Mobile Money、现金、支票、银行转账、银行卡等）的表单。它不执行任何付款。',
    purpose:
      '您可以从“申报付款”、从应付款项行上的“付款”（此时应付款项和待付金额已预先填好），或从“我已付款：申报我的付款”打开此表单。',
    steps: [
      {
        title: '选择租约',
        detail: '仅当您有多份租约且不是从某笔应付款项进入时需要。'
      },
      {
        title: '选择支付方式',
        detail: '列表只提供您机构接受的方式。允许使用 Mobile Money 时，它排在首位。'
      },
      {
        title: 'Mobile Money：填写转账信息',
        detail: '选择您使用的机构收款号码、运营商、您的号码（选填）以及短信收到的交易参考号。'
      },
      {
        title: '输入金额和日期',
        detail: '以整数填写 FCFA 金额，以及付款日期和时间。日期不能晚于当前时间，也不能早于 90 天前。'
      },
      {
        title: '附上截图',
        detail:
          'JPEG、PNG、WebP 图片或 PDF，最大 5 MB。如机构要求，则为必填。如果支持自动识别，表单会自动预填，您仍可修改每个字段。'
      },
      { title: '添加备注', detail: '选填，最多 500 个字符。' },
      { title: '发送', detail: '点击“申报该笔付款”。' }
    ],
    consequences: [
      '申报以“待确认”状态创建：在机构作出决定前，您的余额不会变化。',
      '如果机构启用了该通知，会通过电子邮件通知机构。',
      '一个 Mobile Money 交易参考号只能申报一次；已使用过的参考号会被拒绝。',
      '如果已存在非常相近的付款，会有提示告知您机构将进行核实。',
      '只要申报仍在待确认，您可以在“我的申报”中取消它。'
    ],
    faq: [
      {
        q: '表单提示申报功能未启用。',
        a: '您的机构未启用付款申报功能，或未填写任何收款号码：请联系机构。'
      },
      {
        q: '可以申报多少金额？',
        a: '正整数的 FCFA 金额，且不超过您机构的上限（默认 5,000,000 FCFA）。如为部分付款，请修改建议金额。'
      },
      {
        q: '参考号被拒绝。',
        a: '参考号须为 4 至 40 个字符（字母、数字、点、短横线）。如果已申报过，请核对或查看“我的申报”。'
      },
      {
        q: '自动识别失败了。',
        a: '这不影响操作：请自行填写各字段。'
      }
    ],
    permissions: {
      note: '只有当您的机构启用了申报功能，且（对于 Mobile Money）登记了至少一个收款号码时，才可使用申报。'
    },
    related: [
      { label: 'Mobile Money 收款号码', helpId: 'portails.locataire.paiements.numeros-reception' },
      { label: '我的申报', helpId: 'portails.locataire.paiements.declarations' }
    ],
    keywords: ['申报', '付款申报', 'mobile money', '参考号', '截图', '凭证', 'orange money', 'wave', 'mtn', 'moov']
  },
  {
    id: 'portails.locataire.paiements.numeros-reception',
    kind: 'section',
    title: '移动支付收款号码',
    summary: '您应向其转账的机构 Mobile Money 号码，可能附有机构的说明。',
    howToRead: {
      notes: [
        '每个号码标明运营商（Orange Money、MTN MoMo、Moov Money、Wave 或其他运营商），如机构已填写，还会显示名称。',
        '“复制号码”以 10 位数字形式复制该号码。',
        '“机构指示”是机构自由填写的文字，原样显示。'
      ]
    },
    steps: [
      { title: '进行转账', detail: '用您的手机向其中一个号码汇款。' },
      { title: '记下参考号', detail: '保存短信收到的交易参考号。' },
      { title: '申报', detail: '然后用所使用的号码填写下方表单。' }
    ],
    consequences: ['此区块不会发起任何付款：它只提供号码。', 'ImmoTopia 无法追回转到错误号码的 Mobile Money 款项。'],
    faq: [
      {
        q: '我看不到任何号码。',
        a: '机构未登记启用中的收款号码：请联系机构，或使用其他方式付款。'
      },
      {
        q: '应选择哪个号码？',
        a: '任意一个都可以，只要之后在表单中填写您实际使用的号码。'
      },
      {
        q: '我把钱转到了错误的号码。',
        a: '请立即联系您的运营商和机构。'
      }
    ],
    related: [{ label: '申报付款', helpId: 'portails.locataire.paiements.declaration' }],
    keywords: ['号码', 'mobile money', 'orange money', 'wave', 'mtn', 'moov', '收款']
  },

  // ---------------------------------------------------------------- Dépôt de garantie
  {
    id: 'portails.locataire.caution',
    kind: 'page',
    title: '保证金',
    summary: '跟进您的保证金：应缴金额、已缴、扣留、退还或没收的金额，以及每笔账务变动的历史。',
    purpose:
      '保证金是在租约开始时缴纳的一笔款项，用于弥补可能的欠款或损坏。此页面可让您核对机构持有的金额以及发生过的变动。',
    steps: [
      {
        title: '选择租约',
        detail: '如果您有多份有效租约，页面顶部的选择框用于选定要查看保证金的租约。'
      },
      {
        title: '阅读数字',
        detail: '四张卡片显示目标金额、已收金额、扣留金额和可用金额。'
      },
      {
        title: '查看详情',
        detail: '“保证金详情”卡片还列出已退还和没收的金额。'
      },
      {
        title: '回顾账务变动',
        detail: '“账务变动历史”表格列出每笔缴款、扣留、退还或调整。'
      }
    ],
    consequences: ['此页面为只读：账务变动由机构登记。', '如果您的租约未登记保证金，页面显示“未找到保证金”。'],
    faq: [
      {
        q: '“可用金额”是什么意思？',
        a: '即机构仍持有的金额：已收金额减去已退还和已没收的部分。'
      },
      {
        q: '“已扣留”和“已没收”有什么区别？',
        a: '扣留的款项是暂时留置、等待决定；没收的款项则是从保证金中最终扣除。'
      },
      {
        q: '我的保证金何时退还？',
        a: '退还由机构决定并登记；应用不提供日期。'
      }
    ],
    related: [
      { label: '账务变动历史', helpId: 'portails.locataire.caution.mouvements' },
      { label: '我的租约', helpId: 'portails.locataire.bail' }
    ],
    keywords: ['保证金', '押金', '退还', '扣留', '没收']
  },
  {
    id: 'portails.locataire.caution.indicateurs',
    kind: 'section',
    title: '保证金金额',
    summary: '四张卡片：目标金额、已收金额、扣留金额和可用金额。',
    howToRead: {
      notes: [
        '目标金额：按您的租约应缴的保证金。',
        '已收金额：已缴纳并登记的款项。',
        '扣留金额：机构留置的部分（尚未解冻的扣留）。',
        '可用金额：已收金额减去已退还部分，再减去已没收部分。归零时变为红色。'
      ]
    },
    faq: [
      {
        q: '已收金额低于目标金额。',
        a: '保证金还有一部分未缴。请联系机构了解如何缴纳。'
      },
      {
        q: '扣留金额是否从可用金额中扣除？',
        a: '否：可用金额只减去已退还或已没收的部分。扣留只是留置，尚未扣除。'
      },
      {
        q: '在哪里查看已退还和没收的金额？',
        a: '在“保证金详情”卡片中。'
      }
    ],
    related: [{ label: '保证金详情', helpId: 'portails.locataire.caution.details' }],
    keywords: ['目标金额', '已收金额', '扣留金额', '可用金额']
  },
  {
    id: 'portails.locataire.caution.details',
    kind: 'section',
    title: '保证金详情',
    summary: '您保证金的完整汇总：租约、币种以及所有金额，包括已退还和没收的金额。',
    howToRead: {
      notes: [
        '租约编号和租约名称（仅在有名称时显示）、币种。',
        '目标、已收、扣留、已退款、已没收和可用金额，以 FCFA（或租约币种）表示。',
        '已退款：已退还给您的款项。已没收：机构最终扣除的款项。'
      ]
    },
    faq: [
      {
        q: '为什么有款项被没收？',
        a: '历史记录中该笔变动的备注通常会说明原因。否则，请向机构询问详情。'
      },
      {
        q: '我可以对某个金额提出异议吗？',
        a: '应用不支持提出异议：请携带此页面上的信息联系机构。'
      },
      {
        q: '“币种”是指什么？',
        a: '保证金记账所用的货币，一般为 FCFA。'
      }
    ],
    related: [{ label: '账务变动历史', helpId: 'portails.locataire.caution.mouvements' }],
    keywords: ['已退款', '已没收', '币种', '详情']
  },
  {
    id: 'portails.locataire.caution.mouvements',
    kind: 'table',
    title: '保证金账务变动历史',
    summary: '每一行是您保证金的一笔账务变动：缴款、扣留、解冻、退还、没收或调整。',
    howToRead: {
      columns: [
        { key: 'date', label: '日期', description: '账务变动的日期和时间；点击表头可排序。' },
        { key: 'type', label: '类型', description: '账务变动的种类（见下方类型）。' },
        {
          key: 'amount',
          label: '金额',
          description: '缴款或调整的金额前带 +（绿色），其他变动前带 -（红色）。支持排序。'
        },
        {
          key: 'payment',
          label: '关联付款',
          description: '与该变动关联的付款方式和金额，或短横线（-）。'
        },
        {
          key: 'installment',
          label: '关联的应付款项',
          description: '关联应付款项的期间，或短横线（-）。'
        },
        { key: 'note', label: '备注', description: '机构的备注，或短横线（-）。' }
      ],
      statuses: [
        { value: 'COLLECT', label: '收取', description: '向保证金的缴款。' },
        { value: 'HOLD', label: '扣留', description: '机构留置的款项。' },
        { value: 'RELEASE', label: '解冻', description: '解除扣留。' },
        { value: 'REFUND', label: '退还', description: '退还给租户的款项。' },
        {
          value: 'FORFEIT',
          label: '没收',
          description: '机构最终扣除的款项。'
        },
        { value: 'ADJUSTMENT', label: '调整', description: '对已收金额的更正。' }
      ],
      notes: ['搜索范围为备注、付款和应付款项；筛选项为类型和日期。', '“导出”按钮导出全部账务变动，金额带正负号。']
    },
    faq: [
      {
        q: '为什么调整显示为 + 号？',
        a: '界面将调整视为保证金的增加。该行备注会说明更正内容。'
      },
      {
        q: '我看不到任何账务变动。',
        a: '在机构录入任何变动之前，页面显示“未登记任何账务变动”。'
      },
      {
        q: '“关联付款”列是什么意思？',
        a: '它显示为保证金提供资金的付款（如有）。'
      }
    ],
    related: [{ label: '保证金金额', helpId: 'portails.locataire.caution.indicateurs' }],
    keywords: ['账务变动', '收取', '扣留', '退还', '没收', '调整']
  },

  // ---------------------------------------------------------------- Incidents
  {
    id: 'portails.locataire.incidents',
    kind: 'page',
    title: '故障事件与维修',
    summary: '用于报告住房问题（漏水、故障、空调等）并跟进机构处理情况的页面。',
    purpose: '每项申请都会成为一张由机构跟进的“工单”。您可以通过状态跟踪进展，并通过评论与机构沟通。',
    steps: [
      {
        title: '选择租约',
        detail: '如果您有多份有效租约，请在创建申请前选择相关住房对应的租约。'
      },
      { title: '创建申请', detail: '点击“重新申请”并填写表单。' },
      {
        title: '跟进列表',
        detail: '“工单列表”表格显示每项申请的状态；可按状态、优先级或类别筛选。'
      },
      {
        title: '打开申请',
        detail: '点击“详情”显示申请页面、照片和评论；您可以在其中添加评论。'
      }
    ],
    consequences: [
      '申请创建后立即登记；如果机构启用了该通知，会通过电子邮件通知机构。',
      '当您的申请状态发生变化时，您可能会收到电子邮件。',
      '门户中无法修改或删除申请：如需更正，请添加评论。'
    ],
    faq: [
      {
        q: '应选择哪个优先级？',
        a: '低、中、高或紧急。默认优先级为中；请仅在严重情况下使用紧急（大量漏水、全部停电）。'
      },
      {
        q: '如何更正我的申请？',
        a: '打开“详情”并添加评论。门户中无法修改申请。'
      },
      {
        q: '谁能看到我的申请？',
        a: '您和机构。您只能看到自己租约的申请。'
      },
      {
        q: '“已指派”是什么意思？',
        a: '机构已将申请交给某个服务商；在统计数字中计为“进行中”。'
      }
    ],
    related: [
      { label: '重新申请', helpId: 'portails.locataire.incidents.nouvelle-demande' },
      { label: '工单列表', helpId: 'portails.locataire.incidents.liste' }
    ],
    keywords: ['故障', '漏水', '报修', '维修', '工单', '管道', '电气', '空调', '停电']
  },
  {
    id: 'portails.locataire.incidents.indicateurs',
    kind: 'section',
    title: '维修指标',
    summary: '四张卡片统计您的申请：总数、未关闭、进行中和已解决。',
    howToRead: {
      notes: [
        '工单总数：您的全部申请，包括已取消的。',
        '未关闭：状态为“已上报”。',
        '进行中：状态为“进行中”或“已指派”。',
        '已解决：状态为“已解决”。',
        '这些数字不受表格筛选条件影响：它们针对您的全部申请（如有多份租约，则针对所选租约）。'
      ]
    },
    faq: [
      {
        q: '为什么总数与其他三项之和不一致？',
        a: '“已取消”的申请只计入总数。'
      },
      {
        q: '数字会随我的筛选条件变化吗？',
        a: '不会，无论筛选条件如何都保持不变。'
      },
      {
        q: '如何让“未关闭”的数量减少？',
        a: '当机构受理申请时该计数会减少：状态由机构更改。'
      }
    ],
    related: [{ label: '工单列表', helpId: 'portails.locataire.incidents.liste' }],
    keywords: ['工单总数', '未关闭', '进行中', '已解决']
  },
  {
    id: 'portails.locataire.incidents.liste',
    kind: 'table',
    title: '工单列表',
    summary: '每一行是您的一项维修申请，包括类别、优先级、状态和创建日期。',
    howToRead: {
      columns: [
        { key: 'title', label: '标题', description: '您为该申请填写的标题。' },
        { key: 'category', label: '类别', description: '管道、电气、空调或其他。' },
        { key: 'priority', label: '优先级', description: '低、中、高或紧急。' },
        { key: 'status', label: '状态', description: '申请的处理状态。' },
        { key: 'created_at', label: '创建日期', description: '创建的日期和时间。' },
        { key: 'actions', label: '操作', description: '“详情”打开申请页面。' }
      ],
      statuses: [
        {
          value: 'DECLARED',
          label: '已上报',
          description: '您的申请已登记，机构尚未受理。'
        },
        { value: 'ASSIGNED', label: '已指派', description: '机构已将其交给服务商。' },
        { value: 'IN_PROGRESS', label: '进行中', description: '正在处理中。' },
        { value: 'RESOLVED', label: '已解决', description: '问题已处理。' },
        { value: 'CANCELED', label: '已取消', description: '申请已取消。' }
      ],
      notes: [
        '搜索范围为标题和说明；筛选项为状态、优先级和类别。',
        '最新的申请排在最上方。',
        '“导出”导出符合筛选条件的全部申请。'
      ]
    },
    faq: [
      {
        q: '为什么我的申请一直是“已上报”？',
        a: '机构尚未处理。请在“详情”中添加评论进行催促。'
      },
      {
        q: '在哪里查看我附上的照片？',
        a: '在“详情”的“附件”部分。'
      },
      {
        q: '我可以取消申请吗？',
        a: '门户中无法取消：请通过评论向机构提出。'
      }
    ],
    related: [{ label: '工单详情', helpId: 'portails.locataire.incidents.detail' }],
    keywords: ['工单', '申请', '状态', '优先级', '类别']
  },
  {
    id: 'portails.locataire.incidents.nouvelle-demande',
    kind: 'section',
    title: '新建维修申请',
    summary: '用于报告住房问题的表单，可附说明和照片。',
    steps: [
      { title: '填写标题', detail: '必填，例如“浴室漏水”。' },
      { title: '选择类别', detail: '必填：管道、电气、空调或其他。' },
      { title: '选择优先级', detail: '低、中（默认）、高或紧急。' },
      { title: '描述问题', detail: '必填：请详细描述。' },
      {
        title: '指明位置',
        detail: '选填，最多 500 个字符（例如“主卧，靠窗一侧”）。'
      },
      { title: '添加照片', detail: '仅限图片，最多 10 个文件，每个不超过 5 MB。' },
      { title: '创建工单', detail: '点击“创建工单”。' }
    ],
    consequences: [
      '申请立即创建，以“已上报”状态出现在列表中。',
      '如果机构启用了该通知，会通过电子邮件通知机构。',
      '如果您有多份租约，申请会关联到页面顶部所选的租约。'
    ],
    faq: [
      {
        q: '为什么我的照片被拒绝？',
        a: '只接受图片，且每张须小于 5 MB。'
      },
      {
        q: '可以发送 PDF 文件吗？',
        a: '不可以，仅限图片。'
      },
      {
        q: '发送后可以修改申请吗？',
        a: '不可以：请在“详情”中添加评论。'
      }
    ],
    related: [{ label: '工单列表', helpId: 'portails.locataire.incidents.liste' }],
    keywords: ['新建申请', '重新申请', '创建工单', '照片', '优先级', '类别']
  },
  {
    id: 'portails.locataire.incidents.detail',
    kind: 'section',
    title: '工单详情',
    summary: '申请的详情页面：其状态、说明、照片以及与机构往来的评论。',
    howToRead: {
      notes: [
        '顶部：状态、优先级、类别、创建日期、房产、说明，以及位置详情（如有）。',
        '附件：您的照片，可下载；仅当有附件时显示该部分。',
        '评论：标题中显示评论数量。机构的评论署管理人姓名或“管理人”；您的评论署您的姓名或“租户”。'
      ]
    },
    steps: [
      { title: '阅读评论', detail: '往来内容按从旧到新排列。' },
      { title: '撰写', detail: '在“添加评论…”中输入您的消息。' },
      {
        title: '发送',
        detail: '点击“添加评论”；输入框为空时按钮保持灰色。'
      }
    ],
    consequences: ['评论发送后无法在门户中修改或删除。', '发送后列表和计数会更新。'],
    faq: [
      {
        q: '机构会看到我的评论吗？',
        a: '会，评论会添加到机构跟进的工单中。'
      },
      {
        q: '之后可以补充照片吗？',
        a: '无法在此窗口添加：照片需在创建申请时附上。'
      },
      {
        q: '我的评论写错了。',
        a: '请发送一条新评论进行更正。'
      }
    ],
    related: [{ label: '工单列表', helpId: 'portails.locataire.incidents.liste' }],
    keywords: ['评论', '工单', '附件', '照片']
  },

  // ---------------------------------------------------------------- Documents
  {
    id: 'portails.locataire.documents',
    kind: 'page',
    title: '租赁文件',
    summary: '为您的租约开具的全部文件（合同、补充协议、租金收据、押金收据、结算单），按类型分类并可下载。',
    purpose: '您可以在这里找到机构为您的租约出具的文件。可用于证明您的住址或付款情况。',
    steps: [
      {
        title: '搜索',
        detail: '在搜索框中输入名称、编号或类型（仅当有文件时显示）。'
      },
      { title: '查找类型', detail: '每张卡片归集一种文件类型，并显示数量。' },
      { title: '下载', detail: '点击所需文件右侧的“下载”。' }
    ],
    consequences: ['此页面为只读：您不能添加或删除文件。', '被机构作废的文件不显示。'],
    faq: [
      {
        q: '我找不到我的收据。',
        a: '机构开具后会显示在这里。否则请向机构索取。'
      },
      {
        q: '“下载”按钮呈灰色。',
        a: '该文件目前没有可用的文件。'
      },
      {
        q: '“终版”和“草稿”是什么意思？',
        a: '“终版”是定稿文件；“草稿”表示机构尚未定稿。'
      }
    ],
    related: [{ label: '我的租约', helpId: 'portails.locataire.bail' }],
    keywords: ['文件', '文档', '收据', '合同', '补充协议', '下载']
  },
  {
    id: 'portails.locataire.documents.liste',
    kind: 'section',
    title: '按类型分类的文件',
    summary: '每种文件类型一张卡片，列出其文件、状态和开具日期。',
    howToRead: {
      statuses: [
        { value: 'DRAFT', label: '草稿', description: '文件尚未定稿。' },
        { value: 'FINAL', label: '终版', description: '文件为定稿。' },
        { value: 'VOID', label: '已取消', description: '文件已作废：门户中不显示。' }
      ],
      notes: [
        '类型：租赁合同、补充协议、租金收据、收据、押金收据、结算单、其他。标题旁的数字是该类型的文件数量。',
        '既无标题也无编号的文件命名为“文件”，后跟一个简短代码。',
        '搜索范围为名称、编号和类型。如无匹配项，会显示“无结果”，并提供清除搜索的方法。'
      ]
    },
    faq: [
      {
        q: '为什么搜索框不见了？',
        a: '只有当至少有一个文件时才显示。'
      },
      {
        q: '文件格式总是相同吗？',
        a: '不是：文件以其原始格式保存（例如 PDF 或 Word）。'
      },
      {
        q: '我的文件出现了两次。',
        a: '可能是两个不同的文件（例如一份收据及其副本）。请核对编号和日期。'
      }
    ],
    related: [{ label: '“我的租约”页面中的文件', helpId: 'portails.locataire.bail.documents' }],
    keywords: ['文件', '类型', '状态', '搜索']
  }
];

export default entries;
