import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import {
  decideTemplateCopyUpdate,
  decideTemplateRefresh,
  PREVIOUS_SHIPPED_HASHES,
  type ExistingDefaultTemplate
} from '../../src/services/document-template-refresh';

const OLD = 'old-hash';
const NEW = 'new-hash';
const global = (hash: string): ExistingDefaultTemplate => ({
  tenant_id: null,
  is_default: true,
  file_hash_sha256: hash
});

describe('decideTemplateRefresh', () => {
  it('aucun modele par defaut : creation', () => {
    expect(decideTemplateRefresh(null, NEW)).toBe('CREATE');
  });

  it('modele livre identique : rien a faire (idempotent)', () => {
    expect(decideTemplateRefresh(global(NEW), NEW, [OLD])).toBe('UP_TO_DATE');
  });

  it('ancienne version livree : rafraichissement, puis plus rien au passage suivant', () => {
    expect(decideTemplateRefresh(global(OLD), NEW, [OLD])).toBe('REFRESH');
    expect(decideTemplateRefresh(global(NEW), NEW, [OLD])).toBe('UP_TO_DATE');
  });

  it("modele global d'empreinte inconnue (personnalise) : conserve", () => {
    expect(decideTemplateRefresh(global('perso'), NEW, [OLD])).toBe('KEEP_CUSTOM');
  });

  it('force : remplace un global inconnu', () => {
    expect(decideTemplateRefresh(global('perso'), NEW, [OLD], true)).toBe('REFRESH');
  });

  it("modele d'agence : jamais touche, meme ancien ou force", () => {
    const agency = { tenant_id: 'agency-1', is_default: true, file_hash_sha256: OLD };
    expect(decideTemplateRefresh(agency, NEW, [OLD])).toBe('KEEP_CUSTOM');
    expect(decideTemplateRefresh(agency, NEW, [OLD], true)).toBe('KEEP_CUSTOM');
  });

  it('les empreintes precedentes livrees sont des SHA-256 valides', () => {
    for (const hashes of Object.values(PREVIOUS_SHIPPED_HASHES)) {
      for (const h of hashes) expect(h).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
describe('decideTemplateCopyUpdate (copie de modèle livré, globale ou d’agence)', () => {
  const NAME = 'Quittance de loyer (Par défaut)';
  const OLD_NAME = 'Reçu de Loyer (Par défaut)';
  const decide = (name: string, hash: string) =>
    decideTemplateCopyUpdate({ name, file_hash_sha256: hash }, NEW, [OLD], NAME, [OLD_NAME]);

  it('ancienne version livrée sous l’ancien nom : fichier remplacé et nom mis à jour', () => {
    expect(decide(OLD_NAME, OLD)).toEqual({ replaceFile: true, newName: NAME });
  });

  it('ancienne version livrée sous un nom choisi par l’agence : fichier remplacé, nom conservé', () => {
    expect(decide('Ma quittance', OLD)).toEqual({ replaceFile: true, newName: null });
  });

  it('fichier déjà à jour sous l’ancien nom : nom seul mis à jour ; déjà tout à jour : rien', () => {
    expect(decide(OLD_NAME, NEW)).toEqual({ replaceFile: false, newName: NAME });
    expect(decide(NAME, NEW)).toEqual({ replaceFile: false, newName: null });
  });

  it('modèle personnalisé (empreinte inconnue) : ni le fichier ni le nom, même sous l’ancien nom', () => {
    expect(decide(OLD_NAME, 'perso')).toEqual({ replaceFile: false, newName: null });
    expect(decide(NAME, 'perso')).toEqual({ replaceFile: false, newName: null });
  });
});

describe('empreintes livrées du modèle de quittance de loyer', () => {
  const shipped = createHash('sha256')
    .update(fs.readFileSync(path.resolve(__dirname, '../../../../assets/modeles_standard/recu_loyer.docx')))
    .digest('hex');
  const previous = PREVIOUS_SHIPPED_HASHES['Reçu_Loyer.docx'];

  it("la version « Reçu de loyer » d'avant le renommage est connue, donc rafraîchissable", () => {
    expect(previous).toContain('1d401fe59f160f9897ccaffe3d1860b4621848c762b4fa00e14ecb1d3eff64eb');
    expect(previous).toContain('c109f874963385c7a4f703247149e99ca8957d8cf765481d2cf6c72c278ca592');
  });

  it("le fichier livré aujourd'hui n'est pas dans les anciennes empreintes (sinon il serait remplacé par lui-même)", () => {
    expect(previous).not.toContain(shipped);
  });
});
