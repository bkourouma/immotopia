import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { saveBlob, filenameFromDisposition } from '../../utils/save-blob';

describe('saveBlob', () => {
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  let clickSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => 'blob:fichier');
    URL.revokeObjectURL = vi.fn();
    clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    clickSpy.mockRestore();
  });

  it("déclenche le téléchargement sans révoquer l'URL tout de suite", () => {
    saveBlob(new Blob(['x']), 'a.pdf');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(59_000);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it("révoque l'URL après le délai", () => {
    saveBlob(new Blob(['x']), 'a.pdf');
    vi.advanceTimersByTime(60_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:fichier');
  });
});

describe('filenameFromDisposition', () => {
  it('lit le nom étendu puis le nom simple, sinon le repli', () => {
    expect(filenameFromDisposition("attachment; filename*=UTF-8''dossier%20%C3%A9.zip", 'x')).toBe('dossier é.zip');
    expect(filenameFromDisposition('attachment; filename="a.zip"', 'x')).toBe('a.zip');
    expect(filenameFromDisposition(undefined, 'repli.zip')).toBe('repli.zip');
  });
});
