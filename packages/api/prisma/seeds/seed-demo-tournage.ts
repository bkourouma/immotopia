/**
 * Jeu de données du tournage (Matinales de l'Immobilier Digital, 10/12/2026) :
 * agence « Horizon Immobilier », gestion locative et syndic.
 *
 * Enchaîne common (agence, abonnement, gestionnaire) -> locatif -> syndic, puis
 * affiche un résumé. Idempotent : relancé, il vide l'agence du tournage (et
 * seulement elle) avant de tout recréer. Refuse la production.
 *
 * Usage : npm run db:seed:demo-tournage -w @immotopia/api
 * Détails : prisma/seeds/tournage/README.md
 */

// ⚠ Avant tout import : aucun envoi sortant (SMTP, SMS, WhatsApp, signature).
process.env.EMAIL_SMTP_HOST = '127.0.0.1';
process.env.EMAIL_SMTP_PORT = '1';
process.env.EMAIL_SMTP_USER = '';
process.env.EMAIL_SMTP_PASS = '';
process.env.SENDGRID_API_KEY = '';
process.env.TWILIO_ACCOUNT_SID = '';
process.env.TWILIO_AUTH_TOKEN = '';
process.env.TWILIO_WHATSAPP_FROM = '';
process.env.WASENDER_API_KEY = '';
process.env.WHATSAPP_PROVIDER = 'aucun';
process.env.WHATSAPP_INVENTORY_TRANSPORT = 'disabled';
process.env.SMS_PROVIDER = 'disabled';
process.env.SIGNATURE_PROVIDER = 'log';

// Bruit : requêtes SQL et avertissements du garde multi-agence (mode « warn »).
const ecrire = process.stdout.write.bind(process.stdout) as (...args: unknown[]) => boolean;
process.stdout.write = ((chunk: string | Uint8Array, ...reste: unknown[]) => {
  const texte = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
  if (/^prisma:query/.test(texte) || texte.includes('Tenant guard')) return true;
  return ecrire(chunk, ...reste);
}) as typeof process.stdout.write;

import { PrismaClient } from '@prisma/client';

import { assertNotProduction } from './assert-not-production';
import { MANAGER_EMAIL, TENANT_ID, TOURNAGE_PASSWORD, seedTournageCommon } from './tournage/common';
import { compteursLocatif, ecrireFichierRetourBanque, seedTournageLocatif } from './tournage/locatif';
import { seedTournageSyndic } from './tournage/syndic';

async function main(): Promise<void> {
  assertNotProduction('seed-demo-tournage.ts');
  const prisma = new PrismaClient({ log: [] });
  try {
    const ctx = await seedTournageCommon(prisma);
    await seedTournageLocatif(prisma, ctx);
    await seedTournageSyndic(prisma, ctx);

    const retour = await ecrireFichierRetourBanque(prisma);

    console.log('\n──────────── RÉSUMÉ DU TOURNAGE ────────────');
    console.log(`Agence       : Horizon Immobilier (${TENANT_ID})`);
    console.log(`Gestionnaire : ${MANAGER_EMAIL} / ${TOURNAGE_PASSWORD}`);
    console.log('Portail propriétaire : mariam.kone@example.ci (même mot de passe)');
    console.log('Portail locataire    : serge.kouassi@example.ci (actif à la création du bail)');
    for (const [cle, valeur] of Object.entries(await compteursLocatif(prisma))) {
      console.log(`  ${cle.padEnd(26)} ${String(valeur).padStart(4)}`);
    }
    console.log(
      retour ? `Fichier de retour banque : ${retour}` : 'Fichier de retour banque : non écrit (aucun mandat actif).'
    );
  } finally {
    await prisma.$disconnect();
  }
}

main()
  .catch(e => {
    console.error('ÉCHEC :', e);
    process.exitCode = 1;
  })
  .finally(() => process.exit(process.exitCode ?? 0));
