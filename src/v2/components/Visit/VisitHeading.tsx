import { format } from 'date-fns';
import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';

import { trpcReact } from '@/trpc';

import { useI18n } from '../../i18n/store';
import {
  getInstanceType,
  getInstanceTypeLabel,
} from '../../utils/instanceTypeUtils';
import { visitUrls } from '../../utils/vrchatUrls';
import type { Visit } from '../PhotoGallery/dayGroups';
import { CopyButton } from './CopyButton';

/** 公式ページを開く文字と、その URL をコピーするボタン */
const PageLink = ({
  url,
  openLabel,
  copyLabel,
  onError,
  children,
}: {
  url: string;
  openLabel: string;
  copyLabel: string;
  onError?: (error: unknown) => void;
  children: ReactNode;
}) => {
  const openUrl = trpcReact.electronUtil.openUrlInDefaultBrowser.useMutation({
    onError,
  });
  return (
    <>
      <button
        type="button"
        title={openLabel}
        className="min-w-0 text-left break-words underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
        onClick={() => openUrl.mutate(url)}
      >
        {children}
        <ArrowUpRight
          aria-hidden
          className="ml-0.5 inline size-3.5 text-muted-foreground"
        />
      </button>
      <CopyButton text={url} label={copyLabel} onError={onError} />
    </>
  );
};

/**
 * 訪問の見出し。ワールド名がワールドの、公開範囲がインスタンスの公式ページへの入口を兼ねる。
 * 場所を取らないよう、どちらも今ある文字をそのまま押せるようにし、コピーはすぐ右に置く。
 */
export const VisitHeading = ({
  as: Heading,
  name,
  worldInfo,
  joinedAt,
  playerCount,
  onError,
}: {
  as: 'h2' | 'h3';
  name: string;
  worldInfo: Visit['worldInfo'];
  /** 入った時刻。写真の時刻を別に出す画面では省く */
  joinedAt?: Date;
  playerCount: number | null;
  /** 失敗を画面に出す処理。一覧のウィンドウには処理本体からの通知が届くので要らない */
  onError?: (error: unknown) => void;
}) => {
  const { t } = useI18n();
  const urls = worldInfo && visitUrls(worldInfo);
  const type = getInstanceType(worldInfo?.worldInstanceId ?? null);
  const instanceLabel = type ? getInstanceTypeLabel(type) : t('visit.instance');

  return (
    <>
      <Heading className="flex items-start gap-0.5 text-base leading-snug font-semibold">
        {urls ? (
          <PageLink
            url={urls.world}
            openLabel={t('visit.openWorld')}
            copyLabel={t('visit.copyWorldUrl')}
            onError={onError}
          >
            {name}
          </PageLink>
        ) : (
          name
        )}
      </Heading>
      <p className="mt-0.5 flex items-center gap-2 text-sm text-muted-foreground tabular-nums">
        {joinedAt && (
          <time dateTime={joinedAt.toISOString()}>
            {format(joinedAt, 'H:mm')}
          </time>
        )}
        {urls?.instance && (
          <span className="-mr-1 flex min-w-0 items-center gap-0.5">
            <PageLink
              url={urls.instance}
              openLabel={t('visit.openInstance')}
              copyLabel={t('visit.copyInstanceUrl')}
              onError={onError}
            >
              {instanceLabel}
            </PageLink>
          </span>
        )}
        {playerCount ? (
          <span>
            {t('visit.playerCount').replace('{count}', String(playerCount))}
          </span>
        ) : null}
      </p>
    </>
  );
};
