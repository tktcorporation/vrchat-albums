import { format, isSameYear } from 'date-fns';
import { ja } from 'date-fns/locale';
import { memo, type ReactNode, useMemo, useRef, useState } from 'react';
import { match } from 'ts-pattern';

import { cn } from '@/components/lib/utils';

import { useIntersectionObserver } from '../../hooks/useIntersectionObserver';
import { useI18n } from '../../i18n/store';
import type { Photo } from '../../types/photo';
import { PhotoTile } from '../PhotoTile';
import { DetailsReadyContext, useSettled } from '../Visit/detailsReady';
import { useVisit } from '../Visit/useVisit';
import { VisitCardTrigger } from '../Visit/VisitCard';
import { VisitMeta } from '../Visit/VisitMeta';
import { WorldImage } from '../Visit/WorldImage';
import type { GalleryDay, Visit } from './dayGroups';
import {
  BAND_ROW_HEIGHT,
  DAY_GAP,
  DAY_HEADING_HEIGHT,
  type DayLayout,
  type Filler,
  PHOTO_GAP,
  type PhotoRow,
  VISIT_ROW_HEIGHT,
} from './dayLayout';

/** 写真の選択と表示の操作。一覧全体で共有する。 */
export interface PhotoInteraction {
  /** 写真の ID → 選択した順番（1 から） */
  selectionOrder: ReadonlyMap<string, number>;
  isMultiSelectMode: boolean;
  onOpenInViewer: (photo: Photo) => void;
  onToggleSelect: (photo: Photo) => void;
  onCopySelected?: () => void;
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
      className="flex items-baseline gap-2 text-2xl font-bold tracking-tight"
      style={{ height: DAY_HEADING_HEIGHT }}
    >
      {day}
      <span className="text-sm font-normal tracking-normal text-muted-foreground">
        {detail}
      </span>
    </h2>
  );
};

/** 左の一覧の 1 行。写真を撮らなかった訪問も同じ形のまま、薄い文字で並べる。 */
const VisitRow = ({
  visit,
  onHoverChange,
  onOpenChange,
}: {
  visit: Visit;
  onHoverChange: (hovered: boolean) => void;
  onOpenChange: (open: boolean) => void;
}) => {
  const details = useVisit(visit);
  const hasPhotos = visit.photos.length > 0;
  return (
    <li>
      <VisitCardTrigger
        visit={visit}
        details={details}
        placement="side"
        onHoverChange={onHoverChange}
        onOpenChange={onOpenChange}
        className={cn(
          '-ml-2 flex w-[calc(100%+0.5rem)] items-center gap-2.5 rounded-item px-2 text-left transition-colors duration-100 hover:bg-foreground/5 focus-visible:outline-2 focus-visible:outline-ring aria-expanded:bg-foreground/8',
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
};

/** 帯の 1 区画。写真を撮った訪問は広めに取る。 */
const BandPanel = ({ visit }: { visit: Visit }) => {
  const details = useVisit(visit);
  return (
    <li
      className="slanted min-w-0 basis-0"
      style={{ flexGrow: visit.photos.length > 0 ? 1.5 : 1 }}
    >
      <VisitCardTrigger
        visit={visit}
        details={details}
        placement="below"
        className="group/panel relative block size-full text-left focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-ring"
      >
        <WorldImage
          worldId={visit.worldInfo?.worldId ?? null}
          size="large"
          className="absolute inset-0 transition-[filter] duration-150 group-hover/panel:brightness-90 motion-reduce:transition-none"
        />
        <span className="photo-caption absolute inset-0 flex flex-col justify-end pr-5 pb-2.5 pl-4">
          <span className="truncate text-sm font-semibold">{details.name}</span>
          <span className="flex items-center gap-2 text-xs opacity-80 tabular-nums">
            {format(visit.joinDateTime, 'H:mm')}
            <VisitMeta
              worldInstanceId={visit.worldInfo?.worldInstanceId ?? null}
              playerCount={details.playerCount}
            />
          </span>
        </span>
      </VisitCardTrigger>
    </li>
  );
};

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
      <div className="slanted-group flex min-w-0 flex-1 overflow-hidden rounded-media">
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
      <div className="world-fade relative min-w-0 flex-1 overflow-hidden rounded-media">
        <WorldImage
          worldId={worldIdAt(visitIndex)}
          size="large"
          className="size-full"
        />
      </div>
    ))
    .exhaustive();
};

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

const PhotoRows = ({
  visits,
  rows,
  interaction,
  highlightedVisit,
}: {
  visits: Visit[];
  rows: PhotoRow[];
  interaction: PhotoInteraction;
  highlightedVisit: number | null;
}) => {
  const { selectionOrder } = interaction;
  const renderRow = (row: PhotoRow, index: number) => (
    <div
      key={row.photos[0]?.photo.id ?? index}
      className="flex"
      style={{
        height: row.height,
        gap: PHOTO_GAP,
        marginBottom: PHOTO_GAP,
      }}
    >
      {row.photos.map(({ photo, visitIndex, isFirstOfVisit, width }) => (
        <PhotoTile
          key={photo.id}
          photo={photo}
          width={width}
          height={row.height}
          selectionOrder={selectionOrder.get(photo.id) ?? 0}
          selectedCount={selectionOrder.size}
          isMultiSelectMode={interaction.isMultiSelectMode}
          onOpenInViewer={interaction.onOpenInViewer}
          onToggleSelect={interaction.onToggleSelect}
          onCopySelected={interaction.onCopySelected}
          dimmed={highlightedVisit !== null && highlightedVisit !== visitIndex}
        >
          {isFirstOfVisit && (
            <WorldImage
              worldId={visits[visitIndex].worldInfo?.worldId ?? null}
              size="small"
              className="pointer-events-none absolute bottom-2 left-2 size-6.5 rounded-full ring-2 ring-white/85"
            />
          )}
        </PhotoTile>
      ))}
      {row.filler && <FillerImages visits={visits} filler={row.filler} />}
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
          height={part.reduce((sum, row) => sum + row.height + PHOTO_GAP, 0)}
        >
          {() => part.map((row, index) => renderRow(row, start + index))}
        </LazyChunk>
      );
    },
  );
};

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
  const point = (target: string, on: boolean) =>
    setKey((current) => {
      if (on) {
        return target;
      }
      return current === target ? null : current;
    });
  return [index === -1 ? null : index, point] as const;
};

/** 左にその日の訪問、右にその日の写真を並べる。写真が長い日も、一覧は画面に残る。 */
const SplitDay = ({ day, layout, interaction }: DaySectionProps) => {
  const [hovered, setHovered] = usePointedVisit(day.visits);
  const [opened, setOpened] = usePointedVisit(day.visits);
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
                onHoverChange={(on) => setHovered(visit.key, on)}
                onOpenChange={(on) => setOpened(visit.key, on)}
              />
            ))}
          </ul>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <PhotoRows
          visits={day.visits}
          rows={layout.rows}
          interaction={interaction}
          highlightedVisit={highlighted}
        />
      </div>
    </div>
  );
};

/** 訪問をワールドの絵の帯に載せ、写真をその下に並べる。 */
const BandDay = ({ day, layout, interaction }: DaySectionProps) => (
  <>
    <DayHeading date={day.date} />
    {layout.bandRows.map((row) => (
      <ul
        key={day.visits[row[0]].key}
        className="slanted-group flex overflow-hidden rounded-media"
        style={{ height: BAND_ROW_HEIGHT, marginBottom: PHOTO_GAP }}
      >
        {row.map((index) => (
          <BandPanel key={day.visits[index].key} visit={day.visits[index]} />
        ))}
      </ul>
    ))}
    <PhotoRows
      visits={day.visits}
      rows={layout.rows}
      interaction={interaction}
      highlightedVisit={null}
    />
  </>
);

/** 1 日分の訪問と写真 */
export const DaySection = memo((props: DaySectionProps) => {
  const isSettled = useSettled();
  const { day: label } = useDayLabel(props.day.date);
  const content = useMemo(
    () =>
      match(props.layout.mode)
        .with('split', () => <SplitDay {...props} />)
        .with('band', () => <BandDay {...props} />)
        .exhaustive(),
    [props],
  );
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
