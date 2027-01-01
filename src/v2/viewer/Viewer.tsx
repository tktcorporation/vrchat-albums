import { format } from 'date-fns';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  FolderOpen,
  GalleryThumbnails,
  Info,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCw,
  Scan,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { cn } from '@/components/lib/utils';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { trpcReact } from '@/trpc';

import {
  maximizeOnDoubleClick,
  ToolbarButton,
  WindowButtons,
} from '../components/ToolbarButton';
import { useVisit } from '../components/Visit/useVisit';
import { VisitMeta } from '../components/Visit/VisitMeta';
import { WorldImage } from '../components/Visit/WorldImage';
import { useToast } from '../hooks/use-toast';
import { usePhotoActions } from '../hooks/usePhotoActions';
import { useI18n } from '../i18n/store';
import { isMac, shortcutLabel } from '../lib/platform';
import { useViewerPanels } from '../stores/viewerPanels';
import { extractStructuredError } from '../types/errorSchemas';
import { Filmstrip } from './Filmstrip';
import { InfoPanel } from './InfoPanel';
import { PhotoStage } from './PhotoStage';
import { rememberPhoto } from './rememberPhoto';
import type { ViewerPhoto, ViewerVisit } from './session';
import { TrashDialog } from './TrashDialog';
import { useIdle } from './useIdle';
import {
  actualScale,
  FIT_VIEW,
  type Frame,
  type View,
  ZOOM_STEP,
  zoomBy,
  zoomPercent,
  zoomTo,
} from './zoom';

/** スライドショーで 1 枚を見せる時間 */
const SLIDE_MS = 4000;

const setFullScreen = (enabled: boolean) => {
  window.Main?.setViewerFullScreen(enabled);
};

/** 押しても入力の対象を移さない。写真を送るキーや Space が、押したボタンに取られないようにする。 */
const keepFocus = (event: React.MouseEvent) => event.preventDefault();

/** 押し続けている間も繰り返すキー */
const REPEATABLE_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  '+',
  '=',
  ';',
  '-',
]);

/** 文字のキー。英字以外の配列や変換中は、キーの位置で見分ける。 */
const letterOf = ({ key, code }: KeyboardEvent): string | undefined =>
  /^[a-z]$/i.test(key)
    ? key.toLowerCase()
    : /^Key([A-Z])$/.exec(code)?.[1].toLowerCase();

/**
 * 見ている写真。並びから写真が消えても、見ていた写真があればそのまま、消えたら次の写真へ移る。
 */
const useCurrentPhoto = (photos: readonly ViewerPhoto[], startId: string) => {
  const [current, setCurrent] = useState(() => ({ id: startId, index: 0 }));
  let index = current.index;
  if (photos[index]?.id !== current.id) {
    const found = photos.findIndex(({ id }) => id === current.id);
    index = found === -1 ? Math.min(index, photos.length - 1) : found;
    setCurrent({ id: photos[index].id, index });
  }
  const select = useCallback(
    (next: number) => setCurrent({ id: photos[next].id, index: next }),
    [photos],
  );
  return [index, select] as const;
};

/** 写真のウィンドウの中身。一覧で別の写真を押すたびに作り直す。 */
export const Viewer = ({
  photos,
  visits,
  startId,
  resumeId,
  isFullScreen,
  rotations,
  onRotationsChange,
}: {
  /** 1 枚以上 */
  photos: readonly ViewerPhoto[];
  visits: readonly ViewerVisit[];
  /** 一覧で押した写真 */
  startId: string;
  /** 画面を読み込み直す前に見ていた写真。あればこちらから見せる */
  resumeId: string | null;
  isFullScreen: boolean;
  /** 写真ごとに回した角度。ファイルは変えない */
  rotations: Readonly<Record<string, number>>;
  onRotationsChange: Dispatch<SetStateAction<Readonly<Record<string, number>>>>;
}) => {
  const { t } = useI18n();
  const { toast } = useToast();
  const { filmstrip, info, toggleFilmstrip, toggleInfo } = useViewerPanels();
  const [index, goTo] = useCurrentPhoto(photos, resumeId ?? startId);
  const [view, setView] = useState<View>(FIT_VIEW);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  /** ゴミ箱へ移すかを尋ねている写真。尋ねている間に見ている写真が替わっても、対象は替えない */
  const [trashTarget, setTrashTarget] = useState<ViewerPhoto | null>(null);
  /** ゴミ箱へ移している途中の写真 */
  const [trashing, setTrashing] = useState<ReadonlySet<string>>(new Set());
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const isIdle = useIdle(isFullScreen);

  const photo = photos[index];
  const visit = visits[photo.visit];
  const visitDetails = useVisit(visit);
  const rotation = rotations[photo.id] ?? 0;
  const hasPrevious = index > 0;
  const hasNext = index < photos.length - 1;

  useEffect(() => rememberPhoto(startId, photo.id), [startId, photo.id]);

  const showError = (error: unknown) =>
    toast({
      variant: 'destructive',
      // 画面向けの文が無い失敗では、error.message に処理本体のスタックトレースが入っている。
      description:
        extractStructuredError(error)?.userMessage ??
        t('common.errorBoundary.title'),
    });
  const actions = usePhotoActions(photo.path, showError);
  const trash = trpcReact.vrchatPhoto.trashVRChatPhoto.useMutation({
    onError: (_error, { id }) => {
      toast({ variant: 'destructive', description: t('viewer.trashFailed') });
      setTrashing((current) => new Set([...current].filter((x) => x !== id)));
    },
  });

  useLayoutEffect(() => setView(FIT_VIEW), [photo.id]);
  const zoom = (change: (current: View, frame: Frame) => View) => {
    if (frame) {
      setView((current) => change(current, frame));
    }
  };
  const zoomIn = () => zoom((v, f) => zoomBy(v, ZOOM_STEP, f));
  const zoomOut = () => zoom((v, f) => zoomBy(v, 1 / ZOOM_STEP, f));
  const zoomToActual = () => zoom((v, f) => zoomTo(v, actualScale(f), f));
  const rotateBy = (degrees: 90 | -90) => {
    onRotationsChange((current) => ({
      ...current,
      [photo.id]: (current[photo.id] ?? 0) + degrees,
    }));
    setView(FIT_VIEW);
  };

  const startSlideshow = () => {
    setIsPlaying(true);
    setFullScreen(true);
  };
  const stopSlideshow = () => {
    setIsPlaying(false);
    setFullScreen(false);
  };
  // 全画面を OS の操作で終えたときも、スライドショーを止める。
  useEffect(() => {
    if (!isFullScreen) {
      setIsPlaying(false);
    }
  }, [isFullScreen]);
  // 尋ねている間に、もう一方のウィンドウや前の操作で消えたら閉じる。
  const confirming =
    trashTarget && photos.includes(trashTarget) ? trashTarget : null;
  const isInterrupted = confirming !== null || isMenuOpen;
  // 最後まで見せたら最初に戻る。
  useEffect(() => {
    if (!isPlaying || photos.length < 2 || isInterrupted) {
      return;
    }
    const timer = setTimeout(() => goTo((index + 1) % photos.length), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [isPlaying, index, photos.length, isInterrupted, goTo]);

  const isTrashing = trashing.has(photo.id);
  const askTrash = () => {
    if (!isTrashing) {
      setTrashTarget(photo);
    }
  };
  const moveToTrash = ({ id, path }: ViewerPhoto) => {
    setTrashTarget(null);
    setTrashing((current) => new Set([...current, id]));
    // 消し終えると main が全ウィンドウに知らせ、`photos` から外れる。
    trash.mutate({ id, photoPath: path });
  };

  /** キー 1 つに対する操作。割り当てが無ければ undefined */
  const actionOf = (event: KeyboardEvent): (() => void) | undefined => {
    const mod = isMac ? event.metaKey : event.ctrlKey;
    const letter = letterOf(event);
    if (mod) {
      if (isMac && event.key === 'Backspace') {
        return askTrash;
      }
      switch (letter) {
        case 'c':
          // 情報の文字を選んでいるときは、その文字のコピーに任せる。
          return window.getSelection()?.isCollapsed === false
            ? undefined
            : actions.copy;
        case 'r':
          return () => rotateBy(event.shiftKey ? -90 : 90);
        case 'f':
          return isMac && event.ctrlKey
            ? () => setFullScreen(!isFullScreen)
            : undefined;
      }
    }
    if (event.altKey && event.key === 'Enter') {
      return toggleInfo;
    }
    if (event.altKey || (!isMac && event.metaKey)) {
      return undefined;
    }
    switch (event.key) {
      case '+':
      case '=':
      case ';':
        return zoomIn;
      case '-':
        return zoomOut;
      case '0':
        return () => setView(FIT_VIEW);
      case '1':
        return zoomToActual;
    }
    if (mod) {
      return undefined;
    }
    switch (event.key) {
      case 'ArrowLeft':
        return () => hasPrevious && goTo(index - 1);
      case 'ArrowRight':
        return () => hasNext && goTo(index + 1);
      case 'Home':
        return () => goTo(0);
      case 'End':
        return () => goTo(photos.length - 1);
      case 'Delete':
        return askTrash;
      case 'F5':
        return isPlaying ? stopSlideshow : startSlideshow;
      case 'F11':
        return () => setFullScreen(!isFullScreen);
      case ' ':
        return isFullScreen ? () => setIsPlaying(!isPlaying) : undefined;
      case 'Escape':
        return () => {
          if (isFullScreen) {
            stopSlideshow();
          } else {
            window.Main?.Close();
          }
        };
    }
    switch (letter) {
      case 'f':
        return toggleFilmstrip;
      case 'i':
        return toggleInfo;
    }
    return undefined;
  };
  const actionOfRef = useRef(actionOf);
  actionOfRef.current = actionOf;
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector('[role="dialog"], [role="menu"]') ||
        // ボタンの上の Space は、そのボタンを押す。
        (event.key === ' ' && event.target instanceof HTMLButtonElement)
      ) {
        return;
      }
      const action = actionOfRef.current(event);
      if (action) {
        event.preventDefault();
        if (!event.repeat || REPEATABLE_KEYS.has(event.key)) {
          action();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    document.title = photo.name;
  }, [photo.name]);

  const bar = cn(
    'z-10 flex shrink-0 items-center gap-0.5 transition-opacity duration-200 motion-reduce:transition-none',
    isFullScreen ? 'photo-scrim absolute inset-x-0' : 'bg-stage',
    isIdle && 'pointer-events-none opacity-0',
  );
  const neighborPaths = [photos[index + 1], photos[index - 1]].flatMap(
    (neighbor) => (neighbor ? neighbor.path : []),
  );

  return (
    <div
      data-testid="photo-viewer"
      className={cn(
        'relative flex h-screen flex-col overflow-hidden bg-stage font-visit text-foreground',
        isIdle && 'cursor-none **:cursor-none',
      )}
    >
      <header
        data-viewer-bar=""
        className={cn(
          bar,
          'window-drag top-0 h-13 pr-2 pl-[max(0.875rem,env(titlebar-area-x,0px))]',
          !isFullScreen && 'window-rim relative',
        )}
        onMouseDown={keepFocus}
        onDoubleClick={isFullScreen ? undefined : maximizeOnDoubleClick}
      >
        <WorldImage
          worldId={visit.worldInfo?.worldId ?? null}
          size="small"
          className="mr-2.5 size-8 shrink-0 rounded-full"
        />
        <div className="min-w-0 flex-1 select-none">
          <h1 className="truncate text-sm font-semibold">
            {visitDetails.name}
          </h1>
          <p className="flex items-center gap-2 text-xs text-muted-foreground tabular-nums">
            <time dateTime={photo.takenAt.toISOString()}>
              {format(photo.takenAt, 'yyyy/M/d H:mm')}
            </time>
            <VisitMeta
              worldInstanceId={visit.worldInfo?.worldInstanceId ?? null}
              playerCount={visitDetails.playerCount}
            />
          </p>
        </div>
        <div className="window-no-drag flex items-center gap-0.5">
          <ToolbarButton
            label={t('viewer.rotate')}
            shortcut={shortcutLabel('R')}
            onClick={() => rotateBy(90)}
          >
            <RotateCw />
          </ToolbarButton>
          <ToolbarButton
            label={t('common.copy')}
            shortcut={shortcutLabel('C')}
            onClick={actions.copy}
          >
            <Copy />
          </ToolbarButton>
          <ToolbarButton
            label={t('common.contextMenu.showInExplorer')}
            onClick={actions.showInFolder}
          >
            <FolderOpen />
          </ToolbarButton>
          <ToolbarButton
            label={t('common.contextMenu.openInPhotoApp')}
            onClick={actions.openInPhotoApp}
          >
            <ExternalLink />
          </ToolbarButton>
          <ToolbarButton
            label={t('viewer.trash')}
            shortcut={isMac ? '⌘⌫' : 'Delete'}
            disabled={isTrashing}
            onClick={askTrash}
          >
            <Trash2 />
          </ToolbarButton>
          <ToolbarButton
            label={t('viewer.info')}
            shortcut="I"
            aria-pressed={info}
            onClick={toggleInfo}
            className="aria-pressed:bg-foreground/12 aria-pressed:text-foreground"
          >
            <Info />
          </ToolbarButton>
          {!isFullScreen && <WindowButtons className="ml-3" />}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <ContextMenu onOpenChange={setIsMenuOpen}>
          <ContextMenuTrigger asChild>
            <div className="group/stage relative min-w-0 flex-1">
              <PhotoStage
                photo={photo}
                neighborPaths={neighborPaths}
                rotation={rotation}
                isLeaving={isTrashing}
                view={view}
                onViewChange={setView}
                onFrameChange={setFrame}
              >
                {hasPrevious && (
                  <StepButton
                    label={t('viewer.previous')}
                    shortcut="←"
                    onClick={() => goTo(index - 1)}
                    className={cn('left-4', isIdle && IDLE_STEP)}
                  >
                    <ChevronLeft />
                  </StepButton>
                )}
                {hasNext && (
                  <StepButton
                    label={t('viewer.next')}
                    shortcut="→"
                    onClick={() => goTo(index + 1)}
                    className={cn('right-4', isIdle && IDLE_STEP)}
                  >
                    <ChevronRight />
                  </StepButton>
                )}
              </PhotoStage>
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem onClick={actions.copy}>
              {t('common.contextMenu.copyPhotoData')}
            </ContextMenuItem>
            <ContextMenuItem onClick={actions.openInPhotoApp}>
              {t('common.contextMenu.openInPhotoApp')}
            </ContextMenuItem>
            <ContextMenuItem onClick={actions.showInFolder}>
              {t('common.contextMenu.showInExplorer')}
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem onClick={askTrash}>
              {t('viewer.trash')}
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
        {info && !isPlaying && (
          <InfoPanel
            photo={photo}
            size={frame?.photo ?? photo}
            visit={visit}
            onShowInFolder={actions.showInFolder}
            onError={showError}
            // 全画面では上下の操作が重なるので、その分だけ内側に置く。
            className={cn(isFullScreen && 'pt-17 pb-30')}
          />
        )}
      </div>

      <footer
        data-viewer-bar=""
        className={cn(bar, 'bottom-0 flex-col items-stretch')}
        onMouseDown={keepFocus}
      >
        <div className="flex h-11 items-center gap-0.5 px-2">
          <ToolbarButton
            label={t('viewer.filmstrip')}
            shortcut="F"
            aria-pressed={filmstrip}
            onClick={toggleFilmstrip}
            className="aria-pressed:bg-foreground/12 aria-pressed:text-foreground"
          >
            <GalleryThumbnails />
          </ToolbarButton>
          <span className="ml-2 flex-1 text-xs text-muted-foreground tabular-nums">
            {index + 1} / {photos.length}
          </span>
          <ToolbarButton
            label={isPlaying ? t('viewer.pause') : t('viewer.slideshow')}
            shortcut={isPlaying ? 'Space' : 'F5'}
            onClick={isPlaying ? () => setIsPlaying(false) : startSlideshow}
          >
            {isPlaying ? <Pause /> : <Play />}
          </ToolbarButton>
          <span className="w-3" />
          <ToolbarButton
            label={t('viewer.zoomOut')}
            shortcut="-"
            disabled={view.scale === 'fit'}
            onClick={zoomOut}
          >
            <ZoomOut />
          </ToolbarButton>
          <button
            type="button"
            title={`${t('viewer.actualSize')} (1)`}
            aria-label={`${t('viewer.actualSize')} (${frame ? zoomPercent(view, frame) : 100}%)`}
            className="h-tool w-13 rounded-control text-xs text-muted-foreground tabular-nums hover:bg-foreground/6 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            onClick={zoomToActual}
          >
            {frame ? `${zoomPercent(view, frame)}%` : ''}
          </button>
          <ToolbarButton
            label={t('viewer.zoomIn')}
            shortcut="+"
            onClick={zoomIn}
          >
            <ZoomIn />
          </ToolbarButton>
          <ToolbarButton
            label={t('viewer.fit')}
            shortcut="0"
            disabled={view.scale === 'fit'}
            onClick={() => setView(FIT_VIEW)}
          >
            <Scan />
          </ToolbarButton>
          <ToolbarButton
            label={
              isFullScreen ? t('viewer.exitFullScreen') : t('viewer.fullScreen')
            }
            shortcut={isMac ? '⌃⌘F' : 'F11'}
            onClick={() =>
              isFullScreen ? stopSlideshow() : setFullScreen(true)
            }
          >
            {isFullScreen ? <Minimize2 /> : <Maximize2 />}
          </ToolbarButton>
        </div>
        {filmstrip && !isPlaying && (
          <Filmstrip photos={photos} index={index} onSelect={goTo} />
        )}
      </footer>

      {confirming && (
        <TrashDialog
          photo={confirming}
          onConfirm={() => moveToTrash(confirming)}
          onClose={() => setTrashTarget(null)}
        />
      )}
    </div>
  );
};

/** 操作を隠している間も、続けて押せるように見た目だけを消す */
const IDLE_STEP = 'group-hover/stage:opacity-0';

/** 写真の左右に重ねる、前後へ送るボタン */
const StepButton = ({
  label,
  shortcut,
  className,
  children,
  onClick,
}: {
  label: string;
  shortcut: string;
  className: string;
  children: React.ReactNode;
  onClick: () => void;
}) => (
  <button
    type="button"
    data-viewer-bar=""
    aria-label={label}
    title={`${label} (${shortcut})`}
    onMouseDown={keepFocus}
    // 写真の面の上にあるので、つかむ操作を始めさせない。
    onPointerDown={(event) => event.stopPropagation()}
    onClick={onClick}
    className={cn(
      'absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full photo-scrim text-white/80 opacity-0 hover:text-white transition-opacity duration-150 group-hover/stage:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white motion-reduce:transition-none [&>svg]:size-6',
      className,
    )}
  >
    {children}
  </button>
);
