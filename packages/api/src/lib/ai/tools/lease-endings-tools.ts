import type { CopilotToolDefinition } from '../contracts';

/**
 * Outils de lecture de l'assistant pour les fins de bail et les contentieux
 * (spec 053) : `lease_endings` et `legal_case_status`. Registre vide au lot 0 ;
 * les deux outils sont écrits au lot 8.
 */
export const leaseEndingTools: CopilotToolDefinition[] = [];
