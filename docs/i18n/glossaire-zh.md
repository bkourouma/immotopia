# Glossaire de traduction français → chinois simplifié (ImmoTopia)

À lire avant de traduire un lot. En cas de doute : l'existant des catalogues prime, puis ce glossaire.

Quelques clés isolées déjà traduites s’écartent du tableau (libellé lié à un écran précis, ex. « Échéance » = 截止日期, « Quittance » = 收讫单) : ne pas les propager aux textes nouveaux sans contexte.

## Contexte et ton

- Logiciel de gestion immobilière pour l'Afrique de l'Ouest francophone : gestion locative, syndic de copropriété, CRM, vente, patrimoine, comptabilité OHADA/SYSCOHADA (FCFA), chantiers et stocks, caisse.
- Chinois simplifié (`zh-CN`), vocabulaire de Chine continentale, style logiciel professionnel.
- Vouvoiement : **您**, jamais 你. Ne pas l'ajouter là où le chinois s'en passe.
- Boutons, menus, titres : concis (保存, 删除, 新增房产), sans 。 final.
- « Veuillez… » → 请…
- « Impossible de charger X. » → 无法加载X。 ; « … introuvable » → 找不到… / 未找到….
- L'assistant ImmoCopilot parle à la première personne (我).

## Typographie

- Ponctuation pleine chasse : ，。：；？！（） ; énumération avec 、 ; guillemets “ ” (pas « » ni 「」).
- Points de suspension : … (comme l'existant). Pourcentage : % demi-chasse, collé au nombre ou à la variable (`{{threshold}}%`).
- Aucune espace entre caractères chinois, ni autour de la ponctuation pleine chasse.
- **Une espace** entre un caractère chinois et une lettre latine, un chiffre ou une variable qui porte un nombre, un nom ou un code (choix majoritaire de l'existant) : `CRM 仪表板`, `租约 {{number}}`, `第 {{first}} 至 {{last}} 类`, `最多 12 个`.
  Exception : variable remplacée par du texte lui-même traduit (`可以{{capabilities}}`, `与{{a}}相关`) : pas d'espace.
- Pas de pluriel. « (s) » et suffixes de pluriel disparaissent.
- Classificateurs obligatoires après un nombre : 个（房产、项目、单元…）, 份（租约、文件、合同、预算）, 张（发票、单据）, 笔（付款、款项、分录）, 位（业主、租户、客户、人员）, 条（记录、通知）, 项（任务、权限）, 次（操作、访问）, 间（卧室、房间）, 天.
- Dates écrites dans un texte : JJ/MM/AAAA → **YYYY-MM-DD** (format de l'interface chinoise) ou 年月日 dans une phrase. Les motifs techniques ne se traduisent pas.
- Nombres : `150,000 FCFA`, point décimal. Une variable déjà formatée n'est pas retouchée.

## Règles techniques impératives

1. Variables `{{x}}` (et `{x}`) conservées à l'identique, sans en ajouter ni en retirer. Seule exception : une variable collée à un mot français comme suffixe de pluriel (« chantier{{s}} ») est à omettre.
2. Balises (`<b>`, `</b>`, `<1>`, `<br/>`…) conservées, autour des mots correspondants.
3. Espaces de début et de fin identiques à la source (même si une espace paraît superflue en chinois).
4. Ne pas traduire : ImmoTopia, ImmoCopilot, FCFA, XOF, OHADA, SYSCOHADA, Alliance Consultants, PaySecureHub, Orange Money, Wave, Moov, WhatsApp, Excel, Word, noms de personnes et de villes, codes, identifiants, noms de colonnes ou de champs techniques (`amount`, `signed_amount`, `is_decrease`), adresses e-mail et URL. « CRM » reste CRM. « TVA » → 增值税.
5. Format des lots (voir l'en-tête de `scripts/i18n/batches.mjs`) : entrée `id<TAB>français<TAB>anglais` ; réponse dans `<lot>.out.tsv`, une ligne `id<TAB>traduction`, exactement deux colonnes. Échappements `\n` `\r` `\t` `\\` conservés tels quels (jamais de vrai saut de ligne ni de vraie tabulation dans un champ). `id` inchangé. Jamais de traduction vide. UTF-8. L'anglais est une aide, le français fait foi.

## Termes métier

### Location

| Français                      | Chinois                    | Note                                                                |
| ----------------------------- | -------------------------- | ------------------------------------------------------------------- |
| bail                          | 租约                       |                                                                     |
| contrat de bail               | 租赁合同                   | existant sur cette clé                                              |
| bail commercial               | 商业租约                   |                                                                     |
| locataire                     | 租户                       | 承租人 seulement dans un texte juridique                            |
| colocataire                   | 合租人                     |                                                                     |
| bailleur                      | 出租人                     | pas 房东                                                            |
| propriétaire                  | 业主                       |                                                                     |
| loyer                         | 租金                       |                                                                     |
| charges (locatives)           | 分摊费用                   | 公共费用 = charges communes                                         |
| dépôt de garantie             | 保证金                     | 押金 dans « reçu de dépôt » existant                                |
| caution / garant              | 担保 / 担保人              | la personne, pas la somme                                           |
| quittance de loyer            | 租金收据                   |                                                                     |
| quittance                     | 收据                       | la clé « Quittance » seule est 收讫单 : la laisser, ne pas propager |
| avis d'échéance               | 缴款通知单                 | envoyé avant paiement                                               |
| échéance                      | 到期日                     | date ; 应付款项 pour la somme attendue ; 截止日期 = date limite     |
| impayé                        | 欠款 (nom) / 欠费 (statut) |                                                                     |
| en retard                     | 逾期                       |                                                                     |
| relance                       | 催缴                       | 提醒 hors argent                                                    |
| mise en demeure               | 催告函                     | « formal notice »                                                   |
| pénalité (de retard)          | （逾期）罚金               | pas 违约金                                                          |
| révision du loyer             | 租金调整                   |                                                                     |
| renouvellement                | 续约                       | 续订 pour un abonnement                                             |
| préavis                       | 提前通知                   | 通知期限 = délai                                                    |
| congé (du bail)               | 退租通知                   | par le locataire ; 收房通知 par le bailleur ; pas 假期              |
| résiliation                   | 解约                       | 终止合同 dans une phrase ; 退订 pour un abonnement                  |
| expulsion                     | 强制腾退                   | plus neutre que 驱逐                                                |
| état des lieux                | 房屋交接清单               | entrée = 入住验房, sortie = 退租验房                                |
| mandat de gestion             | 管理委托                   |                                                                     |
| mandat                        | 委托                       |                                                                     |
| mandant                       | 委托人                     |                                                                     |
| reversement (au propriétaire) | 划款（向业主划款）         | 划付 pour la date/le montant existants ; 税款上缴 pour l'impôt      |
| relevé de gérance             | 管理结算单                 |                                                                     |
| honoraires                    | 服务费                     | 管理费 = honoraires de gestion                                      |
| gestionnaire                  | 管理人                     |                                                                     |

### Syndic et copropriété

| Français                        | Chinois           | Note                                                                                    |
| ------------------------------- | ----------------- | --------------------------------------------------------------------------------------- |
| syndic (module)                 | 共有物业管理      |                                                                                         |
| syndic (personne, désigné)      | 物业管理人        |                                                                                         |
| copropriété                     | 共有物业          | 共管物业 devant budget, fonds, comptes (existant)                                       |
| copropriétaire                  | 共有业主          |                                                                                         |
| conseil syndical                | 业主委员会        |                                                                                         |
| lot (de copropriété, de vente)  | 单元              | jamais 批次                                                                             |
| lot (de travaux) / corps d'état | 分项工程 / 工种   | lot de travaux ≠ logement                                                               |
| tantième                        | 份额              |                                                                                         |
| quote-part                      | 份额              |                                                                                         |
| assemblée générale              | 业主大会          | 大会 dans les composés existants (大会会议纪要, 大会决议)                               |
| PV d'AG                         | 大会会议纪要      |                                                                                         |
| procès-verbal                   | 会议纪要          | 记录单 pour un inventaire                                                               |
| ordre du jour                   | 会议议程          |                                                                                         |
| convocation                     | 会议通知          |                                                                                         |
| résolution                      | 决议              | « résolution » d'un incident = 处理                                                     |
| quorum                          | 法定人数          |                                                                                         |
| procuration / pouvoir           | 授权委托书 / 授权 |                                                                                         |
| appel de charges                | 费用征收单        | « Appels de charges » = 共有费用缴款通知 déjà traduit : garder l'existant sur cette clé |
| appel de fonds (copropriété)    | 费用征收          |                                                                                         |
| appel de fonds (chantier)       | 资金申请          | demande de financement                                                                  |
| fonds de travaux                | 维修基金          |                                                                                         |
| état daté                       | 单元账务状况证明  | document de vente                                                                       |
| règlement de copropriété        | 共有物业规约      | 规约, jamais 付款                                                                       |
| sinistre                        | 理赔案件          | 出险 pour l'événement (出险日期)                                                        |

### CRM, vente, patrimoine

| Français               | Chinois          | Note                                                |
| ---------------------- | ---------------- | --------------------------------------------------- |
| bien                   | 房产             |                                                     |
| annonce                | 房源信息         | publication d'un bien ; « annonce » générale = 公告 |
| visite                 | 看房             | 上门到访 = visite spontanée                         |
| prospect               | 潜在客户         |                                                     |
| contact                | 联系人           |                                                     |
| affaire                | 商机             |                                                     |
| offre (d'achat)        | 购买报价         |                                                     |
| acquéreur / acheteur   | 买方             |                                                     |
| vendeur                | 卖方             |                                                     |
| vente                  | 销售             | 出售 pour le statut d'un bien                       |
| réservation            | 预订             |                                                     |
| compromis de vente     | 房产买卖预备协议 | 买卖预备协议 en court ; 预约 / 预售协议 écartés     |
| acompte                | 定金             |                                                     |
| commission             | 佣金             |                                                     |
| titre foncier          | 土地产权证       |                                                     |
| patrimoine             | 资产组合         |                                                     |
| rendement              | 收益率           |                                                     |
| amortissement          | 折旧             | 摊还 pour un emprunt                                |
| signature électronique | 电子签署         |                                                     |

### Finance et comptabilité

| Français                 | Chinois          | Note                                                                            |
| ------------------------ | ---------------- | ------------------------------------------------------------------------------- |
| encaissement             | 收款             |                                                                                 |
| décaissement             | 付款支出         |                                                                                 |
| paiement                 | 付款             | 支付 dans 支付方式, 在线支付                                                    |
| règlement (paiement)     | 付款             | mode de règlement = 结算方式 ; la clé « Règlement » seule est 规约 : la laisser |
| avance                   | 预付款           | 预缴款 pour l'avance d'un copropriétaire ou locataire                           |
| solde                    | 余额             |                                                                                 |
| créance                  | 应收债权         |                                                                                 |
| dette                    | 债务             | 负债 en bilan                                                                   |
| avoir (document)         | 红字发票         | 贷项 pour le montant imputé                                                     |
| facture                  | 发票             |                                                                                 |
| devis                    | 报价单           |                                                                                 |
| budget                   | 预算             |                                                                                 |
| poste budgétaire         | 预算科目         |                                                                                 |
| reçu                     | 收款凭据         | 收据 dans les composés                                                          |
| rapprochement (bancaire) | 银行对账         |                                                                                 |
| relevé de compte         | 账户对账单       | relevé de gérance = 结算单 ; relevé d'avancement = 进度记录                     |
| écriture                 | 会计分录         | 写入 pour une écriture technique de données                                     |
| journal (comptable)      | 账簿             | 活动日志 pour un journal d'activité                                             |
| grand livre              | 总账             |                                                                                 |
| balance                  | 试算平衡表       |                                                                                 |
| bilan (comptable)        | 资产负债表       | 报告 / 月报 pour un bilan d'activité                                            |
| plan comptable           | 会计科目表       |                                                                                 |
| compte                   | 账户             | 科目 pour un compte du plan comptable                                           |
| exercice                 | 财年             |                                                                                 |
| clôture                  | 结账 (comptable) | 截止 (vote), 结项 (chantier), 关闭 (dossier)                                    |
| trésorerie               | 资金             | 资金账户, 资金调拨                                                              |
| TVA / taxe               | 增值税 / 税      |                                                                                 |
| HT / TTC                 | 不含税 / 含税    |                                                                                 |
| retenue à la source      | 源泉扣缴         |                                                                                 |
| retenue de garantie      | 质保金扣留       |                                                                                 |
| caisse                   | 现金             | la caisse (poste) = 现金柜 ; session = 现金班次                                 |
| pièce de caisse          | 现金凭证         |                                                                                 |
| bon de caisse            | 现金支出凭单     | pas un produit d'épargne                                                        |
| clôture de caisse        | 现金结账         |                                                                                 |
| devise                   | 币种             |                                                                                 |

### Chantiers, stocks, achats

| Français                 | Chinois             | Note                           |
| ------------------------ | ------------------- | ------------------------------ |
| chantier                 | 施工项目            | 工地 pour le lieu              |
| chef de chantier         | 工长                |                                |
| maître d'ouvrage         | 建设单位            | le client des travaux          |
| maître d'œuvre           | 监理单位            |                                |
| tâcheron                 | 包工头              |                                |
| ouvrier                  | 工人                |                                |
| avancement               | 进度                |                                |
| fournisseur              | 供应商              |                                |
| prestataire              | 服务商              |                                |
| sous-traitant            | 分包商              |                                |
| bon de commande          | 采购订单            |                                |
| bon de livraison         | 送货单              |                                |
| bon de réception         | 入库单              |                                |
| bon de sortie            | 出库单              |                                |
| stock                    | 库存                |                                |
| sortie / entrée de stock | 库存出库 / 库存入库 |                                |
| inventaire               | 盘点                | pas 清单 (sauf état des lieux) |
| article                  | 物料                |                                |
| magasin / entrepôt       | 仓库                | pas 商店                       |

### Général

| Français                            | Chinois                             | Note                                                                     |
| ----------------------------------- | ----------------------------------- | ------------------------------------------------------------------------ |
| agence                              | 机构                                | 中介机构 = agence immobilière                                            |
| collaborateur                       | 员工                                | 同事 quand on parle d'un collègue                                        |
| utilisateur                         | 用户                                |                                                                          |
| rôle                                | 角色                                |                                                                          |
| droit / permission                  | 权限                                |                                                                          |
| abonnement                          | 订阅                                |                                                                          |
| pack                                | 套餐                                |                                                                          |
| tableau de bord                     | 仪表板                              | pas 看板                                                                 |
| portail                             | 门户                                |                                                                          |
| pièce (justificatif) / pièce jointe | 单据 / 附件                         | « pièce » d'un logement = 房间                                           |
| dossier                             | 案卷                                |                                                                          |
| modèle (de document)                | 模板                                | 模型 pour un modèle d'IA (la clé « Modèle » seule est 模型 : la laisser) |
| statut                              | 状态                                |                                                                          |
| brouillon                           | 草稿                                |                                                                          |
| en attente                          | 待处理                              | 待发送, 待确认 selon l'action                                            |
| payé                                | 已支付                              |                                                                          |
| validé / valider                    | 已确认（已批准） / 确认（批准）     | 批准 pour une approbation                                                |
| enregistrer                         | 保存 (interface) ; 登记 (opération) | 登记付款                                                                 |
| annuler                             | 取消                                | 作废 / 冲销 pour un document ou une écriture                             |
| supprimer                           | 删除                                |                                                                          |
| modifier                            | 编辑 (bouton) ; 修改                |                                                                          |
| télécharger / importer / exporter   | 下载 / 导入 / 导出                  |                                                                          |
| téléverser                          | 上传                                |                                                                          |
| rechercher                          | 搜索                                |                                                                          |
| mot de passe / connexion            | 密码 / 登录                         |                                                                          |
| e-mail                              | 电子邮件                            |                                                                          |
| fichier                             | 文件                                |                                                                          |
