import { desc } from 'drizzle-orm';

import { getDB } from '../../lib/db/client';
import { vrchatPlayerLeaveLogs } from '../../lib/db/schema';
import type { VRChatPlayerLeaveLogModel } from './playerLeaveLog.model';

export const findLatestPlayerLeaveLog =
  async (): Promise<VRChatPlayerLeaveLogModel | null> =>
    getDB()
      .select()
      .from(vrchatPlayerLeaveLogs)
      .orderBy(desc(vrchatPlayerLeaveLogs.leaveDateTime))
      .limit(1)
      .get() ?? null;
