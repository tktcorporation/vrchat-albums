import { useMemo } from 'react';

import type { Visit } from '../PhotoGallery/dayGroups';
import { useDetailsReady } from './detailsReady';
import { useSessionPlayers } from './hooks/useSessionPlayers';
import { useWorldInfo, useWorldName } from './useWorldInfo';

/** 訪問 1 件の表示に要る情報（ワールド名・種別・いた人）をまとめて返す。 */
export const useVisit = ({
  worldInfo,
  joinDateTime,
}: Pick<Visit, 'worldInfo' | 'joinDateTime'>) => {
  const name = useWorldName(worldInfo);
  const world = useWorldInfo(worldInfo?.worldId ?? null);
  const ready = useDetailsReady();
  const sessionPlayers = useSessionPlayers(
    joinDateTime,
    ready && worldInfo !== null,
  );
  // 入り直した人は参加ログに複数回現れるため、名前で 1 人にまとめる。
  const players = useMemo(
    () =>
      sessionPlayers
        ? [
            ...new Map(
              sessionPlayers.map((player) => [player.playerName, player]),
            ).values(),
          ]
        : null,
    [sessionPlayers],
  );

  return {
    name,
    world,
    players,
    playerCount: players?.length ?? null,
    worldUrl: worldInfo
      ? worldInfo.worldInstanceId
        ? `https://vrchat.com/home/launch?worldId=${worldInfo.worldId}&instanceId=${worldInfo.worldInstanceId}`
        : `https://vrchat.com/home/world/${worldInfo.worldId}/info`
      : null,
  };
};
