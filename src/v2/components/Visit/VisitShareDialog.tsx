import { createContext, useContext } from 'react';

import type { Visit } from '../PhotoGallery/dayGroups';
import { ShareDialog } from './ShareDialog';
import { useVisit } from './useVisit';

type VisitPlayers = ReturnType<typeof useVisit>['players'];

export interface SharedVisit {
  visit: Visit;
  /** 行が読み終えている名前。取り直す間も、名前の抜けた画像を作らないために渡す。 */
  players: VisitPlayers;
}

const ShareVisitContext = createContext<(shared: SharedVisit) => void>(
  () => {},
);

/** 訪問の共有を開く関数を、一覧の行へ渡す。 */
export const ShareVisitProvider = ShareVisitContext.Provider;

export const useShareVisit = () => useContext(ShareVisitContext);

/**
 * 訪問の共有ダイアログ。一覧の外に 1 つだけ置く。
 * 行は窓の幅や更新で作り直されるため、行に持たせると開いている途中で消える。
 */
export const VisitShareDialog = ({
  visit,
  players: knownPlayers,
  worldId,
  onClose,
  onRestoreFocus,
}: SharedVisit & {
  worldId: string;
  onClose: () => void;
  onRestoreFocus: () => void;
}) => {
  const { name, world, players } = useVisit(visit);
  return (
    <ShareDialog
      isOpen
      onClose={onClose}
      onRestoreFocus={onRestoreFocus}
      worldName={name}
      worldId={worldId}
      joinDateTime={visit.joinDateTime}
      imageUrl={world.data?.imageUrl ?? world.data?.thumbnailImageUrl ?? null}
      loadingWorld={world.isFetching}
      retryWorld={() => void world.refetch()}
      players={players ?? knownPlayers}
    />
  );
};
