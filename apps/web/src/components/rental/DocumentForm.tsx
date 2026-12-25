import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { App, Form, Input, Select, Button, Row, Col, Alert, Space } from 'antd';
import {
  GenerateDocumentRequest,
  RentalDocumentType,
  RentalInstallment,
  listInstallments
} from '../../services/rental-service';
import apiClient from '../../utils/api-client';
import { t as translate } from '../../i18n/t';

const { TextArea } = Input;

interface DocumentTemplate {
  id: string;
  name: string;
  doc_type: string;
  status: string;
  is_default: boolean;
}

interface TemplateAvailability {
  available: boolean;
  source: 'TENANT' | 'GLOBAL' | null;
  templateName: string | null;
}

interface DocumentFormProps {
  tenantId: string;
  leaseId?: string;
  installmentId?: string;
  paymentId?: string;
  onSubmit: (data: GenerateDocumentRequest) => Promise<void>;
  onCancel?: () => void;
  loading?: boolean;
}

export const DocumentForm: React.FC<DocumentFormProps> = ({
  tenantId,
  leaseId,
  installmentId,
  paymentId,
  onSubmit,
  onCancel,
  loading = false
}) => {
  const { message } = App.useApp();

  const [form] = Form.useForm();
  const documentType = Form.useWatch('type', form) || RentalDocumentType.LEASE_CONTRACT;
  const [templates, setTemplates] = useState<DocumentTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [availability, setAvailability] = useState<TemplateAvailability | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Map RentalDocumentType to DocumentType
  const getDocTypeForTemplate = (type: RentalDocumentType): string => {
    const map: Record<RentalDocumentType, string> = {
      LEASE_CONTRACT: 'LEASE_HABITATION',
      LEASE_ADDENDUM: 'LEASE_HABITATION',
      RENT_RECEIPT: 'RENT_RECEIPT',
      RENT_QUITTANCE: 'RENT_RECEIPT',
      DEPOSIT_RECEIPT: 'RENT_RECEIPT',
      STATEMENT: 'RENT_STATEMENT',
      OTHER: 'RENT_RECEIPT'
    };
    return map[type] || 'RENT_RECEIPT';
  };

  // Quittance : échéances du bail déjà (partiellement) payées, pour choisir celle que couvre la quittance.
  // Sans choix, l'API prend le dernier paiement encaissé du bail.
  const [paidInstallments, setPaidInstallments] = useState<RentalInstallment[]>([]);
  const chooseReceiptInstallment = documentType === RentalDocumentType.RENT_RECEIPT && !!leaseId && !installmentId;

  useEffect(() => {
    if (!chooseReceiptInstallment || !leaseId) return;
    let cancelled = false;
    listInstallments(tenantId, { leaseId, limit: 200 })
      .then(response => {
        if (cancelled) return;
        const rows = (response?.data || []).filter(row => Number(row.amount_paid) > 0);
        rows.sort((a, b) => b.period_year - a.period_year || b.period_month - a.period_month);
        setPaidInstallments(rows);
      })
      .catch(() => {
        if (!cancelled) setPaidInstallments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tenantId, leaseId, chooseReceiptInstallment]);

  // Load templates when document type changes
  useEffect(() => {
    if (tenantId && documentType) {
      loadTemplates();
      loadAvailability();
    }
  }, [tenantId, documentType, leaseId]);

  // Un modèle utilisable existe-t-il (fiche ET fichier) ? Évite de ne le découvrir qu'au clic sur Générer.
  const loadAvailability = async () => {
    setAvailability(null);
    try {
      const params: Record<string, string> = {
        docType:
          documentType === RentalDocumentType.LEASE_CONTRACT ? 'LEASE_CONTRACT' : getDocTypeForTemplate(documentType)
      };
      if (documentType === RentalDocumentType.LEASE_CONTRACT && leaseId) params.sourceKey = leaseId;
      const response = await apiClient.get(`/tenants/${tenantId}/documents/templates/availability`, { params });
      const data = response.data?.data;
      if (response.data?.success && data && typeof data.available === 'boolean') {
        setAvailability(data);
      }
    } catch (err) {
      // Vérification indicative : la génération reste tentée et renvoie son propre message.
      console.error('Error checking template availability', err);
    }
  };

  const loadTemplates = async () => {
    try {
      setLoadingTemplates(true);
      const docType = getDocTypeForTemplate(documentType);
      const response = await apiClient.get(`/tenants/${tenantId}/documents/templates?docType=${docType}&status=ACTIVE`);

      if (response.data.success) {
        const availableTemplates = response.data.data || [];
        setTemplates(availableTemplates);

        // Auto-select default template if available
        const defaultTemplate = availableTemplates.find((t: DocumentTemplate) => t.is_default);
        if (defaultTemplate) {
          form.setFieldsValue({ templateId: defaultTemplate.id });
        }
      }
    } catch (err) {
      console.error('Error loading templates', err);
      setTemplates([]);
    } finally {
      setLoadingTemplates(false);
    }
  };

  const handleSubmit = async (values: any) => {
    setIsSubmitting(true);
    try {
      const submitData: GenerateDocumentRequest & { templateId?: string } = {
        type: values.type,
        leaseId: leaseId || undefined,
        installmentId:
          installmentId ||
          (values.type === RentalDocumentType.RENT_RECEIPT ? values.receiptInstallmentId : undefined) ||
          undefined,
        paymentId: paymentId || undefined,
        title: values.title || undefined,
        description: values.description || undefined,
        templateId: values.templateId || undefined,
        ...(values.type === RentalDocumentType.STATEMENT
          ? { startDate: values.startDate, endDate: values.endDate }
          : {})
      };

      await onSubmit(submitData);
    } catch (error: any) {
      if (error.response?.data?.message) {
        const errorMsg = error.response.data.message;
        setErrors({ submit: errorMsg });
        message.error(errorMsg);
      } else {
        const errorMsg = translate('Une erreur est survenue lors de la génération du document');
        setErrors({ submit: errorMsg });
        message.error(errorMsg);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Form
      form={form}
      layout="vertical"
      onFinish={handleSubmit}
      initialValues={{
        type: RentalDocumentType.LEASE_CONTRACT
      }}
    >
      {errors.submit && (
        <Alert
          message={translate('Erreur')}
          description={errors.submit}
          type="error"
          showIcon
          closable
          style={{ marginBottom: 24 }}
        />
      )}

      <Row gutter={16}>
        <Col xs={24} md={12}>
          <Form.Item
            label={translate('Type de document')}
            name="type"
            required
            rules={[{ required: true, message: translate('Le type de document est requis') }]}
          >
            <Select showSearch optionFilterProp="children">
              <Select.Option value={RentalDocumentType.LEASE_CONTRACT}>{translate('Contrat de bail')}</Select.Option>
              <Select.Option value={RentalDocumentType.RENT_RECEIPT}>{translate('Quittance de loyer')}</Select.Option>
              <Select.Option value={RentalDocumentType.STATEMENT}>{translate('Relevé')}</Select.Option>
            </Select>
          </Form.Item>
        </Col>

        {chooseReceiptInstallment && (
          <Col xs={24} md={12}>
            <Form.Item
              label={translate('Échéance couverte (optionnel)')}
              name="receiptInstallmentId"
              extra={translate('Sans choix, la quittance porte sur le dernier paiement encaissé du bail.')}
            >
              <Select
                allowClear
                placeholder={translate('Dernier paiement encaissé')}
                notFoundContent={translate('Aucune échéance payée pour ce bail')}
                options={paidInstallments.map(row => ({
                  value: row.id,
                  label: `${String(row.period_month).padStart(2, '0')}/${row.period_year} · ${
                    row.status === 'PAID' ? translate('Payé') : translate('Partiellement payé')
                  }`
                }))}
              />
            </Form.Item>
          </Col>
        )}

        {documentType === RentalDocumentType.STATEMENT && (
          <>
            <Col xs={24} md={12}>
              <Form.Item
                label={translate('Début de la période')}
                name="startDate"
                rules={[{ required: true, message: translate('La date de début est requise') }]}
              >
                <Input type="date" />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                label={translate('Fin de la période')}
                name="endDate"
                dependencies={['startDate']}
                rules={[
                  { required: true, message: translate('La date de fin est requise') },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      const debut = getFieldValue('startDate');
                      if (!value || !debut || value >= debut) return Promise.resolve();
                      return Promise.reject(
                        new Error(translate('La date de fin doit être postérieure ou égale à la date de début'))
                      );
                    }
                  })
                ]}
              >
                <Input type="date" />
              </Form.Item>
            </Col>
          </>
        )}

        <Col xs={24} md={12}>
          <Form.Item label={translate('Titre (optionnel)')} name="title">
            <Input placeholder={translate('Titre du document')} />
          </Form.Item>
        </Col>

        <Col xs={24} md={12}>
          <Form.Item
            label={translate('Template (optionnel)')}
            name="templateId"
            help={
              templates.length === 0 && !loadingTemplates && availability?.available && availability.source === 'GLOBAL'
                ? translate('Le modèle par défaut de la plateforme sera utilisé : {{name}}', {
                    name: availability.templateName ?? ''
                  })
                : undefined
            }
          >
            <Select
              showSearch
              optionFilterProp="children"
              placeholder={
                loadingTemplates
                  ? 'Chargement...'
                  : templates.length === 0
                    ? translate('Aucun template disponible')
                    : translate('Sélectionner un template')
              }
              disabled={loadingTemplates || templates.length === 0}
              loading={loadingTemplates}
            >
              {templates.map(template => (
                <Select.Option key={template.id} value={template.id}>
                  {template.name} {template.is_default && translate('(Par défaut)')}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
        </Col>

        <Col xs={24}>
          <Form.Item label={translate('Description (optionnel)')} name="description">
            <TextArea rows={3} placeholder={translate('Description du document')} />
          </Form.Item>
        </Col>
      </Row>

      {availability?.available === false && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message={translate('Aucun modèle utilisable pour ce type de document')}
          description={
            <>
              {translate(
                "Importez un modèle dans Documents → Modèles de documents, ou demandez à l'administrateur de la plateforme de restaurer les modèles par défaut."
              )}{' '}
              <Link to={`/tenant/${tenantId}/documents/templates`}>{translate('Gérer les modèles de documents')}</Link>
            </>
          }
        />
      )}

      <Form.Item>
        <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
          {onCancel && (
            <Button onClick={onCancel} disabled={isSubmitting || loading}>
              {translate('Annuler')}
            </Button>
          )}
          <Button
            type="primary"
            htmlType="submit"
            loading={isSubmitting || loading}
            disabled={availability?.available === false}
          >
            {translate('Générer le document')}
          </Button>
        </Space>
      </Form.Item>
    </Form>
  );
};
