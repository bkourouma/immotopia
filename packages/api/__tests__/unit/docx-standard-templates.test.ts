/**
 * Modeles DOCX standard : structure du package, rendu complet avec un contexte
 * factice (aucune balise `{{X}}` ne subsiste), reprise de TOUTES les balises
 * des quatre modeles locatifs d'origine, fichiers livres a jour.
 */
import * as fs from 'fs';
import * as path from 'path';
import PizZip from 'pizzip';

jest.mock('../../src/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import {
  STANDARD_TEMPLATES,
  buildStandardTemplate,
  loadStandardTemplate,
  standardTemplateForDocType,
  type StandardTemplateKey
} from '../../src/lib/documents/docx-standard-templates';
import {
  LEASE_ENDING_DOC_TYPES,
  LEASE_ENDING_CONTENT,
  LEASE_ENDING_TEMPLATE_META,
  PRACTICE_MENTION,
  type LeaseEndingTemplateKey,
  REVIEW_FOOTER
} from '../../src/lib/documents/docx-lease-ending-content';
import { renderDocxBuffer } from '../../src/services/docx-renderer';

beforeAll(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterAll(() => jest.restoreAllMocks());

const MODELS_DIR = path.resolve(__dirname, '../../../../assets/modeles_documents');
const STANDARD_DIR = path.resolve(__dirname, '../../../../assets/modeles_standard');

const PARTS = ['word/document.xml', 'word/header1.xml', 'word/footer1.xml'];

const xmlText = (xml: string): string => xml.replace(/<[^>]+>/g, '');

/** Texte brut des parties qui portent des balises. */
function templateText(buffer: Buffer): string {
  const zip = new PizZip(buffer);
  return PARTS.map(part => xmlText(zip.file(part)!.asText())).join('\n');
}

/** Balises simples (hors sections `#`, `^`, `/`) et noms de sections d'un texte. */
function tagsOf(text: string): { tags: Set<string>; sections: Set<string> } {
  const tags = new Set<string>();
  const sections = new Set<string>();
  for (const match of text.matchAll(/\{\{\s*([#^/]?)\s*([A-Z0-9_]+)\s*\}\}/g)) {
    (match[1] ? sections : tags).add(match[2]);
  }
  return { tags, sections };
}

/** Contexte factice : chaque balise vaut `v-NOM`, chaque section est une liste de deux elements. */
function fakeContext(tags: Set<string>, sections: Set<string>): Record<string, unknown> {
  const flat: Record<string, string> = {};
  for (const tag of tags) flat[tag] = `v-${tag}`;
  const context: Record<string, unknown> = { ...flat };
  for (const section of sections) context[section] = [flat, flat];
  return context;
}

describe('modeles DOCX standard : union fermee des cles', () => {
  const ORIGINAL_KEYS = [
    'bail_habitation',
    'bail_commercial',
    'recu_loyer',
    'releve_locatif',
    'compte_rendu_assemblee_generale',
    'avis_appel_charges',
    'quittance_charges',
    'convocation_assemblee_generale'
  ] as const;
  // Record exhaustif : une cle oubliee ou en trop dans l'union est une erreur de compilation.
  const LEASE_ENDING_KEYS: Record<LeaseEndingTemplateKey, true> = {
    avis_echeance_bail: true,
    demande_instruction_proprietaire: true,
    proposition_renouvellement: true,
    avenant_renouvellement: true,
    conge_bailleur_reprise: true,
    notification_non_renouvellement: true,
    accuse_reception_preavis: true,
    reponse_demande_renouvellement: true,
    convocation_etat_des_lieux_sortie: true,
    proces_verbal_remise_cles: true,
    decompte_sortie: true,
    lettre_restitution_depot: true,
    attestation_fin_bail: true,
    mise_en_demeure_payer: true,
    lettre_demande_resiliation: true,
    protocole_accord_echeancier: true,
    engagement_liberer_lieux: true,
    bordereau_transmission_juridique: true,
    fiche_suivi_contentieux: true,
    avenant_enregistre: true
  };
  const expected: StandardTemplateKey[] = [
    ...ORIGINAL_KEYS,
    ...(Object.keys(LEASE_ENDING_KEYS) as LeaseEndingTemplateKey[])
  ];

  it('STANDARD_TEMPLATES couvre exactement les 8 cles d’origine et les 20 nouvelles, sans doublon', () => {
    const keys = STANDARD_TEMPLATES.map(info => info.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(28);
    expect([...keys].sort()).toEqual([...expected].sort());
  });

  it('LEASE_ENDING_TEMPLATE_META et LEASE_ENDING_CONTENT ont exactement les 20 cles', () => {
    const metaKeys = Object.values(LEASE_ENDING_TEMPLATE_META).map(meta => meta.key);
    expect(new Set(metaKeys).size).toBe(20);
    expect([...metaKeys].sort()).toEqual(Object.keys(LEASE_ENDING_KEYS).sort());
    expect(Object.keys(LEASE_ENDING_CONTENT).sort()).toEqual(Object.keys(LEASE_ENDING_KEYS).sort());
  });
});

describe('modeles DOCX standard : structure', () => {
  it.each(STANDARD_TEMPLATES.map(info => [info.key]))('%s : package complet et coherent', key => {
    const zip = new PizZip(buildStandardTemplate(key as StandardTemplateKey));
    for (const part of [
      '[Content_Types].xml',
      '_rels/.rels',
      'word/document.xml',
      'word/_rels/document.xml.rels',
      'word/styles.xml',
      'word/settings.xml',
      'word/header1.xml',
      'word/footer1.xml',
      'docProps/core.xml'
    ]) {
      expect(zip.file(part)).not.toBeNull();
    }

    const document = zip.file('word/document.xml')!.asText();
    const rels = zip.file('word/_rels/document.xml.rels')!.asText();
    for (const id of [...document.matchAll(/r:id="([^"]+)"/g)].map(match => match[1])) {
      expect(rels).toContain(`Id="${id}"`);
    }
    const contentTypes = zip.file('[Content_Types].xml')!.asText();
    expect(contentTypes).toContain('/word/header1.xml');
    expect(contentTypes).toContain('/word/footer1.xml');

    // Bandeau d'en-tete et pied de page de la charte.
    const header = zip.file('word/header1.xml')!.asText();
    for (const tag of ['LOGO_EMETTEUR', 'LOGO_COPROPRIETE', 'EMETTEUR_NOM', 'EMETTEUR_ADRESSE', 'EMETTEUR_CONTACT']) {
      expect(header).toContain(`{{${tag}}}`);
    }
    const footer = zip.file('word/footer1.xml')!.asText();
    expect(footer).toContain('{{EMETTEUR_PIED_DE_PAGE}}');
    expect(footer).toContain('PAGE');
    expect(footer).toContain('NUMPAGES');

    // Word exige un paragraphe après un tableau final, avant sectPr (et en fin de cellule).
    expect(document).not.toMatch(/<\/w:tbl>\s*<w:sectPr/);
    expect(document).not.toMatch(/<\/w:tbl>\s*<\/w:tc>/);
  });

  it('la construction est deterministe', () => {
    expect(buildStandardTemplate('avis_appel_charges').equals(buildStandardTemplate('avis_appel_charges'))).toBe(true);
  });

  it('les fichiers livres dans assets/modeles_standard sont a jour', () => {
    // Les 28 modeles (dont les 20 de fin de bail, lot 5) sont livres et a jour : un contenu modifie
    // sans relancer `build-standard-docx-templates` fait echouer ce test.
    for (const info of STANDARD_TEMPLATES) {
      const file = path.join(STANDARD_DIR, info.fileName);
      expect(fs.readFileSync(file).equals(buildStandardTemplate(info.key))).toBe(true);
    }
  });

  it('les vingt modeles de fin de bail sont livres', () => {
    const leaseEnding = STANDARD_TEMPLATES.filter(info =>
      LEASE_ENDING_DOC_TYPES.includes((info.docType ?? '') as never)
    );
    expect(leaseEnding).toHaveLength(20);
    for (const info of leaseEnding) expect(fs.existsSync(path.join(STANDARD_DIR, info.fileName))).toBe(true);
  });

  it('les huit modeles d origine sont toujours livres', () => {
    const shipped = STANDARD_TEMPLATES.filter(info => !LEASE_ENDING_DOC_TYPES.includes((info.docType ?? '') as never));
    expect(shipped).toHaveLength(8);
    for (const info of shipped) expect(fs.existsSync(path.join(STANDARD_DIR, info.fileName))).toBe(true);
  });

  it('loadStandardTemplate lit le fichier livre', async () => {
    const loaded = await loadStandardTemplate('bail_habitation');
    expect(loaded.equals(fs.readFileSync(path.join(STANDARD_DIR, 'bail_habitation.docx')))).toBe(true);
  });

  it('associe chaque type locatif a son modele', () => {
    expect(standardTemplateForDocType('LEASE_HABITATION')?.key).toBe('bail_habitation');
    expect(standardTemplateForDocType('RENT_STATEMENT')?.key).toBe('releve_locatif');
    expect(standardTemplateForDocType('INCONNU')).toBeUndefined();
  });
});

describe('modeles DOCX standard : rendu', () => {
  it.each(STANDARD_TEMPLATES.map(info => [info.key]))('%s : aucune balise non resolue', key => {
    const template = buildStandardTemplate(key);
    const { tags, sections } = tagsOf(templateText(template));
    const context = fakeContext(tags, sections);

    for (const sanitize of [true, false]) {
      const rendered = renderDocxBuffer(template, context, { sanitize });
      const text = templateText(rendered);
      expect(text).not.toContain('{{');
      expect(text).not.toContain('}}');
      expect(text).not.toContain('@@');
      expect(text).toContain('v-EMETTEUR_NOM');
    }
  });

  it('une section vide affiche son texte de remplacement (inverse) et pas la boucle', () => {
    const template = buildStandardTemplate('compte_rendu_assemblee_generale');
    const text = templateText(
      renderDocxBuffer(template, { AGENDA_ITEMS: [], RESOLUTIONS: [], PROXIES: [] }, { sanitize: false })
    );
    expect(text).toContain('Aucun point d’ordre du jour renseigné.');
    expect(text).toContain('Aucune résolution enregistrée.');
    expect(text).toContain('Aucun pouvoir enregistré.');
  });

  it("les lignes d'un tableau sont repetees pour chaque element", () => {
    const template = buildStandardTemplate('avis_appel_charges');
    const rendered = renderDocxBuffer(
      template,
      {
        LIGNES: [
          { LIGNE_LIBELLE: 'Eau', LIGNE_BASE: '100/1000', LIGNE_MONTANT: '10 000' },
          { LIGNE_LIBELLE: 'Ascenseur', LIGNE_BASE: '100/1000', LIGNE_MONTANT: '5 000' },
          { LIGNE_LIBELLE: 'Gardiennage', LIGNE_BASE: '100/1000', LIGNE_MONTANT: '7 500' }
        ]
      },
      { sanitize: false }
    );
    const xml = new PizZip(rendered).file('word/document.xml')!.asText();
    const text = xmlText(xml);
    for (const label of ['Eau', 'Ascenseur', 'Gardiennage']) expect(text).toContain(label);
    // En-tete + 3 lignes de detail + en-tete et 3 lignes du recapitulatif + refs + colonnes.
    expect(xml.match(/Gardiennage/g)).toHaveLength(1);
  });

  it("la balise vide d'identite reste vide (jamais le nom de la variable)", () => {
    const rendered = renderDocxBuffer(buildStandardTemplate('recu_loyer'), {
      EMETTEUR_NOM: 'Agence',
      EMETTEUR_RCCM: ''
    });
    const footer = xmlText(new PizZip(rendered).file('word/footer1.xml')!.asText());
    expect(footer).not.toContain('EMETTEUR_RCCM');
  });
});

describe('modeles locatifs standard : balises des modeles d’origine', () => {
  const pairs: Array<[string, StandardTemplateKey]> = [
    ['contrat_bail_habitation.docx', 'bail_habitation'],
    ['contrat_bail_commercial.docx', 'bail_commercial'],
    ['Reçu_Loyer.docx', 'recu_loyer'],
    ['Releve_Compte.docx', 'releve_locatif']
  ];

  it.each(pairs)('%s : toutes ses balises figurent dans le modele standard', (original, key) => {
    const originalText = xmlText(
      new PizZip(fs.readFileSync(path.join(MODELS_DIR, original))).file('word/document.xml')!.asText()
    );
    const originalTags = tagsOf(originalText).tags;
    const standardTags = tagsOf(templateText(buildStandardTemplate(key as StandardTemplateKey))).tags;

    expect(originalTags.size).toBeGreaterThan(5);
    const missing = [...originalTags].filter(tag => !standardTags.has(tag));
    expect(missing).toEqual([]);
  });
});

describe('compte rendu standard : balises du generateur', () => {
  it('couvre les balises que le generateur fournit', () => {
    const { tags, sections } = tagsOf(templateText(buildStandardTemplate('compte_rendu_assemblee_generale')));
    for (const tag of [
      'SYNDICATE_NAME',
      'SYNDICATE_ADDRESS',
      'MEETING_TYPE',
      'MEETING_DATE',
      'MEETING_START_TIME',
      'MEETING_END_TIME',
      'MEETING_LOCATION',
      'MEETING_QUORUM',
      'ATTENDANCE_SUMMARY',
      'ATTENDANCE_LOT',
      'ATTENDANCE_PERSON',
      'AGENDA_INDEX',
      'AGENDA_TITLE',
      'AGENDA_DISCUSSION',
      'RESOLUTION_TITLE',
      'RESOLUTION_RESULT',
      'PROXY_GRANTOR',
      'PROXY_REPRESENTATIVE',
      'FINAL_SUMMARY'
    ]) {
      expect(tags.has(tag)).toBe(true);
    }
    expect([...sections].sort()).toEqual(['AGENDA_ITEMS', 'ATTENDANCE', 'PROXIES', 'RESOLUTIONS']);
  });
});

describe('modeles de fin de bail (spec 053)', () => {
  const leaseEnding = STANDARD_TEMPLATES.filter(info => LEASE_ENDING_DOC_TYPES.includes((info.docType ?? '') as never));

  it('porte les 20 types, avec cles, fichiers et noms uniques', () => {
    expect(STANDARD_TEMPLATES).toHaveLength(28);
    expect(leaseEnding).toHaveLength(20);
    for (const docType of LEASE_ENDING_DOC_TYPES) {
      expect(standardTemplateForDocType(docType)?.key).toBe(LEASE_ENDING_TEMPLATE_META[docType].key);
    }
    for (const field of ['key', 'fileName', 'label'] as const) {
      expect(new Set(STANDARD_TEMPLATES.map(info => info[field])).size).toBe(STANDARD_TEMPLATES.length);
    }
    expect(standardTemplateForDocType('LANDLORD_REPOSSESSION_NOTICE')?.label).toBe('Congé du bailleur pour reprise');
    expect(standardTemplateForDocType('LEGAL_CASE_FOLLOWUP_SHEET')?.label).toBe(
      'Fiche de suivi du dossier contentieux'
    );
    expect(standardTemplateForDocType('LEASE_AMENDMENT')?.label).toBe('Avenant enregistré');
  });

  it.each(leaseEnding.map(info => [info.key, info.docType]))(
    '%s : contenu non vide, variables communes, titre et article cites',
    (key, docType) => {
      const meta = LEASE_ENDING_TEMPLATE_META[docType as keyof typeof LEASE_ENDING_TEMPLATE_META];
      const text = templateText(buildStandardTemplate(key as StandardTemplateKey));
      const { tags } = tagsOf(text);
      for (const tag of ['AGENCE_NOM', 'LOCATAIRE_NOM', 'BAIL_NUMERO', 'BAIL_LOYER_MENSUEL']) {
        expect(tags.has(tag)).toBe(true);
      }
      expect(text.toUpperCase()).toContain(meta.title.toUpperCase());
      expect(meta.article.length).toBeGreaterThan(5);
      expect(text).toContain(meta.article);
      expect(meta.article.startsWith('Art. ') || meta.article === PRACTICE_MENTION).toBe(true);
    }
  );

  it('la mention de relecture figure sur les modeles 5, 6, 14, 15, 16 et 17, et sur eux seuls', () => {
    const reviewed = [
      'LANDLORD_REPOSSESSION_NOTICE',
      'NON_RENEWAL_NOTICE',
      'PAYMENT_FORMAL_NOTICE',
      'TERMINATION_REQUEST_LETTER',
      'PAYMENT_PLAN_AGREEMENT',
      'VACATE_COMMITMENT'
    ];
    for (const info of leaseEnding) {
      const text = templateText(buildStandardTemplate(info.key));
      const expected = reviewed.includes(info.docType as string);
      expect(LEASE_ENDING_TEMPLATE_META[info.docType as keyof typeof LEASE_ENDING_TEMPLATE_META].reviewRequired).toBe(
        expected
      );
      expect(text.includes(REVIEW_FOOTER)).toBe(expected);
    }
  });

  it('cite les articles de la spec pour les modeles qui ont une base legale', () => {
    const article = (type: keyof typeof LEASE_ENDING_TEMPLATE_META) => LEASE_ENDING_TEMPLATE_META[type].article;
    expect(article('LANDLORD_REPOSSESSION_NOTICE')).toContain('Art. 440');
    expect(article('RENEWAL_REQUEST_RESPONSE')).toContain('AUDCG');
    expect(article('RENEWAL_REQUEST_RESPONSE')).toContain('124');
    expect(article('PAYMENT_FORMAL_NOTICE')).toContain('133');
    expect(article('TERMINATION_REQUEST_LETTER')).toContain('443');
    expect(article('DEPOSIT_REFUND_LETTER')).toContain('416');
    expect(article('OWNER_END_INSTRUCTION_REQUEST')).toBe(PRACTICE_MENTION);
  });
});
