import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { App, Button, Card, Col, Descriptions, Row, Space, Tag, Typography } from 'antd';
import { StateBlock } from '../primitives';
import { CheckCircleOutlined, EyeOutlined, PlusOutlined, SearchOutlined, StarFilled } from '@ant-design/icons';
import { Property } from '../../types/property-types';
import { addPropertyToShortlist, matchPropertiesForDeal } from '../../services/property-service';
import { t } from '../../i18n/t';
import { writeErrorMessage } from '../../utils/error-handler';

import { activeLocale } from '../../i18n/format';
import { DealShortlist } from './DealShortlist';
const { Text, Title, Paragraph } = Typography;

interface PropertyMatchResult {
  propertyId: string;
  matchScore: number;
  property: Property;
  explanationText: string;
  explanation: {
    budgetScore: number;
    locationScore: number;
    sizeScore: number;
    featuresScore: number;
    priceCoherenceScore: number;
    reasons: string[];
  };
}

interface PropertyMatchingProps {
  dealId: string;
  tenantId: string;
  onPropertyAdded?: () => void;
}

function formatPrice(price?: number, currency?: string, propertyType?: string): string {
  if (!price) return propertyType === 'IMMEUBLE' ? '' : t('Prix sur demande');
  return `${new Intl.NumberFormat(activeLocale()).format(price)} ${currency || 'XOF'}`;
}

function getScoreTagColor(score: number): string {
  if (score >= 80) return 'success';
  if (score >= 60) return 'gold';
  if (score >= 40) return 'orange';
  return 'error';
}

function toPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export const PropertyMatching: React.FC<PropertyMatchingProps> = ({ dealId, tenantId, onPropertyAdded }) => {
  const { message } = App.useApp();

  const navigate = useNavigate();
  const [matches, setMatches] = useState<PropertyMatchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);
  const [shortlistedProperties, setShortlistedProperties] = useState<Set<string>>(new Set());
  const [shortlistVersion, setShortlistVersion] = useState(0);

  const handleMatch = async () => {
    setLoading(true);
    setMatchError(null);
    try {
      const results = await matchPropertiesForDeal(tenantId, dealId);
      setMatches(results as PropertyMatchResult[]);
      setSearched(true);
      if (!results.length) {
        message.info(t('Aucune correspondance trouvée'));
      }
    } catch (error: any) {
      console.error('Error matching properties:', error);
      const text = writeErrorMessage(
        error,
        t('Erreur lors de la recherche de correspondances'),
        t("Vous n'avez pas les droits nécessaires pour lancer le matching.")
      );
      setMatchError(text);
      message.error(text);
    } finally {
      setLoading(false);
    }
  };

  const handleAddToShortlist = async (propertyId: string, matchScore: number, explanation: unknown) => {
    if (addingId) return;
    setAddingId(propertyId);
    try {
      await addPropertyToShortlist(tenantId, dealId, propertyId, matchScore, explanation);
      setShortlistedProperties(previous => new Set([...previous, propertyId]));
      message.success(t('Propriété ajoutée à la shortlist'));
      setShortlistVersion(version => version + 1);
      if (onPropertyAdded) onPropertyAdded();
    } catch (error: any) {
      console.error('Error adding to shortlist:', error);
      message.error(
        writeErrorMessage(
          error,
          t("Erreur lors de l'ajout à la shortlist"),
          t("Vous n'avez pas les droits nécessaires pour modifier la shortlist.")
        )
      );
    } finally {
      setAddingId(null);
    }
  };

  return (
    <Space direction="vertical" size="large" style={{ width: '100%' }}>
      <Card>
        <Row gutter={[16, 16]} justify="space-between" align="middle">
          <Col flex="auto">
            <Title level={5} style={{ margin: 0 }}>
              {t('Recherche de correspondances')}
            </Title>
            <Text type="secondary">
              {t('Trouvez automatiquement les propriétés correspondant aux critères de cette affaire.')}
            </Text>
          </Col>
          <Col>
            <Button type="primary" icon={<SearchOutlined />} loading={loading} onClick={handleMatch}>
              {t('Rechercher des correspondances')}
            </Button>
          </Col>
        </Row>
      </Card>

      <DealShortlist
        tenantId={tenantId}
        dealId={dealId}
        refreshKey={shortlistVersion}
        onLoaded={ids => setShortlistedProperties(new Set(ids))}
      />

      {matches.length > 0 ? (
        <Space direction="vertical" size="middle" style={{ width: '100%' }}>
          <Title level={5} style={{ margin: 0 }}>
            {matches.length > 1
              ? t('{{count}} correspondances trouvées', { count: matches.length })
              : t('{{count}} correspondance trouvée', { count: matches.length })}
          </Title>

          {matches.map(match => (
            <Card key={match.propertyId}>
              <Space direction="vertical" size="middle" style={{ width: '100%' }}>
                <Space wrap>
                  <Title level={5} style={{ margin: 0 }}>
                    {match.property.title}
                  </Title>
                  <Tag color={getScoreTagColor(match.matchScore)} icon={<StarFilled />}>
                    {Math.round(match.matchScore)}
                    {t('% de correspondance')}
                  </Tag>
                </Space>

                <Descriptions
                  size="small"
                  column={{ xs: 1, md: 2, lg: 4 }}
                  items={
                    [
                      {
                        key: 'price',
                        label: t('Prix'),
                        children: formatPrice(
                          match.property.price,
                          match.property.currency,
                          match.property.propertyType
                        )
                      },
                      match.property.surfaceArea
                        ? {
                            key: 'surface',
                            label: t('Surface'),
                            children: `${match.property.surfaceArea} m²`
                          }
                        : null,
                      match.property.rooms
                        ? {
                            key: 'rooms',
                            label: t('Pièces'),
                            children: match.property.rooms
                          }
                        : null,
                      match.property.locationZone
                        ? {
                            key: 'zone',
                            label: t('Zone'),
                            children: match.property.locationZone
                          }
                        : null
                    ].filter(Boolean) as any
                  }
                />

                <Card size="small" type="inner" title={t('Détails de correspondance')}>
                  <Paragraph style={{ marginBottom: 12 }}>{match.explanationText}</Paragraph>
                  <Row gutter={[12, 12]}>
                    <Col xs={12} md={8} lg={4}>
                      <Text type="secondary">{t('Budget')}</Text>
                      <div>
                        <Text strong>{toPercent(match.explanation.budgetScore)}</Text>
                      </div>
                    </Col>
                    <Col xs={12} md={8} lg={4}>
                      <Text type="secondary">{t('Localisation')}</Text>
                      <div>
                        <Text strong>{toPercent(match.explanation.locationScore)}</Text>
                      </div>
                    </Col>
                    <Col xs={12} md={8} lg={4}>
                      <Text type="secondary">{t('Taille')}</Text>
                      <div>
                        <Text strong>{toPercent(match.explanation.sizeScore)}</Text>
                      </div>
                    </Col>
                    <Col xs={12} md={8} lg={4}>
                      <Text type="secondary">{t('Caractéristiques')}</Text>
                      <div>
                        <Text strong>{toPercent(match.explanation.featuresScore)}</Text>
                      </div>
                    </Col>
                    <Col xs={12} md={8} lg={4}>
                      <Text type="secondary">{t('Cohérence prix')}</Text>
                      <div>
                        <Text strong>{toPercent(match.explanation.priceCoherenceScore)}</Text>
                      </div>
                    </Col>
                  </Row>
                </Card>

                <Space wrap>
                  <Button
                    icon={<EyeOutlined />}
                    onClick={() => navigate(`/tenant/${tenantId}/properties/${match.propertyId}`)}
                  >
                    {t('Voir les détails')}
                  </Button>

                  {shortlistedProperties.has(match.propertyId) ? (
                    <Button icon={<CheckCircleOutlined />} disabled>
                      {t('Ajouté à la shortlist')}
                    </Button>
                  ) : (
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      loading={addingId === match.propertyId}
                      disabled={addingId !== null}
                      onClick={() => handleAddToShortlist(match.propertyId, match.matchScore, match.explanation)}
                    >
                      {t('Ajouter à la shortlist')}
                    </Button>
                  )}
                </Space>
              </Space>
            </Card>
          ))}
        </Space>
      ) : null}

      {matchError && matches.length === 0 ? (
        <Card>
          <StateBlock
            variant="error"
            title={t('Recherche impossible')}
            description={matchError}
            actions={[{ label: t('Réessayer'), onClick: () => void handleMatch(), primary: true }]}
          />
        </Card>
      ) : matches.length === 0 && !loading ? (
        <Card>
          <StateBlock
            variant="empty"
            title={searched ? t('Aucune correspondance trouvée') : t('Aucune recherche lancée')}
            description={
              searched
                ? t(
                    'Aucun bien ne correspond aux critères de cette affaire. Élargissez le budget ou la zone, puis relancez.'
                  )
                : t('Lancez une recherche pour proposer des propriétés.')
            }
            actions={[{ label: t('Rechercher des correspondances'), onClick: () => void handleMatch(), primary: true }]}
          />
        </Card>
      ) : null}
    </Space>
  );
};
