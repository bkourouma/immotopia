import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  Alert,
  App,
  Button,
  Card,
  DatePicker,
  Checkbox,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Typography
} from 'antd';
import type { InputRef } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import {
  getSupplier,
  listSupplierInvoices,
  getSupplierInvoice,
  createSupplierInvoice,
  validateSupplierInvoice,
  voidSupplierInvoice,
  createSupplierPayment,
  listSupplierPayments,
  validateSupplierPayment,
  voidSupplierPayment,
  listConstructionSites,
  listCostCategories
} from '../../services/finance-lot2-service';
import { DOCUMENT_STATUS_LABELS, SUPPLIER_PAYMENT_METHODS } from '../../types/finance-lot2-types';
import type { SupplierInvoice, SupplierPayment, DocumentStatus } from '../../types/finance-lot2-types';
import { detailKey, queryKey, STALE_TIME } from '../../lib/query-keys';
import {
  PageHeader,
  StateBlock,
  StatusTag,
  MoneyValue,
  StatCard,
  DataView,
  DataCard,
  ConfirmAction,
  useConfirmAction
} from '../../components/primitives';
import type { StatusTone } from '../../components/primitives';
import { t } from '../../i18n/t';
import { useAgencyFeatures } from '../../hooks/useAgencyFeatures';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { writeErrorMessage } from '../../utils/error-handler';
import { TreasuryAccountSelector } from '../../components/finance/TreasuryAccountSelector';
import { SupplierSelect } from '../../components/finance/SupplierSelect';
import { SupplierInvoicePurchaseOrderModal } from '../../components/finance/SupplierInvoicePurchaseOrderModal';
import type { TreasuryPaymentMethod } from '../../components/finance/TreasuryAccountSelector';
import { montantCalcule, montantVerrouille } from '../../utils/ligne-quantite-prix';
import { montantSaisiProps, saisieNombreProps } from '../../utils/montant-saisi';
import { useLocalListSearch } from '../../utils/list-search';
import type { SearchCriterion } from '../../utils/list-search';
import { localizedList } from '../../i18n/localized';

import { activeLocale } from '../../i18n/format';
import { HelpSectionTitle, helpAnchor } from '../../help';
const { Text, Title } = Typography;

/**
 * Facture fournisseur — saisie, validation et règlement, récits 3 et 4 du
 * lot 2 (`specs/017-finance-fournisseurs-chantiers/spec.md`).
 *
 * Un seul écran, comme `Facturation.tsx` au lot 1 : la gestionnaire choisit
 * un fournisseur (`?fournisseur=` dans l'URL, partageable), et retrouve là
 * sa saisie de facture, la liste de ses factures avec leurs actions, et son
 * règlement. Le fournisseur est un champ de la facture (contrat gelé,
 * `CreateSupplierInvoiceInput`) : le préselectionner depuis
 * `Fournisseurs.tsx` évite de le ressaisir sans empêcher de le changer ici.
 *
 * **Le point de conception qui compte, premier volet : le rattachement au
 * chantier.** Obligatoire pour un fournisseur MATERIALS ou MIXED, facultatif
 * pour un fournisseur SERVICES (`Supplier.kind`). L'écran le dit par une
 * bannière AVANT l'envoi — pas seulement en désactivant le bouton — dès que
 * la condition n'est pas remplie, avant même que la gestionnaire n'ait tenté
 * d'enregistrer.
 *
 * **Second volet : l'écart d'imputation.** La somme des imputations doit
 * égaler le montant de la facture (somme des lignes). Un `<StatCard>` dédié
 * l'affiche en direct, coloré selon qu'il est nul ou non — la même primitive
 * que le total de contrôle des deux balances, pas un indicateur réinventé ici.
 *
 * **Validation : irréversible, et l'écran le dit.** Contrairement à la
 * campagne de facturation du lot 1 (idempotente, `Facturation.tsx`), valider
 * une facture ou un règlement ferme définitivement la pièce : la correction
 * passe par une annulation. La confirmation le nomme clairement, sans pour
 * autant styliser le bouton en danger — ce n'est pas un geste destructif, et
 * un avertissement mérité n'est pas un avertissement anxiogène.
 *
 * **Annulation : motif exigé.** Une modale dédiée (et non `<ConfirmAction>`,
 * qui ne porte pas de champ de saisie) bloque la confirmation tant que le
 * motif est vide.
 *
 * **Un acompte n'est pas une erreur.** Un règlement dont aucune facture n'est
 * cochée est accepté : l'écran l'annonce par une note neutre, jamais par une
 * bannière d'erreur — le compte du fournisseur devient débiteur, ce que le
 * relevé (lot 1) sait déjà représenter.
 *
 * **Dupliquer une facture.** Beaucoup se ressemblent d'un mois ou d'un
 * chantier à l'autre. L'action, sur chaque ligne de la liste, **pré-remplit le
 * formulaire de saisie ci-dessus et ne crée rien** : lignes et imputations
 * reprises telles quelles, référence VIDE (et son champ reçoit le focus — deux
 * factures sous la même référence sont une erreur comptable), date du jour.
 * Elle est offerte quel que soit le statut, **annulée comprise** : on annule
 * justement pour ressaisir.
 *
 * C'est la seule des trois pièces qui doive RELIRE le serveur : ni la liste ni
 * le détail ne rendaient les lignes ni les imputations, pourtant bien en base.
 * Le détail (`getSupplierInvoice`) les rend depuis le 20 septembre 2026, en
 * ajout strictement additif — sans elles, dupliquer une facture n'aurait
 * recopié que son en-tête.
 *
 * **Règlements relus du serveur** (BUG-2026-09-29-001). Ils étaient gardés en
 * mémoire de page : un règlement saisi par une personne puis validé par une
 * autre disparaissait au rechargement et ne pouvait plus être annulé. La liste
 * vient désormais de `GET .../suppliers/:id/payments` (statut, mode, compte
 * de trésorerie, saisisseur, valideur), quel que soit celui qui les a saisis.
 *
 * **Actions selon les droits** (BUG-2026-09-29-006) : « Valider » et
 * « Annuler » (factures et règlements) ne sont proposées qu'à qui détient
 * `FINANCE_DOCUMENTS_VALIDATE`, sans quoi l'API répondrait 403.
 */

interface LigneSaisie {
  id: string;
  label: string;
  amount: number | null;
  /**
   * Quantité et prix unitaire, facultatifs. Règle complète dans
   * `utils/ligne-quantite-prix.ts` : renseignés tous les deux, le montant
   * devient leur produit et son champ passe en lecture seule ; sinon il se
   * saisit comme avant — une prestation ou un forfait n'a pas de quantité.
   */
  quantity: number | null;
  unitPrice: number | null;
}

interface ImputationSaisie {
  id: string;
  siteId?: string;
  costCategoryId?: string;
  amount: number | null;
}

function nouvelleLigne(): LigneSaisie {
  return { id: crypto.randomUUID(), label: '', amount: null, quantity: null, unitPrice: null };
}

/**
 * Le montant retenu pour une ligne : le produit quand quantité ET prix
 * unitaire sont là, la saisie directe sinon. Une seule fonction pour le
 * total de la facture, pour la validation et pour la charge utile — trois
 * lectures du même montant finiraient par diverger.
 */
function montantDeLaLigne(ligne: LigneSaisie): number | null {
  return montantCalcule(ligne.quantity, ligne.unitPrice) ?? ligne.amount;
}

function nouvelleImputation(): ImputationSaisie {
  return { id: crypto.randomUUID(), amount: null };
}

const STATUT_TONE: Record<DocumentStatus, StatusTone> = {
  DRAFT: 'neutral',
  VALIDATED: 'success',
  VOIDED: 'danger'
};

function dateCourte(iso: string): string {
  return new Date(iso).toLocaleDateString(activeLocale());
}

/** Libellé français d'un mode de règlement ; un code inconnu s'affiche tel quel. */
function libelleModeReglement(method: string | undefined): string {
  if (!method) return '—';
  return SUPPLIER_PAYMENT_METHODS.find(m => m.value === method)?.label ?? method;
}

const PERMISSION_VALIDER = 'FINANCE_DOCUMENTS_VALIDATE';
const PERMISSION_SAISIR = 'FINANCE_DOCUMENTS_CREATE';

// Statuts d'une pièce (facture ou règlement), libellés vivants.
const OPTIONS_STATUT_PIECE = localizedList(() =>
  Object.entries(DOCUMENT_STATUS_LABELS).map(([value, label]) => ({ value, label }))
);

// Recherche des factures (préfixe `fac`) : champ libre sur la référence et le chantier affichés.
const TEXTE_FACTURES = [(f: SupplierInvoice) => f.reference, (f: SupplierInvoice) => f.siteLabel];
const ACCESSEURS_FACTURES = {
  status: (f: SupplierInvoice) => f.status,
  siteId: (f: SupplierInvoice) => f.siteId,
  date: (f: SupplierInvoice) => f.invoiceDate,
  montant: (f: SupplierInvoice) => f.amount
};

// Recherche des règlements (préfixe `reg`) : mode, affectation et acteurs, tels qu'affichés.
const TEXTE_REGLEMENTS = [
  (r: SupplierPayment) => libelleModeReglement(r.method),
  (r: SupplierPayment) => r.treasuryLabel,
  (r: SupplierPayment) =>
    r.allocations.length > 0 ? r.allocations.map(a => a.invoiceReference).join(' · ') : t('Acompte, sans facture'),
  (r: SupplierPayment) => r.createdByName,
  (r: SupplierPayment) => r.validatedByName
];
const ACCESSEURS_REGLEMENTS = {
  status: (r: SupplierPayment) => r.status,
  mode: (r: SupplierPayment) => r.method,
  date: (r: SupplierPayment) => r.paymentDate
};

export const FactureFournisseur: React.FC = () => {
  const { message } = App.useApp();
  const { tenantId } = useParams<{ tenantId: string }>();
  // Sans CONSTRUCTION (pack sans chantiers), aucun chantier n'est exigé ni proposé (BUG-079).
  const avecChantiers = useAgencyFeatures(tenantId).has('CONSTRUCTION');
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  // Pendant imperatif de `<ConfirmAction>`, pour la carte mobile de
  // `<DataCard>` : sa `primaryAction` ne porte qu'un `onClick`, sans
  // déclencheur React à envelopper. La validation doit rester confirmée là
  // aussi — l'irréversibilité ne dépend pas du palier d'affichage.
  const confirmerAction = useConfirmAction();

  // Valider et annuler une pièce exigent le droit de validation. `null` : pas de
  // filtrage par permission (administrateur d'agence, chargement, échec réseau).
  const { permissions } = useMyMenuAccess(tenantId);
  const peutValider = permissions === null || permissions.has(PERMISSION_VALIDER);
  // Rapprocher une facture d'un bon est un geste de saisie (droit de création).
  // Les bons de commande n'existent qu'avec les chantiers.
  const peutRapprocher = avecChantiers && (permissions === null || permissions.has(PERMISSION_SAISIR));
  const [cibleRapprochement, setCibleRapprochement] = useState<SupplierInvoice | null>(null);

  const supplierId = searchParams.get('fournisseur');

  const choisirFournisseur = (id: string | undefined) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (id) next.set('fournisseur', id);
      else next.delete('fournisseur');
      return next;
    });
  };

  const { data: fournisseur } = useQuery({
    queryKey: detailKey('supplier', tenantId, supplierId ?? ''),
    queryFn: () => getSupplier(tenantId as string, supplierId as string),
    enabled: Boolean(tenantId) && Boolean(supplierId),
    staleTime: STALE_TIME.list
  });

  const { data: chantiers } = useQuery({
    queryKey: queryKey('finance-chantiers-reference', tenantId, {}),
    queryFn: () => listConstructionSites(tenantId as string),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.reference
  });

  const { data: postes } = useQuery({
    queryKey: queryKey('finance-postes-reference', tenantId, {}),
    queryFn: () => listCostCategories(tenantId as string),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.reference
  });

  const {
    data: factures,
    isPending: facturesEnAttente,
    isFetching: facturesEnCours,
    error: erreurFactures,
    refetch: refetchFactures
  } = useQuery({
    queryKey: detailKey('supplier-invoices', tenantId, supplierId ?? ''),
    queryFn: () => listSupplierInvoices(tenantId as string, supplierId as string),
    enabled: Boolean(tenantId) && Boolean(supplierId),
    staleTime: STALE_TIME.list
  });

  const listeFactures = useMemo(() => factures ?? [], [factures]);

  const optionsChantiers = useMemo(
    () => (chantiers ?? []).map(c => ({ value: c.id, label: c.name })).sort((a, b) => a.label.localeCompare(b.label)),
    [chantiers]
  );
  const optionsPostes = useMemo(
    () =>
      (postes ?? [])
        .filter(p => p.isActive)
        .sort((a, b) => a.position - b.position)
        .map(p => ({ value: p.id, label: p.label })),
    [postes]
  );

  // ---------------------------------------------------------------------
  // Saisie d'une facture
  // ---------------------------------------------------------------------

  const [date, setDate] = useState(() => dayjs());
  const [reference, setReference] = useState('');
  const [lignes, setLignes] = useState<LigneSaisie[]>([nouvelleLigne()]);
  const [imputations, setImputations] = useState<ImputationSaisie[]>([]);
  const [enregistrementFacture, setEnregistrementFacture] = useState(false);
  const champReference = useRef<InputRef>(null);
  /** Identifiant de la facture en cours de relecture, pour l'attente du bouton. */
  const [duplicationEnCours, setDuplicationEnCours] = useState<string | null>(null);

  // Changer de fournisseur repart d'une saisie vierge : les lignes d'un
  // fournisseur n'ont pas de sens pour un autre.
  useEffect(() => {
    setDate(dayjs());
    setReference('');
    setLignes([nouvelleLigne()]);
    setImputations([]);
  }, [supplierId]);

  const montantFacture = lignes.reduce((somme, l) => somme + (montantDeLaLigne(l) ?? 0), 0);
  const montantImpute = imputations.reduce((somme, a) => somme + (a.amount ?? 0), 0);
  const ecart = montantFacture - montantImpute;

  const rattachementObligatoire = avecChantiers && Boolean(fournisseur) && fournisseur?.kind !== 'SERVICES';
  const rattachementManquant = rattachementObligatoire && imputations.length === 0;
  const imputationsIncompletes = imputations.some(a => !a.siteId || !a.costCategoryId || !(a.amount && a.amount > 0));
  const ecartNonNul = imputations.length > 0 && !imputationsIncompletes && ecart !== 0;
  const afficherEcart = imputations.length > 0 || rattachementObligatoire;

  const lignesInvalides =
    lignes.length === 0 ||
    lignes.some(l => {
      const montant = montantDeLaLigne(l);
      return !l.label.trim() || !(montant && montant > 0);
    });
  const referenceManquante = !reference.trim();

  const peutEnregistrerFacture =
    Boolean(fournisseur) &&
    !referenceManquante &&
    !lignesInvalides &&
    montantFacture > 0 &&
    !rattachementManquant &&
    !imputationsIncompletes &&
    !ecartNonNul;

  const ajouterLigne = () => setLignes(prev => [...prev, nouvelleLigne()]);
  const retirerLigne = (id: string) => setLignes(prev => (prev.length > 1 ? prev.filter(l => l.id !== id) : prev));
  const modifierLigne = (id: string, patch: Partial<LigneSaisie>) =>
    setLignes(prev => prev.map(l => (l.id === id ? { ...l, ...patch } : l)));

  const ajouterImputation = () => setImputations(prev => [...prev, nouvelleImputation()]);
  const retirerImputation = (id: string) => setImputations(prev => prev.filter(a => a.id !== id));
  const modifierImputation = (id: string, patch: Partial<ImputationSaisie>) =>
    setImputations(prev => prev.map(a => (a.id === id ? { ...a, ...patch } : a)));

  const enregistrerFacture = async () => {
    if (!tenantId || !fournisseur || !peutEnregistrerFacture) return;
    setEnregistrementFacture(true);
    try {
      await createSupplierInvoice(tenantId, {
        supplierId: fournisseur.id,
        invoiceDate: date.format('YYYY-MM-DD'),
        reference: reference.trim(),
        lines: lignes.map(l => ({
          label: l.label.trim(),
          amount: montantDeLaLigne(l) as number,
          // Conservés tels quels : le serveur les range à côté du montant,
          // il ne refait pas la multiplication.
          quantity: l.quantity,
          unitPrice: l.unitPrice
        })),
        allocations: imputations.map(a => ({
          siteId: a.siteId as string,
          costCategoryId: a.costCategoryId as string,
          amount: a.amount as number
        }))
      });
      await queryClient.invalidateQueries({ queryKey: detailKey('supplier-invoices', tenantId, fournisseur.id) });
      message.success(t('Facture {{value}} enregistrée en brouillon.', { value: reference.trim() }));
      setDate(dayjs());
      setReference('');
      setLignes([nouvelleLigne()]);
      setImputations([]);
    } catch (err: any) {
      message.error(
        writeErrorMessage(
          err,
          t("L'enregistrement de la facture a échoué."),
          t("Vous n'avez pas le droit de saisir une facture fournisseur.")
        )
      );
    } finally {
      setEnregistrementFacture(false);
    }
  };

  /**
   * Reprend une facture dans le formulaire de saisie ci-dessus.
   *
   * **N'écrit rien.** Aucun appel de création ne part : la facture ne naîtra
   * qu'au bouton « Enregistrer en brouillon », comme toujours.
   *
   * Passe par le DÉTAIL et non par la ligne de liste, qui ne porte ni les
   * lignes ni les imputations — recopier un en-tête seul n'aurait aucun
   * intérêt. Le fournisseur n'est pas touché : on duplique dans le compte du
   * fournisseur déjà choisi, celui de la facture d'origine.
   *
   * Ce qui n'est jamais repris : le statut, la date de validation, et le
   * montant de la facture, que le serveur recalcule depuis les lignes.
   */
  const dupliquerFacture = async (facture: SupplierInvoice) => {
    if (!tenantId) return;
    setDuplicationEnCours(facture.id);
    try {
      const detail = await getSupplierInvoice(tenantId, facture.id);

      // Règles non négociables : référence vide et date du jour.
      setReference('');
      setDate(dayjs());
      setLignes(
        detail.lines.length > 0
          ? detail.lines.map(ligne => ({
              id: crypto.randomUUID(),
              label: ligne.label,
              amount: ligne.amount,
              quantity: ligne.quantity,
              unitPrice: ligne.unitPrice
            }))
          : [nouvelleLigne()]
      );
      setImputations(
        detail.allocations.map(imputation => ({
          id: crypto.randomUUID(),
          siteId: imputation.siteId,
          costCategoryId: imputation.costCategoryId,
          amount: imputation.amount
        }))
      );

      champReference.current?.focus();
      // `facture.reference` vient de la liste et est toujours renseignée ; le
      // repli couvre le cas limite d'une chaîne vide, pour ne pas laisser le
      // gabarit `{{reference}}` visible à l'écran.
      message.info(
        facture.reference
          ? t("Formulaire pré-rempli d'après la facture {{reference}}. Vérifiez la référence et la date.", {
              reference: facture.reference
            })
          : t("Formulaire pré-rempli d'après une facture existante. Vérifiez la référence et la date.")
      );
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('La lecture de la facture à dupliquer a échoué.'));
    } finally {
      setDuplicationEnCours(null);
    }
  };

  // ---------------------------------------------------------------------
  // Validation et annulation d'une facture
  // ---------------------------------------------------------------------

  const validerFacture = async (facture: SupplierInvoice) => {
    if (!tenantId) return;
    try {
      await validateSupplierInvoice(tenantId, facture.id);
      await queryClient.invalidateQueries({ queryKey: detailKey('supplier-invoices', tenantId, facture.supplierId) });
      message.success(t('Facture {{reference}} validée.', { reference: facture.reference }));
    } catch (err: any) {
      message.error(
        writeErrorMessage(
          err,
          t('La validation a échoué.'),
          t("Vous n'avez pas le droit de valider une facture fournisseur.")
        )
      );
    }
  };

  const [cibleAnnulation, setCibleAnnulation] = useState<SupplierInvoice | null>(null);
  const [motifAnnulation, setMotifAnnulation] = useState('');
  const [annulationEnCours, setAnnulationEnCours] = useState(false);

  const ouvrirAnnulation = (facture: SupplierInvoice) => {
    setCibleAnnulation(facture);
    setMotifAnnulation('');
  };

  const confirmerAnnulation = async () => {
    if (!tenantId || !cibleAnnulation || !motifAnnulation.trim()) return;
    setAnnulationEnCours(true);
    try {
      await voidSupplierInvoice(tenantId, cibleAnnulation.id, motifAnnulation.trim());
      await queryClient.invalidateQueries({
        queryKey: detailKey('supplier-invoices', tenantId, cibleAnnulation.supplierId)
      });
      message.success(t('Facture {{reference}} annulée.', { reference: cibleAnnulation.reference }));
      setCibleAnnulation(null);
    } catch (err: any) {
      message.error(
        writeErrorMessage(
          err,
          t("L'annulation a échoué."),
          t("Vous n'avez pas le droit d'annuler une facture fournisseur.")
        )
      );
    } finally {
      setAnnulationEnCours(false);
    }
  };

  // ---------------------------------------------------------------------
  // Règlement
  // ---------------------------------------------------------------------

  // Une facture déjà SOLDÉE (reste dû nul) ne se propose plus au règlement —
  // recette du 20 septembre 2026 : `FRS-QA-001`, réglée depuis mars, restait
  // proposée, et un second règlement de 28 000 000 avait été saisi dessus en
  // doublon. Une facture PARTIELLEMENT réglée reste proposée (il reste à
  // payer), et c'est bien tout l'enjeu : `remainingPayable > 0`, pas
  // `=== amount`. `remainingPayable == null` (absent ou inconnu) laisse la
  // facture visible — un champ qui manquerait ne doit jamais faire
  // disparaître une dette réelle en silence.
  const facturesReglabes = listeFactures.filter(
    f => f.status === 'VALIDATED' && (f.remainingPayable == null || f.remainingPayable > 0)
  );

  const [dateReglement, setDateReglement] = useState(() => dayjs());
  const [montantReglement, setMontantReglement] = useState<number | null>(null);
  // Le mode de reglement. Aucun defaut : deviner « especes » pour tout le
  // monde ferait entrer une information fausse sans que personne ne la
  // corrige. Le serveur l'exige, et l'ecran ne le demandait pas — aucun
  // reglement fournisseur n'etait donc enregistrable (20 septembre 2026).
  const [modeReglement, setModeReglement] = useState<string | undefined>(undefined);
  // Le compte de trésorerie qui paie. Vide : le serveur prend le compte par
  // défaut de la nature qui correspond au mode (virement, chèque -> banque ;
  // espèces -> caisse ; Mobile Money -> portefeuille).
  const [compteReglement, setCompteReglement] = useState<string | null>(null);
  const [selection, setSelection] = useState<Record<string, number>>({});
  const [enregistrementReglement, setEnregistrementReglement] = useState(false);

  // Les règlements viennent du serveur, jamais de la mémoire de la page : ils
  // doivent se relire quel que soit l'utilisateur ou la session qui les a
  // saisis (BUG-2026-09-29-001).
  const {
    data: reglementsServeur,
    isPending: reglementsEnAttente,
    error: erreurReglements,
    refetch: refetchReglements
  } = useQuery({
    queryKey: detailKey('supplier-payments', tenantId, supplierId ?? ''),
    queryFn: () => listSupplierPayments(tenantId as string, supplierId as string),
    enabled: Boolean(tenantId) && Boolean(supplierId),
    staleTime: STALE_TIME.list
  });
  const reglements = useMemo(() => reglementsServeur ?? [], [reglementsServeur]);

  // Deux tableaux montés ensemble : un préfixe d'URL par instance (`fac.`, `reg.`).
  // Le paramètre `fournisseur` n'appartient à aucune des deux et reste intact.
  const criteresFactures: SearchCriterion[] = [
    {
      key: 'q',
      type: 'text',
      label: t('Rechercher'),
      placeholder: t('Référence, chantier…')
    },
    { key: 'status', type: 'select', label: t('Statut'), primary: true, options: OPTIONS_STATUT_PIECE },
    ...(avecChantiers
      ? [{ key: 'siteId', type: 'select', label: t('Chantier'), primary: true, options: optionsChantiers } as const]
      : []),
    { key: 'date', type: 'dateRange', label: t('Date') },
    { key: 'montant', type: 'numberRange', label: t('Montant'), unit: 'FCFA' }
  ];
  const rechercheFactures = useLocalListSearch<SupplierInvoice>(listeFactures, {
    paramPrefix: 'fac',
    criteria: criteresFactures,
    text: TEXTE_FACTURES,
    accessors: ACCESSEURS_FACTURES
  });

  const criteresReglements: SearchCriterion[] = [
    {
      key: 'q',
      type: 'text',
      label: t('Rechercher'),
      placeholder: t('Mode, affectation, saisi ou validé par…')
    },
    { key: 'status', type: 'select', label: t('Statut'), primary: true, options: OPTIONS_STATUT_PIECE },
    { key: 'mode', type: 'select', label: t('Mode'), primary: true, options: SUPPLIER_PAYMENT_METHODS },
    { key: 'date', type: 'dateRange', label: t('Date') }
  ];
  const rechercheReglements = useLocalListSearch<SupplierPayment>(reglements, {
    paramPrefix: 'reg',
    criteria: criteresReglements,
    text: TEXTE_REGLEMENTS,
    accessors: ACCESSEURS_REGLEMENTS
  });

  /** Après une écriture : la liste des règlements ET le reste dû des factures changent. */
  const rafraichirReglements = async () => {
    if (!tenantId || !supplierId) return;
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: detailKey('supplier-payments', tenantId, supplierId) }),
      queryClient.invalidateQueries({ queryKey: detailKey('supplier-invoices', tenantId, supplierId) })
    ]);
  };

  const [cibleAnnulationReglement, setCibleAnnulationReglement] = useState<SupplierPayment | null>(null);
  const [motifAnnulationReglement, setMotifAnnulationReglement] = useState('');
  const [annulationReglementEnCours, setAnnulationReglementEnCours] = useState(false);

  useEffect(() => {
    setDateReglement(dayjs());
    setMontantReglement(null);
    setSelection({});
    setCompteReglement(null);
  }, [supplierId]);

  const basculerFacture = (facture: SupplierInvoice, cochee: boolean) => {
    setSelection(prev => {
      const next = { ...prev };
      // Le reste dû, pas le montant total de la facture : une facture
      // partiellement réglée ne doit pas proposer par défaut une affectation
      // qui dépasse ce qu'il reste à payer.
      if (cochee) next[facture.id] = facture.remainingPayable ?? facture.amount;
      else delete next[facture.id];
      return next;
    });
  };

  const modifierAffectation = (factureId: string, montant: number | null) => {
    setSelection(prev => ({ ...prev, [factureId]: montant ?? 0 }));
  };

  const sommeAffectee = Object.values(selection).reduce((somme, m) => somme + m, 0);
  const montant = montantReglement ?? 0;
  const partNonAffectee = montant - sommeAffectee;
  const depassement = sommeAffectee > montant;
  const acompteSansFacture = montant > 0 && sommeAffectee === 0;

  const peutEnregistrerReglement = Boolean(fournisseur) && montant > 0 && !depassement && Boolean(modeReglement);

  const enregistrerReglement = async () => {
    if (!tenantId || !fournisseur || !peutEnregistrerReglement) return;
    setEnregistrementReglement(true);
    try {
      const allocations = Object.entries(selection)
        .filter(([, montantLigne]) => montantLigne > 0)
        .map(([invoiceId, montantLigne]) => ({ invoiceId, amount: montantLigne }));
      await createSupplierPayment(tenantId, {
        supplierId: fournisseur.id,
        paymentDate: dateReglement.format('YYYY-MM-DD'),
        amount: montant,
        method: modeReglement as string,
        treasuryAccountId: compteReglement,
        allocations
      });
      await rafraichirReglements();
      message.success(t('Règlement enregistré en brouillon.'));
      setMontantReglement(null);
      setModeReglement(undefined);
      setCompteReglement(null);
      setSelection({});
    } catch (err: any) {
      message.error(
        writeErrorMessage(
          err,
          t("L'enregistrement du règlement a échoué."),
          t("Vous n'avez pas le droit de saisir un règlement fournisseur.")
        )
      );
    } finally {
      setEnregistrementReglement(false);
    }
  };

  const validerReglement = async (reglement: SupplierPayment) => {
    if (!tenantId) return;
    try {
      await validateSupplierPayment(tenantId, reglement.id);
      await rafraichirReglements();
      message.success(t('Règlement validé.'));
    } catch (err: any) {
      // Le refus de solde insuffisant (400) arrive ici avec son message précis.
      message.error(
        writeErrorMessage(
          err,
          t('La validation a échoué.'),
          t("Vous n'avez pas le droit de valider un règlement fournisseur.")
        )
      );
    }
  };

  /**
   * Références des factures visées par ce règlement en brouillon qui sont
   * déjà soldées, ou que ce règlement affecterait au-delà de leur reste dû.
   *
   * **AVERTIT, ne bloque pas** (contrairement au dépassement de la somme du
   * règlement lui-même, plus haut, qui désactive le bouton) : un règlement
   * saisi avant qu'un AUTRE règlement ne solde la même facture entre-temps
   * est un cas légitime — deux gestionnaires peuvent régler la même facture
   * sans se concerter, et l'un des deux règlements devient un doublon sans
   * qu'aucune saisie n'ait été fautive. Le refuser purement et simplement
   * empêcherait aussi de corriger : la manière de sortir de ce cas, c'est
   * justement de NE PAS valider ce règlement (et de l'annuler si besoin),
   * ce qu'un refus au clic ne permettrait pas de décider en connaissance de
   * cause.
   *
   * Relit `listeFactures`, donc l'état COURANT des factures — pas celui
   * qu'elles avaient quand le règlement a été saisi — puisque c'est
   * justement un changement survenu depuis (un autre règlement validé
   * entre-temps) qui rend celui-ci dangereux à son tour.
   *
   * `remainingPayable == null` (facture non retrouvée, ou champ absent) ne
   * déclenche aucune alerte : on n'avertit que sur ce qu'on sait vraiment,
   * jamais sur une supposition.
   */
  const referencesRisqueesDuReglement = (reglement: SupplierPayment): string[] => {
    const references: string[] = [];
    for (const affectation of reglement.allocations) {
      const facture = listeFactures.find(f => f.id === affectation.invoiceId);
      if (!facture || facture.remainingPayable == null) continue;
      const dejaSoldee = facture.remainingPayable <= 0;
      const depasseLeReste = affectation.amount > facture.remainingPayable;
      if (dejaSoldee || depasseLeReste) {
        references.push(affectation.invoiceReference);
      }
    }
    return references;
  };

  /** Texte de confirmation de la validation d'un règlement, avec l'alerte de doublon s'il y en a une. */
  const descriptionValidationReglement = (reglement: SupplierPayment): string => {
    const base = t('Cette opération est irréversible : un règlement validé ne peut plus être modifié.');
    const risques = referencesRisqueesDuReglement(reglement);
    return risques.length > 0 ? `${base} ${messageRisqueReglement(risques)}` : base;
  };

  /** Le même message, qu'il apparaisse dans la ligne ou dans la boîte de confirmation. */
  const messageRisqueReglement = (references: string[]): string =>
    t(
      'Attention : {{references}} déjà réglée(s) ou dépassée(s) par ce règlement — le valider risque de payer deux fois la même facture.',
      { references: references.join(', ') }
    );

  /**
   * Annule un règlement validé, par une pièce d'annulation liée.
   *
   * Même règle que pour la facture (principe P-6) : on ne modifie pas une pièce
   * validée, on en crée une seconde qui porte l'écriture inverse. Le solde du
   * fournisseur remonte d'autant, sans aucune correction à la main.
   */
  const confirmerAnnulationReglement = async () => {
    if (!tenantId || !cibleAnnulationReglement || !motifAnnulationReglement.trim()) return;
    setAnnulationReglementEnCours(true);
    try {
      await voidSupplierPayment(tenantId, cibleAnnulationReglement.id, motifAnnulationReglement.trim());
      await rafraichirReglements();
      message.success(t('Règlement annulé.'));
      setCibleAnnulationReglement(null);
      setMotifAnnulationReglement('');
    } catch (err: any) {
      message.error(
        writeErrorMessage(
          err,
          t("L'annulation a échoué."),
          t("Vous n'avez pas le droit d'annuler un règlement fournisseur.")
        )
      );
    } finally {
      setAnnulationReglementEnCours(false);
    }
  };

  // Les deux tableaux sont mémoïsés : une frappe dans le formulaire (ou dans le règlement) re-rend toute la page,
  // mais ni les barres de recherche ni les lignes ne dépendent de ces saisies. Les actions passent par une
  // référence mise à jour à chaque rendu : un clic appelle toujours la version à jour du gestionnaire.
  const actions = useRef({
    validerFacture,
    ouvrirAnnulation,
    dupliquerFacture,
    confirmerAction,
    validerReglement,
    descriptionValidationReglement,
    referencesRisqueesDuReglement
  });
  actions.current = {
    validerFacture,
    ouvrirAnnulation,
    dupliquerFacture,
    confirmerAction,
    validerReglement,
    descriptionValidationReglement,
    referencesRisqueesDuReglement
  };
  // La langue active invalide la mémoïsation : les libellés se retraduisent au changement de langue.
  const langue = activeLocale();

  const tableauFactures = useMemo(() => {
    if (!fournisseur) return null;
    const colonnes: ColumnsType<SupplierInvoice> = [
      { title: t('Référence'), dataIndex: 'reference', key: 'reference' },
      { title: t('Date'), key: 'date', render: (_, f) => dateCourte(f.invoiceDate) },
      { title: t('Chantier'), key: 'chantier', render: (_, f) => f.siteLabel ?? '—' },
      ...(avecChantiers
        ? [
            {
              title: t('Bon de commande'),
              key: 'bon',
              render: (_: unknown, f: SupplierInvoice) => f.purchaseOrderReference ?? '—'
            }
          ]
        : []),
      {
        title: t('Montant'),
        key: 'montant',
        align: 'end',
        render: (_, f) => <MoneyValue value={f.amount} />,
        exportValue: f => f.amount
      },
      {
        title: t('Statut'),
        key: 'statut',
        render: (_, f) => (
          <StatusTag status={f.status} tone={STATUT_TONE[f.status]} label={DOCUMENT_STATUS_LABELS[f.status]} />
        )
      },
      {
        title: t('Actions'),
        key: 'actions',
        align: 'end',
        render: (_, f) => (
          // « Dupliquer » est proposée pour TOUS les statuts, annulé compris :
          // on annule justement pour ressaisir. Même convention d'action
          // secondaire que « Valider » et « Annuler » sur cet écran : un
          // `<Button type="link">`.
          <Space size="small">
            {f.status === 'DRAFT' && peutValider && (
              <ConfirmAction
                title={t('Valider la facture {{reference}} ?', { reference: f.reference })}
                description={t(
                  'Cette opération est irréversible : une facture validée ne peut plus être modifiée. Toute correction devra passer par une annulation dédiée, avec un motif.'
                )}
                okText={t('Confirmer la validation')}
                onConfirm={() => actions.current.validerFacture(f)}
              >
                <Button type="link">{t('Valider')}</Button>
              </ConfirmAction>
            )}
            {f.status === 'VALIDATED' && peutValider && (
              <Button type="link" onClick={() => actions.current.ouvrirAnnulation(f)}>
                {t('Annuler')}
              </Button>
            )}
            <Button
              type="link"
              loading={duplicationEnCours === f.id}
              onClick={() => actions.current.dupliquerFacture(f)}
            >
              {t('Dupliquer')}
            </Button>
            {f.status === 'DRAFT' && peutRapprocher && (
              <Button type="link" onClick={() => setCibleRapprochement(f)}>
                {t('Rapprocher')}
              </Button>
            )}
          </Space>
        )
      }
    ];

    return (
      <DataView<SupplierInvoice>
        helpId="finance.factures-fournisseurs.factures"
        {...rechercheFactures.dataViewProps}
        search={{ ...rechercheFactures.searchProps, 'aria-label': t('Rechercher dans les factures') }}
        export={{ filename: t('Factures fournisseurs'), fetchAll: rechercheFactures.exportAll }}
        loading={facturesEnAttente}
        isReloading={facturesEnCours && !facturesEnAttente}
        error={erreurFactures ? t('Impossible de charger les factures de ce fournisseur.') : null}
        errorCause={erreurFactures}
        onRetry={() => refetchFactures()}
        emptyDescription={t('Aucune facture enregistrée pour ce fournisseur.')}
        columns={colonnes}
        rowKey={f => f.id}
        aria-label={t('Factures de {{name}}', { name: fournisseur.name })}
        renderCard={f => (
          <DataCard
            title={f.reference}
            aria-label={t('Facture {{reference}}', { reference: f.reference })}
            subtitle={`${dateCourte(f.invoiceDate)}${f.siteLabel ? ' · ' + f.siteLabel : ''}`}
            status={
              <StatusTag status={f.status} tone={STATUT_TONE[f.status]} label={DOCUMENT_STATUS_LABELS[f.status]} />
            }
            highlight={<MoneyValue value={f.amount} />}
            primaryAction={
              !peutValider
                ? undefined
                : f.status === 'DRAFT'
                  ? {
                      label: t('Valider'),
                      onClick: () =>
                        actions.current.confirmerAction({
                          title: t('Valider la facture {{reference}} ?', { reference: f.reference }),
                          description: t(
                            'Cette opération est irréversible : une facture validée ne peut plus être modifiée. Toute correction devra passer par une annulation dédiée, avec un motif.'
                          ),
                          okText: t('Confirmer la validation'),
                          onConfirm: () => actions.current.validerFacture(f)
                        })
                    }
                  : f.status === 'VALIDATED'
                    ? { label: t('Annuler'), onClick: () => actions.current.ouvrirAnnulation(f) }
                    : undefined
            }
            fields={
              f.purchaseOrderReference ? [{ label: t('Bon de commande'), value: f.purchaseOrderReference }] : undefined
            }
            secondaryActions={[
              { key: 'dupliquer', label: t('Dupliquer'), onClick: () => actions.current.dupliquerFacture(f) },
              ...(f.status === 'DRAFT' && peutRapprocher
                ? [{ key: 'rapprocher', label: t('Rapprocher'), onClick: () => setCibleRapprochement(f) }]
                : [])
            ]}
          />
        )}
      />
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    fournisseur,
    rechercheFactures.dataViewProps,
    rechercheFactures.searchProps,
    rechercheFactures.exportAll,
    facturesEnAttente,
    facturesEnCours,
    erreurFactures,
    refetchFactures,
    peutValider,
    peutRapprocher,
    avecChantiers,
    duplicationEnCours,
    langue
  ]);

  const tableauReglements = useMemo(() => {
    if (!fournisseur) return null;
    return (
      <DataView<SupplierPayment>
        helpId="finance.factures-fournisseurs.reglements"
        {...rechercheReglements.dataViewProps}
        search={{ ...rechercheReglements.searchProps, 'aria-label': t('Rechercher dans les règlements') }}
        export={{
          filename: t('Règlements de {{name}}', { name: fournisseur.name }),
          fetchAll: rechercheReglements.exportAll
        }}
        loading={reglementsEnAttente}
        error={erreurReglements ? t('Impossible de charger les règlements de ce fournisseur.') : null}
        errorCause={erreurReglements}
        onRetry={() => refetchReglements()}
        emptyDescription={t('Aucun règlement enregistré pour ce fournisseur.')}
        columns={[
          { title: t('Date'), key: 'date', render: (_, r) => dateCourte(r.paymentDate) },
          {
            title: t('Montant réglé'),
            key: 'montant',
            align: 'end',
            render: (_, r) => <MoneyValue value={r.amount} />,
            exportValue: r => r.amount
          },
          {
            title: t('Mode'),
            key: 'mode',
            render: (_, r) => (
              <Space orientation="vertical" size={2}>
                <span>{libelleModeReglement(r.method)}</span>
                {r.treasuryLabel && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {r.treasuryLabel}
                  </Text>
                )}
              </Space>
            )
          },
          {
            title: t('Affectation'),
            key: 'affectation',
            exportValue: r =>
              r.allocations.length > 0
                ? r.allocations.map(a => a.invoiceReference).join(' · ')
                : t('Acompte, sans facture'),
            render: (_, r) => {
              const risques = r.status === 'DRAFT' ? actions.current.referencesRisqueesDuReglement(r) : [];
              return (
                <Space orientation="vertical" size={2}>
                  <span>
                    {r.allocations.length > 0
                      ? r.allocations.map(a => a.invoiceReference).join(' · ')
                      : t('Acompte, sans facture')}
                  </span>
                  {risques.length > 0 && (
                    <Text type="warning" style={{ fontSize: 12 }}>
                      {t('Déjà réglée(s) ou dépassée(s) : {{references}}', {
                        references: risques.join(', ')
                      })}
                    </Text>
                  )}
                </Space>
              );
            }
          },
          {
            title: t('Saisi / validé par'),
            key: 'acteurs',
            render: (_, r) => (
              <Space orientation="vertical" size={2}>
                {r.createdByName && <span>{r.createdByName}</span>}
                {r.validatedByName && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {t('Validé par {{name}}', { name: r.validatedByName })}
                  </Text>
                )}
              </Space>
            )
          },
          {
            title: t('Statut'),
            key: 'statut',
            render: (_, r) => (
              <Space orientation="vertical" size={2}>
                <StatusTag status={r.status} tone={STATUT_TONE[r.status]} label={DOCUMENT_STATUS_LABELS[r.status]} />
                {r.status === 'VOIDED' && r.voidReason && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {r.voidReason}
                  </Text>
                )}
              </Space>
            )
          },
          {
            title: t('Actions'),
            key: 'actions',
            align: 'end',
            render: (_, r) => {
              // Valider et annuler sont réservés au droit de validation :
              // sans lui l'API répondrait 403 (BUG-2026-09-29-006).
              if (!peutValider) return null;
              if (r.status !== 'DRAFT') {
                return r.status === 'VALIDATED' ? (
                  <Button type="link" danger onClick={() => setCibleAnnulationReglement(r)}>
                    {t('Annuler')}
                  </Button>
                ) : null;
              }
              // Un règlement dont les factures visées sont déjà soldées ou
              // dépassées se valide encore — voir `referencesRisqueesDuReglement`
              // — mais la boîte de confirmation le dit en clair, en plus de
              // l'alerte déjà visible dans la colonne « Affectation ».
              return (
                <ConfirmAction
                  title={t('Valider ce règlement ?')}
                  description={actions.current.descriptionValidationReglement(r)}
                  okText={t('Confirmer la validation')}
                  onConfirm={() => actions.current.validerReglement(r)}
                >
                  <Button type="link">{t('Valider')}</Button>
                </ConfirmAction>
              );
            }
          }
        ]}
        rowKey={r => r.id}
        aria-label={t('Règlements de {{name}}', { name: fournisseur.name })}
        renderCard={r => (
          <DataCard
            title={dateCourte(r.paymentDate)}
            aria-label={t('Règlement du {{value}}', { value: dateCourte(r.paymentDate) })}
            status={
              <StatusTag status={r.status} tone={STATUT_TONE[r.status]} label={DOCUMENT_STATUS_LABELS[r.status]} />
            }
            highlight={<MoneyValue value={r.amount} />}
            fields={[
              {
                label: t('Mode'),
                value: r.treasuryLabel
                  ? `${libelleModeReglement(r.method)} · ${r.treasuryLabel}`
                  : libelleModeReglement(r.method)
              },
              {
                label: t('Affectation'),
                value: r.allocations.length > 0 ? r.allocations.map(a => a.invoiceReference).join(' · ') : 'Acompte'
              },
              ...(r.createdByName ? [{ label: t('Saisi par'), value: r.createdByName }] : []),
              ...(r.validatedByName ? [{ label: t('Validé par'), value: r.validatedByName }] : []),
              ...(r.status === 'VOIDED' && r.voidReason ? [{ label: t('Motif'), value: r.voidReason }] : []),
              ...(r.status === 'DRAFT' && actions.current.referencesRisqueesDuReglement(r).length > 0
                ? [
                    {
                      label: t('Alerte'),
                      value: t('Déjà réglée(s) ou dépassée(s) : {{references}}', {
                        references: actions.current.referencesRisqueesDuReglement(r).join(', ')
                      })
                    }
                  ]
                : [])
            ]}
            primaryAction={
              !peutValider
                ? undefined
                : r.status === 'DRAFT'
                  ? {
                      label: t('Valider'),
                      onClick: () =>
                        actions.current.confirmerAction({
                          title: t('Valider ce règlement ?'),
                          description: actions.current.descriptionValidationReglement(r),
                          okText: t('Confirmer la validation'),
                          onConfirm: () => actions.current.validerReglement(r)
                        })
                    }
                  : r.status === 'VALIDATED'
                    ? { label: t('Annuler'), onClick: () => setCibleAnnulationReglement(r) }
                    : undefined
            }
          />
        )}
      />
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    fournisseur,
    rechercheReglements.dataViewProps,
    rechercheReglements.searchProps,
    rechercheReglements.exportAll,
    reglementsEnAttente,
    erreurReglements,
    refetchReglements,
    peutValider,
    listeFactures,
    langue
  ]);

  // ---------------------------------------------------------------------

  if (!tenantId) {
    return <StateBlock variant="empty" title={t('Aucune agence sélectionnée')} />;
  }

  return (
    <>
      <PageHeader
        helpId="finance.factures-fournisseurs.page"
        title={t('Factures fournisseurs')}
        subtitle={fournisseur ? fournisseur.name : undefined}
      />

      <Card style={{ marginBottom: 'var(--space-6)' }} {...helpAnchor('facture-fournisseur-choix')}>
        <div style={{ maxWidth: 420 }}>
          <label htmlFor="facture-fournisseur">{t('Fournisseur')}</label>
          <SupplierSelect
            id="facture-fournisseur"
            tenantId={tenantId}
            placeholder={t('Choisir un fournisseur…')}
            value={supplierId || undefined}
            onChange={choisirFournisseur}
            selectedSupplier={fournisseur}
          />
        </div>
      </Card>

      {!fournisseur ? (
        <StateBlock
          variant="empty"
          title={t('Choisissez un fournisseur')}
          description={t(
            'Sélectionnez un fournisseur ci-dessus pour saisir une facture, la valider ou enregistrer un règlement.'
          )}
        />
      ) : (
        <>
          <Card style={{ marginBottom: 'var(--space-6)' }} {...helpAnchor('facture-saisie')}>
            <Title level={4} style={{ marginTop: 0 }}>
              <HelpSectionTitle title={t('Nouvelle facture')} helpId="finance.factures-fournisseurs.saisie" />
            </Title>

            <Space wrap size="middle" align="end" style={{ marginBottom: 'var(--space-4)', width: '100%' }}>
              <div>
                <div>
                  <label htmlFor="facture-date">{t('Date')}</label>
                </div>
                <DatePicker id="facture-date" format="DD/MM/YYYY" value={date} onChange={v => setDate(v ?? dayjs())} />
              </div>
              <div style={{ minWidth: 220 }}>
                <div>
                  <label htmlFor="facture-reference">{t('Référence')}</label>
                </div>
                <Input
                  id="facture-reference"
                  // Le champ que la duplication met au premier plan : la
                  // copie arrive sans référence, et c'est la première chose
                  // à saisir.
                  ref={champReference}
                  placeholder={t('Ex. FRS-2026-0142')}
                  value={reference}
                  onChange={event => setReference(event.target.value)}
                />
              </div>
            </Space>

            <Title level={5}>{t('Lignes')}</Title>
            <Space orientation="vertical" size="small" style={{ width: '100%', marginBottom: 'var(--space-4)' }}>
              {lignes.map(ligne => (
                <Space key={ligne.id} align="start" wrap>
                  <Input
                    aria-label={t('Libellé de la ligne')}
                    placeholder={t('Libellé')}
                    style={{ width: 280 }}
                    value={ligne.label}
                    onChange={event => modifierLigne(ligne.id, { label: event.target.value })}
                  />
                  <InputNumber
                    aria-label={t('Quantité')}
                    placeholder={t('Quantité')}
                    min={0}
                    style={{ width: 120 }}
                    value={ligne.quantity ?? undefined}
                    onChange={value => modifierLigne(ligne.id, { quantity: (value as number | null) ?? null })}
                    {...saisieNombreProps(3)}
                  />
                  <InputNumber
                    aria-label={t('Prix unitaire')}
                    placeholder={t('Prix unitaire')}
                    min={0}
                    style={{ width: 160 }}
                    value={ligne.unitPrice ?? undefined}
                    onChange={value => modifierLigne(ligne.id, { unitPrice: (value as number | null) ?? null })}
                    {...montantSaisiProps}
                  />
                  <InputNumber
                    aria-label={t('Montant de la ligne')}
                    placeholder={t('Montant')}
                    min={0}
                    style={{ width: 180 }}
                    // Lecture seule dès que le produit prend le relais : deux
                    // chiffres contradictoires à l'écran valent moins qu'un
                    // seul champ inerte qui dit d'où vient le montant.
                    disabled={montantVerrouille(ligne.quantity, ligne.unitPrice)}
                    value={montantDeLaLigne(ligne) ?? undefined}
                    onChange={value => modifierLigne(ligne.id, { amount: (value as number | null) ?? null })}
                    {...montantSaisiProps}
                  />
                  <Button
                    aria-label={t('Retirer la ligne')}
                    icon={<DeleteOutlined />}
                    disabled={lignes.length <= 1}
                    onClick={() => retirerLigne(ligne.id)}
                  />
                </Space>
              ))}
              <Button icon={<PlusOutlined />} onClick={ajouterLigne}>
                {t('Ajouter une ligne')}
              </Button>
            </Space>

            <div style={{ marginBottom: 'var(--space-4)' }}>
              <StatCard label={t('Montant de la facture')} value={<MoneyValue value={montantFacture} />} />
            </div>

            {avecChantiers && (
              <>
                <Title level={5}>
                  <HelpSectionTitle
                    title={t('Imputations au chantier')}
                    helpId="finance.factures-fournisseurs.imputations"
                  />
                </Title>
                {/* Un seul avertissement pour toutes les lignes : chacune choisit
                son propre chantier, mais la règle est la même partout. Même
                modèle que la sortie de stock (Stock.tsx). */}
                <Text
                  type="secondary"
                  style={{ display: 'block', marginBottom: 'var(--space-3)', fontSize: 'var(--font-size-sm)' }}
                >
                  {t("Un chantier clos n'accepte plus d'imputation : la facture y serait refusée.")}
                </Text>

                {rattachementManquant && (
                  <Alert
                    type="warning"
                    showIcon
                    style={{ marginBottom: 'var(--space-3)' }}
                    message={t('Rattachement à un chantier obligatoire')}
                    description={t(
                      "{{name}} est un fournisseur de {{value}} : ajoutez au moins une imputation avant d'enregistrer la facture.",
                      {
                        name: fournisseur.name,
                        value: fournisseur.kind === 'MATERIALS' ? 'matériaux' : 'matériaux et prestation'
                      }
                    )}
                  />
                )}

                <Space orientation="vertical" size="small" style={{ width: '100%', marginBottom: 'var(--space-4)' }}>
                  {imputations.map(imputation => (
                    <Space key={imputation.id} align="start" wrap>
                      <Select
                        showSearch
                        optionFilterProp="label"
                        aria-label={t('Chantier')}
                        placeholder={t('Chantier')}
                        style={{ width: 220 }}
                        value={imputation.siteId}
                        onChange={value => modifierImputation(imputation.id, { siteId: value })}
                        options={optionsChantiers}
                      />
                      <Select
                        aria-label={t('Poste de dépense')}
                        placeholder={t('Poste')}
                        style={{ width: 200 }}
                        value={imputation.costCategoryId}
                        onChange={value => modifierImputation(imputation.id, { costCategoryId: value })}
                        showSearch
                        optionFilterProp="label"
                        options={optionsPostes}
                      />
                      <InputNumber
                        aria-label={t('Montant imputé')}
                        placeholder={t('Montant')}
                        min={0}
                        style={{ width: 180 }}
                        value={imputation.amount ?? undefined}
                        onChange={value =>
                          modifierImputation(imputation.id, { amount: (value as number | null) ?? null })
                        }
                        {...montantSaisiProps}
                      />
                      <Button
                        aria-label={t("Retirer l'imputation")}
                        icon={<DeleteOutlined />}
                        onClick={() => retirerImputation(imputation.id)}
                      />
                    </Space>
                  ))}
                  <Button icon={<PlusOutlined />} onClick={ajouterImputation}>
                    {t('Ajouter une imputation')}
                  </Button>
                </Space>
              </>
            )}

            {afficherEcart && (
              <div style={{ marginBottom: 'var(--space-4)', maxWidth: 320 }}>
                <StatCard
                  label={t('Écart de saisie')}
                  value={<MoneyValue value={ecart} signed />}
                  tone={ecart === 0 ? 'positive' : 'danger'}
                  hint={
                    ecart === 0
                      ? t('Les imputations correspondent exactement au montant de la facture.')
                      : t('La somme des imputations doit égaler le montant de la facture.')
                  }
                />
              </div>
            )}

            <Button
              type="primary"
              loading={enregistrementFacture}
              disabled={!peutEnregistrerFacture}
              onClick={enregistrerFacture}
            >
              {t('Enregistrer en brouillon')}
            </Button>
          </Card>

          <Title level={4}>
            {t('Factures de')} {fournisseur.name}
          </Title>
          <div {...helpAnchor('facture-liste')}>{tableauFactures}</div>

          <Card style={{ marginTop: 'var(--space-6)' }} {...helpAnchor('facture-reglement')}>
            <Title level={4} style={{ marginTop: 0 }}>
              <HelpSectionTitle title={t('Règlement')} helpId="finance.factures-fournisseurs.reglement" />
            </Title>

            <Space wrap size="middle" align="end" style={{ marginBottom: 'var(--space-4)', width: '100%' }}>
              <div>
                <div>
                  <label htmlFor="reglement-date">{t('Date')}</label>
                </div>
                <DatePicker
                  id="reglement-date"
                  format="DD/MM/YYYY"
                  value={dateReglement}
                  onChange={v => setDateReglement(v ?? dayjs())}
                />
              </div>
              <div style={{ minWidth: 200 }}>
                <div>
                  <label htmlFor="reglement-montant">{t('Montant du règlement')}</label>
                </div>
                <InputNumber
                  id="reglement-montant"
                  min={0}
                  style={{ width: '100%' }}
                  value={montantReglement ?? undefined}
                  onChange={value => setMontantReglement((value as number | null) ?? null)}
                  {...montantSaisiProps}
                />
              </div>
              <div style={{ minWidth: 200 }}>
                <div>
                  <label htmlFor="reglement-mode">{t('Mode de règlement')}</label>
                </div>
                <Select
                  id="reglement-mode"
                  aria-label={t('Mode de règlement')}
                  style={{ width: '100%' }}
                  placeholder={t('Choisir le mode')}
                  value={modeReglement}
                  onChange={valeur => {
                    setModeReglement(valeur as string);
                    // Le compte choisi peut ne plus convenir au nouveau mode.
                    setCompteReglement(null);
                  }}
                  showSearch
                  optionFilterProp="label"
                  options={SUPPLIER_PAYMENT_METHODS}
                />
              </div>
              <div style={{ minWidth: 240 }}>
                <div>
                  <label htmlFor="reglement-compte">{t('Compte de trésorerie')}</label>
                </div>
                <TreasuryAccountSelector
                  id="reglement-compte"
                  tenantId={tenantId}
                  paymentMethod={modeReglement as TreasuryPaymentMethod | undefined}
                  direction="out"
                  value={compteReglement}
                  onChange={setCompteReglement}
                  placeholder={t('Compte par défaut du mode')}
                />
              </div>
            </Space>

            <Title level={5}>{t('Factures à régler')}</Title>
            {facturesReglabes.length === 0 ? (
              <Text type="secondary">
                {t('Aucune facture validée pour ce fournisseur : un règlement ici sera un acompte.')}
              </Text>
            ) : (
              <Space orientation="vertical" size="small" style={{ width: '100%', marginBottom: 'var(--space-4)' }}>
                {facturesReglabes.map(f => {
                  const cochee = f.id in selection;
                  return (
                    <Space key={f.id} align="center" wrap>
                      <Checkbox checked={cochee} onChange={event => basculerFacture(f, event.target.checked)}>
                        {f.reference} — <MoneyValue value={f.amount} />
                        {/* Reste dû affiché seulement s'il diffère du montant total : une
                            facture jamais réglée n'a pas besoin qu'on le répète. */}
                        {f.remainingPayable != null && f.remainingPayable !== f.amount && (
                          <Text type="secondary">
                            {' — '}
                            {t('reste dû')}
                            {' : '}
                            <MoneyValue value={f.remainingPayable} />
                          </Text>
                        )}
                      </Checkbox>
                      {cochee && (
                        <InputNumber
                          aria-label={t('Montant affecté à {{reference}}', { reference: f.reference })}
                          min={0}
                          max={f.remainingPayable ?? f.amount}
                          style={{ width: 160 }}
                          value={selection[f.id]}
                          onChange={value => modifierAffectation(f.id, value as number | null)}
                          {...montantSaisiProps}
                        />
                      )}
                    </Space>
                  );
                })}
              </Space>
            )}

            {depassement && (
              <Alert
                type="error"
                showIcon
                style={{ marginBottom: 'var(--space-4)' }}
                message={t('La somme des factures sélectionnées dépasse le montant du règlement.')}
              />
            )}

            {!depassement && acompteSansFacture && (
              <Alert
                type="info"
                showIcon
                style={{ marginBottom: 'var(--space-4)' }}
                message={t('Ce règlement sera enregistré comme acompte')}
                description={t(
                  "Aucune facture n'est sélectionnée : le compte de ce fournisseur deviendra débiteur du montant versé. Ce n'est pas une erreur."
                )}
              />
            )}

            {!depassement && !acompteSansFacture && montant > 0 && partNonAffectee > 0 && (
              <div style={{ marginBottom: 'var(--space-4)' }}>
                <Text type="secondary">
                  {t('Part non affectée à une facture (acompte) :')} <MoneyValue value={partNonAffectee} />
                </Text>
              </div>
            )}

            <Button
              type="primary"
              loading={enregistrementReglement}
              disabled={!peutEnregistrerReglement}
              onClick={enregistrerReglement}
            >
              {t('Enregistrer le règlement')}
            </Button>

            <div style={{ marginTop: 'var(--space-6)' }}>
              <Title level={5}>{t('Règlements de {{name}}', { name: fournisseur.name })}</Title>
              {tableauReglements}
            </div>
          </Card>
        </>
      )}

      <SupplierInvoicePurchaseOrderModal
        tenantId={tenantId}
        invoice={cibleRapprochement}
        onClose={() => setCibleRapprochement(null)}
      />

      <Modal
        title={
          <HelpSectionTitle
            title={
              cibleAnnulation
                ? t('Annuler la facture {{reference}} ?', { reference: cibleAnnulation.reference })
                : t('Annuler la facture ?')
            }
            helpId="finance.factures-fournisseurs.annulation"
          />
        }
        open={Boolean(cibleAnnulation)}
        onCancel={() => setCibleAnnulation(null)}
        onOk={confirmerAnnulation}
        okText={t("Confirmer l'annulation")}
        okButtonProps={{ danger: true, disabled: !motifAnnulation.trim(), loading: annulationEnCours }}
        cancelText={t('Renoncer')}
        destroyOnHidden
      >
        <Text type="secondary">
          {t(
            "Cette opération est irréversible. Une pièce d'annulation liée sera créée ; la facture d'origine reste conservée, mais son montant ne compte plus dans le solde du fournisseur ni dans le coût du chantier."
          )}
        </Text>
        <div style={{ marginTop: 'var(--space-4)' }}>
          <label htmlFor="motif-annulation-facture">{t("Motif de l'annulation")}</label>
          <Input.TextArea
            id="motif-annulation-facture"
            rows={3}
            value={motifAnnulation}
            onChange={event => setMotifAnnulation(event.target.value)}
            placeholder={t('Ex. Erreur de saisie sur le montant')}
          />
        </div>
      </Modal>

      <Modal
        title={
          <HelpSectionTitle title={t('Annuler ce règlement ?')} helpId="finance.factures-fournisseurs.annulation" />
        }
        open={Boolean(cibleAnnulationReglement)}
        onCancel={() => setCibleAnnulationReglement(null)}
        onOk={confirmerAnnulationReglement}
        okText={t("Confirmer l'annulation")}
        okButtonProps={{
          danger: true,
          disabled: !motifAnnulationReglement.trim(),
          loading: annulationReglementEnCours
        }}
        cancelText={t('Renoncer')}
        destroyOnHidden
      >
        <Text type="secondary">
          {t(
            "Une pièce d'annulation liée sera créée. Le règlement d'origine reste conservé, mais son montant ne compte plus dans le solde du fournisseur : ce que nous lui devons remonte d'autant."
          )}
        </Text>
        <div style={{ marginTop: 'var(--space-4)' }}>
          <label htmlFor="motif-annulation-reglement">{t("Motif de l'annulation")}</label>
          <Input.TextArea
            id="motif-annulation-reglement"
            rows={3}
            value={motifAnnulationReglement}
            onChange={event => setMotifAnnulationReglement(event.target.value)}
            placeholder={t('Ex. Virement rejeté par la banque')}
          />
        </div>
      </Modal>
    </>
  );
};
