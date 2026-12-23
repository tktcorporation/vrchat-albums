import { format } from 'date-fns';
import { ArrowUpRight, Copy, Share2 } from 'lucide-react';
import { type ReactNode, useId, useRef, useState } from 'react';

import { cn } from '@/components/lib/utils';
import { Button } from '@/components/ui/button';
import { trpcReact } from '@/trpc';

import { useToast } from '../../hooks/use-toast';
import { useI18n } from '../../i18n/store';
import {
  getInstanceType,
  getInstanceTypeLabel,
} from '../../utils/instanceTypeUtils';
import type { Visit } from '../PhotoGallery/dayGroups';
import { ShareDialog } from './ShareDialog';
import type { useVisit } from './useVisit';
import { WorldImage } from './WorldImage';

interface VisitCardTriggerProps {
  visit: Visit;
  details: ReturnType<typeof useVisit>;
  className?: string;
  children: ReactNode;
  /** 一覧の行からは右へ、帯からは下へ開く。 */
  placement: 'side' | 'below';
  onOpenChange?: (open: boolean) => void;
  /**
   * 押す場所にマウスが載ったか。共有のダイアログは React の木ではこの部品の子になり、
   * 外側の要素で受けると、ダイアログの上でも載ったことになる。
   */
  onHoverChange?: (hovered: boolean) => void;
}

/**
 * 訪問を押すと開くカード。
 * 一覧では印と数字だけにした情報（時刻・種別・いた人の名前）と、共有などの操作をここに集める。
 *
 * 開閉・外側を押して閉じる動作・Esc・重なり順は、ブラウザの popover に任せる。
 */
export const VisitCardTrigger = ({
  visit,
  details,
  className,
  children,
  placement,
  onOpenChange,
  onHoverChange,
}: VisitCardTriggerProps) => {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        popoverTarget={id}
        aria-expanded={isOpen}
        data-testid="visit-trigger"
        onMouseEnter={() => onHoverChange?.(true)}
        onMouseLeave={() => onHoverChange?.(false)}
        className={className}
      >
        {children}
      </button>
      <div
        ref={cardRef}
        id={id}
        popover="auto"
        data-placement={placement}
        data-visit-card-open={isOpen || undefined}
        className="visit-card album-glass w-80 overflow-hidden rounded-panel p-0 font-visit text-foreground"
        onToggle={(event) => {
          const open = event.newState === 'open';
          setIsOpen(open);
          onOpenChange?.(open);
        }}
      >
        {isOpen && (
          <VisitCardBody
            visit={visit}
            details={details}
            onShare={() => {
              cardRef.current?.hidePopover();
              setIsSharing(true);
            }}
          />
        )}
      </div>
      {isSharing && visit.worldInfo && (
        <ShareDialog
          isOpen
          onClose={() => setIsSharing(false)}
          onRestoreFocus={() => triggerRef.current?.focus()}
          worldName={details.name}
          worldId={visit.worldInfo.worldId}
          joinDateTime={visit.joinDateTime}
          imageUrl={
            details.world.data?.imageUrl ??
            details.world.data?.thumbnailImageUrl ??
            null
          }
          loadingWorld={details.world.isFetching}
          retryWorld={() => void details.world.refetch()}
          players={details.players}
        />
      )}
    </>
  );
};

const VisitCardBody = ({
  visit,
  details,
  onShare,
}: {
  visit: Visit;
  details: ReturnType<typeof useVisit>;
  onShare: () => void;
}) => {
  const { t } = useI18n();
  const { toast } = useToast();
  const openUrl = trpcReact.electronUtil.openUrlInDefaultBrowser.useMutation();
  const copyText = trpcReact.electronUtil.copyTextToClipboard.useMutation({
    onSuccess: () => toast({ title: t('locationHeader.copied') }),
  });
  const { name, players, worldUrl } = details;
  const type = getInstanceType(visit.worldInfo?.worldInstanceId ?? null);

  return (
    <>
      <WorldImage
        worldId={visit.worldInfo?.worldId ?? null}
        size="large"
        className="aspect-video w-full"
      />
      <div className="px-4 pt-3.5 pb-4">
        <h3 className="text-base leading-snug font-semibold">{name}</h3>
        <p className="mt-0.5 flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
          <time dateTime={visit.joinDateTime.toISOString()}>
            {format(visit.joinDateTime, 'H:mm')}
          </time>
          {type && <span>{getInstanceTypeLabel(type)}</span>}
          {players && players.length > 0 && (
            <span>
              {t('visit.playerCount').replace(
                '{count}',
                String(players.length),
              )}
            </span>
          )}
        </p>
        {players && players.length > 0 && (
          <ul className="-mr-2 mt-3 flex max-h-32 flex-wrap gap-x-3 gap-y-1 overflow-y-auto pr-2 text-sm">
            {players.map((player) => (
              <li key={player.id} className="max-w-full truncate">
                {player.playerName}
              </li>
            ))}
          </ul>
        )}
        {worldUrl && (
          <div className="mt-4 flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={() => openUrl.mutate(worldUrl)}
            >
              VRChat
              <ArrowUpRight aria-hidden className="size-4" />
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              onClick={onShare}
            >
              {t('locationHeader.share')}
              <Share2 aria-hidden className="size-4" />
            </Button>
            <Button
              variant="secondary"
              size="icon-sm"
              className={cn(!players?.length && 'hidden')}
              aria-label={t('visit.copyPlayers')}
              title={t('visit.copyPlayers')}
              onClick={() =>
                copyText.mutate(
                  (players ?? []).map((p) => p.playerName).join('\n'),
                )
              }
            >
              <Copy aria-hidden className="size-4" />
            </Button>
          </div>
        )}
      </div>
    </>
  );
};
