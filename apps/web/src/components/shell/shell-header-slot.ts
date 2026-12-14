import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';

/**
 * Actions de l'en-tête de la coquille (cloche, messagerie, menu du compte)
 * remises à un écran qui porte son propre en-tête et pour lequel la coquille
 * masque le sien — aujourd'hui la page Assistant. `null` partout ailleurs, et
 * hors de la coquille (tests d'écran isolé).
 */
export const ShellHeaderSlotContext = createContext<ReactNode>(null);

export function useShellHeaderSlot(): ReactNode {
  return useContext(ShellHeaderSlotContext);
}
