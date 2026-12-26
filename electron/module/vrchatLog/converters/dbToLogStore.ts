import * as datefns from 'date-fns';

import type { LogRecords } from '../../logInfo/logRecords';

/** DB の出来事を、VRChat のログと同じ形の行に戻したもの。ワールド参加は 2 行、ほかは 1 行になる */
export type RecordLines = readonly [first: string, ...rest: string[]];

const formatLine = (at: Date, event: string): string =>
  `${datefns.format(at, 'yyyy.MM.dd HH:mm:ss')} Log        -  [Behaviour] ${event}`;

const playerLabel = (player: {
  playerName: string;
  playerId: string | null;
}): string =>
  player.playerId
    ? `${player.playerName} (${player.playerId})`
    : player.playerName;

/** DB の出来事を、ログの行に戻す。日時は、VRChat のログと同じく PC の時刻帯で書く */
export const logRecordsToLines = ({
  worldJoins,
  playerJoins,
  playerLeaves,
}: LogRecords): RecordLines[] => [
  ...worldJoins.map((record): RecordLines => [
    formatLine(
      record.joinDateTime,
      `Joining ${record.worldId}:${record.worldInstanceId}`,
    ),
    formatLine(
      record.joinDateTime,
      `Joining or Creating Room: ${record.worldName}`,
    ),
  ]),
  ...playerJoins.map((record): RecordLines => [
    formatLine(record.joinDateTime, `OnPlayerJoined ${playerLabel(record)}`),
  ]),
  ...playerLeaves.map((record): RecordLines => [
    formatLine(record.leaveDateTime, `OnPlayerLeft ${playerLabel(record)}`),
  ]),
];
