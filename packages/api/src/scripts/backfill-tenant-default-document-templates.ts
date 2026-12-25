/**
 * Outil d'exploitation : rattrapage des modèles de documents par défaut des
 * agences existantes (bail habitation / commercial, quittance de loyer, relevé).
 * Production :
 *   docker exec immotopia-prod-api node dist/scripts/backfill-tenant-default-document-templates.js [--apply] [--tenant <id>] [--refresh --type <TYPE>]
 *
 * `--dry-run` (défaut) affiche ce qui serait créé sans rien écrire ; `--apply`
 * écrit. Idempotent : un type pour lequel l'agence a déjà un modèle (même
 * supprimé) n'est jamais touché. Code de sortie non nul en cas d'erreur.
 *
 * `--refresh --type <TYPE>` (répétable, ex. RENT_RECEIPT) met aussi à jour les copies
 * existantes de ces types : le fichier est remplacé seulement s'il est identique à une
 * version livrée auparavant (jamais modifié par l'agence), et le nom seulement s'il est
 * encore un ancien nom livré. Un modèle personnalisé n'est jamais touché ; les documents
 * déjà émis non plus. Sans `--refresh`, rien d'existant n'est modifié.
 */
import { DocumentType } from '@prisma/client';
import { prisma, disconnectDatabase } from '../utils/database';
import { flushAuditEvents } from '../services/audit-service';
import {
  DEFAULT_TEMPLATES,
  errMsg,
  ensureTenantDefaultDocumentTemplates,
  refreshTenantDefaultDocumentTemplates
} from '../services/default-document-templates-seeding';

export interface BackfillArgs {
  apply: boolean;
  tenantId?: string;
  refresh: boolean;
  types: DocumentType[];
}

export function parseBackfillArgs(argv: string[]): BackfillArgs {
  let apply = false;
  let tenantId: string | undefined;
  let refresh = false;
  const types: DocumentType[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') apply = true;
    else if (arg === '--dry-run') apply = false;
    else if (arg === '--refresh') refresh = true;
    else if (arg === '--type') {
      const value = argv[i + 1];
      const known = DEFAULT_TEMPLATES.find(config => config.type === value);
      if (!known) {
        throw new Error(`--type exige un type livré (${DEFAULT_TEMPLATES.map(config => config.type).join(', ')}).`);
      }
      if (!types.includes(known.type)) types.push(known.type);
      i += 1;
    } else if (arg === '--tenant') {
      tenantId = argv[i + 1];
      if (!tenantId || tenantId.startsWith('--')) throw new Error('--tenant exige un identifiant.');
      i += 1;
    } else {
      throw new Error(
        `Option inconnue : ${arg} (options : --dry-run, --apply, --tenant <id>, --refresh --type <TYPE>)`
      );
    }
  }
  if (refresh && types.length === 0) throw new Error('--refresh exige au moins un --type <TYPE>.');
  if (!refresh && types.length > 0) throw new Error('--type exige --refresh.');
  return { apply, tenantId, refresh, types };
}

async function main(): Promise<void> {
  let exitCode = 0;
  try {
    const args = parseBackfillArgs(process.argv.slice(2));
    console.log(`Modèles par défaut des agences (${args.apply ? 'écriture' : 'simulation, aucune écriture'})`);
    const tenants = await prisma.tenant.findMany({
      where: args.tenantId ? { id: args.tenantId } : {},
      select: { id: true, name: true },
      orderBy: { createdAt: 'asc' }
    });
    if (args.tenantId && tenants.length === 0) throw new Error(`Agence introuvable : ${args.tenantId}`);
    for (const tenant of tenants) {
      const report = await ensureTenantDefaultDocumentTemplates(tenant.id, { dryRun: !args.apply });
      const verb = args.apply ? 'créé(s)' : 'à créer';
      console.log(
        `${tenant.name} (${tenant.id}) : ${report.created.length} ${verb} [${report.created.join(', ')}], ` +
          `${report.skipped.length} déjà présent(s), ${report.errors.length} en erreur.`
      );
      if (report.errors.length > 0) exitCode = 1;
      if (args.refresh) {
        const update = await refreshTenantDefaultDocumentTemplates(tenant.id, {
          types: args.types,
          dryRun: !args.apply
        });
        const done = args.apply ? 'mis à jour' : 'à mettre à jour';
        console.log(
          `${tenant.name} (${tenant.id}) : ${update.refreshed.length} fichier(s) ${done} [${update.refreshed.join(', ')}], ` +
            `${update.renamed.length} nom(s) seul(s) [${update.renamed.join(', ')}], ` +
            `${update.unchanged.length} laissé(s) intact(s), ${update.errors.length} en erreur.`
        );
        if (update.errors.length > 0) exitCode = 1;
      }
    }
  } catch (error) {
    console.error(`Échec : ${errMsg(error)}`);
    exitCode = 1;
  }
  try {
    await flushAuditEvents();
    await disconnectDatabase();
  } catch (error) {
    console.error(`Fermeture : ${errMsg(error)}`);
  }
  process.exit(exitCode);
}

if (require.main === module) {
  void main();
}
