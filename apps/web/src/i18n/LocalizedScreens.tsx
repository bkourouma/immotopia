import React, { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLanguage } from './useLanguage';

/**
 * Remonte les écrans à chaque changement de langue (`t()` n'est pas un hook) et
 * périme le cache des requêtes : les textes calculés par le serveur suivent
 * l'en-tête `Accept-Language` et resteraient sinon dans l'ancienne langue.
 */
export function LocalizedScreens({ children }: { children: React.ReactNode }) {
  const { language } = useLanguage();
  const queryClient = useQueryClient();
  const previous = useRef(language);
  useEffect(() => {
    if (previous.current === language) return;
    previous.current = language;
    // Annuler d'abord : une requête partie dans l'ancienne langue ne doit pas remplir le cache.
    void queryClient.cancelQueries().then(() => queryClient.invalidateQueries());
  }, [language, queryClient]);
  return <React.Fragment key={language}>{children}</React.Fragment>;
}
