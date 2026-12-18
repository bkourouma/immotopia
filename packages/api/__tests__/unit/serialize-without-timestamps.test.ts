/**
 * Aide de test `serializeWithoutTimestamps` : elle doit ignorer les dates
 * (sinon la recherche d'une suite de chiffres dépend de l'horloge) sans jamais
 * masquer un texte stocké (sinon la recherche ne prouve plus rien).
 */
import { serializeWithoutTimestamps } from '../helpers/serialize-without-timestamps';

describe('serializeWithoutTimestamps', () => {
  // Milliseconde 482 : celle qui a fait échouer la CI du 2026-12-18.
  const at = new Date('2026-12-18T11:49:54.482Z');

  it('retire les dates des lignes stockées, à toute profondeur', () => {
    expect(serializeWithoutTimestamps([{ id: 'm-1', createdAt: at, updatedAt: at, text: null }])).toBe(
      '[{"id":"m-1","text":null}]'
    );
    expect(serializeWithoutTimestamps({ interactive: { sentAt: at, title: 'Valider' } })).toBe(
      '{"interactive":{"title":"Valider"}}'
    );
  });

  it('retire les dates déjà en chaîne d’une réponse HTTP', () => {
    const body = JSON.parse(JSON.stringify({ data: { status: 'FAILED', sentAt: at } }));
    expect(body.data.sentAt).toBe('2026-12-18T11:49:54.482Z');
    expect(serializeWithoutTimestamps(body)).toBe('{"data":{"status":"FAILED"}}');
  });

  it('garde tout texte stocké, même s’il contient un instant', () => {
    expect(serializeWithoutTimestamps({ text: 'Code 482 913' })).toContain('482 913');
    expect(serializeWithoutTimestamps({ failureReason: '554 EMESSAGE rejected' })).toContain('554');
    expect(serializeWithoutTimestamps({ note: `reçu à ${at.toISOString()}` })).toContain('.482Z');
    expect(serializeWithoutTimestamps({ quantity: 482 })).toBe('{"quantity":482}');
  });
});
