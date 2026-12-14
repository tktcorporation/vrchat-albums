import { format } from 'date-fns';
import { ja } from 'date-fns/locale';
import { ArrowUpRight, Globe, Share2 } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { Button } from '@/components/ui/button';

import { LAYOUT_CONSTANTS } from '../../constants/layoutConstants';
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
      className="grid w-16 h-12 shrink-0 place-items-center overflow-hidden rounded bg-muted"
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
  const { t, language } = useI18n();
  const timestamp =
    language === 'ja'
      ? format(date, 'yyyy年M月d日（E）HH:mm', { locale: ja })
      : format(date, 'EEE, MMM d, yyyy · HH:mm');
  return (
    <header
      data-testid="location-group-header"
      className="group/visit font-visit [&_svg]:stroke-[1.5] flex items-center gap-3 pr-3 max-sm:gap-2 max-sm:pr-0"
      style={{ height: LAYOUT_CONSTANTS.HEADER_HEIGHT }}
    >
      {onOpenWorld && (
        <WorldThumbnail
          key={JSON.stringify([thumbnail, worldImage])}
          thumbnail={thumbnail}
          worldImage={worldImage}
        />
      )}
      <div className="min-w-0 flex-1">
        <div
          className="group relative w-fit max-w-full text-base font-medium leading-6"
          title={title}
        >
          <h2>
            {onOpenWorld ? (
              <button
                type="button"
                className="flex max-w-full items-center gap-1 rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                onClick={onOpenWorld}
              >
                <span className="truncate">{title}</span>
                <ArrowUpRight
                  aria-hidden
                  className="size-3.5 shrink-0 text-muted-foreground opacity-0 any-pointer-coarse:opacity-100 group-[:hover]:opacity-100 group-focus-within:opacity-100"
                />
              </button>
            ) : (
              <span className="block truncate">{title}</span>
            )}
          </h2>
          {badges && (
            <div className="absolute bottom-full left-0 z-10 hidden w-max items-center gap-2 rounded-md bg-popover px-3 py-2 shadow-md group-hover:flex group-focus-within:flex empty:hidden!">
              {badges}
            </div>
          )}
        </div>
        <div className="flex h-6 items-center gap-3 whitespace-nowrap text-sm text-muted-foreground max-sm:gap-2">
          <time
            className="shrink-0 tabular-nums"
            dateTime={date.toISOString()}
            aria-label={timestamp}
            title={timestamp}
          >
            <span className="max-sm:hidden">{timestamp}</span>
            <span className="hidden max-sm:inline">
              {format(date, 'M/d HH:mm')}
            </span>
          </time>
          {children && (
            <div className="flex min-w-0 flex-1 items-center gap-2 before:size-0.5 before:shrink-0 before:rounded-full before:bg-current">
              {children}
            </div>
          )}
        </div>
      </div>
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
