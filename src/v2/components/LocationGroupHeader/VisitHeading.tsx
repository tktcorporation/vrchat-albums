import { format } from 'date-fns';
import { ja } from 'date-fns/locale';
import { ArrowUpRight, Globe, Share2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { Button } from '@/components/ui/button';

import {
  LAYOUT_CONSTANTS,
  VISIT_DAY_HEIGHT,
} from '../../constants/layoutConstants';
import { useI18n } from '../../i18n/store';

interface VisitHeadingProps {
  title: string;
  date: Date;
  thumbnail?: string | null;
  worldImage?: string | null;
  onOpenWorld?: () => void;
  onShare?: () => void;
  badges?: ReactNode;
  children?: ReactNode;
}

/** 小さい画像の取得に失敗した場合だけ、同じワールドの元画像を試す。 */
function WorldThumbnail({
  thumbnail,
  worldImage,
}: Pick<VisitHeadingProps, 'thumbnail' | 'worldImage'>) {
  const [failed, setFailed] = useState<string[]>([]);
  const src = [thumbnail, worldImage].find(
    (url) => url && !failed.includes(url),
  );
  return (
    <div
      aria-hidden
      className="row-span-2 grid w-16 h-12 shrink-0 place-items-center overflow-hidden rounded-md bg-muted"
    >
      {src ? (
        <img
          key={src}
          src={src}
          alt=""
          loading="lazy"
          className="size-full object-cover"
          onError={() => setFailed((previous) => [...previous, src])}
        />
      ) : (
        <Globe className="size-5 text-muted-foreground" />
      )}
    </div>
  );
}

/** 訪問日の先頭にだけ置く。年と曜日は月日より控えめにする。 */
export function VisitDay({ date }: { date: Date }) {
  const { language } = useI18n();
  return (
    <h2 style={{ height: VISIT_DAY_HEIGHT }}>
      <time
        dateTime={format(date, 'yyyy-MM-dd')}
        className="flex items-baseline gap-3 text-xl font-medium"
      >
        {language === 'ja' ? format(date, 'M月d日') : format(date, 'MMM d')}
        <span className="text-sm font-normal text-muted-foreground">
          {language === 'ja'
            ? format(date, 'EEEE　yyyy年', { locale: ja })
            : format(date, 'EEEE, yyyy')}
        </span>
      </time>
    </h2>
  );
}

/** 写真の直下に置くキャプション。写真のない訪問もこの行を残す。 */
export function VisitHeading({
  title,
  date,
  thumbnail,
  worldImage,
  onOpenWorld,
  onShare,
  badges,
  children,
}: VisitHeadingProps) {
  const { t } = useI18n();
  return (
    <header
      data-testid="location-group-header"
      className="flex items-center gap-3 pr-3 max-sm:grid max-sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] max-sm:gap-x-2 max-sm:gap-y-0 max-sm:py-2 max-sm:pr-0"
      style={{ height: LAYOUT_CONSTANTS.HEADER_HEIGHT }}
    >
      {onOpenWorld && (
        <WorldThumbnail
          key={JSON.stringify([thumbnail, worldImage])}
          thumbnail={thumbnail}
          worldImage={worldImage}
        />
      )}
      <div
        className="group relative min-w-0 max-w-[40%] max-sm:col-start-2 max-sm:max-w-full shrink-0 text-sm font-semibold"
        title={title}
      >
        {onOpenWorld ? (
          <button
            type="button"
            className="flex max-w-full items-center gap-1 rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            onClick={onOpenWorld}
          >
            <span className="truncate">{title}</span>
            <ArrowUpRight
              aria-hidden
              className="size-3.5 shrink-0 text-muted-foreground"
            />
          </button>
        ) : (
          <span className="block truncate">{title}</span>
        )}
        {badges && (
          <div className="absolute bottom-full left-0 z-10 hidden w-max items-center gap-2 rounded-md bg-popover px-3 py-2 shadow-md group-hover:flex group-focus-within:flex empty:hidden!">
            {badges}
          </div>
        )}
      </div>
      <div className="max-sm:col-start-2 max-sm:row-start-2 flex min-w-0 flex-1 items-center gap-2 text-xs text-muted-foreground whitespace-nowrap">
        {children}
      </div>
      <time
        className="max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1 shrink-0 tabular-nums text-sm text-muted-foreground"
        dateTime={date.toISOString()}
        title={format(date, 'yyyy-MM-dd HH:mm')}
      >
        {format(date, 'HH:mm')}
      </time>
      {onShare && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="max-sm:col-start-4 max-sm:row-span-2 max-sm:row-start-1 size-9 rounded-full text-muted-foreground"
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
