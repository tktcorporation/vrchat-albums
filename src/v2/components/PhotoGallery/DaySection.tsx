import { format, isSameYear } from 'date-fns';
import { ja } from 'date-fns/locale';
import {
  memo,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { match } from 'ts-pattern';

import { cn } from '@/components/lib/utils';

import { useIntersectionObserver } from '../../hooks/useIntersectionObserver';
import { useI18n } from '../../i18n/store';
import type { Photo } from '../../types/photo';
import { PhotoTile } from '../PhotoTile';
import { DetailsReadyContext, useSettled } from '../Visit/detailsReady';
import { useVisit } from '../Visit/useVisit';
import { useWorldName } from '../Visit/useWorldInfo';
import { VisitCardTrigger } from '../Visit/VisitCard';
import { VisitMeta } from '../Visit/VisitMeta';
import { WorldImage } from '../Visit/WorldImage';
import type { GalleryDay, Visit } from './dayGroups';
import {
  DAY_GAP,
  DAY_HEADING_HEIGHT,
  type DayLayout,
  type Filler,
  headingGroups,
  PHOTO_GAP,
  type PhotoRow,
  rowHeight,
  VISIT_ROW_HEIGHT,
  type VisitSpan,
} from './dayLayout';

/** 写真の選択と表示の操作。一覧全体で共有する。 */
export interface PhotoInteraction {
  /** 写真の ID → 選択した順番（1 から） */
  selectionOrder: ReadonlyMap<string, number>;
  isMultiSelectMode: boolean;
  onOpenInViewer: (photo: Photo) => void;
  onToggleSelect: (photo: Photo) => void;
  onCopySelected?: () => void;
  /** つかんだ写真と一緒に、アプリの外へ渡す写真の ID */
  getDragIds: (photo: Photo) => string[];
}

interface DaySectionProps {
  day: GalleryDay;
  layout: DayLayout;
  interaction: PhotoInteraction;
}

const useDayLabel = (date: Date) => {
  const { language } = useI18n();
  // 今年でない日は、何年前の同じ日か分かるように年も添える。
  const isThisYear = isSameYear(date, new Date());
  return language === 'ja'
    ? {
        day: format(date, 'M月d日', { locale: ja }),
        detail: format(date, isThisYear ? 'E' : 'yyyy年 E', { locale: ja }),
      }
    : {
        day: format(date, 'MMM d'),
        detail: format(date, isThisYear ? 'EEE' : 'yyyy EEE'),
      };
};

const DayHeading = ({ date }: { date: Date }) => {
  const { day, detail } = useDayLabel(date);
  return (
    <h2
      className="flex items-baseline gap-2 text-2xl font-bold tracking-tight whitespace-nowrap"
      style={{ height: DAY_HEADING_HEIGHT }}
    >
      {day}
      <span className="min-w-0 truncate text-sm font-normal tracking-normal text-muted-foreground">
        {detail}
      </span>
    </h2>
  );
};

/** 訪問を指した、または指すのをやめたことを知らせる。 */
type PointVisit = (visitKey: string, on: boolean) => void;

/** 左の一覧の 1 行。写真を撮らなかった訪問も同じ形のまま、薄い文字で並べる。 */
const VisitRow = memo(
  ({
    visit,
    isPointed,
    onHoverChange,
    onOpenChange,
  }: {
    visit: Visit;
    /** この訪問の写真か見出しにマウスが載っている */
    isPointed: boolean;
    onHoverChange: PointVisit;
    onOpenChange: PointVisit;
  }) => {
    const details = useVisit(visit);
    const hasPhotos = visit.photos.length > 0;
    return (
      <li>
        <VisitCardTrigger
          visit={visit}
          details={details}
          onHoverChange={(on) => onHoverChange(visit.key, on)}
          onOpenChange={(on) => onOpenChange(visit.key, on)}
          className={cn(
            '-ml-2 flex w-[calc(100%+0.5rem)] items-center gap-2.5 rounded-item px-2 text-left transition-colors duration-100 hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring aria-expanded:bg-foreground/8',
            isPointed && 'bg-foreground/8',
          )}
        >
          <WorldImage
            worldId={visit.worldInfo?.worldId ?? null}
            size="small"
            className="size-5.5 shrink-0 rounded-full"
          />
          <span
            style={{ lineHeight: `${VISIT_ROW_HEIGHT}px` }}
            className={cn(
              'min-w-0 flex-1 truncate text-sm',
              hasPhotos ? 'font-medium' : 'text-muted-foreground',
            )}
          >
            {details.name}
          </span>
          <VisitMeta
            worldInstanceId={visit.worldInfo?.worldInstanceId ?? null}
            playerCount={details.playerCount}
            className="shrink-0 text-muted-foreground"
          />
        </VisitCardTrigger>
      </li>
    );
  },
);
VisitRow.displayName = 'VisitRow';

/** 写真で埋まらない場所の絵。写真と見分けられるように、斜めに切るか、ぼかして消えていく形にする。 */
const FillerImages = ({
  visits,
  filler,
}: {
  visits: Visit[];
  filler: Filler;
}) => {
  const worldIdAt = (index: number) => visits[index].worldInfo?.worldId ?? null;
  return match(filler)
    .with({ kind: 'worlds' }, ({ visitIndexes }) => (
      <div
        data-photo-visit=""
        className="slanted-group flex min-w-0 flex-1 overflow-hidden rounded-media"
      >
        {visitIndexes.map((index) => (
          <div key={visits[index].key} className="slanted min-w-0 flex-1">
            <WorldImage
              worldId={worldIdAt(index)}
              size="large"
              className="size-full"
            />
          </div>
        ))}
      </div>
    ))
    .with({ kind: 'fade' }, ({ visitIndex }) => (
      <div
        data-photo-visit={visits[visitIndex].key}
        className="world-fade relative min-w-0 flex-1 overflow-hidden rounded-media"
      >
        <WorldImage
          worldId={worldIdAt(visitIndex)}
          size="large"
          className="size-full"
        />
      </div>
    ))
    .exhaustive();
};

/** 見出し 1 つ。前の行からの続きには線だけを引く。 */
const WorldHeading = ({
  visit,
  span,
  maxWidth,
  isDimmed,
}: {
  visit: Visit;
  span: VisitSpan;
  maxWidth: number | null;
  isDimmed: boolean;
}) => (
  <div
    data-photo-visit={visit.key}
    className={cn(
      'flex items-center gap-2 pr-2 transition-opacity duration-200 motion-reduce:transition-none',
      maxWidth === null ? 'min-w-0 flex-1' : 'shrink-0',
      isDimmed && 'opacity-25',
    )}
    style={maxWidth === null ? undefined : { minWidth: span.width, maxWidth }}
  >
    {span.isStart && <WorldLabel visit={visit} />}
    <span className="h-px flex-1 bg-foreground/12" />
  </div>
);

const WorldLabel = ({ visit }: { visit: Visit }) => (
  <>
    <WorldImage
      worldId={visit.worldInfo?.worldId ?? null}
      size="small"
      className="size-4.5 shrink-0 rounded-full"
    />
    <span className="truncate text-xs font-medium">
      {useWorldName(visit.worldInfo)}
    </span>
  </>
);

/** 写真の行の上に、どこからどのワールドかを示す見出しを並べる。名前は左の一覧でも読めるため、読み上げからは外す。 */
const WorldHeadings = ({
  visits,
  row,
  rowWidth,
  highlightedVisit,
}: {
  visits: Visit[];
  row: PhotoRow;
  rowWidth: number;
  highlightedVisit: number | null;
}) => (
  <div
    aria-hidden
    data-testid="world-headings"
    className="flex"
    style={{ height: row.headingHeight, gap: PHOTO_GAP }}
  >
    {headingGroups(row, rowWidth).map(({ width, cells }, group) => (
      <div
        key={group}
        className="flex shrink-0"
        style={{ width, gap: PHOTO_GAP }}
      >
        {cells.map(({ span, maxWidth }) =>
          span ? (
            <WorldHeading
              key={visits[span.visitIndex].key}
              visit={visits[span.visitIndex]}
              span={span}
              maxWidth={maxWidth}
              isDimmed={
                highlightedVisit !== null &&
                highlightedVisit !== span.visitIndex
              }
            />
          ) : (
            <span key="rest" className="min-w-0 flex-1" />
          ),
        )}
      </div>
    ))}
  </div>
);

/** 写真 1 行の描画を、画面に近づくまで遅らせる単位 */
const ROWS_PER_CHUNK = 6;
/** 写真の多い日でも一度に全部は描かない。高さは配置の計算で分かっているため、場所だけ先に取る。 */
const LazyChunk = ({
  height,
  children,
}: {
  height: number;
  children: () => ReactNode;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const isNear = useIntersectionObserver(ref, { rootMargin: '900px' });
  return (
    <div ref={ref} style={{ height }}>
      {isNear && children()}
    </div>
  );
};

/** 右側の写真。写真を指しても描き直さないように memo にする。 */
const PhotoRows = memo(
  ({
    visits,
    rows,
    width,
    interaction,
    highlightedVisit,
  }: {
    visits: Visit[];
    rows: PhotoRow[];
    width: number;
    interaction: PhotoInteraction;
    highlightedVisit: number | null;
  }) => {
    const { selectionOrder } = interaction;
    const renderRow = (row: PhotoRow, index: number) => (
      <div
        key={row.photos[0]?.photo.id ?? index}
        style={{ height: rowHeight(row), marginBottom: PHOTO_GAP }}
      >
        {row.headingHeight > 0 && (
          <WorldHeadings
            visits={visits}
            row={row}
            rowWidth={width}
            highlightedVisit={highlightedVisit}
          />
        )}
        <div className="flex" style={{ height: row.height, gap: PHOTO_GAP }}>
          {row.photos.map(({ photo, visitIndex, width: photoWidth }) => (
            <PhotoTile
              key={photo.id}
              photo={photo}
              visitKey={visits[visitIndex].key}
              hasWorld={visits[visitIndex].worldInfo !== null}
              width={photoWidth}
              height={row.height}
              selectionOrder={selectionOrder.get(photo.id) ?? 0}
              selectedCount={selectionOrder.size}
              isMultiSelectMode={interaction.isMultiSelectMode}
              onOpenInViewer={interaction.onOpenInViewer}
              onToggleSelect={interaction.onToggleSelect}
              onCopySelected={interaction.onCopySelected}
              getDragIds={interaction.getDragIds}
              dimmed={
                highlightedVisit !== null && highlightedVisit !== visitIndex
              }
            />
          ))}
          {row.filler && <FillerImages visits={visits} filler={row.filler} />}
        </div>
      </div>
    );

    if (rows.length <= ROWS_PER_CHUNK * 2) {
      return rows.map(renderRow);
    }
    return Array.from(
      { length: Math.ceil(rows.length / ROWS_PER_CHUNK) },
      (_, chunk) => {
        const start = chunk * ROWS_PER_CHUNK;
        const part = rows.slice(start, start + ROWS_PER_CHUNK);
        return (
          <LazyChunk
            key={part[0].photos[0]?.photo.id ?? chunk}
            height={part.reduce(
              (sum, row) => sum + rowHeight(row) + PHOTO_GAP,
              0,
            )}
          >
            {() => part.map((row, index) => renderRow(row, start + index))}
          </LazyChunk>
        );
      },
    );
  },
);
PhotoRows.displayName = 'PhotoRows';

/**
 * 一覧の中で今指している訪問。番号は絞り込みで変わるので、訪問の key で持つ。
 * オフの知らせは、その訪問をまだ指しているときだけ効かせる。別の訪問のオンが先に届くことがある。
 */
const usePointedVisit = (visits: readonly Visit[]) => {
  const [key, setKey] = useState<string | null>(null);
  const index = visits.findIndex((visit) => visit.key === key);
  if (key !== null && index === -1) {
    // 一覧から消えた訪問にはオフの知らせが来ない。戻ってきたときに指したままにしない。
    setKey(null);
  }
  const point = useCallback<PointVisit>(
    (target, on) =>
      setKey((current) => {
        if (on) {
          return target;
        }
        return current === target ? null : current;
      }),
    [],
  );
  return [index === -1 ? null : index, point] as const;
};

/** 左にその日の訪問、右にその日の写真を並べる。写真が長い日も、一覧は画面に残る。 */
const DayContent = ({ day, layout, interaction }: DaySectionProps) => {
  const [hovered, setHovered] = usePointedVisit(day.visits);
  const [opened, setOpened] = usePointedVisit(day.visits);
  const [photoVisitKey, setPhotoVisitKey] = useState<string | null>(null);
  const photosRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // React の onPointerLeave は、載せていた写真が作り直されて消えると届かない。
    const photos = photosRef.current;
    const clear = () => setPhotoVisitKey(null);
    photos?.addEventListener('pointerleave', clear);
    return () => photos?.removeEventListener('pointerleave', clear);
  }, []);
  // 載っている行を優先し、離れたらカードを開いている訪問に戻る。
  const active = hovered ?? opened;
  const highlighted =
    active !== null &&
    day.visits.length > 1 &&
    day.visits[active].photos.length > 0
      ? active
      : null;
  return (
    <div className="flex">
      <div className="shrink-0 pr-7" style={{ width: layout.listWidth }}>
        <div
          className="gallery-sticky sticky"
          style={
            {
              '--sticky-height': `${layout.listHeight}px`,
            } as React.CSSProperties
          }
        >
          <DayHeading date={day.date} />
          <ul>
            {day.visits.map((visit) => (
              <VisitRow
                key={visit.key}
                visit={visit}
                isPointed={visit.key === photoVisitKey}
                onHoverChange={setHovered}
                onOpenChange={setOpened}
              />
            ))}
          </ul>
        </div>
      </div>
      <div
        ref={photosRef}
        className="min-w-0 flex-1"
        onPointerOver={({ target }) => {
          // 写真の間の隙間では、直前の訪問を指したままにする。
          const pointed =
            target instanceof Element &&
            target.closest<HTMLElement>('[data-photo-visit]');
          if (pointed) {
            setPhotoVisitKey(pointed.dataset.photoVisit ?? null);
          }
        }}
      >
        <PhotoRows
          visits={day.visits}
          rows={layout.rows}
          width={layout.photoWidth}
          interaction={interaction}
          highlightedVisit={highlighted}
        />
      </div>
    </div>
  );
};

/** 1 日分の訪問と写真 */
export const DaySection = memo((props: DaySectionProps) => {
  const isSettled = useSettled();
  const { day: label } = useDayLabel(props.day.date);
  const content = useMemo(() => <DayContent {...props} />, [props]);
  return (
    <DetailsReadyContext value={isSettled}>
      <section
        aria-label={label}
        data-testid="gallery-day"
        className="font-visit"
        style={{ minHeight: props.layout.height, paddingBottom: DAY_GAP }}
      >
        {content}
      </section>
    </DetailsReadyContext>
  );
});

DaySection.displayName = 'DaySection';
