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
      className="grid w-20 h-[60px] shrink-0 place-items-center overflow-hidden rounded-md bg-muted"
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

/** ワールドを左、訪問日時を右に揃え、写真がない訪問も同じ配置で表示する。 */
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
  return (
    <header
      data-testid="location-group-header"
      className="flex items-center gap-4 pr-3"
      style={{ height: LAYOUT_CONSTANTS.HEADER_HEIGHT }}
    >
      {onOpenWorld && (
        <WorldThumbnail
          key={JSON.stringify([thumbnail, worldImage])}
          thumbnail={thumbnail}
          worldImage={worldImage}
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
        {children && (
          <div className="mt-1 flex items-center gap-3 text-xs text-muted-foreground h-6 whitespace-nowrap">
            {children}
          </div>
        )}
      </div>
      <time
        className="shrink-0 text-right tabular-nums text-sm leading-6 text-muted-foreground"
        dateTime={date.toISOString()}
      >
        {language === 'ja'
          ? format(date, 'yyyy年M月d日（E）', { locale: ja })
          : format(date, 'EEE, MMM d, yyyy')}
        <span className="block text-xs leading-6">{format(date, 'HH:mm')}</span>
      </time>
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
