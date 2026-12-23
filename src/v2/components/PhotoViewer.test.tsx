import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { VRChatPhotoPathSchema } from '../../valueObjects';
import type { Photo } from '../types/photo';

const { original } = vi.hoisted(() => ({ original: vi.fn() }));

vi.mock('@/trpc', () => ({
  trpcReact: {
    useUtils: () => ({
      vrchatPhoto: { getVRChatPhotoOriginal: { prefetch: vi.fn() } },
    }),
    vrchatPhoto: { getVRChatPhotoOriginal: { useQuery: original } },
  },
}));
vi.mock('../hooks/usePhotoActions', () => ({
  usePhotoActions: () => ({
    copy: vi.fn(),
    showInFolder: vi.fn(),
    openInPhotoApp: vi.fn(),
  }),
}));
vi.mock('../hooks/useThumbnailCache', () => ({
  useThumbnail: () => 'data:preview',
}));
vi.mock('./Visit/useVisit', () => ({
  useVisit: () => ({ name: 'World', playerCount: 3 }),
}));
vi.mock('./Visit/WorldImage', () => ({ WorldImage: () => null }));

import { PhotoViewer } from './PhotoViewer';

const items = ['01', '02', '03'].map((second) => {
  const photoPath = VRChatPhotoPathSchema.parse(
    `/path/VRChat_2026-12-20_22-00-${second}.000_1920x1080.png`,
  );
  const photo: Photo = {
    loadingState: 'loaded',
    id: second,
    photoPath,
    fileNameWithExt: photoPath.fileName,
    width: 1920,
    height: 1080,
    takenAt: new Date(2026, 11, 20, 22, 0),
    location: { joinedAt: new Date(2026, 11, 20, 22, 0) },
  };
  return {
    photo,
    visit: {
      key: second,
      worldInfo: null,
      joinDateTime: new Date(2026, 11, 20, 22, 0),
      photos: [photo],
    },
  };
});

const viewerAt = (index: number, onIndexChange = vi.fn()) => (
  <PhotoViewer
    items={items}
    index={index}
    onIndexChange={onIndexChange}
    onClose={vi.fn()}
    onRestoreFocus={vi.fn()}
  />
);
const renderViewer = (index: number) => {
  const onIndexChange = vi.fn();
  render(viewerAt(index, onIndexChange));
  return onIndexChange;
};

describe('PhotoViewer', () => {
  beforeEach(() => {
    original.mockReturnValue({
      data: { data: 'data:original', error: null },
      isError: false,
    });
  });

  it('元の大きさの写真が読めたら、それを見せる', () => {
    renderViewer(1);
    expect(screen.getByRole('img').getAttribute('src')).toBe('data:original');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('読み込み中は一覧の小さな写真でつなぐ', () => {
    original.mockReturnValue({ data: undefined, isError: false });
    renderViewer(1);
    expect(screen.getByRole('img').getAttribute('src')).toBe('data:preview');
  });

  it('ファイルが無いときは開けなかったことを知らせる', () => {
    original.mockReturnValue({
      data: { data: null, error: 'photoNotFound' },
      isError: false,
    });
    renderViewer(1);
    expect(screen.getByRole('alert')).toBeDefined();
  });

  it('矢印キーでめくり、端では止まる', () => {
    const onIndexChange = renderViewer(0);
    const viewer = screen.getByTestId('photo-viewer');
    fireEvent.keyDown(viewer, { key: 'ArrowLeft' });
    expect(onIndexChange).not.toHaveBeenCalled();
    fireEvent.keyDown(viewer, { key: 'ArrowRight' });
    expect(onIndexChange).toHaveBeenCalledWith(1);
    expect(screen.queryByRole('button', { name: '前の写真' })).toBeNull();
  });

  it('めくっている間は元の写真を読まず、止まってから読む', () => {
    vi.useFakeTimers();
    const isReading = () => original.mock.lastCall?.[1].enabled;
    const { rerender } = render(viewerAt(0));
    expect(isReading()).toBe(true);
    rerender(viewerAt(1));
    expect(isReading()).toBe(false);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(isReading()).toBe(true);
    vi.useRealTimers();
  });
});
