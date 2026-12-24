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
import { useCallback, useEffect, useRef, useState } from 'react';

import { cn } from '@/components/lib/utils';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { trpcReact } from '@/trpc';

import { ToolbarButton, WindowButtons } from '../components/ToolbarButton';
import { useVisit } from '../components/Visit/useVisit';
import { VisitMeta } from '../components/Visit/VisitMeta';
import { WorldImage } from '../components/Visit/WorldImage';
import { useToast } from '../hooks/use-toast';
import { usePhotoActions } from '../hooks/usePhotoActions';
import { useI18n } from '../i18n/store';
import { useViewerPanels } from '../stores/viewerPanels';
import { parseErrorFromTRPC } from '../types/errors';
import { Filmstrip } from './Filmstrip';
import { InfoPanel } from './InfoPanel';
import { PhotoStage } from './PhotoStage';
import { isMac, shortcutLabel } from './platform';
import type { ViewerSession } from './session';
import { TrashDialog } from './TrashDialog';
import { useIdle } from './useIdle';
import {
  FIT_VIEW,
  type Frame,
  toggleActualSize,
  type View,
  ZOOM_STEP,
  zoomBy,
  zoomPercent,
  zoomTo,
} from './zoom';

/** スライドショーで 1 枚を見せる時間 */
const SLIDE_MS = 4000;

/**
 * ウィンドウが全画面か。OS の操作で終わることもあるので、main の知らせだけを正とする。
 * @param onExit 全画面が終わったときに呼ぶ
 */
const useFullScreen = (onExit: () => void) => {
  const [isFullScreen, setIsFullScreen] = useState(false);
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  useEffect(
    () =>
      window.Main?.onViewerFullScreen((enabled) => {
        setIsFullScreen(enabled);
        if (!enabled) {
          onExitRef.current();
        }
      }),
    [],
  );
  const setFullScreen = useCallback((enabled: boolean) => {
    window.Main?.setViewerFullScreen(enabled);
  }, []);
  return [isFullScreen, setFullScreen] as const;
};

/** 写真のウィンドウの中身。別の写真を開くたびに、`session` ごと作り直す。 */
export const Viewer = ({ session }: { session: ViewerSession }) => {
  const { t } = useI18n();
  const { toast } = useToast();
  const { filmstrip, info, toggleFilmstrip, toggleInfo } = useViewerPanels();
  const [photos, setPhotos] = useState(session.photos);
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      session.photos.findIndex(({ id }) => id === session.startId),
    ),
  );
  const [view, setView] = useState<View>(FIT_VIEW);
  const [frame, setFrame] = useState<Frame | null>(null);
  /** 回した角度。ファイルは変えず、このウィンドウを開いている間だけ覚える */
  const [rotations, setRotations] = useState<Record<string, number>>({});
  const [isPlaying, setIsPlaying] = useState(false);
  const [isConfirmingTrash, setIsConfirmingTrash] = useState(false);
  const [isFullScreen, setFullScreen] = useFullScreen(() =>
    setIsPlaying(false),
  );
  const isIdle = useIdle(isFullScreen);

  const photo = photos[index];
  const visit = session.visits[photo.visit];
  const visitDetails = useVisit(visit);
  const rotation = rotations[photo.id] ?? 0;
  const hasPrevious = index > 0;
  const hasNext = index < photos.length - 1;

  const showError = (error: unknown) =>
    toast({
      variant: 'destructive',
      description: parseErrorFromTRPC(error).userMessage,
    });
  const actions = usePhotoActions(photo.path, showError);
  const trash = trpcReact.vrchatPhoto.trashVRChatPhoto.useMutation({
    onError: showError,
  });

  const goTo = useCallback((next: number) => {
    setIndex(next);
    setView(FIT_VIEW);
  }, []);
  const zoom = (change: (current: View, frame: Frame) => View) => {
    if (frame) {
      setView((current) => change(current, frame));
    }
  };
  const zoomIn = () => zoom((v, f) => zoomBy(v, ZOOM_STEP, f));
  const zoomOut = () => zoom((v, f) => zoomBy(v, 1 / ZOOM_STEP, f));
  const rotateBy = (degrees: 90 | -90) => {
    setRotations((current) => ({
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
  // 最後まで見せたら最初に戻る。
  useEffect(() => {
    if (!isPlaying || photos.length < 2 || isConfirmingTrash) {
      return;
    }
    const timer = setTimeout(() => goTo((index + 1) % photos.length), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [isPlaying, index, photos.length, isConfirmingTrash, goTo]);

  const moveToTrash = () => {
    setIsConfirmingTrash(false);
    trash.mutate(photo.path, {
      onSuccess: () => {
        window.Main?.notifyPhotoRemoved(photo.id);
        const rest = photos.filter(({ id }) => id !== photo.id);
        if (rest.length === 0) {
          window.Main?.Close();
          return;
        }
        setPhotos(rest);
        // 待っている間に写真を送っていれば、いま見ている写真のままにする。
        setIndex((current) => {
          const shown = rest.findIndex(({ id }) => id === photos[current].id);
          return shown === -1 ? Math.min(current, rest.length - 1) : shown;
        });
        setView(FIT_VIEW);
      },
    });
  };

  /** キー 1 つに対する操作。割り当てが無ければ undefined */
  const actionOf = (event: KeyboardEvent): (() => void) | undefined => {
    const mod = isMac ? event.metaKey : event.ctrlKey;
    // キーの配列や変換の状態で変わらないように、文字のキーは位置で見分ける。
    if (mod) {
      switch (event.code) {
        case 'KeyC':
          return actions.copy;
        case 'KeyR':
          return () => rotateBy(event.shiftKey ? -90 : 90);
        case 'KeyF':
          return isMac && event.ctrlKey
            ? () => setFullScreen(!isFullScreen)
            : undefined;
        case 'Backspace':
          return isMac ? () => setIsConfirmingTrash(true) : undefined;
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
        return () => zoom((v, f) => zoomTo(v, 1 / f.pixelRatio, f));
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
        return () => setIsConfirmingTrash(true);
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
    switch (event.code) {
      case 'KeyF':
        return toggleFilmstrip;
      case 'KeyI':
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
        action();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    document.title = photo.name;
  }, [photo.name]);

  const bar = cn(
    'z-10 flex shrink-0 items-center gap-0.5 bg-stage transition-opacity duration-200 motion-reduce:transition-none',
    isFullScreen && 'absolute inset-x-0 bg-stage/80',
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
        isIdle && 'cursor-none',
      )}
    >
      <header
        data-viewer-bar=""
        className={cn(bar, 'window-drag top-0 h-13 pr-2 pl-3.5')}
        onDoubleClick={() => !isFullScreen && window.Main?.Maximize()}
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
            onClick={() => setIsConfirmingTrash(true)}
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
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div className="group/stage relative min-w-0 flex-1">
              <PhotoStage
                photo={photo}
                neighborPaths={neighborPaths}
                rotation={rotation}
                view={view}
                onViewChange={setView}
                onFrameChange={setFrame}
              />
              {hasPrevious && !isIdle && (
                <StepButton
                  label={t('viewer.previous')}
                  onClick={() => goTo(index - 1)}
                  className="left-4"
                >
                  <ChevronLeft />
                </StepButton>
              )}
              {hasNext && !isIdle && (
                <StepButton
                  label={t('viewer.next')}
                  onClick={() => goTo(index + 1)}
                  className="right-4"
                >
                  <ChevronRight />
                </StepButton>
              )}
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
            <ContextMenuItem onClick={() => setIsConfirmingTrash(true)}>
              {t('viewer.trash')}
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
        {info && !isPlaying && (
          <InfoPanel
            photo={photo}
            visit={visit}
            onShowInFolder={actions.showInFolder}
            // 全画面では上下の操作が重なるので、その分だけ内側に置く。
            className={cn(isFullScreen && 'pt-17 pb-30')}
          />
        )}
      </div>

      <footer
        data-viewer-bar=""
        className={cn(bar, 'bottom-0 flex-col items-stretch')}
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
            shortcut="F5"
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
            aria-label={t('viewer.actualSize')}
            className="h-tool w-13 rounded-full text-xs text-muted-foreground tabular-nums hover:bg-foreground/6 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => zoom((v, f) => toggleActualSize(v, f))}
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

      {isConfirmingTrash && (
        <TrashDialog
          photo={photo}
          onConfirm={moveToTrash}
          onClose={() => setIsConfirmingTrash(false)}
        />
      )}
    </div>
  );
};

/** 写真の左右に重ねる、前後へ送るボタン */
const StepButton = ({
  label,
  className,
  children,
  onClick,
}: {
  label: string;
  className: string;
  children: React.ReactNode;
  onClick: () => void;
}) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    onClick={onClick}
    className={cn(
      'absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-white opacity-0 backdrop-blur-md hover:bg-black/60 transition-opacity duration-150 group-hover/stage:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-white motion-reduce:transition-none [&>svg]:size-6',
      className,
    )}
  >
    {children}
  </button>
);
