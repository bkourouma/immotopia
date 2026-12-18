import { createVendorSchema, updateVendorSchema } from '../../src/types/maintenance-types';

describe('Prestataire : validation du téléphone', () => {
  it.each(['+225 07 08 11 22 33', '0102030405', '(225) 01-02-03.04', ''])('accepte « %s »', phone => {
    expect(createVendorSchema.safeParse({ name: 'Plomberie Express', phone }).success).toBe(true);
    expect(updateVendorSchema.safeParse({ phone }).success).toBe(true);
  });

  it.each(['abc!!', '12', 'tel: 0102030405', '+225 07 08 11 22 33 44 55 66 77 88 99 00 11', '      '])(
    'refuse « %s »',
    phone => {
      const result = createVendorSchema.safeParse({ name: 'Plomberie Express', phone });
      expect(result.success).toBe(false);
      expect(updateVendorSchema.safeParse({ phone }).success).toBe(false);
    }
  );

  it('laisse le téléphone facultatif', () => {
    expect(createVendorSchema.safeParse({ name: 'Plomberie Express' }).success).toBe(true);
  });
});
