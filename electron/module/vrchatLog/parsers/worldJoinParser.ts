import { Effect } from 'effect';

import type {
  VRChatLogLine,
  VRChatWorldId,
  VRChatWorldInstanceId,
  VRChatWorldName,
} from '../model';
import {
  VRChatWorldIdSchema,
  VRChatWorldInstanceIdSchema,
  VRChatWorldNameSchema,
} from '../model';
import { parseLogDateTime } from './baseParser';

export interface VRChatWorldJoinLog {
  logType: 'worldJoin';
  joinDate: Date;
  worldId: VRChatWorldId;
  worldInstanceId: VRChatWorldInstanceId;
  worldName: VRChatWorldName;
}

/**
 * ワールド参加ログのパースエラー型
 *
 * 予期されたエラーのみ含む。予期しないエラーは throw して Sentry に送信する。
 */
export type WorldJoinParseError =
  | { type: 'LOG_FORMAT_MISMATCH' }
  | { type: 'INVALID_WORLD_ID'; worldId: string }
  | { type: 'INVALID_INSTANCE_ID'; instanceId: string; worldId: string }
  | { type: 'WORLD_NAME_NOT_FOUND' }
  | { type: 'INVALID_WORLD_NAME'; worldName: string }
  | { type: 'INVALID_DATETIME'; date: string; time: string };

/**
 * ワールド参加ログのパース機能
 */

// 数えるのは、`LOG_PATTERNS` で絞り込んだ後の行。名前の行はふつう ID の行のすぐ後に出るが、2 つ同時に動いた
// VRChat の行が間に入ることがあるので、余裕を持たせる。
const WORLD_NAME_SEARCH_LIMIT = 20;
// 行の最初の [Behaviour] だけを見る。ワールドや人の名前は自由に付けられ、ログの行に似た文字列を含みうるため。
const WORLD_NAME_REGEX = /^[^[]*\[Behaviour\] Joining or Creating Room: (.+)/;
const WORLD_ID_REGEX = /^[^[]*\[Behaviour\] (?=Joining wrld_)/;

export const isWorldIdLine = (line: string): boolean =>
  WORLD_ID_REGEX.test(line);

/** ワールド名の行から名前を取り出す。ほかの行では null を返す */
export const extractWorldName = (line: string): string | null =>
  WORLD_NAME_REGEX.exec(line)?.[1] ?? null;

/** ワールド ID の行と同じ日時の、ワールド名の行を作る */
export const toWorldNameLine = (idLine: string, worldName: string): string =>
  `${WORLD_ID_REGEX.exec(idLine)?.[0] ?? ''}Joining or Creating Room: ${worldName}`;

/**
 * ワールド ID の行（`Joining wrld_`）と組になる、ワールド名の行の位置を返す。
 *
 * 次の ID の行より先は探さない。参加に失敗して名前の行が出なかったときに、次に入ったワールドの名前を
 * 付けないため。全残り行をスキャンすると O(n²) になるため、探す行数にも上限を置く。
 */
export const findWorldNameIndex = (
  lines: readonly string[],
  idIndex: number,
): number | null => {
  const end = Math.min(idIndex + 1 + WORLD_NAME_SEARCH_LIMIT, lines.length);
  for (let i = idIndex + 1; i < end && !isWorldIdLine(lines[i]); i++) {
    if (extractWorldName(lines[i]) !== null) {
      return i;
    }
  }
  return null;
};

/**
 * ログエントリーからワールド参加情報を抽出
 *
 * VRChat ログの "Joining" 行からワールドID・インスタンスID・ワールド名を抽出する。
 * VRChat のログ形式には以下のバリエーションがある:
 * - 標準形式: `Joining wrld_xxx:instanceId`
 * - インスタンスIDなし: `Joining wrld_xxx` (ローカルワールドや新しいログ形式)
 *
 * インスタンスIDが存在しない、または不正な形式の場合はエラーを返す。
 *
 * @param logLines ログ行の配列
 * @param index 現在処理中のログ行のインデックス
 * @returns ワールド参加情報、またはエラー
 */
export const extractWorldJoinInfoFromLogs = (
  logLines: VRChatLogLine[],
  index: number,
): Effect.Effect<VRChatWorldJoinLog, WorldJoinParseError> => {
  const logEntry = logLines[index];

  // コロンとインスタンスIDをオプショナルにしたパターン
  // - グループ3: wrld_xxx (ワールドID)
  // - グループ5: インスタンスID (存在する場合のみ)
  const regex =
    /(\d{4}\.\d{2}\.\d{2}) (\d{2}:\d{2}:\d{2}) .* \[Behaviour\] Joining (wrld_[a-f0-9-]+)(:(.*))?$/;
  const matches = logEntry.match(regex);

  if (!matches) {
    return Effect.fail({ type: 'LOG_FORMAT_MISMATCH' });
  }

  const date = matches[1];
  const time = matches[2];
  const worldId = matches[3];
  // matches[4] はコロン付き全体 (e.g. ":12345"), matches[5] がインスタンスID部分
  const instanceId = matches[5];

  // ワールドIDの検証
  const worldIdResult = VRChatWorldIdSchema.safeParse(worldId);
  if (!worldIdResult.success) {
    return Effect.fail({ type: 'INVALID_WORLD_ID', worldId });
  }
  const validatedWorldId = worldIdResult.data;

  // インスタンスIDの検証
  // VRChat ログにインスタンスIDが含まれない場合（ローカルワールド等）や、
  // 予期しない形式の場合（wrld_xxx がインスタンスIDとして記録される等）はエラーを返す
  if (instanceId === undefined || instanceId === '') {
    return Effect.fail({
      type: 'INVALID_INSTANCE_ID',
      instanceId: instanceId ?? '',
      worldId,
    });
  }

  const instanceIdResult = VRChatWorldInstanceIdSchema.safeParse(instanceId);
  if (!instanceIdResult.success) {
    return Effect.fail({ type: 'INVALID_INSTANCE_ID', instanceId, worldId });
  }
  const validatedInstanceId = instanceIdResult.data;

  const nameIndex = findWorldNameIndex(logLines, index);
  const foundWorldName =
    nameIndex === null ? null : extractWorldName(logLines[nameIndex]);

  if (!foundWorldName) {
    return Effect.fail({ type: 'WORLD_NAME_NOT_FOUND' });
  }

  const joinDate = parseLogDateTime(date, time);
  // 不正な日時はバッチ全体を止めず、型付きエラーとして収集する（部分的成功の維持）
  if (Number.isNaN(joinDate.getTime())) {
    return Effect.fail({ type: 'INVALID_DATETIME', date, time });
  }

  // ワールド名も worldId/instanceId と同様に safeParse で検証する。
  // .parse() だと空白のみのワールド名で throw し、Effect の Exit 外で Defect 化して
  // 同一バッチのログ解析全体を巻き込むため、型付きエラーに統一する。
  const worldNameResult = VRChatWorldNameSchema.safeParse(foundWorldName);
  if (!worldNameResult.success) {
    return Effect.fail({
      type: 'INVALID_WORLD_NAME',
      worldName: foundWorldName,
    });
  }
  const validatedWorldName = worldNameResult.data;

  return Effect.succeed({
    logType: 'worldJoin',
    joinDate,
    worldInstanceId: validatedInstanceId,
    worldId: validatedWorldId,
    worldName: validatedWorldName,
  });
};
