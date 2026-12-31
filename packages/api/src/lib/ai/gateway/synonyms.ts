/**
 * Groupes de synonymes métier (français et anglais) de la recherche du catalogue.
 *
 * Chaque groupe réunit des termes équivalents, d'un ou plusieurs mots. Accents, casse,
 * pluriels et mots vides sont traités par `catalog.ts` : écrire ici la forme naturelle.
 * Un synonyme pèse moins qu'un mot exact. Un terme de plusieurs mots ne s'applique
 * que si la question contient tous ses mots.
 */
export const SYNONYM_GROUPS: readonly (readonly string[])[] = [
  // Gestion locative
  ['quittance', 'reçu de loyer', 'receipt'],
  ['loyer', 'rent', 'rental'],
  ['impayé', 'arriéré', 'retard', 'arrears', 'overdue', 'unpaid', 'doit', 'doivent'],
  ['échéance', 'installment', 'due', 'expire', 'expiration'],
  ['bail', 'lease', 'contrat de location'],
  ['locataire', 'renter'],
  ['propriétaire', 'bailleur', 'owner', 'mandant'],
  ['bien', 'logement', 'appartement', 'maison', 'immeuble', 'property'],
  ['dépôt de garantie', 'caution', 'deposit'],
  ['état des lieux', 'inspection'],
  ['pénalité', 'penalty', 'majoration'],
  ['relance', 'rappel', 'reminder'],
  ['paiement', 'règlement', 'encaissement', 'encaissé', 'versement', 'payment'],
  ['déclaration de paiement', 'paiement déclaré', 'payment declaration'],
  // Syndic
  ['syndic', 'copropriété', 'syndicat', 'syndicate'],
  ['copropriétaire', 'coproprietor', 'co owner'],
  ['appel de charges', 'charge call'],
  ['assemblée générale', 'assemblée', 'meeting'],
  ['lot', 'unit'],
  // Finance
  ['caisse', 'cash session', 'cash'],
  ['trésorerie', 'treasury', 'banque'],
  ['salaire', 'paie', 'salary'],
  ['employé', 'salarié', 'employee'],
  ['reversement', 'payout'],
  ['relevé', 'statement'],
  ['solde', 'balance'],
  ['budget', 'enveloppe'],
  ['fournisseur', 'supplier'],
  ['facture', 'invoice'],
  ['bon de commande', 'commande', 'purchase order'],
  ['tâcheron', 'sous traitant', 'contractor'],
  ['retenue de garantie', 'retention'],
  ['journal comptable', 'écriture', 'accounting journal'],
  ['grand livre', 'general ledger'],
  // Chantiers et stock
  ['chantier', 'construction', 'site'],
  ['stock', 'inventaire', 'inventory', 'matériel', 'matériau', 'article', 'ciment', 'sac'],
  ['mouvement', 'movement'],
  // CRM et ventes
  ['prospect', 'contact', 'lead'],
  ['affaire', 'deal', 'opportunité'],
  ['activité', 'activity', 'appel téléphonique', 'rendez vous'],
  ['mandat', 'mandate'],
  ['compromis', 'promesse de vente', 'promesse', 'commitment', 'agreement'],
  ['commission', 'honoraire', 'fee'],
  ['visite', 'visit'],
  // Patrimoine et maintenance
  ['patrimoine', 'actif', 'asset'],
  ['dette', 'prêt', 'emprunt', 'crédit', 'loan', 'debt'],
  ['assurance', 'police', 'insurance', 'policy'],
  ['sinistre', 'claim'],
  ['rendement', 'rentabilité', 'yield'],
  ['impôt', 'taxe', 'fiscalité', 'fiscal', 'tax'],
  ['travaux', 'work program'],
  ['carnet d entretien', 'maintenance log'],
  ['ticket', 'panne', 'incident', 'demande d intervention', 'réparation'],
  ['prestataire', 'vendor', 'artisan'],
  // Administration
  ['abonnement', 'subscription'],
  ['collaborateur', 'utilisateur', 'membre', 'user', 'staff'],
  ['rôle', 'role'],
  ['permission', 'droit'],
  ['journal d audit', 'historique des actions', 'audit'],
  ['notification', 'alerte', 'alert'],
  ['modèle de document', 'template'],
  ['document', 'fichier'],
  ['newsletter', 'campagne', 'e-mailing'],
  ['tableau de bord', 'dashboard']
];
