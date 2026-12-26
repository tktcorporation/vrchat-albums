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
 * VRChatワールドインスタンスID
 */
class VRChatWorldInstanceId extends BaseValueObject<
  'VRChatWorldInstanceId',
  string
> {}

export type { VRChatWorldInstanceId };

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
