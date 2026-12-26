import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { onDrag } = vi.hoisted(() => ({ onDrag: vi.fn() }));
vi.mock('../../../hooks/useContainerWidth', () => ({
  useContainerWidth: () => ({ widthState: { status: 'ready', width: 960 } }),
}));
vi.mock('../../../hooks/useThumbnailCache', () => ({
  prefetchThumbnails: vi.fn(),
}));
vi.mock('../../Visit/VisitShareDialog', () => ({
  ShareVisitProvider: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../../AppHeader', () => ({ AppHeader: () => null }));
vi.mock('../DateJumpSidebar', () => ({ DateJumpSidebar: () => null }));
vi.mock('../DaySection', () => ({
  DaySection: ({
    day,
    interaction,
  }: {
    day: GalleryDay;
    interaction: PhotoInteraction;
  }) =>
    day.visits
      .flatMap(({ photos }) => photos)
      .map((photo) => (
        <div
          key={photo.id}
          data-testid={photo.id}
          onDragStart={() => onDrag(interaction.getDragIds(photo))}
        />
      )),
}));

import type { GalleryDay } from '../dayGroups';
import type { PhotoInteraction } from '../DaySection';
import GalleryContent from '../GalleryContent';
import type { GroupedPhotos } from '../useGroupPhotos';

const joinDateTime = new Date(2026, 0, 1, 20);
const groupedPhotos = {
  visit: {
    photos: ['1', '2', '3'].map((id) => ({
      id,
      width: 1920,
      height: 1080,
      takenAt: joinDateTime,
    })),
    worldInfo: null,
    joinDateTime,
  },
} as unknown as GroupedPhotos;

const gallery = (selectedPhotos: string[]) => (
  <GalleryContent
    isLoadingGrouping={false}
    groupedPhotos={groupedPhotos}
    selectedPhotos={selectedPhotos}
    setSelectedPhotos={vi.fn()}
    isMultiSelectMode={selectedPhotos.length > 0}
    setIsMultiSelectMode={vi.fn()}
  />
);
const drag = (id: string) => {
  fireEvent.dragStart(screen.getByTestId(id));
  return onDrag.mock.lastCall?.[0];
};

describe('一覧からつかんで渡す写真', () => {
  afterEach(() => vi.restoreAllMocks());

  it('選んだ写真をつかんだら選んだ順に全部、選んでいなければその 1 枚を渡す', () => {
    for (const side of ['clientWidth', 'clientHeight'] as const) {
      vi.spyOn(HTMLElement.prototype, side, 'get').mockReturnValue(960);
    }
    const { rerender } = render(gallery([]));
    expect(drag('1')).toEqual(['1']);
    rerender(gallery(['3', '1']));
    expect(drag('1')).toEqual(['3', '1']);
    expect(drag('2')).toEqual(['2']);
  });
});
