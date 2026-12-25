import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Card, Tag, Space, Row, Col, Typography, Descriptions, Empty, Tabs, List, Statistic, Image } from 'antd';
import {
  HomeOutlined,
  DollarOutlined,
  FileTextOutlined,
  ToolOutlined,
  CalendarOutlined,
  PictureOutlined
} from '@ant-design/icons';
import { ownerPortalService } from '../../services/ownerPortalService';
import { ListSearch, PageHeader, SkeletonDetail, StateBlock } from '../../components/primitives';
import { useLocalListSearch } from '../../utils/list-search';
import type { SearchCriterion } from '../../utils/list-search';
import { t } from '../../i18n/t';
import { HelpSectionTitle } from '../../help';
import { localizedRecord } from '../../i18n/localized';

import { activeLocale, formatFcfa } from '../../i18n/format';
import { fileUrl } from '../../config/api';
import { documentTypeLabel } from './owner-patrimoine-labels';
const { Title, Text } = Typography;
const { TabPane } = Tabs;

interface PropertyDetailsData {
  property: {
    id: string;
    address: string;
    title: string;
    propertyType: string;
    status: string;
    transactionModes: string[];
    description: string;
    media: Array<{
      id: string;
      fileUrl: string;
      fileName: string;
      mediaType: string;
      isPrimary: boolean;
    }>;
    /** Description seulement : aucun chemin ni URL de stockage (fichiers privés). */
    documents: Array<{
      id: string;
      fileName: string;
      documentType: string;
      expirationDate?: string | null;
    }>;
  };
  currentLease?: {
    id: string;
    start_date: string;
    end_date: string | null;
    rent_amount: number;
    service_charge_amount: number;
    status: string;
    primaryRenter: {
      user: {
        fullName: string;
        email: string;
      };
    };
    coRenters: Array<{
      user: {
        fullName: string;
        email: string;
      };
    }>;
  } | null;
  leaseHistory: Array<{
    id: string;
    start_date: string;
    end_date: string | null;
    rent_amount: number;
    status: string;
    primaryRenter: {
      user: {
        fullName: string;
        email: string;
      };
    };
  }>;
  revenueStats: {
    totalReceived: number;
    currentMonth: number;
    averageMonthly: number;
  };
  maintenanceHistory: Array<{
    id: string;
    title: string;
    category: string;
    priority: string;
    status: string;
    created_at: string;
  }>;
}

const formatCurrency = (amount: number) => {
  return formatFcfa(amount);
};

const formatDate = (dateString: string) => {
  const date = new Date(dateString);
  return date.toLocaleDateString(activeLocale(), {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
};

const propertyTypeLabels: Record<string, string> = localizedRecord(() => ({
  APPARTEMENT: t('Appartement'),
  MAISON_VILLA: t('Maison/Villa'),
  STUDIO: t('Studio'),
  DUPLEX_TRIPLEX: t('Duplex/Triplex'),
  CHAMBRE_COLOCATION: t('Chambre en colocation'),
  BUREAU: t('Bureau'),
  BOUTIQUE_COMMERCIAL: t('Boutique/Commercial'),
  ENTREPOT_INDUSTRIEL: t('Entrepôt/Industriel'),
  TERRAIN: t('Terrain'),
  IMMEUBLE: t('Immeuble'),
  PARKING_BOX: t('Parking/Box'),
  LOT_PROGRAMME_NEUF: t('Lot programme neuf')
}));

const propertyStatusLabels: Record<string, string> = localizedRecord(() => ({
  DRAFT: t('Brouillon'),
  UNDER_REVIEW: t("En cours d'examen"),
  AVAILABLE: t('Disponible'),
  RESERVED: t('Réservé'),
  UNDER_OFFER: t('Sous offre'),
  RENTED: t('Loué'),
  SOLD: t('Vendu'),
  ARCHIVED: t('Archivé')
}));

const translatePropertyType = (value: string) => propertyTypeLabels[value] || value;

const translatePropertyStatus = (value: string) => propertyStatusLabels[value] || value;

const transactionModeLabels: Record<string, string> = localizedRecord(() => ({
  SALE: t('Vente'),
  RENTAL: t('Location'),
  SHORT_TERM: t('Location courte durée')
}));

const translateTransactionMode = (value: string) => transactionModeLabels[value] || value;

/** Libellé français d'un statut de bail (jamais le code brut à l'écran). */
const leaseStatusLabel = (status: string): string => {
  const labels: Record<string, string> = {
    ACTIVE: t('Actif'),
    ENDED: t('Terminé'),
    SUSPENDED: t('Suspendu'),
    CANCELED: t('Annulé'),
    DRAFT: t('Brouillon')
  };
  return labels[status] || status;
};

const ONGLETS_BIEN = ['info', 'lease', 'history', 'revenue', 'maintenance', 'media'];

type LeaseHistoryItem = PropertyDetailsData['leaseHistory'][number];
type MaintenanceItem = PropertyDetailsData['maintenanceHistory'][number];

// Stables : déclarés HORS des composants (le filtrage local reste mémoïsé).
const TEXTE_BAUX = [(lease: LeaseHistoryItem) => lease.primaryRenter.user.fullName];
const TEXTE_TICKETS = [
  (ticket: MaintenanceItem) => ticket.title,
  (ticket: MaintenanceItem) => ticket.category,
  (ticket: MaintenanceItem) => ticket.status
];

type PropertyFiles = Pick<PropertyDetailsData['property'], 'media' | 'documents'>;

/**
 * Seuls les médias d'annonce (publics) et les liens externes sont ouverts. Tout
 * autre chemin `/uploads` est privé : il n'est ni affiché ni mis en lien.
 */
const PUBLIC_MEDIA = /^\/?uploads\/properties\/(?!agency-logos\/)[^/]+\/[^/]+$/i;

function publicMediaUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  return PUBLIC_MEDIA.test(path) && !path.includes('..') ? fileUrl(path) : null;
}

/**
 * Photos et vidéos du bien, puis la liste des documents. Les documents d'un bien
 * sont privés et aucune route du portail ne les sert : description seulement.
 */
function PropertyFilesTab({ media = [], documents = [] }: Partial<PropertyFiles>) {
  const visibles = media.flatMap(item => {
    const url = publicMediaUrl(item.fileUrl);
    return url ? [{ ...item, url }] : [];
  });
  const photos = visibles.filter(item => item.mediaType === 'PHOTO');
  const autres = visibles.filter(item => item.mediaType !== 'PHOTO');
  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Card title={t('Photos et vidéos')}>
        {visibles.length === 0 && <Empty description={t('Aucune photo ni vidéo')} />}
        {photos.length > 0 && (
          <Image.PreviewGroup>
            <Space wrap>
              {photos.map(photo => (
                <Image
                  key={photo.id}
                  src={photo.url}
                  alt={photo.fileName}
                  width={160}
                  height={120}
                  style={{ objectFit: 'cover' }}
                />
              ))}
            </Space>
          </Image.PreviewGroup>
        )}
        {autres.length > 0 && (
          <List
            dataSource={autres}
            renderItem={item => (
              <List.Item>
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  {item.fileName}
                </a>
              </List.Item>
            )}
          />
        )}
      </Card>
      <Card title={t('Documents du bien')}>
        {documents.length > 0 ? (
          <>
            <Text type="secondary">
              {t("Ces documents ne sont pas téléchargeables depuis le portail. Demandez-les à l'agence.")}
            </Text>
            <List
              pagination={{ pageSize: 20, hideOnSinglePage: true }}
              dataSource={documents}
              renderItem={doc => (
                <List.Item>
                  <List.Item.Meta
                    title={doc.fileName}
                    description={
                      <>
                        {documentTypeLabel(doc.documentType)}
                        {doc.expirationDate ? ` · ${t('Expire le')} ${formatDate(doc.expirationDate)}` : ''}
                      </>
                    }
                  />
                </List.Item>
              )}
            />
          </>
        ) : (
          <Empty description={t('Aucun document')} />
        )}
      </Card>
    </Space>
  );
}

/** Historique des baux : borné par rien côté API, donc barre locale (préfixe `bx`). */
function LeaseHistoryList({ leases }: { leases: LeaseHistoryItem[] }) {
  const criteria: SearchCriterion[] = [
    { key: 'q', type: 'text', label: t('Rechercher'), placeholder: t('Locataire…') }
  ];
  const local = useLocalListSearch<LeaseHistoryItem>(leases, { paramPrefix: 'bx', criteria, text: TEXTE_BAUX });
  return (
    <>
      <ListSearch {...local.searchProps} aria-label={t("Rechercher dans l'historique des baux")} />
      {local.total > 0 ? (
        <List
          pagination={{
            current: local.page,
            pageSize: local.pageSize,
            total: local.total,
            onChange: local.dataViewProps.onPageChange,
            showSizeChanger: true,
            hideOnSinglePage: true
          }}
          dataSource={local.pageItems}
          renderItem={lease => (
            <List.Item>
              <List.Item.Meta
                title={
                  <Space>
                    <Text strong>{lease.primaryRenter.user.fullName}</Text>
                    <Tag color="default">{t('Terminé')}</Tag>
                  </Space>
                }
                description={
                  <Space direction="vertical" size={0}>
                    <Text type="secondary">
                      {t('Du')} {formatDate(lease.start_date)} {t('au')}{' '}
                      {lease.end_date ? formatDate(lease.end_date) : 'N/A'}
                    </Text>
                    <Text type="secondary">
                      {t('Loyer :')} {formatCurrency(Number(lease.rent_amount))} {t('/ mois')}
                    </Text>
                  </Space>
                }
              />
            </List.Item>
          )}
        />
      ) : (
        <StateBlock
          variant="no-results"
          actions={[{ label: t('Effacer les critères'), onClick: local.clear, primary: true }]}
        />
      )}
    </>
  );
}

/** Historique de maintenance : barre locale (préfixe `mnt`). */
function MaintenanceList({ tickets }: { tickets: MaintenanceItem[] }) {
  const criteria: SearchCriterion[] = [
    { key: 'q', type: 'text', label: t('Rechercher'), placeholder: t('Titre, catégorie, statut…') }
  ];
  const local = useLocalListSearch<MaintenanceItem>(tickets, { paramPrefix: 'mnt', criteria, text: TEXTE_TICKETS });
  return (
    <>
      <ListSearch {...local.searchProps} aria-label={t("Rechercher dans l'historique de maintenance")} />
      {local.total > 0 ? (
        <List
          pagination={{
            current: local.page,
            pageSize: local.pageSize,
            total: local.total,
            onChange: local.dataViewProps.onPageChange,
            showSizeChanger: true,
            hideOnSinglePage: true
          }}
          dataSource={local.pageItems}
          renderItem={ticket => (
            <List.Item>
              <List.Item.Meta
                title={
                  <Space>
                    <Text strong>{ticket.title}</Text>
                    <Tag color={ticket.status === 'RESOLVED' ? 'success' : 'processing'}>{ticket.status}</Tag>
                  </Space>
                }
                description={
                  <Space direction="vertical" size={0}>
                    <Text type="secondary">
                      {t('Catégorie:')} {ticket.category}
                    </Text>
                    <Text type="secondary">
                      {t('Priorité:')} {ticket.priority}
                    </Text>
                    <Text type="secondary">
                      {t('Créé le:')} {formatDate(ticket.created_at)}
                    </Text>
                  </Space>
                }
              />
            </List.Item>
          )}
        />
      ) : (
        <StateBlock
          variant="no-results"
          actions={[{ label: t('Effacer les critères'), onClick: local.clear, primary: true }]}
        />
      )}
    </>
  );
}

export default function PropertyDetails() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const ongletParam = searchParams.get('tab');
  const ongletActif = ongletParam && ONGLETS_BIEN.includes(ongletParam) ? ongletParam : 'info';
  const changerOnglet = (cle: string) =>
    setSearchParams(
      precedent => {
        const suivant = new URLSearchParams(precedent);
        suivant.set('tab', cle);
        return suivant;
      },
      { replace: true }
    );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PropertyDetailsData | null>(null);

  useEffect(() => {
    if (id) {
      loadPropertyDetails();
    }
  }, [id]);

  const loadPropertyDetails = async () => {
    if (!id) return;

    try {
      setLoading(true);
      setError(null);
      const response = await ownerPortalService.getPropertyDetails(id);
      if (response.data?.success && response.data?.data) {
        setData(response.data.data);
      } else {
        setError(t('Erreur lors du chargement des détails'));
      }
    } catch (err: any) {
      setError(err.response?.data?.message || t('Erreur lors du chargement des détails'));
    } finally {
      setLoading(false);
    }
  };

  const propertiesCrumb = { label: t('Mes propriétés'), to: '/owner/properties' };

  if (loading && !data) {
    return (
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <PageHeader title={t('Propriété')} breadcrumbs={[propertiesCrumb, { label: t('Détail') }]} />
        <SkeletonDetail aria-label={t('Chargement des détails')} />
      </Space>
    );
  }

  if (error || !data) {
    return (
      <Space direction="vertical" size="large" style={{ width: '100%' }}>
        <PageHeader title={t('Propriété')} breadcrumbs={[propertiesCrumb, { label: t('Détail') }]} />
        <StateBlock
          variant="error"
          title={t('Impossible de charger cette propriété')}
          description={error ?? undefined}
          actions={[
            { label: t('Réessayer'), onClick: () => void loadPropertyDetails(), primary: true },
            { label: t('Retour à la liste'), onClick: () => navigate('/owner/properties') }
          ]}
        />
      </Space>
    );
  }

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <PageHeader
        title={data.property.title}
        subtitle={data.property.address}
        breadcrumbs={[propertiesCrumb, { label: t('Détail') }]}
      />

      <Tabs activeKey={ongletActif} onChange={changerOnglet} destroyOnHidden>
        {/* T048: Property Information Section */}
        <TabPane
          tab={
            <>
              <HomeOutlined /> {t('Informations')}
            </>
          }
          key="info"
        >
          <Card
            title={
              <HelpSectionTitle
                title={t('Informations de la propriété')}
                helpId="portails.proprietaire.bien-detail.informations"
              />
            }
          >
            <Descriptions column={{ xs: 1, sm: 2 }} bordered>
              <Descriptions.Item label={t('Adresse')}>{data.property.address}</Descriptions.Item>
              <Descriptions.Item label={t('Type')}>
                {translatePropertyType(data.property.propertyType)}
              </Descriptions.Item>
              <Descriptions.Item label={t('Statut')}>
                <Tag color={data.property.status === 'RENTED' ? 'success' : 'default'}>
                  {translatePropertyStatus(data.property.status)}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label={t('Modes de transaction')}>
                {data.property.transactionModes.map(mode => (
                  <Tag key={mode}>{translateTransactionMode(mode)}</Tag>
                ))}
              </Descriptions.Item>
              <Descriptions.Item label={t('Description')} span={2}>
                {data.property.description}
              </Descriptions.Item>
            </Descriptions>
          </Card>
        </TabPane>

        {/* T049: Current Lease Section */}
        <TabPane
          tab={
            <>
              <FileTextOutlined /> {t('Bail actif')}
            </>
          }
          key="lease"
        >
          {data.currentLease ? (
            <Card
              title={<HelpSectionTitle title={t('Bail actif')} helpId="portails.proprietaire.bien-detail.bail-actif" />}
            >
              <Descriptions column={{ xs: 1, sm: 2 }} bordered>
                <Descriptions.Item label={t('Locataire principal')}>
                  {data.currentLease.primaryRenter.user.fullName}
                </Descriptions.Item>
                <Descriptions.Item label={t('Email')}>{data.currentLease.primaryRenter.user.email}</Descriptions.Item>
                <Descriptions.Item label={t('Date de début')}>
                  {formatDate(data.currentLease.start_date)}
                </Descriptions.Item>
                <Descriptions.Item label={t('Date de fin')}>
                  {data.currentLease.end_date ? formatDate(data.currentLease.end_date) : t('Non définie')}
                </Descriptions.Item>
                <Descriptions.Item label={t('Loyer mensuel')}>
                  {formatCurrency(Number(data.currentLease.rent_amount))}
                </Descriptions.Item>
                <Descriptions.Item label={t('Charges')}>
                  {formatCurrency(Number(data.currentLease.service_charge_amount))}
                </Descriptions.Item>
                <Descriptions.Item label={t('Statut')}>
                  <Tag color={data.currentLease.status === 'ACTIVE' ? 'success' : 'default'}>
                    {leaseStatusLabel(data.currentLease.status)}
                  </Tag>
                </Descriptions.Item>
              </Descriptions>

              {data.currentLease.coRenters.length > 0 && (
                <div style={{ marginTop: 24 }}>
                  <Title level={4}>{t('Co-locataires')}</Title>
                  <List
                    pagination={{ pageSize: 20, hideOnSinglePage: true }}
                    dataSource={data.currentLease.coRenters}
                    renderItem={coRenter => (
                      <List.Item>
                        <List.Item.Meta title={coRenter.user.fullName} description={coRenter.user.email} />
                      </List.Item>
                    )}
                  />
                </div>
              )}
            </Card>
          ) : (
            <Empty description={t('Aucun bail actif')} />
          )}
        </TabPane>

        {/* T050: Lease History Section */}
        <TabPane
          tab={
            <>
              <CalendarOutlined /> {t('Historique des baux')}
            </>
          }
          key="history"
        >
          {data.leaseHistory.length > 0 ? (
            <Card
              title={
                <HelpSectionTitle
                  title={t('Historique des baux')}
                  helpId="portails.proprietaire.bien-detail.historique-baux"
                />
              }
            >
              <LeaseHistoryList leases={data.leaseHistory} />
            </Card>
          ) : (
            <Empty description={t('Aucun historique de bail')} />
          )}
        </TabPane>

        {/* T051: Revenue Statistics Section */}
        <TabPane
          tab={
            <>
              <DollarOutlined /> {t('Statistiques de revenus')}
            </>
          }
          key="revenue"
        >
          <Card
            title={
              <HelpSectionTitle
                title={t('Statistiques de revenus')}
                helpId="portails.proprietaire.bien-detail.revenus"
              />
            }
          >
            <Row gutter={[16, 16]}>
              <Col xs={24} sm={12} lg={8}>
                <Statistic
                  title={t('Total reçu')}
                  value={formatCurrency(data.revenueStats.totalReceived)}
                  prefix={<DollarOutlined />}
                />
              </Col>
              <Col xs={24} sm={12} lg={8}>
                <Statistic
                  title={t('Ce mois')}
                  value={formatCurrency(data.revenueStats.currentMonth)}
                  prefix={<DollarOutlined />}
                />
              </Col>
              <Col xs={24} sm={12} lg={8}>
                <Statistic
                  title={t('Moyenne mensuelle')}
                  value={formatCurrency(data.revenueStats.averageMonthly)}
                  prefix={<DollarOutlined />}
                />
              </Col>
            </Row>
          </Card>
        </TabPane>

        {/* T052: Maintenance History Section */}
        <TabPane
          tab={
            <>
              <ToolOutlined /> {t('Historique maintenance')}
            </>
          }
          key="maintenance"
        >
          {data.maintenanceHistory.length > 0 ? (
            <Card
              title={
                <HelpSectionTitle
                  title={t('Historique de maintenance')}
                  helpId="portails.proprietaire.bien-detail.maintenance"
                />
              }
            >
              <MaintenanceList tickets={data.maintenanceHistory} />
            </Card>
          ) : (
            <Empty description={t('Aucun ticket de maintenance')} />
          )}
        </TabPane>

        <TabPane
          tab={
            <>
              <PictureOutlined /> {t('Photos et documents')}
            </>
          }
          key="media"
        >
          <PropertyFilesTab media={data.property.media} documents={data.property.documents} />
        </TabPane>
      </Tabs>
    </Space>
  );
}
