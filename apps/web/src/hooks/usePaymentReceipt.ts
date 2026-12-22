import { useCallback, useRef, useState } from 'react';
import { App } from 'antd';
import { downloadDocument, generatePaymentReceipt, type PaymentReceiptSummary } from '../services/rental-service';
import { saveBlob } from '../utils/save-blob';
import { useMyMenuAccess } from './useMenuAccess';
import { writeErrorMessage } from '../utils/error-handler';
import { t } from '../i18n/t';

/** Ce que l'action « quittance » a besoin de savoir d'un paiement. */
export interface ReceiptPayment {
  id: string;
  status: string;
  lease_id?: string | null;
  /**
   * Quittance valide du paiement. `undefined` : la réponse ne la donne pas (paiement
   * imbriqué dans une échéance) ; `null` : le paiement n'en a pas.
   */
  receipt?: PaymentReceiptSummary | null;
}

/** `download` : la quittance existe, on la retélécharge. `generate` : on la crée puis on la télécharge. */
export type ReceiptAction = 'download' | 'generate' | null;

/**
 * Action « quittance » d'un paiement de loyer : droits, appel de l'API, téléchargement, messages.
 *
 * - paiement avec `receipt` : téléchargement direct (droit `RENTAL_DOCUMENTS_VIEW` ou `RENTAL_DOCUMENTS_GENERATE`) ;
 * - paiement « Réussi » lié à un bail, sans `receipt` : génération (idempotente côté API) puis téléchargement,
 *   droit `RENTAL_DOCUMENTS_GENERATE` ;
 * - sinon rien : `actionFor` renvoie `null`.
 *
 * `onChanged` est appelé quand l'état du serveur a changé (une quittance a été créée) : l'écran recharge ses données.
 */
export function usePaymentReceipt(tenantId: string | undefined, onChanged?: () => void) {
  const { message } = App.useApp();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  // Avant `ready`, `permissions === null` ne veut encore rien dire : aucune action tant que la lecture n'est pas arrivée.
  const peutGenerer = ready && (permissions === null || permissions.has('RENTAL_DOCUMENTS_GENERATE'));
  const peutTelecharger = ready && (permissions === null || peutGenerer || permissions.has('RENTAL_DOCUMENTS_VIEW'));
  const [enCours, setEnCours] = useState<string | null>(null);
  // Le state ne suffit pas contre un double clic : deux clics dans le même rendu lisent la même valeur.
  const verrou = useRef(false);

  const actionFor = useCallback(
    (paiement: ReceiptPayment): ReceiptAction => {
      if (paiement.receipt) return peutTelecharger ? 'download' : null;
      if (paiement.status === 'SUCCESS' && paiement.lease_id && peutGenerer) return 'generate';
      return null;
    },
    [peutGenerer, peutTelecharger]
  );

  const telecharger = async (documentId: string, numero: string | null | undefined) => {
    if (!tenantId) return;
    const { blob, filename } = await downloadDocument(tenantId, documentId, numero || 'quittance');
    saveBlob(blob, filename);
  };

  const run = useCallback(
    async (paiement: ReceiptPayment) => {
      if (!tenantId || verrou.current) return;
      const action = actionFor(paiement);
      if (!action) return;
      verrou.current = true;
      setEnCours(paiement.id);
      let aGenere = false;
      try {
        if (action === 'download' && paiement.receipt) {
          await telecharger(paiement.receipt.id, paiement.receipt.document_number);
        } else {
          const reponse = await generatePaymentReceipt(tenantId, paiement.id);
          const document = reponse.data;
          aGenere = reponse.created;
          const numero = document.document_number;
          message.success(
            reponse.created
              ? numero
                ? t('Quittance {{numero}} générée.', { numero })
                : t('Quittance générée.')
              : numero
                ? t('Quittance {{numero}} déjà générée : téléchargement.', { numero })
                : t('Quittance déjà générée : téléchargement.')
          );
          try {
            await telecharger(document.id, document.document_number);
          } catch {
            // La quittance existe : seul le fichier n'est pas arrivé. On le dit, sans parler d'échec de la génération.
            message.error(
              t(
                'La quittance est créée, mais son téléchargement a échoué. Utilisez le bouton « Télécharger la quittance » pour la récupérer.'
              )
            );
          }
        }
      } catch (err: unknown) {
        // Le message de l'API (« paiement non réussi », « aucun modèle de quittance »…) dit quoi faire.
        message.error(
          writeErrorMessage(
            err,
            t('La quittance est indisponible pour le moment.'),
            // Télécharger une quittance existante n'est pas « générer » : deux textes déjà au catalogue.
            action === 'download'
              ? t('Accès refusé : droit manquant pour cette action')
              : t("Vous n'avez pas le droit de générer ce document.")
          )
        );
      } finally {
        verrou.current = false;
        setEnCours(null);
        if (aGenere) onChanged?.();
      }
    },
    // `telecharger` ne dépend que de `tenantId`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tenantId, actionFor, message, onChanged]
  );

  return { actionFor, run, enCours };
}

/** Ce que renvoie le hook : une seule lecture des droits par écran, partagée entre les lignes. */
export type PaymentReceiptController = ReturnType<typeof usePaymentReceipt>;
