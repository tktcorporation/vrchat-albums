import { z } from 'zod';

import { BaseValueObject } from '../../lib/baseValueObject.js';

// Re-export Branded Types from shared module
export {
  castToVRChatLogLine,
  OptionalVRChatPlayerIdSchema,
  type VRChatLogLine,
  VRChatLogLineSchema,
  type VRChatPlayerId,
  VRChatPlayerIdSchema,
  type VRChatPlayerName,
  VRChatPlayerNameSchema,
  type VRChatWorldId,
  VRChatWorldIdSchema,
  type VRChatWorldName,
  VRChatWorldNameSchema,
} from '../../lib/brandedTypes.js';
// Re-export validation functions from shared module
export {
  isValidVRChatPlayerId,
  isValidVRChatPlayerName,
  isValidVRChatWorldId,
  isValidVRChatWorldInstanceId,
  isValidVRChatWorldName,
} from '../../lib/vrchatIdValidation.js';

export { BaseValueObject }; // Re-export for backward compatibility

// Import validation function for VRChatWorldInstanceId
import { isValidVRChatWorldInstanceId } from '../../lib/vrchatIdValidation.js';

/**
 * VRChatのログ行の保存先（標準形式）
 * 例: logStore-2024-05.txt、圧縮した月は logStore-2024-05.txt.gz
 */
class VRChatLogStoreFilePath extends BaseValueObject<
  'VRChatLogStoreFilePath',
  string
> {}

/**
 * VRChatワールドインスタンスID
 */
class VRChatWorldInstanceId extends BaseValueObject<
  'VRChatWorldInstanceId',
  string
> {}

export type { VRChatLogStoreFilePath, VRChatWorldInstanceId };

export const VRChatLogStoreFilePathRegex =
  /(logStore-\d{4}-\d{2}(?:-\d{14})?\.txt(?:\.gz)?$|logStore\.txt$)/;
export const VRChatLogStoreFilePathSchema = z
  .string()
  .superRefine((value, ctx) => {
    if (!VRChatLogStoreFilePathRegex.test(value)) {
      ctx.addIssue({
        code: 'custom',
        message: `Invalid log store file path. Expected format: 'logStore-YYYY-MM.txt', 'logStore-YYYY-MM.txt.gz', 'logStore-YYYY-MM-YYYYMMDDHHMMSS.txt', or 'logStore.txt'. Received: "${value}"`,
      });
    }
  })
  .transform((value) => {
    return new VRChatLogStoreFilePath(value);
  });

export const VRChatWorldInstanceIdSchema = z
  .string()
  .superRefine((value, ctx) => {
    if (!isValidVRChatWorldInstanceId(value)) {
      ctx.addIssue({
        code: 'custom',
        message: `Invalid VRChat World Instance ID format. Expected: alphanumeric string, UUID, or with ~region(region_code) suffix. Received: "${value}"`,
      });
    }
  })
  .transform((value) => new VRChatWorldInstanceId(value));
