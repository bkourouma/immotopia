import React, { useState } from 'react';
import { useParams } from 'react-router-dom';
import { App, Button, Modal, Drawer, Space, Dropdown } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { PlusOutlined, DownloadOutlined, MoreOutlined } from '@ant-design/icons';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listDocuments,
  generateDocument,
  regenerateDocument,
  downloadDocument,
  updateDocumentStatus,
  RentalDocument,
  RentalDocumentStatus,
  GenerateDocumentRequest
} from '../../services/rental-service';
import { collectAllPages } from '../../utils/table-export/collect';
import { DocumentForm } from '../../components/rental/DocumentForm';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { useListSearch } from '../../hooks/useListSearch';
import { documentCriteria } from './document-search-criteria';
import type { DocumentSearchParams } from './document-search-criteria';
import { queryKey, STALE_TIME } from '../../lib/query-keys';
import { PageHeader, StateBlock, StatusTag, DataView, DataCard, useConfirmAction } from '../../components/primitives';
import { t } from '../../i18n/t';
import { HelpSectionTitle } from '../../help';
import { useMyMenuAccess } from '../../hooks/useMenuAccess';
import { localizedList, localizedRecord } from '../../i18n/localized';

import { activeLocale } from '../../i18n/format';
/**
 * Documents de location — cinquième des six écrans hybrides (§9.7).
 *
 * **Le téléchargement contournait `apiClient`.** Trente lignes de `fetch` brut
 * écrites à même le gestionnaire de clic d'une colonne : pas de délai maximal,
 * pas de rafraîchissement de session sur 401, pas de nouvelle tentative. Une
 * session expirée pendant un téléchargement affichait « Failed to download
 * document: 401 Unauthorized » au lieu de se renouveler. Le téléchargement
 * passe maintenant par le service, donc par `apiClient`.
 *
 * **L'extension était forcée à `.docx`** pour tous les documents, y compris
 * ceux rendus en PDF : le fichier arrivait avec une extension qui ne
 * correspondait pas à son contenu et ne s'ouvrait pas. Elle vient désormais de
 * l'en-tête `Content-Disposition`.
 *
 * **Deux actions en icône seule** avec un `title` HTML natif, invisible au
 * clavier et muet au lecteur d'écran. Une action nommée, le reste derrière
 * « ⋮ ». **Six colonnes derrière `scroll={{ x: 'max-content' }}`** passent à
 * cinq. Le formulaire de génération, ouvert en pleine page, devient une boîte
 * de dialogue.
 *
 * Le changement de statut passe par le menu « ⋮ », avec confirmation.
 */

interface DocumentsProps {
  /** Fourni quand l'écran est monté en onglet d'un bail. */
  leaseId?: string;
}

const TYPE_LABELS: Record<string, string> = localizedRecord(() => ({
  LEASE_CONTRACT: t('Contrat de bail'),
  LEASE_ADDENDUM: t('Avenant'),
  RENT_RECEIPT: t('Reçu de loyer'),
  RENT_QUITTANCE: t('Quittance de loyer'),
  DEPOSIT_RECEIPT: t('Reçu de dépôt'),
  STATEMENT: t('Relevé'),
  OTHER: t('Autre')
}));

const STATUS_OPTIONS = localizedList(() => [
  { value: 'DRAFT', label: t('Brouillon') },
  { value: 'FINAL', label: t('Final') },
  { value: 'VOID', label: t('Annulé') }
]);

const LIBELLES_ACTION_STATUT: Record<string, string> = localizedRecord(() => ({
  DRAFT: t('Repasser en brouillon'),
  FINAL: t('Marquer comme final'),
  VOID: t('Annuler le document')
}));

function estQuittance(doc: RentalDocument): boolean {
  return doc.type === 'RENT_RECEIPT' || doc.type === 'RENT_QUITTANCE';
}

function dateCourte(iso: string): string {
  return new Date(iso).toLocaleDateString(activeLocale());
}

export const Documents: React.FC<DocumentsProps> = ({ leaseId: propLeaseId }) => {
  const { message } = App.useApp();
  const { tenantId, leaseId: paramLeaseId } = useParams<{ tenantId: string; leaseId?: string }>();
  const leaseId = propLeaseId || paramLeaseId;
  const queryClient = useQueryClient();
  const confirmAction = useConfirmAction();
  const { isDesktop } = useBreakpoint();
  const { permissions, ready } = useMyMenuAccess(tenantId);
  const peutChangerStatut = ready && (permissions === null || permissions.has('RENTAL_DOCUMENTS_EDIT'));

  // Recherche multicritères (serveur). Préfixe `doc` quand l'écran est un onglet du bail.
  const search = useListSearch({
    criteria: documentCriteria(
      Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
      STATUS_OPTIONS
    ),
    defaultPageSize: 50,
    apiNames: { sort: false },
    ...(propLeaseId ? { paramPrefix: 'doc', ariaLabel: t('Rechercher dans les documents') } : {})
  });
  const [formulaireOuvert, setFormulaireOuvert] = useState(false);
  const [telechargementEnCours, setTelechargementEnCours] = useState<string | null>(null);

  const {
    data,
    isPending,
    isFetching,
    error: erreurRequete,
    refetch
  } = useQuery({
    queryKey: queryKey('documents', tenantId, { ...search.apiParams, leaseId: leaseId ?? '' }),
    queryFn: () => listDocuments(tenantId as string, { leaseId, ...search.apiParams } as DocumentSearchParams),
    enabled: Boolean(tenantId),
    staleTime: STALE_TIME.list,
    placeholderData: keepPreviousData
  });

  const documents = data?.data ?? [];
  const total = data?.pagination?.total ?? 0;

  const rafraichir = () => queryClient.invalidateQueries({ queryKey: ['documents', tenantId] });

  const handleGenerate = async (donnees: GenerateDocumentRequest) => {
    if (!tenantId) return;
    // Les erreurs remontent au formulaire, qui les affiche lui-même.
    try {
      await generateDocument(tenantId, donnees);
    } catch (err: any) {
      // 409 : un contrat existe déjà pour ce bail. On propose de le régénérer.
      const existant = err?.response?.status === 409 ? err.response.data?.data?.existingDocumentId : undefined;
      if (existant) {
        setFormulaireOuvert(false);
        proposerRegeneration(existant);
        return;
      }
      throw err;
    }
    setFormulaireOuvert(false);
    await rafraichir();
    message.success(t('Document généré.'));
  };

  const proposerRegeneration = (documentId: string) => {
    if (!tenantId) return;
    confirmAction({
      title: t('Un contrat existe déjà pour ce bail'),
      description: t(
        'Voulez-vous le régénérer à partir des données actuelles du bail ? La version précédente est remplacée.'
      ),
      okText: t('Régénérer'),
      onConfirm: async () => {
        try {
          await regenerateDocument(tenantId, documentId);
          await rafraichir();
          message.success(t('Document régénéré.'));
        } catch (err: any) {
          message.error(err?.response?.data?.message || t('La régénération a échoué.'));
        }
      }
    });
  };

  const handleRegenerate = (doc: RentalDocument) => {
    if (!tenantId) return;
    confirmAction({
      title: t('Régénérer ce document ?'),
      description: t(
        'Le document {{document_number}} sera reconstruit à partir des données actuelles du bail. La version précédente est remplacée.',
        { document_number: doc.document_number }
      ),
      okText: t('Régénérer'),
      onConfirm: async () => {
        try {
          await regenerateDocument(tenantId, doc.id);
          await rafraichir();
          message.success(t('Document régénéré.'));
        } catch (err: any) {
          message.error(err?.response?.data?.message || t('La régénération a échoué.'));
        }
      }
    });
  };

  const demanderStatut = (doc: RentalDocument, statut: RentalDocumentStatus) => {
    if (!tenantId) return;
    const numero = doc.document_number;
    const consequences: string[] = [];
    if (statut === 'VOID' && estQuittance(doc)) {
      consequences.push(t('Une quittance annulée ne peut pas redevenir valide.'));
    }
    if (statut !== 'FINAL' && doc.type === 'LEASE_CONTRACT') {
      consequences.push(t('Toute demande de signature en cours sur ce bail sera annulée.'));
    }
    confirmAction({
      title: t('Passer le document {{numero}} au statut « {{statut}} » ?', {
        numero,
        statut: STATUS_OPTIONS.find(o => o.value === statut)?.label ?? statut
      }),
      description: consequences.join(' ') || undefined,
      okText: t('Confirmer'),
      danger: statut === 'VOID',
      onConfirm: async () => {
        try {
          await updateDocumentStatus(tenantId, doc.id, statut);
          await rafraichir();
          message.success(t('Statut du document mis à jour.'));
        } catch (err: any) {
          message.error(err?.response?.data?.message || t('Le changement de statut a échoué.'));
        }
      }
    });
  };

  const handleDownload = async (doc: RentalDocument) => {
    if (!tenantId) return;
    setTelechargementEnCours(doc.id);
    try {
      const { blob, filename } = await downloadDocument(tenantId, doc.id, doc.document_number || 'document');
      const url = window.URL.createObjectURL(blob);
      const lien = window.document.createElement('a');
      lien.href = url;
      lien.download = filename;
      window.document.body.appendChild(lien);
      lien.click();
      // L'URL d'objet est révoquée APRÈS le retrait du lien : l'inverse laisse
      // au navigateur une référence vers une URL déjà libérée.
      window.document.body.removeChild(lien);
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      message.error(err?.response?.data?.message || t('Le téléchargement a échoué.'));
    } finally {
      setTelechargementEnCours(null);
    }
  };

  if (!tenantId) {
    return <StateBlock variant="empty" title={t('Aucune agence sélectionnée')} />;
  }

  const actionsStatut = (doc: RentalDocument) => {
    // Une quittance annulée ne redevient jamais valide (règle de l'API).
    if (!peutChangerStatut || (doc.status === 'VOID' && estQuittance(doc))) return [];
    return STATUS_OPTIONS.filter(o => o.value !== doc.status).map(o => ({
      key: `statut-${o.value}`,
      label: LIBELLES_ACTION_STATUT[o.value],
      danger: o.value === 'VOID',
      onClick: () => demanderStatut(doc, o.value as RentalDocumentStatus)
    }));
  };

  const actionsSecondaires = (doc: RentalDocument) => [
    { key: 'regen', label: t('Régénérer à partir des données actuelles'), onClick: () => handleRegenerate(doc) },
    ...actionsStatut(doc)
  ];

  const colonnes: ColumnsType<RentalDocument> = [
    {
      title: t('Document'),
      key: 'document',
      exportValue: doc => (doc.title ? `${doc.document_number} — ${doc.title}` : doc.document_number),
      render: (_, doc) => (
        <>
          <div style={{ fontWeight: 600 }}>{doc.document_number}</div>
          {/* Le titre rejoint le numéro plutôt que d'occuper sa propre
              colonne : les deux nomment le même document, et le titre est
              souvent vide. */}
          {doc.title && (
            <div style={{ color: 'var(--text-secondary)', fontSize: 'var(--font-size-sm)' }}>{doc.title}</div>
          )}
        </>
      )
    },
    { title: t('Type'), key: 'type', render: (_, doc) => TYPE_LABELS[doc.type] || doc.type },
    { title: t('Émis le'), key: 'emis', render: (_, doc) => dateCourte(doc.issued_at) },
    { title: t('Statut'), key: 'statut', render: (_, doc) => <StatusTag status={doc.status} /> },
    {
      title: t('Actions'),
      key: 'actions',
      align: 'end',
      render: (_, doc) => (
        <Space>
          <Button
            icon={<DownloadOutlined />}
            loading={telechargementEnCours === doc.id}
            // Aucun fichier (brouillon sans rendu) ou document annulé : l'API le dit, le bouton se tait.
            disabled={doc.downloadable === false}
            onClick={() => handleDownload(doc)}
          >
            {t('Télécharger')}
          </Button>
          <Dropdown menu={{ items: actionsSecondaires(doc) }} trigger={['click']} placement="bottomRight">
            {/* Nom accessible explicite : le numéro du document distingue ce
                menu des autres de la liste. */}
            <Button
              icon={<MoreOutlined />}
              aria-label={t('Autres actions pour {{document_number}}', { document_number: doc.document_number })}
            />
          </Dropdown>
        </Space>
      )
    }
  ];

  const formulaire = (
    <DocumentForm
      tenantId={tenantId}
      leaseId={leaseId}
      onSubmit={handleGenerate}
      onCancel={() => setFormulaireOuvert(false)}
    />
  );

  return (
    <>
      <PageHeader
        helpId="locatif.documents.liste"
        title={t('Documents')}
        subtitle={total > 0 ? `${total} document${total > 1 ? 's' : ''}` : undefined}
        primaryAction={{
          label: t('Générer un document'),
          icon: <PlusOutlined />,
          onClick: () => setFormulaireOuvert(true)
        }}
      />

      <DataView<RentalDocument>
        helpId="locatif.documents.tableau"
        // Export de TOUS les documents, avec les mêmes filtres que la liste affichée.
        export={{
          filename: t('Documents de location'),
          fetchAll: () =>
            collectAllPages<RentalDocument>(async (page, limit) => {
              const reponse = await listDocuments(tenantId, {
                leaseId,
                ...search.filterParams,
                page,
                limit
              } as DocumentSearchParams);
              return { items: reponse.data ?? [], total: reponse.pagination?.total ?? 0 };
            })
        }}
        items={documents}
        total={total}
        search={search.searchProps}
        {...search.dataViewProps}
        loading={isPending}
        isReloading={isFetching && !isPending}
        error={erreurRequete ? t('Impossible de charger les documents.') : null}
        errorCause={erreurRequete}
        onRetry={() => refetch()}
        emptyDescription={
          leaseId
            ? t('Aucun document pour ce bail. Générez-en un depuis l’action ci-dessus.')
            : t('Aucun document enregistré.')
        }
        emptyAction={{ label: t('Générer un document'), onClick: () => setFormulaireOuvert(true) }}
        columns={colonnes}
        rowKey={doc => doc.id}
        aria-label={t('Documents de location')}
        renderCard={doc => (
          <DataCard
            title={doc.document_number}
            aria-label={t('Document {{document_number}}', { document_number: doc.document_number })}
            subtitle={doc.title || TYPE_LABELS[doc.type] || doc.type}
            status={<StatusTag status={doc.status} />}
            fields={[
              { label: t('Type'), value: TYPE_LABELS[doc.type] || doc.type },
              { label: t('Émis le'), value: dateCourte(doc.issued_at) }
            ]}
            primaryAction={
              doc.downloadable === false
                ? undefined
                : {
                    label: t('Télécharger'),
                    icon: <DownloadOutlined />,
                    loading: telechargementEnCours === doc.id,
                    onClick: () => handleDownload(doc)
                  }
            }
            secondaryActions={actionsSecondaires(doc)}
          />
        )}
      />

      {/* Modale au-dessus de 992 px, feuille pleine hauteur en dessous (§10.1) :
          le formulaire de génération dépasse trois champs. */}
      {isDesktop ? (
        <Modal
          open={formulaireOuvert}
          title={<HelpSectionTitle title={t('Générer un document')} helpId="locatif.documents.generer" />}
          onCancel={() => setFormulaireOuvert(false)}
          footer={null}
          width={720}
          destroyOnHidden
        >
          {formulaire}
        </Modal>
      ) : (
        <Drawer
          open={formulaireOuvert}
          title={<HelpSectionTitle title={t('Générer un document')} helpId="locatif.documents.generer" />}
          onClose={() => setFormulaireOuvert(false)}
          placement="bottom"
          height="92%"
          destroyOnHidden
        >
          {formulaire}
        </Drawer>
      )}
    </>
  );
};
