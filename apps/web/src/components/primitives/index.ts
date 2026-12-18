/**
 * Primitives du design system (REFONTE_UI_UX.md §3.6).
 *
 * Ecrites au Lot 0, volontairement NON cablees dans les ecrans : le Lot 0 ne
 * refond aucun ecran. Leur adoption est le travail des lots 1 a 4.
 *
 * Aide interne : `PageHeader`, `Table`, `DataView`, `DataCard` et `StatCard`
 * acceptent `helpId`, et `HelpButton` / `HelpSectionTitle` sont re-exportes ici.
 */
export { HelpButton, HelpSectionTitle } from '../../help/index';
export { PageHeader } from './PageHeader';
export type { PageHeaderProps, Crumb } from './PageHeader';

export { StateBlock } from './StateBlock';
export type { StateBlockProps, StateVariant, StateBlockAction } from './StateBlock';

export { SkeletonList, SkeletonTable, SkeletonDetail, SkeletonStats } from './Skeleton';
export type { SkeletonProps } from './Skeleton';

export { StatusTag, statusTone, statusLabel } from './StatusTag';
export type { StatusTagProps, StatusTone } from './StatusTag';

export { ConfirmAction, useConfirmAction } from './ConfirmAction';
export type { ConfirmActionProps, ConfirmOptions } from './ConfirmAction';

export { MoneyValue, formatMoney } from './MoneyValue';
export type { MoneyValueProps } from './MoneyValue';

export { AccessDenied } from './AccessDenied';
export type { AccessDeniedProps, AccessDeniedReason } from './AccessDenied';

export { AccessReadError } from './AccessReadError';
export type { AccessReadErrorProps } from './AccessReadError';

export { NotFound } from './NotFound';

export { AccountNotLinked } from './AccountNotLinked';

export { DataView } from './DataView';
export type { DataViewProps, DataViewExport } from './DataView';

export { ExportMenu } from './ExportMenu';
export type { ExportMenuProps, ExportFetchAllResult } from './ExportMenu';

export { Table, namedPageItemRender } from './Table';
export type { ExportableTableProps } from './Table';

export { DataCard } from './DataCard';
export type { DataCardProps, DataCardField } from './DataCard';

export { FilterSheet } from './FilterSheet';
export type { FilterSheetProps } from './FilterSheet';

export { StatCard } from './StatCard';
export type { StatCardProps } from './StatCard';

export { StepRail } from './StepRail';
export type { StepRailProps, StepRailItem } from './StepRail';

export { PhoneNumber } from './PhoneNumber';
export type { PhoneNumberProps } from './PhoneNumber';

export { ListSearch } from './ListSearch';
export type { ListSearchProps } from './ListSearch';
export type {
  ListSearchBinding,
  SearchCriterion,
  SearchOption,
  SearchValue,
  SearchValues
} from '../../utils/list-search/types';
