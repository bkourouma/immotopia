/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Une ZodError (zod 4 : `.issues`, plus `.errors`) donne une réponse 400 avec
 * le détail par champ `errors: [{ field, message }]`.
 */
import { z } from 'zod';
import { errorHandler } from '../../src/middleware/error-middleware';

function call(err: any) {
  const res: any = { headersSent: false };
  res.status = jest.fn(() => res);
  res.json = jest.fn(() => res);
  errorHandler(err, { method: 'POST', path: '/x', ip: '127.0.0.1' } as any, res, jest.fn());
  return { status: res.status.mock.calls[0][0], body: res.json.mock.calls[0][0] };
}

describe('errorHandler : ZodError', () => {
  const schema = z.object({
    nom: z.string().min(2, 'Nom trop court.'),
    contact: z.object({ email: z.string().email() })
  });

  it('le nom et la classe restent reconnaissables', () => {
    const result = schema.safeParse({});
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.name).toBe('ZodError');
    expect(result.error).toBeInstanceOf(z.ZodError);
  });

  it('renvoie 400 avec errors: [{ field, message }]', () => {
    const result = schema.safeParse({ nom: 'a', contact: { email: 'x' } });
    if (result.success) throw new Error('inattendu');
    const { status, body } = call(result.error);
    expect(status).toBe(400);
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.errors).toEqual([
      { field: 'nom', message: 'Nom trop court.' },
      { field: 'contact.email', message: 'Adresse email invalide.' }
    ]);
  });

  it('champ manquant : message français par défaut', () => {
    const result = schema.safeParse({ nom: 'ab' });
    if (result.success) throw new Error('inattendu');
    const { body } = call(result.error);
    expect(body.errors).toEqual([{ field: 'contact', message: 'Ce champ est obligatoire.' }]);
  });
});
