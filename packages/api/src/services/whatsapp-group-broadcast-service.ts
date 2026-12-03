import * as fs from 'fs/promises';
import * as path from 'path';
import { randomBytes } from 'crypto';
import { logger } from '../utils/logger';
import { getProjectRoot } from '../utils/project-root';
import { assertUploadMatchesDeclaredType } from '../utils/file-signature';
import {
  configureWhatsAppProvider,
  getConfiguredWhatsAppProvider,
  sendImage,
  sendText,
  type WhatsAppProviderKind
} from './providers/whatsapp.provider';
import { env } from '../config/env';
import { assertWhatsappGroupAllowedForTenant } from './whatsapp-group-access';

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png']);

export interface SendManualGroupBroadcastInput {
  tenantId: string;
  message: string;
  imageFile?: Express.Multer.File;
}

export interface SendManualGroupBroadcastResult {
  provider: WhatsAppProviderKind;
  messageId?: string;
  mediaUrl?: string | null;
  usedFallbackTextOnly?: boolean;
}

function getApiBaseUrl(): string {
  return (env.API_URL || env.BACKEND_URL || `http://localhost:${env.PORT || 8001}`).replace(/\/+$/, '');
}

function getGroupBroadcastTarget(): string {
  const target = env.WHATSAPP_GROUP_BROADCAST_TO?.trim();
  if (!target) {
    throw new Error('WHATSAPP_GROUP_BROADCAST_TO non configure');
  }
  return target;
}

function normalizeMessage(raw: string): string {
  return String(raw || '')
    .replace(/\r\n/g, '\n')
    .trim();
}

function validateImageFile(file: Express.Multer.File): void {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.mimetype || '')) {
    throw new Error('Type image invalide. Formats acceptes: JPEG, PNG');
  }
}

async function saveBroadcastImage(
  tenantId: string,
  file: Express.Multer.File
): Promise<{ relativeUrl: string; absoluteUrl: string }> {
  // Extension dérivée du type réel (octets), jamais de `originalname`.
  const { extension: ext } = assertUploadMatchesDeclaredType(file, { allowedKinds: ['jpg', 'png'] });
  const projectRoot = getProjectRoot();
  const uploadDir = path.join(projectRoot, 'uploads', 'whatsapp', 'group-broadcast', tenantId);
  await fs.mkdir(uploadDir, { recursive: true });

  const fileName = `group-${Date.now()}-${randomBytes(5).toString('hex')}${ext}`;
  const fullPath = path.join(uploadDir, fileName);

  await fs.writeFile(fullPath, file.buffer);

  const relativeUrl = `/uploads/whatsapp/group-broadcast/${tenantId}/${fileName}`;
  return {
    relativeUrl,
    absoluteUrl: `${getApiBaseUrl()}${relativeUrl}`
  };
}

export async function sendManualGroupBroadcast(
  input: SendManualGroupBroadcastInput
): Promise<SendManualGroupBroadcastResult> {
  assertWhatsappGroupAllowedForTenant(input.tenantId);

  const message = normalizeMessage(input.message);
  const hasImage = Boolean(input.imageFile);

  if (!message && !hasImage) {
    throw new Error('Le message ou une image est requis');
  }
  if (message.length > 4000) {
    throw new Error('Message trop long (max 4000 caracteres)');
  }

  const target = getGroupBroadcastTarget();

  if (!configureWhatsAppProvider()) {
    throw new Error('Provider WhatsApp non configure');
  }
  const provider = getConfiguredWhatsAppProvider();
  if (!provider) {
    throw new Error('Provider WhatsApp non configure');
  }

  let relativeMediaUrl: string | null = null;

  if (input.imageFile) {
    validateImageFile(input.imageFile);
    const upload = await saveBroadcastImage(input.tenantId, input.imageFile);
    relativeMediaUrl = upload.relativeUrl;

    try {
      const result = await sendImage({
        to: target,
        mediaUrl: upload.absoluteUrl,
        mediaBuffer: input.imageFile.buffer,
        mediaMimeType: input.imageFile.mimetype || 'image/jpeg',
        caption: message || undefined
      });

      logger.info('WhatsApp group broadcast sent with image', {
        tenantId: input.tenantId,
        provider
      });

      return {
        provider,
        messageId: result.messageId,
        mediaUrl: relativeMediaUrl
      };
    } catch (error) {
      if (!message) {
        throw error;
      }

      logger.warn('WhatsApp group image broadcast failed, fallback to text', {
        tenantId: input.tenantId,
        provider,
        error: error instanceof Error ? error.message : String(error)
      });

      const result = await sendText({ to: target, body: message });
      return {
        provider,
        messageId: result.messageId,
        mediaUrl: relativeMediaUrl,
        usedFallbackTextOnly: true
      };
    }
  }

  const result = await sendText({ to: target, body: message });
  logger.info('WhatsApp group broadcast sent', {
    tenantId: input.tenantId,
    provider
  });

  return {
    provider,
    messageId: result.messageId,
    mediaUrl: null
  };
}
