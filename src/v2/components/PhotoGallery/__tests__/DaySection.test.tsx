import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../hooks/useIntersectionObserver', () => ({
  useIntersectionObserver: () => true,
}));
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
import { layoutDay, PHOTO_GAP, rowHeight } from '../dayLayout';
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

const dayOf = (...counts: [string, number][]) =>
  ({
    key: '2026-01-01',
    date: new Date(2026, 0, 1),
    visits: counts.map(([key, count]) => visitOf(key, count)),
  }) as unknown as GalleryDay;

const renderDay = (day: GalleryDay) => {
  const layout = layoutDay(day, 1280);
  render(
    <DaySection
      day={day}
      layout={layout}
      interaction={{
        selectionOrder: new Map(),
        isMultiSelectMode: false,
        onOpenInViewer: vi.fn(),
        onToggleSelect: vi.fn(),
        onCopySelected: vi.fn(),
        getDragIds: ({ id }) => [id],
      }}
    />,
  );
  return layout;
};

/** 右の写真を入れる場所 */
const photoArea = () => {
  const list = screen.getByRole('list').closest('.shrink-0');
  return list?.nextElementSibling as HTMLElement;
};

const isLit = (key: string) =>
  screen
    .getByTestId(`row-${key}`)
    .className.split(' ')
    .includes('bg-foreground/8');

describe('1 日分の写真と訪問', () => {
  const headings = () => screen.getAllByTestId('world-headings');

  it('ワールドの名前は、訪問の始まりに 1 度だけ出す', () => {
    renderDay(dayOf(['a', 7], ['b', 3]));
    const names = headings().flatMap((row) =>
      within(row)
        .queryAllByText(/^ワールド/)
        .map(({ textContent }) => textContent),
    );
    expect(names).toEqual(['ワールド a', 'ワールド b']);
  });

  it.each([
    ['そのまま描く', dayOf(['a', 7], ['b', 3])],
    ['遅らせて描く', dayOf(['a', 60], ['b', 40])],
  ])('写真の多さで描き方が変わっても、高さは見積もりと揃う: %s', (_, day) => {
    const { rows } = renderDay(day);
    const heightOf = ({ style }: HTMLElement) =>
      Number.parseFloat(style.height) +
      (Number.parseFloat(style.marginBottom) || 0);
    const total = (elements: Iterable<Element>) =>
      Array.from(elements, (element) =>
        heightOf(element as HTMLElement),
      ).reduce((sum, height) => sum + height, 0);
    const blocks = [...photoArea().children];
    expect(total(blocks)).toBeCloseTo(
      rows.reduce((sum, row) => sum + rowHeight(row) + PHOTO_GAP, 0),
    );
    // 行は、見出しと写真の高さをちょうど含む。遅らせて描くまとまりは、行の高さをちょうど含む。
    for (const block of blocks as HTMLElement[]) {
      expect(total(block.children)).toBeCloseTo(
        Number.parseFloat(block.style.height),
      );
    }
  });

  it('写真に載せると、そのワールドの行だけが光る', () => {
    renderDay(dayOf(['a', 7], ['b', 3]));
    fireEvent.pointerOver(screen.getByTestId('b-0'));
    expect([isLit('a'), isLit('b')]).toEqual([false, true]);
    expect(photoArea().querySelector('.opacity-25')).toBeNull();
    fireEvent.pointerOver(screen.getByTestId('a-0'));
    expect([isLit('a'), isLit('b')]).toEqual([true, false]);
  });

  it('写真の間の隙間では光ったまま、外へ出ると消える', () => {
    renderDay(dayOf(['a', 7], ['b', 3]));
    const photo = screen.getByTestId('b-0');
    fireEvent.pointerOver(photo);
    fireEvent.pointerOver(photo.parentElement!);
    expect(isLit('b')).toBe(true);
    act(() => {
      photoArea().dispatchEvent(new Event('pointerleave'));
    });
    expect(isLit('b')).toBe(false);
  });

  it('訪問の行に載せると、ほかの訪問の見出しを薄くする', () => {
    renderDay(dayOf(['a', 7], ['b', 3]));
    fireEvent.mouseEnter(screen.getByTestId('row-b'));
    const heading = (key: string) =>
      headings()
        .flatMap((row) => within(row).queryAllByText(`ワールド ${key}`))[0]
        .closest('[data-photo-visit]');
    expect(heading('a')?.className).toContain('opacity-25');
    expect(heading('b')?.className).not.toContain('opacity-25');
  });
});
