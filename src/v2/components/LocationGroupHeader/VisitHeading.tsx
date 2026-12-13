import { format } from 'date-fns';
import { ArrowUpRight, Images, Share2 } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';

import { LAYOUT_CONSTANTS } from '../../constants/layoutConstants';
import { useI18n } from '../../i18n/store';

interface VisitHeadingProps {
  title: string;
  date: Date;
  photoCount: number;
  thumbnail?: string | null;
  onOpenWorld?: () => void;
  onShare?: () => void;
  badges?: ReactNode;
  children?: ReactNode;
}

/** 写真を見返すときの手がかりを、訪問単位で二行に収める。 */
export function VisitHeading({
  title,
  date,
  photoCount,
  thumbnail,
  onOpenWorld,
  onShare,
  badges,
  children,
}: VisitHeadingProps) {
  const { t, language } = useI18n();
  return (
    <header
      data-testid="location-group-header"
      className="flex items-center gap-3 pr-3"
      style={{ height: LAYOUT_CONSTANTS.HEADER_HEIGHT }}
    >
      {thumbnail && (
        <img
          src={thumbnail}
          alt=""
          loading="lazy"
          className="size-11 shrink-0 rounded-md object-cover"
        />
      )}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-3">
          <h2
            className="min-w-0 truncate font-semibold text-base leading-6"
            title={title}
          >
            {onOpenWorld ? (
              <button
                type="button"
                className="flex max-w-full items-center gap-1 rounded-sm hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                onClick={onOpenWorld}
              >
                <span className="truncate">{title}</span>
                <ArrowUpRight
                  aria-hidden
                  className="size-4 shrink-0 text-muted-foreground"
                />
              </button>
            ) : (
              title
            )}
          </h2>
          {badges}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground h-6 whitespace-nowrap">
          <time className="tabular-nums" dateTime={date.toISOString()}>
            {format(
              date,
              language === 'ja' ? 'yyyy年M月d日  HH:mm' : 'MMM d, yyyy  HH:mm',
            )}
          </time>
          {children}
        </div>
      </div>
      <span className="flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground">
        <Images aria-hidden className="size-4" />
        {t(
          photoCount === 1
            ? 'locationHeader.onePhoto'
            : 'locationHeader.photoCount',
        ).replace('{count}', String(photoCount))}
      </span>
      {onShare && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-9 rounded-full text-muted-foreground"
          aria-label={t('locationHeader.share')}
          title={t('locationHeader.share')}
          onClick={onShare}
        >
          <Share2 aria-hidden className="size-4" />
        </Button>
      )}
    </header>
  );
}
