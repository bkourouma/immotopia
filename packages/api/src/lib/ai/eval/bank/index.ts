import type { EvalQuestion } from '../types';
import { administrationQuestions } from './administration';
import { biensMandatsQuestions } from './biens-mandats';
import { chantiersStockQuestions } from './chantiers-stock';
import { crmQuestions } from './crm';
import { financeQuestions } from './finance';
import { gestionLocativeQuestions } from './gestion-locative';
import { maintenanceQuestions } from './maintenance';
import { patrimoineQuestions } from './patrimoine';
import { syndicQuestions } from './syndic';

/** Banque de questions de l'assistant, un fichier par module. */
export const EVAL_BANK: readonly EvalQuestion[] = [
  ...gestionLocativeQuestions,
  ...biensMandatsQuestions,
  ...crmQuestions,
  ...financeQuestions,
  ...syndicQuestions,
  ...patrimoineQuestions,
  ...chantiersStockQuestions,
  ...maintenanceQuestions,
  ...administrationQuestions
];
