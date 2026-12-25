import { z } from 'zod';

import { LogRecordKeySchema } from '../../logInfo/logRecords';
import { VRChatLogLineSchema } from '../model';

/**
 * 1 回の取り込みで増えたものの一覧。取り込みを元に戻すときは、ここにあるものだけを取り除く。
 *
 * 取り込みは logStore への追記と DB への登録しかしないので、増えたものが分かれば取り込む前に戻せる。
 * 取り込みの後に貯まったログには触れない。
 */
export const ImportJournalSchema = z.object({
  version: z.literal(1),
  /** logStore に足した行。キーは月（`YYYY-MM`） */
  addedLines: z.record(z.string(), z.array(VRChatLogLineSchema)),
  /** DB に登録した出来事。保存済みの行だけから読めるものも入るので、元に戻すときは残る行と照らして消す */
  addedRecords: z.array(LogRecordKeySchema),
});
export type ImportJournal = z.infer<typeof ImportJournalSchema>;
