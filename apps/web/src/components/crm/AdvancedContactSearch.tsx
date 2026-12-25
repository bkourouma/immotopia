import React, { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import { App, Input, Button, Tag, Modal } from 'antd';
import { listTags } from '../../services/crm-service';
import { listMembers } from '../../services/membership-service';
import { getAllCommunes } from '../../services/geographic-service';
import { FilterOutlined, SaveOutlined, FolderOpenOutlined, DownloadOutlined } from '@ant-design/icons';
import contactSearchService, {
  type ContactSearchFilters,
  type ContactSearchResultItem
} from '../../services/contact-search.service';
import { ContactSearchResults } from './ContactSearchResults';
import { FilterBuilder } from './FilterBuilder';
import { SavedSearchesList } from './SavedSearchesList';
import { describeFilter, type FilterReferences } from './contact-search-filter-labels';
import { t } from '../../i18n/t';
import { writeErrorMessage } from '../../utils/error-handler';
import { collectAllPages } from '../../utils/table-export/collect';
import { ListSearch } from '../primitives/ListSearch';
import { HelpButton, HelpSectionTitle } from '../../help';

interface AdvancedContactSearchProps {
  onSelectContacts?: (contacts: ContactSearchResultItem[]) => void;
  mode?: 'select' | 'view';
  multiSelect?: boolean;
}

function countActiveFilters(filters: Partial<ContactSearchFilters>): number {
  return Object.entries(filters).filter(([key, value]) => {
    if (value === undefined || value === null) return false;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'string') return value.trim() !== '';
    return true;
  }).length;
}

export function AdvancedContactSearch({
  onSelectContacts,
  mode = 'view',
  multiSelect = true
}: AdvancedContactSearchProps) {
  const { message } = App.useApp();

  const { tenantId } = useParams<{ tenantId: string }>();
  const [filters, setFilters] = useState<Partial<ContactSearchFilters>>({});
  const [results, setResults] = useState<{
    contacts: ContactSearchResultItem[];
    pagination: { total: number; page: number; limit: number; totalPages: number };
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedContacts, setSelectedContacts] = useState<ContactSearchResultItem[]>([]);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saving, setSaving] = useState(false);
  const [references, setReferences] = useState<FilterReferences>({ communes: [], tags: [], users: [] });
  const searchSequence = useRef(0);

  const activeCount = countActiveFilters(filters);
  const advancedCount = countActiveFilters({ ...filters, searchQuery: undefined });

  // Recherche initiale à l'ouverture pour afficher les contacts
  useEffect(() => {
    if (tenantId) {
      runSearch(1, 50);
    }
  }, [tenantId]);

  // Communes, tags et collaborateurs : chargés une fois, pour le formulaire de filtres
  // et pour nommer les puces de filtres actifs (jamais d'identifiant brut).
  useEffect(() => {
    if (!tenantId) return;
    listTags(tenantId)
      .then(r => setReferences(prev => ({ ...prev, tags: r.data || [] })))
      .catch(() => {});
    listMembers(tenantId)
      .then(r =>
        setReferences(prev => ({
          ...prev,
          users: (r.data?.members || []).map(m => ({
            id: m.userId,
            fullName: m.user?.fullName ?? m.user?.email ?? null
          }))
        }))
      )
      .catch(() => {});
    getAllCommunes()
      .then(list =>
        setReferences(prev => ({
          ...prev,
          communes: list.map(c => ({ id: c.communeId, name: c.displayName || c.commune }))
        }))
      )
      .catch(() => {});
  }, [tenantId]);

  const runSearch = async (page = 1, limit = 50, searchFilters: Partial<ContactSearchFilters> = filters) => {
    if (!tenantId) return;
    const sequence = ++searchSequence.current;
    setLoading(true);
    try {
      const data = await contactSearchService.search(tenantId, {
        ...searchFilters,
        page,
        limit
      });
      const contacts = Array.isArray(data?.contacts) ? data.contacts : [];
      const pagination = data?.pagination ?? { total: 0, page: 1, limit: 50, totalPages: 0 };
      if (sequence === searchSequence.current) setResults({ contacts, pagination });
    } catch {
      if (sequence === searchSequence.current) message.error(t('Recherche impossible'));
    } finally {
      if (sequence === searchSequence.current) setLoading(false);
    }
  };

  const applyFilters = (next: Partial<ContactSearchFilters>) => {
    setFilters(next);
    runSearch(1, results?.pagination.limit ?? 50, next);
  };

  const handleApplyFilters = (newFilters: ContactSearchFilters) => {
    setFilterModalOpen(false);
    applyFilters(newFilters);
  };

  const handleUseSavedSearch = async (searchId: string) => {
    if (!tenantId) return;
    const sequence = ++searchSequence.current;
    setLoading(true);
    try {
      const data = await contactSearchService.useSavedSearch(tenantId, searchId);
      const contacts = Array.isArray(data?.contacts) ? data.contacts : [];
      const pagination = data?.pagination ?? { total: 0, page: 1, limit: 50, totalPages: 0 };
      if (sequence === searchSequence.current) {
        setResults({ contacts, pagination });
        setFilters(data?.appliedFilters || {});
        setSavedModalOpen(false);
      }
    } catch {
      if (sequence === searchSequence.current) message.error(t('Impossible de charger la recherche'));
    } finally {
      if (sequence === searchSequence.current) setLoading(false);
    }
  };

  const openSaveModal = () => {
    setSaveName('');
    setSaveModalOpen(true);
  };

  const handleSaveSearch = async () => {
    if (!tenantId || !saveName.trim()) return;
    setSaving(true);
    try {
      await contactSearchService.saveSearch(tenantId, {
        name: saveName.trim(),
        filters: filters as ContactSearchFilters,
        scope: 'PERSONAL'
      });
      message.success(t('Recherche sauvegardée'));
      setSaveModalOpen(false);
    } catch (err) {
      message.error(
        writeErrorMessage(
          err,
          t('Sauvegarde impossible'),
          t("Vous n'avez pas les droits nécessaires pour sauvegarder une recherche.")
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    if (!tenantId) return;
    try {
      const blob = await contactSearchService.exportSearch(tenantId, filters as ContactSearchFilters);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `contacts-${Date.now()}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      message.success(t('Export terminé'));
    } catch {
      message.error(t('Export impossible'));
    }
  };

  const removeFilter = (key: string) => {
    const next = { ...filters };
    delete next[key as keyof ContactSearchFilters];
    applyFilters(next);
  };

  const handlePageChange = (page: number, limit: number) => {
    runSearch(page, limit);
  };

  const handleConfirmSelection = () => {
    onSelectContacts?.(selectedContacts);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <ListSearch
        criteria={[
          {
            key: 'searchQuery',
            type: 'text',
            label: t('Recherche rapide (nom, email, téléphone...)'),
            placeholder: t('Recherche rapide (nom, email, téléphone...)')
          }
        ]}
        values={{ searchQuery: filters.searchQuery }}
        onChange={next =>
          applyFilters({ ...filters, searchQuery: typeof next.searchQuery === 'string' ? next.searchQuery : undefined })
        }
        onClear={() => applyFilters({})}
        activeCount={activeCount}
        resultCount={loading ? undefined : results?.pagination.total}
        aria-label={t('Rechercher')}
        extra={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button icon={<FilterOutlined />} onClick={() => setFilterModalOpen(true)}>
              {t('Filtres avancés')}
              {advancedCount > 0 && <Tag style={{ marginInlineStart: 4 }}>{advancedCount}</Tag>}
            </Button>
            <Button icon={<FolderOpenOutlined />} onClick={() => setSavedModalOpen(true)}>
              {t('Recherches sauvegardées')}
            </Button>
            <HelpButton helpId="commercial.contacts.recherche-avancee" />
          </div>
        }
      />

      {advancedCount > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          {Object.entries(filters).map(([key, value]) => {
            if (key === 'searchQuery') return null;
            if (value === undefined || value === null || (Array.isArray(value) && value.length === 0)) return null;
            const text = describeFilter(key, value, references);
            if (!text) return null;
            return (
              <Tag key={key} closable onClose={() => removeFilter(key)}>
                {text}
              </Tag>
            );
          })}
        </div>
      )}

      {results && (
        <>
          <div
            style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}
          >
            <span style={{ color: '#666' }}>
              {mode === 'select' && selectedContacts.length > 0
                ? t('· {{length}} sélectionné(s)', { length: selectedContacts.length })
                : null}
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              {activeCount > 0 && (
                <Button size="small" icon={<SaveOutlined />} onClick={openSaveModal}>
                  {t('Sauvegarder')}
                </Button>
              )}
              <Button size="small" icon={<DownloadOutlined />} onClick={handleExport}>
                {t('Exporter CSV')}
              </Button>
            </div>
          </div>

          <ContactSearchResults
            contacts={results.contacts}
            exportFetchAll={() =>
              collectAllPages<ContactSearchResultItem>(async (page, limit) => {
                const data = await contactSearchService.search(tenantId!, { ...filters, page, limit });
                return { items: data?.contacts ?? [], total: data?.pagination?.total ?? 0 };
              })
            }
            selectedContacts={selectedContacts}
            onSelectionChange={
              mode === 'select'
                ? selectedRows => {
                    const pageIds = new Set(results.contacts.map(c => c.id));
                    setSelectedContacts(prev => prev.filter(c => !pageIds.has(c.id)).concat(selectedRows));
                  }
                : undefined
            }
            mode={mode}
            multiSelect={multiSelect}
            loading={loading}
            pagination={results.pagination}
            onPageChange={handlePageChange}
          />

          {mode === 'select' && selectedContacts.length > 0 && (
            <div
              style={{
                padding: 16,
                background: '#fafafa',
                borderRadius: 8,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 8,
                justifyContent: 'space-between',
                alignItems: 'center'
              }}
            >
              <span style={{ fontWeight: 500 }}>
                {selectedContacts.length} {t('contact(s) sélectionné(s)')}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button onClick={() => setSelectedContacts([])}>{t('Annuler')}</Button>
                <Button type="primary" onClick={handleConfirmSelection}>
                  {t('Confirmer la sélection')}
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <Modal
        title={<HelpSectionTitle title={t('Filtres avancés')} helpId="commercial.contacts.recherche-avancee.filtres" />}
        open={filterModalOpen}
        onCancel={() => setFilterModalOpen(false)}
        footer={null}
        width={640}
        destroyOnClose
      >
        <FilterBuilder
          initialFilters={filters}
          onApply={handleApplyFilters}
          onCancel={() => setFilterModalOpen(false)}
          references={references}
          tenantId={tenantId}
        />
      </Modal>

      <Modal
        title={t('Sauvegarder la recherche')}
        open={saveModalOpen}
        onCancel={() => setSaveModalOpen(false)}
        onOk={handleSaveSearch}
        okText={t('Sauvegarder')}
        cancelText={t('Annuler')}
        okButtonProps={{ disabled: !saveName.trim(), loading: saving }}
        destroyOnClose
      >
        <Input
          autoFocus
          placeholder={t('Nom de la recherche')}
          value={saveName}
          maxLength={100}
          onChange={e => setSaveName(e.target.value)}
          onPressEnter={handleSaveSearch}
        />
      </Modal>

      <Modal
        title={
          <HelpSectionTitle
            title={t('Recherches sauvegardées')}
            helpId="commercial.contacts.recherche-avancee.enregistrees"
          />
        }
        open={savedModalOpen}
        onCancel={() => setSavedModalOpen(false)}
        footer={null}
        width={520}
        destroyOnClose
      >
        <SavedSearchesList onSelectSearch={handleUseSavedSearch} onClose={() => setSavedModalOpen(false)} />
      </Modal>
    </div>
  );
}
