import React, { useMemo } from 'react';
import { Button, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useAssistantTranslation } from '../../../i18n/useAssistantTranslation';
import type { ArtifactCell, CopilotArtifact } from '../../../types/copilot';
import { Link } from 'react-router-dom';
import { artifactInternalLink, compareCells, formatArtifactCell } from '../../../utils/copilot-artifact';
import { knownEnumLabel } from '../copilot-labels';

type TableArtifact = Extract<CopilotArtifact, { kind: 'table' }>;
type Row = Record<string, ArtifactCell>;

const ROW_KEY = '\u0000row';

export const ArtifactTable: React.FC<{
  artifact: TableArtifact;
  /** Demande la suite d'une liste paginée, à partir de cette ligne. Absent : l'utilisateur ne peut pas écrire. */
  onShowMore?(from: number): void;
}> = ({ artifact, onShowMore }) => {
  const { t, locale } = useAssistantTranslation();
  const columns = useMemo<ColumnsType<Row>>(
    () =>
      artifact.columns.map(col => ({
        key: col.key,
        title: col.label,
        dataIndex: col.key,
        // Alignement logique : `end` suit le sens d'écriture (arabe compris).
        align: col.type === 'number' || col.type === 'currency' ? 'end' : 'start',
        sorter: (a: Row, b: Row) => compareCells(a[col.key] ?? null, b[col.key] ?? null, locale),
        sortDirections: ['ascend', 'descend'],
        // L'infobulle de tri recouvrait le bouton « Télécharger » juste après un clic de tri.
        showSorterTooltip: false,
        // `<bdi>` : en arabe, un texte latin ou un signe en début de cellule (« -5 Villa ») ne se retourne pas.
        render: (value: ArtifactCell, row: Row) => {
          const isText = !col.type || col.type === 'text';
          const label = isText && typeof value === 'string' ? knownEnumLabel(value, t, col.key) : null;
          const href = col.linkKey ? artifactInternalLink(row[col.linkKey]) : undefined;
          const content = <bdi>{label ?? formatArtifactCell(value ?? null, col.type, locale, col.period)}</bdi>;
          return href ? <Link to={href}>{content}</Link> : content;
        }
      })),
    [artifact.columns, locale, t]
  );

  const dataSource = useMemo(() => artifact.rows.map((r, i) => ({ ...r, [ROW_KEY]: i })), [artifact.rows]);

  const page = artifact.page;
  const lastRow = page ? page.offset + artifact.rows.length : 0;
  const noteStyle = { display: 'block', marginBlockStart: 8 } as const;

  return (
    <div>
      <Table<Row>
        size="small"
        rowKey={ROW_KEY}
        columns={columns}
        dataSource={dataSource}
        pagination={artifact.rows.length > 50 ? { pageSize: 50, showSizeChanger: false } : false}
        summary={
          artifact.totals
            ? () => (
                <Table.Summary.Row>
                  {artifact.columns.map((column, index) => (
                    <Table.Summary.Cell key={column.key} index={index}>
                      <Typography.Text
                        strong
                        style={{
                          display: 'block',
                          textAlign: column.type === 'number' || column.type === 'currency' ? 'end' : 'start'
                        }}
                      >
                        <bdi>
                          {formatArtifactCell(
                            artifact.totals?.[column.key] ?? null,
                            column.type,
                            locale,
                            column.period
                          )}
                        </bdi>
                      </Typography.Text>
                    </Table.Summary.Cell>
                  ))}
                </Table.Summary.Row>
              )
            : undefined
        }
        scroll={{ x: 'max-content', y: 'max(240px, calc(100dvh - 380px))' }}
        aria-label={artifact.title}
      />
      {page && artifact.rows.length > 0 ? (
        <Typography.Text type="secondary" style={noteStyle}>
          {t('Lignes {{from}} à {{to}} sur {{total}}.', { from: page.offset + 1, to: lastRow, total: page.total })}
          {lastRow < page.total && !onShowMore && ` ${t('Demandez la suite pour afficher les lignes suivantes.')}`}
          {lastRow < page.total && onShowMore && (
            <Button style={{ marginInlineStart: 8 }} onClick={() => onShowMore(lastRow + 1)}>
              {t('Afficher la suite')}
            </Button>
          )}
        </Typography.Text>
      ) : (
        artifact.truncated && (
          <Typography.Text type="secondary" style={noteStyle}>
            {t('Résultat tronqué : seules les premières lignes sont affichées.')}
          </Typography.Text>
        )
      )}
    </div>
  );
};

export default ArtifactTable;
