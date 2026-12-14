/**
 * Réglages de fin de bail d'une agence (spec 053, data-model.md §5.1,
 * contracts.md §1.6).
 *
 * Seule `getLeaseEndingSettings` accède à la base. Le client Prisma est chargé
 * à l'appel (import dynamique) pour que les calculs purs de ce dossier
 * (term-dates, notice-checks, situation) s'importent et se testent sans
 * ouvrir de connexion ni mocker `utils/database`.
 */
import type { RentalLeaseEndingSettings, RentalLeaseType } from '@prisma/client';
import { z } from 'zod';
import type { LeaseTermReference, LeaseWarning } from './lease-term-reference';

export type NoticeParty = 'landlord' | 'tenant';

export interface LeaseEndingSettingsValues {
  autoTacitRenewal: boolean;
  /** 1..10 valeurs distinctes, 0..365, triées par ordre décroissant. */
  alertDaysBefore: number[];
  weeklyOverdueAlert: boolean;
  noticeDeadlineAlertDays: number;
  alertTenant: boolean;
  alertOwner: boolean;
  weeklyDigestEnabled: boolean;
  weeklyDigestWeekday: number;
  retentionYears: number;
  formalNoticeDays: number;
  depositRefundAlertDays: number;
  noticeMonths: Record<RentalLeaseType, { landlord: number; tenant: number }>;
}

export const DEFAULT_LEASE_ENDING_SETTINGS: Readonly<LeaseEndingSettingsValues> = Object.freeze({
  autoTacitRenewal: true,
  alertDaysBefore: [120, 90, 60, 30, 7, 0],
  weeklyOverdueAlert: true,
  noticeDeadlineAlertDays: 15,
  alertTenant: true,
  alertOwner: true,
  weeklyDigestEnabled: true,
  weeklyDigestWeekday: 1,
  retentionYears: 10,
  formalNoticeDays: 8,
  depositRefundAlertDays: 7,
  noticeMonths: {
    HABITATION: { landlord: 3, tenant: 3 },
    PROFESSIONAL: { landlord: 6, tenant: 6 },
    OTHER: { landlord: 3, tenant: 3 } // H18
  }
});

export function cloneDefaultSettings(): LeaseEndingSettingsValues {
  const d = DEFAULT_LEASE_ENDING_SETTINGS;
  return {
    ...d,
    alertDaysBefore: [...d.alertDaysBefore],
    noticeMonths: {
      HABITATION: { ...d.noticeMonths.HABITATION },
      PROFESSIONAL: { ...d.noticeMonths.PROFESSIONAL },
      OTHER: { ...d.noticeMonths.OTHER }
    }
  };
}

const noticeMonth = z.number().int().min(0).max(60);
const noticePair = z.strictObject({ landlord: noticeMonth, tenant: noticeMonth });

/** Corps du PUT : strict (toute clé inconnue est refusée). */
export const leaseEndingSettingsSchema = z.strictObject({
  autoTacitRenewal: z.boolean(),
  alertDaysBefore: z
    .array(z.number().int().min(0).max(365))
    .min(1)
    .max(10)
    .refine(a => new Set(a).size === a.length, { message: 'Les paliers doivent être distincts.' })
    .refine(a => a.every((v, i) => i === 0 || a[i - 1]! > v), {
      message: 'Les paliers doivent être triés par ordre décroissant.'
    }),
  weeklyOverdueAlert: z.boolean(),
  noticeDeadlineAlertDays: z.number().int().min(0).max(120),
  alertTenant: z.boolean(),
  alertOwner: z.boolean(),
  weeklyDigestEnabled: z.boolean(),
  weeklyDigestWeekday: z.number().int().min(1).max(7),
  retentionYears: z.number().int().min(1).max(50),
  formalNoticeDays: z.number().int().min(1).max(90),
  depositRefundAlertDays: z.number().int().min(0).max(30),
  noticeMonths: z.strictObject({
    HABITATION: noticePair,
    PROFESSIONAL: noticePair,
    OTHER: noticePair
  })
});

export type LeaseEndingSettingsRow = Pick<
  RentalLeaseEndingSettings,
  | 'autoTacitRenewal'
  | 'alertDaysBefore'
  | 'weeklyOverdueAlert'
  | 'noticeDeadlineAlertDays'
  | 'alertTenant'
  | 'alertOwner'
  | 'weeklyDigestEnabled'
  | 'weeklyDigestWeekday'
  | 'retentionYears'
  | 'formalNoticeDays'
  | 'depositRefundAlertDays'
  | 'habitationLandlordNoticeMonths'
  | 'habitationTenantNoticeMonths'
  | 'professionalLandlordNoticeMonths'
  | 'professionalTenantNoticeMonths'
  | 'otherLandlordNoticeMonths'
  | 'otherTenantNoticeMonths'
>;

/** Ligne Prisma (colonnes à plat) vers la forme de l'API. */
export function rowToSettings(row: LeaseEndingSettingsRow): LeaseEndingSettingsValues {
  return {
    autoTacitRenewal: row.autoTacitRenewal,
    alertDaysBefore: [...row.alertDaysBefore],
    weeklyOverdueAlert: row.weeklyOverdueAlert,
    noticeDeadlineAlertDays: row.noticeDeadlineAlertDays,
    alertTenant: row.alertTenant,
    alertOwner: row.alertOwner,
    weeklyDigestEnabled: row.weeklyDigestEnabled,
    weeklyDigestWeekday: row.weeklyDigestWeekday,
    retentionYears: row.retentionYears,
    formalNoticeDays: row.formalNoticeDays,
    depositRefundAlertDays: row.depositRefundAlertDays,
    noticeMonths: {
      HABITATION: {
        landlord: row.habitationLandlordNoticeMonths,
        tenant: row.habitationTenantNoticeMonths
      },
      PROFESSIONAL: {
        landlord: row.professionalLandlordNoticeMonths,
        tenant: row.professionalTenantNoticeMonths
      },
      OTHER: {
        landlord: row.otherLandlordNoticeMonths,
        tenant: row.otherTenantNoticeMonths
      }
    }
  };
}

export interface LeaseEndingSettingsResult {
  settings: LeaseEndingSettingsValues;
  isDefault: boolean;
  updatedAt: Date | null;
}

/** Réglages de l'agence ; ligne absente = valeurs par défaut. Filtré par `tenantId`. */
export async function getLeaseEndingSettings(tenantId: string): Promise<LeaseEndingSettingsResult> {
  const { prisma } = await import('../../utils/database');
  const row = await prisma.rentalLeaseEndingSettings.findFirst({ where: { tenantId } });
  if (!row) {
    return { settings: cloneDefaultSettings(), isDefault: true, updatedAt: null };
  }
  return { settings: rowToSettings(row), isDefault: false, updatedAt: row.updatedAt };
}

/** Préavis par défaut de l'agence pour un type de bail et une partie. */
export function noticeMonthsFor(
  settings: Pick<LeaseEndingSettingsValues, 'noticeMonths'>,
  leaseType: RentalLeaseType,
  party: NoticeParty
): number {
  return settings.noticeMonths[leaseType][party];
}

/**
 * Délais d'agence sous le minimum légal : avertissement H5, jamais de blocage.
 * Code stable `NOTICE_MONTHS_BELOW_LEGAL_MINIMUM`.
 */
export function settingsWarnings(
  settings: Pick<LeaseEndingSettingsValues, 'noticeMonths'>,
  reference: LeaseTermReference
): LeaseWarning[] {
  const warnings: LeaseWarning[] = [];
  for (const leaseType of ['HABITATION', 'PROFESSIONAL', 'OTHER'] as const) {
    const terms = reference.types[leaseType];
    for (const party of ['landlord', 'tenant'] as const) {
      const minRule = party === 'landlord' ? terms.minLandlordNoticeMonths : terms.minTenantNoticeMonths;
      const months = noticeMonthsFor(settings, leaseType, party);
      if (months < minRule.value) {
        warnings.push({
          code: 'NOTICE_MONTHS_BELOW_LEGAL_MINIMUM',
          legalRef: minRule.legalRef,
          params: { leaseType, party, months, minimumMonths: minRule.value }
        });
      }
    }
  }
  return warnings;
}
