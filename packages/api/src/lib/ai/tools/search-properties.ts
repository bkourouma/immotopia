import { z } from 'zod';
import { PropertyStatus, PropertyType, PropertyTransactionMode } from '@prisma/client';
import { listProperties } from '../../../services/property-service';
import type { CopilotToolDefinition, PropertyCardItem } from '../contracts';
import { assertToolPermission, clampLimit, MAX_TOOL_ITEMS, outcome } from './tool-utils';

const PERMISSION = 'PROPERTIES_VIEW';

const inputSchema = z
  .object({
    // Vide ou absent = lister tous les biens : aucun minimum de caractères.
    q: z.string().trim().max(100).optional(),
    city: z.string().trim().max(100).optional(),
    propertyType: z.nativeEnum(PropertyType).optional(),
    status: z.nativeEnum(PropertyStatus).optional(),
    transactionMode: z.nativeEnum(PropertyTransactionMode).optional(),
    minPrice: z.number().nonnegative().optional(),
    maxPrice: z.number().nonnegative().optional(),
    minBedrooms: z.number().int().min(0).max(50).optional(),
    limit: z.number().int().min(1).max(MAX_TOOL_ITEMS).optional(),
    page: z.number().int().min(1).max(10_000).optional()
  })
  .strict();

/** Champs lus sur un bien de `listProperties` — le reste (propriétaire, e-mail…) est ignoré. */
interface PropertyRow {
  id: string;
  internalReference: string;
  title: string;
  propertyType: string;
  status: string;
  locationZone: string | null;
  address: string;
  price: number | null;
  currency: string;
  bedrooms: number | null;
  surfaceArea: number | null;
  media?: Array<{ fileUrl: string | null }>;
}

export const searchPropertiesTool: CopilotToolDefinition<typeof inputSchema> = {
  name: 'search_properties',
  description:
    "Liste ou recherche les biens immobiliers de l'agence. SANS aucun filtre (ni q), renvoie directement la liste des biens ; q, commune ou zone, type, statut, prix et chambres sont facultatifs. Ne demande JAMAIS de nom à l'utilisateur pour lister. Renvoie au plus 10 biens par page avec le total exact ; truncated indique s'il en reste (page suivante : nextPage).",
  inputSchema,
  jsonSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      q: { type: 'string', description: 'Texte libre : titre, adresse ou référence interne.' },
      city: { type: 'string', description: "Commune ou zone (cherchée dans l'adresse et la zone)." },
      propertyType: { type: 'string', enum: Object.values(PropertyType) },
      status: { type: 'string', enum: Object.values(PropertyStatus) },
      transactionMode: { type: 'string', enum: Object.values(PropertyTransactionMode) },
      minPrice: { type: 'number', minimum: 0 },
      maxPrice: { type: 'number', minimum: 0 },
      minBedrooms: { type: 'integer', minimum: 0 },
      limit: { type: 'integer', minimum: 1, maximum: MAX_TOOL_ITEMS },
      page: {
        type: 'integer',
        minimum: 1,
        description: 'Page à lire (1 par défaut) ; reprendre nextPage du résultat précédent.'
      }
    }
  },
  requiredPermission: PERMISSION,
  feature: 'CORE',
  kind: 'read',
  async execute(input, ctx) {
    assertToolPermission(ctx, PERMISSION);
    const limit = clampLimit(input.limit);
    const page = input.page ?? 1;
    const { properties, total } = await listProperties(ctx.tenantId, ctx.userId, {
      q: input.q || undefined,
      city: input.city || undefined,
      propertyType: input.propertyType,
      status: input.status,
      transactionMode: input.transactionMode,
      minPrice: input.minPrice,
      maxPrice: input.maxPrice,
      minBedrooms: input.minBedrooms,
      // Borné à l'agence dans la requête : total et pagination restent justes.
      excludePublicListings: true,
      page,
      limit
    });

    const rows = properties as unknown as PropertyRow[];

    const items: PropertyCardItem[] = rows.map(p => ({
      id: p.id,
      internalReference: p.internalReference,
      title: p.title,
      propertyType: p.propertyType,
      status: p.status,
      locationZone: p.locationZone ?? null,
      address: p.address,
      price: p.price ?? null,
      currency: p.currency,
      bedrooms: p.bedrooms ?? null,
      surfaceArea: p.surfaceArea ?? null,
      thumbnailUrl: p.media?.[0]?.fileUrl ?? null
    }));

    const truncated = (page - 1) * limit + items.length < total;
    return outcome(
      {
        total,
        count: items.length,
        page,
        truncated,
        nextPage: truncated ? page + 1 : null,
        items: items.map(({ thumbnailUrl: _thumbnail, ...rest }) => rest)
      },
      { type: 'property_results', items, total }
    );
  }
};
