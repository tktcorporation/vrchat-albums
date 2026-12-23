import { cn } from '@/components/lib/utils';

import { useI18n } from '../../i18n/store';
import {
  type GalleryLayout,
  useGalleryLayout,
} from '../../stores/galleryLayout';
import { SettingsSection } from './common';

const PhotoBlocks = ({ rows }: { rows: number[][] }) => (
  <>
    {rows.map((widths, row) => (
      <div key={row} className="flex min-h-0 flex-1 gap-0.5">
        {widths.map((width, index) => (
          <div
            key={index}
            className="rounded-media bg-foreground/14"
            style={{ flexGrow: width }}
          />
        ))}
      </div>
    ))}
  </>
);

/** 左に訪問の行、右に写真 */
const SplitDiagram = () => (
  <div className="flex size-full gap-3">
    <div className="flex w-[27%] flex-col gap-2">
      <div className="mb-1 h-1.5 w-3/5 rounded-full bg-foreground/45" />
      {[70, 52, 84, 60].map((width) => (
        <div key={width} className="flex items-center gap-1.5">
          <div className="size-2 shrink-0 rounded-full bg-primary/70" />
          <div
            className="h-1 rounded-full bg-foreground/22"
            style={{ width: `${width}%` }}
          />
        </div>
      ))}
    </div>
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <PhotoBlocks
        rows={[
          [3, 1, 3],
          [2, 3, 2],
          [3, 3, 1],
        ]}
      />
    </div>
  </div>
);

/** 訪問を載せた斜めの帯の下に写真 */
const BandDiagram = () => (
  <div className="flex size-full flex-col gap-0.5">
    <div className="mb-1.5 h-1.5 w-1/6 rounded-full bg-foreground/45" />
    <div className="slanted-group flex h-[24%] overflow-hidden rounded-media [--slant:8px]">
      {[3, 2, 3, 2].map((width, index) => (
        <div
          key={index}
          className="slanted bg-primary/60 nth-2:bg-primary/45 nth-3:bg-primary/75"
          style={{ flexGrow: width }}
        />
      ))}
    </div>
    <PhotoBlocks
      rows={[
        [3, 1, 3, 2],
        [2, 3, 2, 3],
      ]}
    />
  </div>
);

/** 一覧の並べ方を、小さな見取り図から選ぶ。 */
const LayoutSelector = () => {
  const { t } = useI18n();
  const { layout, setLayout } = useGalleryLayout();
  const options: {
    value: GalleryLayout;
    label: string;
    diagram: React.ReactNode;
  }[] = [
    {
      value: 'split',
      label: t('settings.layout.split'),
      diagram: <SplitDiagram />,
    },
    {
      value: 'band',
      label: t('settings.layout.band'),
      diagram: <BandDiagram />,
    },
  ];

  return (
    <SettingsSection title={t('settings.layout.title')}>
      <div className="grid grid-cols-2 gap-4">
        {options.map(({ value, label, diagram }) => (
          <button
            key={value}
            type="button"
            aria-pressed={layout === value}
            onClick={() => setLayout(value)}
            className="group/layout rounded-panel text-sm text-muted-foreground outline-none aria-pressed:font-semibold aria-pressed:text-foreground"
          >
            <span
              aria-hidden
              className={cn(
                'block aspect-8/5 rounded-panel bg-foreground/4 p-4 ring-1 ring-transparent transition-[background-color,box-shadow] duration-150 ring-inset group-hover/layout:bg-foreground/7',
                'group-aria-pressed/layout:ring-2 group-aria-pressed/layout:ring-foreground group-focus-visible/layout:outline-2 group-focus-visible/layout:outline-offset-2 group-focus-visible/layout:outline-ring',
              )}
            >
              {diagram}
            </span>
            <span className="mt-2 block">{label}</span>
          </button>
        ))}
      </div>
    </SettingsSection>
  );
};

export default LayoutSelector;
