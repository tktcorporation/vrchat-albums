import { CheckIcon, Copy, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { trpcReact } from '@/trpc';

import { ICON_SIZE } from '../../constants/ui';
import { useI18n } from '../../i18n/store';
import {
  getInstanceTypeColor,
  getInstanceTypeLabel,
  shouldShowInstanceTypeBadge,
} from '../../utils/instanceTypeUtils';
import { usePlayerListDisplay } from './hooks/usePlayerListDisplay';
import { useQueryQueue } from './hooks/useQueryQueue';
import { useSessionInfoBatch } from './hooks/useSessionInfoBatch';
import { useShareActions } from './hooks/useShareActions';
import { PlatformBadge } from './PlatformBadge';
import { type Player, PlayerList } from './PlayerList';
import { ShareDialog } from './ShareDialog';
import { VisitHeading } from './VisitHeading';

/**
 * LocationGroupHeaderのプロパティ定義
 * @param worldId - ワールドのID
 * @param worldName - ワールドの名前
 * @param worldInstanceId - ワールドインスタンスのID
 * @param photoCount - 写真の枚数
 * @param joinDateTime - ワールドに参加した日時
 */
interface LocationGroupHeaderProps {
  worldId: string | null;
  worldName: string | null;
  worldInstanceId: string | null;
  photoCount: number;
  joinDateTime: Date;
}

/**
 * 写真グループのヘッダー部分を表示するコンポーネント。
 * 共有ボタンやプレイヤー一覧モーダルなどを管理する。
 */
export const LocationGroupHeader = ({
  worldId,
  worldName,
  worldInstanceId,
  photoCount,
  joinDateTime,
}: LocationGroupHeaderProps) => {
  const { t } = useI18n();
  const {
    isShareModalOpen,
    openShareModal,
    closeShareModal,
    openWorldLink,
    copyPlayersToClipboard,
  } = useShareActions();

  // State

  const [shouldLoadDetails, setShouldLoadDetails] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  // Refs
  const containerRef = useRef<HTMLDivElement>(null);
  const visibilityTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Query queueing to prevent too many simultaneous requests
  // Priority based on scroll position - elements higher up get higher priority
  const queryPriority = Math.max(
    0,
    10 - Math.floor((containerRef.current?.offsetTop ?? 0) / 500),
  );
  const canExecuteQuery = useQueryQueue(
    isVisible && shouldLoadDetails,
    queryPriority,
    20,
  );

  // Query enablement state for cancellation control
  const [queryEnabled, setQueryEnabled] = useState(false);

  // VRChat API からワールドの詳細情報を取得（サムネイルなど）
  const {
    data: details,
    isFetching: loadingWorld,
    refetch: reloadWorld,
  } = trpcReact.vrchatApi.getVrcWorldInfoByWorldId.useQuery(worldId ?? '', {
    enabled: worldId !== null && worldId !== '' && canExecuteQuery,
    staleTime: 1000 * 60 * 5,
    gcTime: 1000 * 60 * 30,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // プレイヤー情報のみバッチ取得で効率化（500msのウィンドウ）
  const { players: playersResult, isLoading: isPlayersLoading } =
    useSessionInfoBatch(joinDateTime, canExecuteQuery && queryEnabled);

  // Derived state

  // プレイヤーリストの重複を除去（rejoinしたプレイヤーが複数回表示されるのを防ぐ）
  // useMemo: findIndex を使った重複除去は O(n^2) のため、playersResult が
  // 変わっていない毎レンダーで走らせない。また同じ配列参照を維持することで
  // PlayerList 等の子コンポーネントの不要な再レンダーも防ぐ
  const players = useMemo(
    () =>
      Array.isArray(playersResult)
        ? playersResult.filter(
            (player, index, arr) =>
              arr.findIndex((p) => p.playerName === player.playerName) ===
              index,
          )
        : null,
    [playersResult],
  );

  // プレイヤーリスト表示のカスタムフック
  const {
    maxVisiblePlayers,
    isHovered,
    setIsHovered,
    tooltipPosition,
    isCopied,
    playerListContainerRef,
    handleMouseMove,
    handleCopyPlayers: handleCopyPlayersUI,
  } = usePlayerListDisplay(players);

  // Event handlers
  /** プレイヤー名一覧をクリップボードへコピーする */
  const handleCopyPlayers = async () => {
    if (!players) {
      return;
    }
    const playerNames = players.map((p) => p.playerName);
    await copyPlayersToClipboard(playerNames);
    handleCopyPlayersUI();
  };

  // Effects
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            // Clear any existing timeout
            if (visibilityTimeoutRef.current) {
              clearTimeout(visibilityTimeoutRef.current);
            }
            // Set visible immediately for UI updates
            setIsVisible(true);
            // 適度なデバウンス時間でクエリ実行を制限
            visibilityTimeoutRef.current = setTimeout(() => {
              setShouldLoadDetails(true);
              setQueryEnabled(true);
            }, 20); // 最小限のデバウンスで最高速レスポンス
          } else {
            // Clear timeout if element becomes invisible before timeout
            if (visibilityTimeoutRef.current) {
              clearTimeout(visibilityTimeoutRef.current);
            }
            setIsVisible(false);
            // Disable queries immediately when leaving viewport
            setQueryEnabled(false);
            // Add longer delay before disabling details loading to allow for smooth scrolling
            // This prevents queries from being cancelled and restarted rapidly
            visibilityTimeoutRef.current = setTimeout(() => {
              setShouldLoadDetails(false);
            }, 300); // バランスの取れた遅延でちらつき防止
          }
        }
      },
      {
        root: null, // Use viewport as root
        rootMargin: '200px', // 早期読み込みのための拡張マージン
        threshold: 0.1, // 10%表示で反応
      },
    );

    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => {
      observer.disconnect();
      if (visibilityTimeoutRef.current) {
        clearTimeout(visibilityTimeoutRef.current);
      }
    };
  }, []);

  // Reset query enabled state when component unmounts or becomes invisible
  useEffect(() => {
    if (!isVisible) {
      setQueryEnabled(false);
    }
  }, [isVisible]);

  // ワールドリンク
  const worldLink = worldInstanceId
    ? `https://vrchat.com/home/launch?worldId=${worldId}&instanceId=${worldInstanceId}`
    : `https://vrchat.com/home/world/${worldId}/info`;

  if (worldId === null) {
    return (
      <VisitHeading
        title={t('locationHeader.ungrouped')}
        date={joinDateTime}
        photoCount={photoCount}
      />
    );
  }

  return (
    <div ref={containerRef}>
      <VisitHeading
        title={details?.name || worldName || worldId}
        date={joinDateTime}
        photoCount={photoCount}
        thumbnail={details?.thumbnailImageUrl}
        onShare={openShareModal}
        onOpenWorld={() => openWorldLink(worldLink)}
        badges={
          <>
            {worldInstanceId &&
              shouldShowInstanceTypeBadge(worldInstanceId) && (
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-xs ${getInstanceTypeColor(worldInstanceId)}`}
                >
                  {getInstanceTypeLabel(worldInstanceId)}
                </span>
              )}
            {details?.unityPackages?.length ? (
              <div className="flex gap-2 shrink-0">
                {[
                  ...new Set(details.unityPackages.map((pkg) => pkg.platform)),
                ].map((platform) => (
                  <PlatformBadge key={platform} platform={platform} />
                ))}
              </div>
            ) : null}
          </>
        }
      >
        <span className="border-l border-border pl-3 flex items-center gap-1.5">
          <Users aria-hidden className="size-3.5" />
          {isPlayersLoading || players === null ? (
            <span
              aria-label={t('common.loading')}
              className="h-3 w-16 rounded bg-muted animate-pulse"
            />
          ) : (
            <span>{players.length}</span>
          )}
        </span>
        {!isPlayersLoading &&
          players &&
          (players.length === 0 ? (
            <span className="truncate">{t('locationHeader.noPlayerInfo')}</span>
          ) : (
            <button
              type="button"
              ref={playerListContainerRef}
              className="flex min-w-0 flex-1 items-center gap-2 hover:text-foreground focus-visible:outline-ring"
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
              onMouseMove={handleMouseMove}
              onClick={() => void handleCopyPlayers()}
              title={t('locationHeader.clickToCopy')}
            >
              {isCopied ? (
                <span className="text-success flex items-center gap-2">
                  <CheckIcon className={ICON_SIZE.sm.class} />
                  {t('locationHeader.copied')}
                </span>
              ) : (
                <>
                  <PlayerList
                    players={players}
                    maxVisiblePlayers={maxVisiblePlayers}
                  />
                  <Copy aria-hidden className="size-3.5 shrink-0" />
                </>
              )}
              {createPortal(
                <div
                  style={{
                    position: 'fixed',
                    visibility: isHovered ? 'visible' : 'hidden',
                    top: tooltipPosition.top,
                    left: tooltipPosition.left,
                  }}
                  className="pointer-events-none z-50 max-w-md p-4 bg-popover text-popover-foreground text-sm rounded-lg shadow-lg border border-border"
                >
                  <div className="flex flex-wrap gap-2">
                    {players.map((p: Player) => (
                      <span key={p.id} className="bg-muted px-2 py-1 rounded">
                        {p.playerName}
                      </span>
                    ))}
                  </div>
                </div>,
                document.body,
              )}
            </button>
          ))}
      </VisitHeading>
      <ShareDialog
        isOpen={isShareModalOpen}
        onClose={closeShareModal}
        worldName={details?.name ?? worldName}
        worldId={worldId}
        joinDateTime={joinDateTime}
        imageUrl={details?.imageUrl ?? null}
        loadingWorld={loadingWorld}
        retryWorld={worldId ? () => void reloadWorld() : undefined}
        players={players}
      />
    </div>
  );
};
