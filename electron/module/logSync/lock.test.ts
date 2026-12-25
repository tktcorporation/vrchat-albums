import { describe, expectTypeOf, it } from 'vitest';

import type { insertLogInfos, replaceLogRecords } from '../logInfo/logRecords';
import type { loadLogInfoIndexFromVRChatLog } from '../logInfo/service';
import type {
  appendLinesByMonth,
  appendLoglinesToFile,
  removeLogLines,
} from '../vrchatLog/fileHandlers/logStorageManager';
import type { removeLinesFromFile } from '../vrchatLog/fileHandlers/logStoreFiles';
import type { appendLoglinesToFileFromLogFilePathList } from '../vrchatLog/vrchatLogController';
import type { insertVRChatPlayerJoinLogs } from '../VRChatPlayerJoinLogModel/playerJoinInfoLog.model';
import type { insertVRChatPlayerLeaveLogs } from '../VRChatPlayerLeaveLogModel/playerLeaveLog.model';
import type { insertVRChatWorldJoinLogs } from '../vrchatWorldJoinLog/VRChatWorldJoinLogModel/s_model';
import type { LogSyncLock } from './lock';

/**
 * 保存したログのファイルか、ログから作った DB の行を書き換える関数。足したら、ここにも足す。
 * 証拠を求めない関数が混ざると、テストの実行ではなく型検査（`pnpm lint`）が落ちる。
 */
type Writers = [
  typeof appendLinesByMonth,
  typeof appendLoglinesToFile,
  typeof appendLoglinesToFileFromLogFilePathList,
  typeof insertLogInfos,
  typeof insertVRChatPlayerJoinLogs,
  typeof insertVRChatPlayerLeaveLogs,
  typeof insertVRChatWorldJoinLogs,
  typeof loadLogInfoIndexFromVRChatLog,
  typeof removeLinesFromFile,
  typeof removeLogLines,
  typeof replaceLogRecords,
];

describe('LogSyncLock', () => {
  it('ログを書き換える関数は、どれも最初の引数で排他を取った証拠を求める', () => {
    expectTypeOf<Parameters<Writers[number]>[0]>().toEqualTypeOf<LogSyncLock>();
  });

  it('排他を取らずに作った値は、証拠として渡せない', () => {
    expectTypeOf<object>().not.toExtend<LogSyncLock>();
  });
});
