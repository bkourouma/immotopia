# Glossaire de traduction français → espagnol (ImmoTopia)

À lire avant de traduire un lot. En cas de doute : l'existant des catalogues prime, puis ce glossaire.

Quelques clés isolées déjà traduites s’écartent du tableau (libellé lié à un écran précis, ex. « Échéance » = « Fecha límite ») : ne pas les propager aux textes nouveaux sans contexte.

## Contexte et ton

- Logiciel de gestion immobilière pour l'Afrique de l'Ouest francophone : gestion locative, syndic de copropriété, CRM, vente, patrimoine, comptabilité OHADA/SYSCOHADA (FCFA), chantiers et stocks, caisse.
- Espagnol d'Espagne (`es-ES`), comme l'existant : « coste » (pas « costo »), « añadir ».
- Vouvoiement : **usted** partout, jamais « tú » (« Seleccione », « Escriba », « su contrato »).
- Boutons, menus, titres : courts. Boutons à l'infinitif (« Guardar », « Eliminar ») ; consignes à l'impératif usted (« Seleccione una opción »).
- « Veuillez… » → impératif usted, sans « por favor » systématique.
- « Impossible de charger X. » → « No se pudo cargar X. » / « No se pudieron cargar X. » (accord avec X).
- « … introuvable » → « No se encontró… ».
- Le français en « je » de l'assistant ImmoCopilot reste à la première personne (« Puedo buscar… »).

## Typographie

- Toujours `¿…?` et `¡…!`, y compris au milieu d'une phrase.
- Majuscule au premier mot seulement dans les titres et libellés (« Estado de cuenta »). Mois et jours en minuscule.
- Guillemets « … » (comme l'existant), pas de " ".
- Pas d'espace avant `: ; ? !`. Apostrophes françaises supprimées.
- Dates écrites dans un texte : JJ/MM/AAAA → **DD/MM/AAAA**. Les motifs techniques (`DD/MM/YYYY`, `HH:mm`) ne se traduisent pas.
- Nombres écrits en dur : `150.000 FCFA`, décimales à virgule (`12,5 %`, espace avant %, comme le produit). Une variable déjà formatée n'est pas retouchée.
- Abréviations : « n.º » pour « n° », « ej. » / « p. ej. » pour « ex. », « días » / « m² » inchangés.
- Pas d'écriture inclusive ; « (s) » français → « (s) » ou « (es) » sur le nom espagnol.

## Règles techniques impératives

1. Variables `{{x}}` (et `{x}`) conservées à l'identique, sans en ajouter ni en retirer. Seule exception : une variable collée à un mot français comme suffixe de pluriel (« chantier{{s}} ») peut être omise ; reformuler alors avec « (s) » ou un tour neutre (« Obras: {{count}} »).
2. Balises (`<b>`, `</b>`, `<1>`, `<br/>`…) conservées, autour du mot correspondant.
3. Espaces de début et de fin identiques à la source.
4. Ne pas traduire : ImmoTopia, ImmoCopilot, FCFA, XOF, OHADA, SYSCOHADA, Alliance Consultants, PaySecureHub, Orange Money, Wave, Moov, WhatsApp, Excel, Word, noms de personnes et de villes, codes, identifiants, noms de colonnes ou de champs techniques (`amount`, `signed_amount`, `is_decrease`), adresses e-mail et URL. « TVA » se traduit : **IVA**.
5. Format des lots (voir l'en-tête de `scripts/i18n/batches.mjs`) : entrée `id<TAB>français<TAB>anglais` ; réponse dans `<lot>.out.tsv`, une ligne `id<TAB>traduction`, exactement deux colonnes. Échappements `\n` `\r` `\t` `\\` conservés tels quels (jamais de vrai saut de ligne ni de vraie tabulation dans un champ). `id` inchangé. Jamais de traduction vide. UTF-8. L'anglais est une aide, le français fait foi.

## Termes métier

### Location

| Français                         | Espagnol                                           | Note                                                                               |
| -------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------- |
| bail / contrat de bail           | contrato de alquiler                               | « contrato » seul si le contexte est clair. Pas « arrendamiento » en libellé       |
| bail commercial                  | contrato de local comercial                        | existant                                                                           |
| locataire                        | inquilino                                          |                                                                                    |
| colocataire                      | coinquilino                                        |                                                                                    |
| bailleur                         | arrendador                                         |                                                                                    |
| propriétaire                     | propietario                                        |                                                                                    |
| loyer                            | alquiler                                           | « renta » écarté                                                                   |
| charges (locatives)              | gastos                                             | « gastos comunes » = charges communes                                              |
| dépôt de garantie                | depósito de garantía                               | pas « fianza »                                                                     |
| caution / garant                 | aval / avalista                                    | la personne ; ne pas confondre avec le dépôt                                       |
| quittance de loyer               | recibo de alquiler                                 | pas « finiquito »                                                                  |
| quittance                        | recibo                                             |                                                                                    |
| avis d'échéance                  | aviso de vencimiento                               | document envoyé avant paiement                                                     |
| échéance                         | vencimiento                                        | date ; « cuota » pour une somme à payer (« cuota de alquiler vencida »)            |
| date limite                      | fecha límite                                       |                                                                                    |
| impayé                           | impago (nom) / impagado (adj.)                     | pas « moroso »                                                                     |
| en retard                        | vencido                                            | « atrasado » pour une tâche                                                        |
| relance                          | recordatorio                                       | pas « relanzamiento »                                                              |
| mise en demeure                  | requerimiento de pago / requerimiento formal       | « requerimiento formal » hors argent                                               |
| pénalité (de retard)             | penalización (por demora)                          |                                                                                    |
| révision du loyer                | revisión del alquiler                              |                                                                                    |
| renouvellement                   | renovación                                         |                                                                                    |
| préavis                          | preaviso                                           |                                                                                    |
| congé (du bail)                  | notificación de desalojo / preaviso de salida      | selon l'auteur (bailleur / locataire) ; pas « vacaciones »                         |
| résiliation                      | resolución del contrato                            | « rescisión » admis ; « baja » pour un abonnement                                  |
| expulsion                        | desahucio                                          | pas « expulsión »                                                                  |
| état des lieux (entrée / sortie) | inventario de la vivienda (de entrada / de salida) | existant ; « de la vivienda » omissible pour un local                              |
| mandat de gestion                | mandato de gestión                                 |                                                                                    |
| mandant                          | mandante                                           | « Poderdante » existe sur 3 clés : ne pas propager                                 |
| reversement (au propriétaire)    | transferencia al propietario                       | « liquidación » seulement pour le relevé ; « ingreso » pour un reversement d'impôt |
| relevé de gérance                | extracto de gestión                                |                                                                                    |
| honoraires                       | honorarios                                         |                                                                                    |
| gestionnaire                     | gestor                                             |                                                                                    |

### Syndic et copropriété

| Français                        | Espagnol                         | Note                                                                                                 |
| ------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| syndic (activité, module)       | administración de comunidades    |                                                                                                      |
| syndic (personne, désigné)      | administrador (de la comunidad)  | pas « síndico »                                                                                      |
| copropriété                     | comunidad de propietarios        | « en copropiedad » pour le régime                                                                    |
| copropriétaire                  | copropietario                    |                                                                                                      |
| conseil syndical                | junta directiva                  | organe élu, distinct de l'assemblée                                                                  |
| lot (de copropriété, de vente)  | unidad                           | jamais « lote »                                                                                      |
| lot (de travaux) / corps d'état | partida de obra / oficio         | tranche ou métier du chantier, pas un logement                                                       |
| tantième                        | coeficiente                      |                                                                                                      |
| quote-part                      | cuota                            | « participación » si capital                                                                         |
| assemblée générale              | junta general                    | pas « asamblea »                                                                                     |
| PV d'AG                         | acta de la junta                 |                                                                                                      |
| procès-verbal                   | acta                             |                                                                                                      |
| compte rendu                    | acta de la reunión               |                                                                                                      |
| ordre du jour                   | orden del día                    |                                                                                                      |
| convocation                     | convocatoria                     |                                                                                                      |
| résolution                      | resolución                       |                                                                                                      |
| quorum                          | cuórum                           | existant                                                                                             |
| procuration / pouvoir           | poder                            | « delegación de voto » si vote                                                                       |
| appel de charges                | derrama                          | existant ; « Appels de charges » = « Cuotas emitidas » déjà traduit, garder l'existant sur cette clé |
| appel de fonds (copropriété)    | derrama / cuota de comunidad     |                                                                                                      |
| appel de fonds (chantier)       | solicitud de fondos              | demande de financement                                                                               |
| fonds de travaux                | fondo de obras                   |                                                                                                      |
| état daté                       | certificado de estado de cuentas | document de vente d'un lot                                                                           |
| règlement de copropriété        | reglamento de copropiedad        | « règlement » = paiement ailleurs                                                                    |
| sinistre                        | siniestro                        |                                                                                                      |

### CRM, vente, patrimoine

| Français               | Espagnol                           | Note                             |
| ---------------------- | ---------------------------------- | -------------------------------- |
| bien                   | inmueble                           | pas « bien » ni « propiedad »    |
| annonce                | anuncio                            | publication d'un bien            |
| visite                 | visita                             |                                  |
| prospect               | posible cliente                    | « cliente potencial » admis      |
| contact                | contacto                           |                                  |
| affaire                | oportunidad                        | CRM                              |
| offre (d'achat)        | oferta (de compra)                 |                                  |
| acquéreur / acheteur   | comprador                          |                                  |
| vendeur                | vendedor                           |                                  |
| réservation            | reserva                            |                                  |
| compromis de vente     | contrato preliminar de compraventa | « precontrato » dans les phrases |
| acompte                | señal                              | « anticipo » = avance            |
| commission             | comisión                           |                                  |
| titre foncier          | título de propiedad                |                                  |
| patrimoine             | patrimonio                         |                                  |
| rendement              | rentabilidad                       | pas « rendimiento »              |
| amortissement          | amortización                       |                                  |
| signature électronique | firma electrónica                  |                                  |

### Finance et comptabilité

| Français                 | Espagnol                      | Note                                                                                  |
| ------------------------ | ----------------------------- | ------------------------------------------------------------------------------------- |
| encaissement             | cobro                         |                                                                                       |
| décaissement             | pago / salida de caja         | « desembolso » dans une phrase                                                        |
| paiement                 | pago                          |                                                                                       |
| règlement (paiement)     | pago                          | « Reglamento » est la traduction existante de la clé « Règlement » seule : la laisser |
| mode de règlement        | modo de pago                  | « forma de pago » = mode de paiement                                                  |
| avance                   | anticipo                      |                                                                                       |
| solde                    | saldo                         | pas « rebajas »                                                                       |
| créance                  | crédito por cobrar            |                                                                                       |
| dette                    | deuda                         | « pasivo » en bilan                                                                   |
| avoir (document)         | factura rectificativa         | « abono » pour le montant imputé                                                      |
| facture                  | factura                       |                                                                                       |
| devis                    | presupuesto (del proveedor)   | préciser si confusion avec « budget »                                                 |
| budget                   | presupuesto                   |                                                                                       |
| poste budgétaire         | partida                       |                                                                                       |
| reçu                     | recibo                        | « Reçus » (participe) = « Recibidos »                                                 |
| rapprochement (bancaire) | conciliación (bancaria)       |                                                                                       |
| relevé de compte         | estado de cuenta              | « extracto » pour un relevé bancaire ou de gestion                                    |
| écriture                 | asiento                       | pas « escritura » (sauf écriture technique de données)                                |
| journal (comptable)      | diario                        | « registro » pour un journal d'activité                                               |
| grand livre              | libro mayor                   |                                                                                       |
| balance                  | balance de comprobación       |                                                                                       |
| bilan (comptable)        | balance de situación          | « resumen » pour un bilan d'activité                                                  |
| plan comptable           | plan de cuentas               |                                                                                       |
| compte                   | cuenta                        |                                                                                       |
| exercice                 | ejercicio (fiscal)            | pas « ejercicio » au sens d'entraînement                                              |
| clôture                  | cierre                        |                                                                                       |
| trésorerie               | tesorería                     |                                                                                       |
| TVA / taxe               | IVA / impuesto                |                                                                                       |
| HT / TTC                 | sin impuestos / con impuestos |                                                                                       |
| retenue à la source      | retención en origen           |                                                                                       |
| retenue de garantie      | retención de garantía         |                                                                                       |
| caisse                   | caja                          |                                                                                       |
| pièce de caisse          | comprobante de caja           |                                                                                       |
| bon de caisse            | vale de caja                  | justificatif de sortie d'argent, pas un placement                                     |
| clôture de caisse        | cierre de caja                |                                                                                       |
| devise                   | moneda                        |                                                                                       |

### Chantiers, stocks, achats

| Français                 | Espagnol                        | Note                             |
| ------------------------ | ------------------------------- | -------------------------------- |
| chantier                 | obra                            |                                  |
| chef de chantier         | jefe de obra                    |                                  |
| maître d'ouvrage         | promotor                        | client qui commande les travaux  |
| maître d'œuvre           | dirección facultativa           |                                  |
| tâcheron                 | destajista                      |                                  |
| ouvrier                  | obrero                          |                                  |
| avancement               | avance                          | « partes de avance » = relevés   |
| fournisseur              | proveedor                       |                                  |
| prestataire              | proveedor de servicios          |                                  |
| sous-traitant            | subcontratista                  |                                  |
| bon de commande          | orden de compra                 |                                  |
| bon de livraison         | albarán de entrega              |                                  |
| bon de réception         | vale de recepción               |                                  |
| bon de sortie            | vale de salida                  |                                  |
| stock                    | existencias                     | pas « stock »                    |
| sortie / entrée de stock | salida / entrada de existencias |                                  |
| inventaire               | inventario                      |                                  |
| article                  | artículo                        |                                  |
| magasin / entrepôt       | almacén                         | « magasin » n'est pas « tienda » |

### Général

| Français                            | Espagnol                                        | Note                                                |
| ----------------------------------- | ----------------------------------------------- | --------------------------------------------------- |
| agence                              | agencia                                         |                                                     |
| collaborateur                       | colaborador                                     | « persona asignada » pour un assigné                |
| utilisateur                         | usuario                                         |                                                     |
| rôle                                | rol                                             |                                                     |
| droit / permission                  | permiso                                         | pas « derecho »                                     |
| abonnement                          | suscripción                                     |                                                     |
| pack                                | pack                                            |                                                     |
| tableau de bord                     | panel                                           |                                                     |
| portail                             | portal                                          |                                                     |
| pièce (justificatif) / pièce jointe | documento / archivo adjunto                     | « pièce » d'un logement = habitación                |
| dossier                             | expediente                                      |                                                     |
| modèle (de document)                | plantilla                                       | « modelo » pour un modèle d'IA                      |
| statut                              | estado                                          |                                                     |
| brouillon                           | borrador                                        |                                                     |
| en attente                          | pendiente                                       |                                                     |
| payé                                | pagado                                          | accorder avec le nom                                |
| validé / valider                    | aprobado / aprobar (validar)                    |                                                     |
| enregistrer                         | guardar (interface) ; registrar (opération)     | « Enregistrer un paiement » = « Registrar un pago » |
| annuler                             | cancelar (bouton) ; anular (document, écriture) |                                                     |
| supprimer                           | eliminar                                        |                                                     |
| modifier                            | editar (bouton) ; modificar                     |                                                     |
| télécharger / importer / exporter   | descargar / importar / exportar                 |                                                     |
| téléverser                          | subir                                           |                                                     |
| rechercher                          | buscar                                          |                                                     |
| mot de passe / connexion            | contraseña / inicio de sesión                   |                                                     |
| courriel / e-mail                   | correo electrónico                              |                                                     |
| fichier                             | archivo                                         |                                                     |
