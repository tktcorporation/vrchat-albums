import { format } from 'date-fns';
import { Calendar, Folder, Image, Maximize } from 'lucide-react';
import type { ReactNode } from 'react';

import { cn } from '@/components/lib/utils';
import { trpcReact } from '@/trpc';

import { useVisit } from '../components/Visit/useVisit';
import { VisitHeading } from '../components/Visit/VisitHeading';
import { WorldImage } from '../components/Visit/WorldImage';
import { useI18n } from '../i18n/store';
import type { ViewerPhoto, ViewerVisit } from './session';
import type { Size } from './zoom';

const formatFileSize = (bytes: number): string =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/** 末尾のファイル名を除いた場所。区切りは OS によって `/` か `\` になる。 */
const folderOf = (path: string): string =>
  path.replace(/[\\/][^\\/]*$/, '') || path;

const Row = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <li className="flex gap-3 [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground">
    {icon}
    <div className="min-w-0 flex-1 break-words">{children}</div>
  </li>
);

/** ボタンを押しても入力の対象を移さない。Space がスライドショーではなく、押したボタンに取られるため。文字の選択は妨げない。 */
const keepFocusOnPress = (event: React.MouseEvent<HTMLElement>) => {
  if (event.target instanceof Element && event.target.closest('button')) {
    event.preventDefault();
  }
};

/** 写真を撮ったワールドと、ファイルの情報 */
export const InfoPanel = ({
  photo,
  size,
  visit,
  onShowInFolder,
  onError,
  className,
}: {
  photo: ViewerPhoto;
  /** 読めた写真の大きさ。記録された大きさと違うことがある */
  size: Size;
  visit: ViewerVisit;
  onShowInFolder: () => void;
  onError: (error: unknown) => void;
  className?: string;
}) => {
  const { t } = useI18n();
  const { name, players, playerCount } = useVisit(visit);
  const { data: fileSize } =
    trpcReact.vrchatPhoto.getVRChatPhotoFileSize.useQuery(photo.path);

  return (
    <aside
      aria-label={t('viewer.info')}
      className={cn(
        'flex w-72 shrink-0 flex-col gap-5 overflow-y-auto bg-foreground/4 p-4 text-sm',
        className,
      )}
    >
      <div>
        <WorldImage
          worldId={visit.worldInfo?.worldId ?? null}
          size="large"
          className="aspect-video w-full rounded-media"
        />
        <div className="mt-3" onMouseDown={keepFocusOnPress}>
          <VisitHeading
            as="h2"
            name={name}
            worldInfo={visit.worldInfo}
            playerCount={playerCount}
            onError={onError}
          />
        </div>
        {players && players.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-x-3 gap-y-1">
            {players.map((player) => (
              <li key={player.id} className="max-w-full truncate">
                {player.playerName}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ul className="flex flex-col gap-3 tabular-nums">
        <Row icon={<Calendar aria-hidden />}>
          <time dateTime={photo.takenAt.toISOString()}>
            {format(photo.takenAt, 'yyyy/M/d H:mm:ss')}
          </time>
        </Row>
        <Row icon={<Maximize aria-hidden />}>
          {size.width} × {size.height}
          {fileSize ? (
            <span className="ml-3 text-muted-foreground">
              {formatFileSize(fileSize)}
            </span>
          ) : null}
        </Row>
        <Row icon={<Image aria-hidden />}>
          <span className="break-all">{photo.name}</span>
        </Row>
        <Row icon={<Folder aria-hidden />}>
          <button
            type="button"
            title={t('common.contextMenu.showInExplorer')}
            className="text-left break-all underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring"
            onClick={onShowInFolder}
          >
            {folderOf(photo.path)}
          </button>
        </Row>
      </ul>
    </aside>
  );
};
