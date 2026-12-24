import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../PhotoTile', () => ({
  PhotoTile: ({ photo, visitKey }: { photo: Photo; visitKey: string }) => (
    <div data-testid={photo.id} data-photo-visit={visitKey} />
  ),
}));
vi.mock('../../Visit/WorldImage', () => ({ WorldImage: () => null }));
vi.mock('../../Visit/VisitMeta', () => ({ VisitMeta: () => null }));
vi.mock('../../Visit/useVisit', () => ({
  useVisit: ({ worldInfo }: Pick<Visit, 'worldInfo'>) => ({
    name: worldInfo?.worldName,
  }),
}));
vi.mock('../../Visit/useWorldInfo', () => ({
  useWorldName: (worldInfo: Visit['worldInfo']) => worldInfo?.worldName,
}));
vi.mock('../../Visit/VisitCard', () => ({
  VisitCardTrigger: ({
    visit,
    className,
    children,
    onHoverChange,
  }: {
    visit: Visit;
    className: string;
    children: React.ReactNode;
    onHoverChange: (on: boolean) => void;
  }) => (
    <button
      type="button"
      data-testid={`row-${visit.key}`}
      className={className}
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      {children}
    </button>
  ),
}));

import type { Photo } from '../../../types/photo';
import type { GalleryDay, Visit } from '../dayGroups';
import { layoutDay } from '../dayLayout';
import { DaySection } from '../DaySection';

const visitOf = (key: string, count: number): Visit =>
  ({
    key,
    joinDateTime: new Date(2026, 0, 1, 20),
    worldInfo: { worldId: `wrld_${key}`, worldName: `ワールド ${key}` },
    photos: Array.from({ length: count }, (_, index) => ({
      id: `${key}-${index}`,
      width: 1920,
      height: 1080,
    })),
  }) as unknown as Visit;

const day = {
  key: '2026-01-01',
  date: new Date(2026, 0, 1),
  visits: [visitOf('a', 7), visitOf('b', 3)],
} as unknown as GalleryDay;

const isLit = (key: string) =>
  screen
    .getByTestId(`row-${key}`)
    .className.split(' ')
    .includes('bg-foreground/8');

describe('1 日分の写真と訪問', () => {
  beforeEach(() => {
    render(
      <DaySection
        day={day}
        layout={layoutDay(day, 1280)}
        interaction={{
          selectionOrder: new Map(),
          isMultiSelectMode: false,
          onOpenInViewer: vi.fn(),
          onToggleSelect: vi.fn(),
          onCopySelected: vi.fn(),
        }}
      />,
    );
  });

  const headings = () => screen.getAllByTestId('world-headings');

  it('ワールドの名前は、訪問の始まりに 1 度だけ出す', () => {
    const names = headings().flatMap((row) =>
      within(row)
        .queryAllByText(/^ワールド/)
        .map(({ textContent }) => textContent),
    );
    expect(names).toEqual(['ワールド a', 'ワールド b']);
  });

  it('写真に載せると、そのワールドの行だけが光る', () => {
    fireEvent.pointerOver(screen.getByTestId('b-0'));
    expect([isLit('a'), isLit('b')]).toEqual([false, true]);
    fireEvent.pointerOver(screen.getByTestId('a-0'));
    expect([isLit('a'), isLit('b')]).toEqual([true, false]);
  });

  it('写真の間の隙間では光ったまま、外へ出ると消える', () => {
    const photo = screen.getByTestId('b-0');
    fireEvent.pointerOver(photo);
    fireEvent.pointerOver(photo.parentElement!);
    expect(isLit('b')).toBe(true);
    // React は pointerout の行き先から pointerleave を作る。
    fireEvent.pointerOut(photo, { relatedTarget: document.body });
    expect(isLit('b')).toBe(false);
  });

  it('訪問の行に載せると、ほかの訪問の見出しを薄くする', () => {
    fireEvent.mouseEnter(screen.getByTestId('row-b'));
    const heading = (key: string) =>
      headings()
        .flatMap((row) => within(row).queryAllByText(`ワールド ${key}`))[0]
        .closest('[data-photo-visit]');
    expect(heading('a')?.className).toContain('opacity-25');
    expect(heading('b')?.className).not.toContain('opacity-25');
  });
});
