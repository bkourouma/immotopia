import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Table, Pagination, Spin, Row, Col, Typography } from 'antd';
import type { ColumnsType, TablePaginationConfig } from 'antd/es/table';
import type { SorterResult } from 'antd/es/table/interface';
import { useBreakpoint } from '../../hooks/useBreakpoint';
import { StateBlock } from './StateBlock';
import { SkeletonList, SkeletonTable } from './Skeleton';
import { ContexteMontants, deviseParDefaut } from './MoneyValue';
import type { Sort } from '../../hooks/useListParams';
import { ExportMenu, type ExportFetchAllResult } from './ExportMenu';
import { t } from '../../i18n/t';
import { AccessDenied } from './AccessDenied';
import { isPermissionDenied } from '../../utils/error-handler';
import type { ListSearchBinding } from '../../utils/list-search/types';
import { ListSearch } from './ListSearch';
import { useTableHelp, withColumnHelp } from '../../help/column-help';

/**
 * `<DataView>` — une liste, dans les deux représentations (§5.1, §6, §10.1).
 *
 * Tableau au-dessus de 992 px, cartes en dessous. Le choix n'est pas laissé à
 * l'écran : `renderCard` est **obligatoire**. C'est ce qui fait tenir le critère
 * de sortie du Lot 2 — « aucun `<Table>` sans stratégie carte/colonnes
 * prioritaires sur les 23 écrans » — par construction plutôt que par
 * vigilance. Un écran qui oublie la version mobile ne compile pas.
 *
 * Trois autres propriétés sont posées ici, une fois, plutôt que réinventées
 * vingt-trois fois :
 *
 * **Les états sont distingués.** « Aucune donnée » et « aucun résultat pour ces
 * filtres » ne sont pas le même écran : le premier invite à créer, le second à
 * élargir la recherche. Le dépôt affichait un `<Empty>` identique dans les deux
 * cas, ce qui laissait croire à un portefeuille vide alors qu'un filtre était
 * resté posé.
 *
 * **Le rechargement ne renvoie pas au squelette.** Changer de page ou revenir
 * sur l'onglet garde la donnée affichée et la grise. Repasser par le squelette
 * fait sauter la mise en page et perdre le fil de lecture.
 *
 * **La pagination est serveur.** `total` vient de l'API, jamais de
 * `items.length`. C'est exactement le défaut du §8.4 : `Properties.tsx`
 * filtrait la page reçue tout en affichant le compteur du serveur, si bien que
 * la liste et son compteur se contredisaient.
 *
 * **L'export est de série.** Un bouton « Exporter » (Excel, CSV, PDF) se pose
 * au-dessus de la liste, à l'extrémité de fin, dans les deux dispositions —
 * dès qu'il y a au moins une ligne. Sans rien déclarer, il exporte la page
 * affichée, nommée d'après `aria-label`. Une liste paginée par le serveur
 * passe `export={{ filename, fetchAll }}` pour exporter TOUTES les lignes
 * (voir `collectAllPages`) ; `export={false}` le retire. En disposition `grid`
 * il n'y a pas de colonnes : il faut alors `export.columns`. Détail :
 * `utils/table-export/` et `ExportMenu`.
 */

/** Réglage de l'export d'un `<DataView>`. */
export interface DataViewExport<T> {
  /** Base du nom de fichier. Défaut : `aria-label`. */
  filename?: string;
  /** Titre du document. Défaut : `aria-label`. */
  title?: string;
  /** Récupère TOUTES les lignes ; sans lui, seule la page affichée est exportée. */
  fetchAll?: () => Promise<ExportFetchAllResult<T>>;
  /** `true` impose le PDF, `false` le retire (défaut : jusqu'à 12 colonnes). */
  pdf?: boolean;
  /** Colonnes exportées, si elles diffèrent de `columns` — obligatoires en `grid`. */
  columns?: ColumnsType<T>;
}

interface DataViewBase<T> {
  /** La page courante, telle que l'API l'a rendue. Jamais filtrée ici. */
  items: T[];
  /** Nombre total d'enregistrements côté serveur. Jamais `items.length`. */
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number, pageSize: number) => void;

  /**
   * `false` quand l'API ne pagine pas et renvoie tout d'un bloc.
   *
   * Certains points d'entrée ignorent `page` et `limit` — les pénalités, par
   * exemple. Afficher une barre de pagination y ferait croire à des pages qui
   * n'existent pas. L'écran concerné le déclare ici, au lieu de le faire
   * deviner en posant `pageSize` égal au total : une coïncidence de chiffres
   * se défait au premier changement, une intention écrite non.
   */
  paginated?: boolean;

  /** Premier chargement : la mise en page n'existe pas encore. */
  loading?: boolean;
  /** Rechargement d'une liste déjà affichée : on garde le contenu. */
  isReloading?: boolean;
  /** Message d'erreur métier, déjà traduit. */
  error?: string | null;
  onRetry?: () => void;
  /**
   * Erreur brute de la requête (AxiosError, `ApiError`, `{ response: { status } }`
   * ou `{ statusCode }`). Optionnelle : sur un refus de droits (HTTP 403 sans
   * `code`), la liste affiche `<AccessDenied>` au lieu de la panne générique, même
   * si `error` est vide. Un 403 d'abonnement (avec `code`) garde le rendu d'erreur.
   */
  errorCause?: unknown;

  /** Vrai si un filtre est posé. Décide entre « vide » et « aucun résultat ». */
  isFiltered?: boolean;
  onClearFilters?: () => void;
  /** Proposition de création, affichée quand la liste est vide SANS filtre. */
  emptyAction?: { label: string; onClick: () => void };
  /** Phrase d'accueil quand il n'y a rien, avant tout filtre. */
  emptyDescription?: string;

  /** Représentation en carte. Obligatoire dans les deux dispositions. */
  renderCard: (item: T) => React.ReactNode;
  rowKey: (item: T) => string;

  /** Tri courant et son changement. Serveur, comme la pagination. */
  sort?: Sort | null;
  onSortChange?: (sort: Sort | null) => void;

  /**
   * Largeur minimale du tableau, en px, qui ACTIVE le défilement horizontal.
   *
   * Exception assumée à la règle posée plus bas, et volontairement opt-in : par
   * défaut il n'y en a pas, et un écran doit la demander. Elle vaut quand les
   * colonnes ne tiennent pas dans la zone de contenu au PLANCHER du desktop —
   * 992 px moins la sidebar de 256 px, soit environ 690 px utiles. En dessous
   * de cette largeur, AntD ne coupe pas les colonnes : il les comprime, et les
   * valeurs courtes se cassent en deux (« Bail / Habitation »).
   *
   * Cela ne dispense de rien : `renderCard` reste obligatoire, et sous 992 px
   * ce sont toujours des cartes. Le défilement ne sert qu'à la fenêtre
   * 992-1200 px, où la carte n'a plus cours mais où la place manque encore.
   */
  scrollX?: number;

  /**
   * Export Excel / CSV / PDF. Actif par défaut ; `false` le retire.
   * @see DataViewExport
   */
  export?: false | DataViewExport<T>;

  /**
   * Recherche multicritères (`useListSearch(...).searchProps`). La barre
   * `<ListSearch>` se pose au-dessus de la liste dans TOUS les états
   * (chargement, vide, aucun résultat, liste) ; le bouton « Exporter » s'y loge.
   *
   * `isFiltered` et `onClearFilters` valent par défaut `search.activeCount > 0`
   * et `search.onClear`. Le compteur vient de `search.resultCount`, sinon de
   * `total` (liste paginée) ou de `items.length`. Sans `search`, rien ne change.
   */
  search?: ListSearchBinding;

  /** Fiche d'aide de la liste : « ? » en tête de bloc et infobulles de colonnes (`howToRead.columns`). */
  helpId?: string;

  /**
   * Sélection de lignes (cases à cocher), TABLEAU uniquement : la vue cartes n'en propose pas.
   * La sélection survit au changement de page (`preserveSelectedRowKeys`). Sans cette prop, rien ne change.
   */
  selection?: DataViewSelection<T>;

  /** Nom accessible de la liste. */
  'aria-label': string;
}

export interface DataViewSelection<T> {
  selectedKeys: string[];
  onChange: (keys: string[]) => void;
  /** Faux : la case de la ligne est désactivée. Défaut : toutes sélectionnables. */
  isSelectable?: (item: T) => boolean;
  /** Nom accessible de la case d'une ligne. */
  checkboxLabel?: (item: T) => string;
}

/**
 * Deux dispositions, et le type le fait respecter.
 *
 * - `table` (défaut) : tableau au-dessus de 992 px, cartes en dessous. Les
 *   colonnes sont **exigées** — c'est ce qui empêche un écran de livrer un
 *   tableau sans stratégie mobile.
 * - `grid` : cartes à toutes les largeurs, en grille responsive. Pour ce qui
 *   se regarde autant que ça se lit — un portefeuille de biens avec ses
 *   photos. Les colonnes y sont **interdites**, faute de quoi on ne saurait
 *   plus laquelle des deux formes fait foi.
 */
export type DataViewProps<T> = DataViewBase<T> &
  ({ layout?: 'table'; columns: ColumnsType<T> } | { layout: 'grid'; columns?: never });

/**
 * Refus de droits (RBAC) : 403 sans `code`. `isPermissionDenied` couvre
 * AxiosError et `{ response }` ; on ajoute ici `ApiError` / `{ statusCode }`.
 */
function isForbiddenCause(cause: unknown): boolean {
  if (!cause) return false;
  if (isPermissionDenied(cause)) return true;
  const plain = cause as { statusCode?: unknown; code?: unknown };
  return plain.statusCode === 403 && !plain.code;
}

export function DataView<T>(props: DataViewProps<T>) {
  const {
    items,
    total,
    paginated = true,
    page,
    pageSize,
    onPageChange,
    loading = false,
    isReloading = false,
    error = null,
    onRetry,
    errorCause,
    isFiltered: isFilteredProp,
    onClearFilters: onClearFiltersProp,
    search,
    emptyAction,
    emptyDescription,
    renderCard,
    rowKey,
    sort = null,
    onSortChange,
    scrollX,
    selection,
    export: exportOption,
    helpId,
    'aria-label': ariaLabel
  } = props;
  const { node: helpNode, entry: helpEntry } = useTableHelp(helpId);
  const layout = props.layout ?? 'table';
  const columns = (props as { columns?: import('antd/es/table').ColumnsType<T> }).columns ?? [];
  const { isDesktop } = useBreakpoint();

  /**
   * La devise se dit une fois, sous le tableau, au lieu de se repeter a chaque
   * ligne. Une colonne qui affiche vingt fois « FCFA » noie le chiffre, seul
   * element qui varie d'une ligne a l'autre, et mange une largeur precieuse.
   *
   * La mention n'apparait que si le tableau porte reellement un montant : les
   * `<MoneyValue>` rendus a l'interieur le signalent. Un tableau de dates et de
   * libelles n'affiche donc rien.
   */
  const [porteDesMontants, setPorteDesMontants] = useState(false);
  const dejaSignale = useRef(false);
  const signaler = useCallback(() => {
    if (dejaSignale.current) return;
    dejaSignale.current = true;
    setPorteDesMontants(true);
  }, []);
  const contexteMontants = useMemo(() => ({ sansDevise: true, signaler }), [signaler]);

  // Avec `search`, l'écran n'a pas à répéter ce que la barre sait déjà.
  const isFiltered = isFilteredProp ?? (search ? search.activeCount > 0 : false);
  const onClearFilters = onClearFiltersProp ?? search?.onClear;

  // Page hors bornes (lien ancien, filtre qui réduit le jeu) : on recadre sur la
  // dernière page au lieu d'afficher un « aucune donnée » trompeur.
  const lastPage = paginated && total > 0 && pageSize > 0 ? Math.ceil(total / pageSize) : 0;
  const pageOutOfRange = Boolean(search) && lastPage > 0 && page > lastPage;
  useEffect(() => {
    if (pageOutOfRange) onPageChange(lastPage, pageSize);
    // `onPageChange` est volontairement hors des dépendances : l'écran le recrée à chaque rendu.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageOutOfRange, lastPage, pageSize]);

  /**
   * La barre de recherche, au-dessus de tous les états. `counted: false` pour
   * les états où un compteur mentirait (premier chargement, erreur). Rien du
   * tout sans `search` : l'arbre DOM reste celui d'avant.
   */
  const withHelpExtra = (extra: React.ReactNode): React.ReactNode =>
    helpNode ? (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}>
        {helpNode}
        {extra}
      </span>
    ) : (
      extra
    );

  const withSearch = (body: React.ReactNode, options: { extra?: React.ReactNode; counted?: boolean } = {}) => {
    if (!search) return body;
    const { extra: extraProp, counted = true } = options;
    const extra = withHelpExtra(extraProp);
    const resultCount = counted ? (search.resultCount ?? (paginated ? total : items.length)) : undefined;
    return (
      <>
        <ListSearch {...search} resultCount={resultCount} extra={extra} />
        {body}
      </>
    );
  };

  if (isForbiddenCause(errorCause)) {
    return <AccessDenied reason="role" />;
  }

  if (error) {
    return withSearch(
      <StateBlock
        variant="error"
        description={error}
        actions={onRetry ? [{ label: t('Réessayer'), onClick: onRetry, primary: true }] : undefined}
      />,
      { counted: false }
    );
  }

  // Premier chargement seulement : un rechargement garde la liste à l'écran.
  if ((loading || pageOutOfRange) && items.length === 0) {
    return withSearch(
      isDesktop && layout === 'table' ? (
        <SkeletonTable
          rows={pageSize > 10 ? 8 : pageSize}
          columns={columns.length}
          aria-label={`${ariaLabel} en cours de chargement`}
        />
      ) : (
        <SkeletonList rows={5} aria-label={`${ariaLabel} en cours de chargement`} />
      ),
      { counted: false }
    );
  }

  if (items.length === 0) {
    // La distinction qui compte : rien n'existe, ou rien ne correspond.
    return withSearch(
      isFiltered ? (
        <StateBlock
          variant="no-results"
          actions={
            onClearFilters
              ? [
                  {
                    label: search ? t('Effacer les critères') : t('Effacer les filtres'),
                    onClick: onClearFilters,
                    primary: true
                  }
                ]
              : undefined
          }
        />
      ) : (
        <StateBlock
          variant="empty"
          description={emptyDescription}
          actions={
            emptyAction ? [{ label: emptyAction.label, onClick: emptyAction.onClick, primary: true }] : undefined
          }
        />
      )
    );
  }

  /**
   * Le tri d'AntD arrive sous une forme qui lui est propre. On le traduit vers
   * le contrat serveur, et on ignore les tris multiples : l'API n'en accepte
   * qu'un, et laisser l'utilisateur en composer deux produirait un ordre
   * silencieusement différent de celui affiché.
   */
  const handleTableChange = (
    _pagination: TablePaginationConfig,
    _filters: Record<string, unknown>,
    sorter: SorterResult<T> | SorterResult<T>[]
  ) => {
    if (!onSortChange) return;
    const single = Array.isArray(sorter) ? sorter[0] : sorter;
    if (!single || !single.order || !single.field) {
      onSortChange(null);
      return;
    }
    onSortChange({ field: String(single.field), order: single.order === 'descend' ? 'desc' : 'asc' });
  };

  const cardList = (
    <div role="list" aria-label={ariaLabel}>
      {items.map(item => (
        <div role="listitem" key={rowKey(item)}>
          {renderCard(item)}
        </div>
      ))}
    </div>
  );

  /**
   * Grille : une colonne sous 768 px, deux au palier `md`, trois au-delà
   * (§5.1). Les paliers sont ceux d'Ant Design, alignés sur `tailwind.config.js`
   * depuis le Lot 0 : il n'y a qu'un seul jeu de points de rupture.
   */
  const cardGrid = (
    <Row gutter={[16, 16]} role="list" aria-label={ariaLabel}>
      {items.map(item => (
        <Col key={rowKey(item)} xs={24} md={12} lg={8} role="listitem">
          {renderCard(item)}
        </Col>
      ))}
    </Row>
  );

  // Les colonnes décorées ne servent qu'à l'affichage : l'export garde les titres d'origine.
  const displayColumns = helpNode ? (withColumnHelp(columns, helpEntry?.howToRead?.columns) ?? columns) : columns;

  const content =
    layout === 'grid' ? (
      cardGrid
    ) : isDesktop ? (
      <ContexteMontants.Provider value={contexteMontants}>
        <Table<T>
          dataSource={items}
          columns={displayColumns}
          rowKey={rowKey}
          rowSelection={
            selection
              ? {
                  selectedRowKeys: selection.selectedKeys,
                  onChange: keys => selection.onChange(keys.map(String)),
                  preserveSelectedRowKeys: true,
                  // `aria-label` n'est pas dans le type des props de la case, mais AntD le transmet à l'<input>.
                  getCheckboxProps: (item: T) =>
                    ({
                      disabled: selection.isSelectable ? !selection.isSelectable(item) : false,
                      'aria-label': selection.checkboxLabel?.(item)
                    }) as { disabled: boolean }
                }
              : undefined
          }
          // La pagination est rendue séparément : identique en tableau et en
          // cartes, elle ne doit pas changer de forme avec le palier.
          pagination={false}
          onChange={handleTableChange}
          // Pas de `scroll={{ x }}` par DÉFAUT : au-dessus de 992 px les colonnes
          // tiennent, en dessous ce sont des cartes, et un défilement horizontal
          // posé partout dispenserait de faire la stratégie de colonnes. Les
          // écrans dont les colonnes ne tiennent pas au plancher du desktop le
          // demandent explicitement par `scrollX` — la stratégie carte reste due.
          scroll={scrollX ? { x: scrollX } : undefined}
          size="middle"
          aria-label={ariaLabel}
        />
        {porteDesMontants && (
          <Typography.Text
            type="secondary"
            style={{ display: 'block', marginTop: 'var(--space-2)', fontSize: 'var(--font-size-caption)' }}
          >
            {t('Tous les montants sont en {{devise}}.', { devise: deviseParDefaut() })}
          </Typography.Text>
        )}
      </ContexteMontants.Provider>
    ) : (
      cardList
    );

  // Le bouton paraît dès qu'il y a une ligne, dans les deux dispositions. En
  // `grid` il n'existe pas de colonnes : sans `export.columns`, rien à exporter.
  const exportColumns = exportOption ? (exportOption.columns ?? columns) : columns;
  const showExport = exportOption !== false && exportColumns.length > 0;

  const exportMenu = showExport ? (
    <ExportMenu<T>
      columns={exportColumns}
      rows={items}
      fetchAll={exportOption ? exportOption.fetchAll : undefined}
      filename={(exportOption && exportOption.filename) || ariaLabel}
      title={(exportOption && exportOption.title) || ariaLabel}
      pdf={exportOption ? exportOption.pdf : undefined}
      total={paginated ? total : undefined}
    />
  ) : null;

  const list = (
    <div>
      {/* Sans barre de recherche, le bouton a sa propre ligne ; avec, il se
          loge à l'extrémité de fin de la barre. */}
      {!search && (exportMenu || helpNode) && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            marginBottom: 'var(--space-3)',
            ...(helpNode ? { alignItems: 'center', gap: 'var(--space-2)' } : null)
          }}
        >
          {helpNode}
          {exportMenu}
        </div>
      )}

      {/* Rechargement : le contenu reste lisible, l'indicateur dit qu'il
          bouge. `aria-busy` le signale aux lecteurs d'écran sans vider la
          région. */}
      <div aria-busy={isReloading || undefined} style={{ opacity: isReloading ? 0.6 : 1, transition: 'opacity 120ms' }}>
        {isReloading ? <Spin spinning>{content}</Spin> : content}
      </div>

      {/* La barre paraît dès qu'il y a une ligne, et non seulement quand le
          total dépasse une page.

          Elle ne sert pas qu'à tourner les pages : elle porte le COMPTEUR et le
          choix du nombre par page. Les masquer sur une liste qui tient d'un
          seul tenant privait de la seule réponse à « combien y en a-t-il ? » —
          et c'est précisément la question qu'on se pose après avoir posé un
          filtre. Sur dix-neuf baux affichés vingt par page, l'écran ne disait
          plus rien du tout.

          Sur une liste vide, rien : le bloc d'état vide parle déjà. Sur une
          liste non paginée non plus — voir `paginated`. */}
      {paginated && total > 0 && (
        <nav
          aria-label={t('Pagination')}
          style={{ display: 'flex', justifyContent: 'center', marginTop: 'var(--space-5)' }}
        >
          <Pagination
            current={page}
            pageSize={pageSize}
            total={total}
            onChange={onPageChange}
            showSizeChanger={isDesktop}
            // Le compteur vient du serveur. Sur mobile il prend trop de place
            // à côté des numéros de page.
            showTotal={
              isDesktop
                ? (count, range) =>
                    t('{{start}}–{{end}} sur {{total}}', { start: range[0], end: range[1], total: count })
                : undefined
            }
            responsive
            // Les pastilles de page d'AntD 6 sont des <a> sans href : ni rôle, ni nom, ni page
            // courante pour un lecteur d'écran. On les nomme ; le clic remonte à l'<li> d'AntD.
            itemRender={(pageNumber, type, element) =>
              type === 'page' && React.isValidElement(element)
                ? React.cloneElement(element as React.ReactElement<Record<string, unknown>>, {
                    role: 'button',
                    'aria-label': t('Page {{page}}', { page: pageNumber }),
                    'aria-current': pageNumber === page ? 'page' : undefined
                  })
                : element
            }
          />
        </nav>
      )}
    </div>
  );

  return withSearch(list, { extra: exportMenu });
}
