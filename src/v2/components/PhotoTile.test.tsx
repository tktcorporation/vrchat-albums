import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { openInPhotoApp, showVisitCard } = vi.hoisted(() => ({
  openInPhotoApp: vi.fn(),
  showVisitCard: vi.fn(),
}));

vi.mock('@/trpc', () => ({
  trpcReact: {
    vrchatPhoto: {
      getVRChatPhotoItemData: { useQuery: () => ({ data: undefined }) },
      validateVRChatPhotoPath: { useMutation: () => ({ mutate: vi.fn() }) },
    },
  },
}));
vi.mock('../hooks/usePhotoActions', () => ({
  usePhotoActions: () => ({
    copy: vi.fn(),
    showInFolder: vi.fn(),
    openInPhotoApp,
  }),
}));
vi.mock('./Visit/VisitCard', () => ({ showVisitCard }));
vi.mock('../hooks/useIntersectionObserver', () => ({
  useIntersectionObserver: () => false,
}));
vi.mock('../hooks/useThumbnailCache', () => ({ useThumbnail: () => null }));

import { VRChatPhotoPathSchema } from '../../valueObjects';
import { usePhotoOpenMode } from '../stores/photoOpenMode';
import type { Photo } from '../types/photo';
import { PhotoTile } from './PhotoTile';

const takenAt = new Date(2026, 11, 20, 22, 0);
const photoPath = VRChatPhotoPathSchema.parse(
  '/path/VRChat_2026-12-20_22-00-01.000_1920x1080.png',
);
const photo: Photo = {
  loadingState: 'loaded',
  id: '1',
  photoPath,
  fileNameWithExt: photoPath.fileName,
  width: 1920,
  height: 1080,
  takenAt,
  location: { joinedAt: takenAt },
};

const renderTile = (
  isMultiSelectMode = false,
  visitKey: string | null = 'visit',
) => {
  const handlers = { onOpenInViewer: vi.fn(), onToggleSelect: vi.fn() };
  render(
    <PhotoTile
      photo={photo}
      visitKey={visitKey}
      width={160}
      height={90}
      selectionOrder={0}
      selectedCount={0}
      isMultiSelectMode={isMultiSelectMode}
      {...handlers}
    />,
  );
  return handlers;
};
const tile = () =>
  screen.getByRole('button', { name: photoPath.fileName.value });

describe('一覧の写真を押したとき', () => {
  beforeEach(() => usePhotoOpenMode.setState({ openMode: 'viewer' }));
  afterEach(() => vi.clearAllMocks());

  it('はじめは写真のウィンドウで開く', () => {
    const { onOpenInViewer } = renderTile();
    fireEvent.click(tile());
    expect(onOpenInViewer).toHaveBeenCalledWith(photo);
    expect(openInPhotoApp).not.toHaveBeenCalled();
  });

  it('設定で選んでいれば、標準の写真アプリで開く', () => {
    usePhotoOpenMode.setState({ openMode: 'system' });
    const { onOpenInViewer } = renderTile();
    fireEvent.click(tile());
    expect(openInPhotoApp).toHaveBeenCalled();
    expect(onOpenInViewer).not.toHaveBeenCalled();
  });

  it('複数選択の間は、どちらの設定でも開かずに選ぶ', () => {
    usePhotoOpenMode.setState({ openMode: 'system' });
    const { onOpenInViewer, onToggleSelect } = renderTile(true);
    fireEvent.click(tile());
    expect(onToggleSelect).toHaveBeenCalledWith(photo);
    expect(onOpenInViewer).not.toHaveBeenCalled();
    expect(openInPhotoApp).not.toHaveBeenCalled();
  });

  it('右クリックからは、設定にかかわらず両方で開ける', () => {
    const { onOpenInViewer } = renderTile();
    fireEvent.contextMenu(tile());
    fireEvent.click(
      screen.getByRole('menuitem', { name: '標準の写真アプリで開く' }),
    );
    expect(openInPhotoApp).toHaveBeenCalled();
    fireEvent.contextMenu(tile());
    fireEvent.click(screen.getByRole('menuitem', { name: 'ビューアで開く' }));
    expect(onOpenInViewer).toHaveBeenCalledWith(photo);
  });

  it('右クリックの「ワールド情報」で訪問のカードを開き、移したフォーカスを保つ', async () => {
    showVisitCard.mockImplementationOnce((_key: string, photo: HTMLElement) =>
      photo.focus(),
    );
    renderTile();
    // メニューが戻そうとする先を、写真とは別の場所にする。
    screen.getByRole('button', { name: '写真を選択' }).focus();
    fireEvent.contextMenu(tile());
    fireEvent.click(screen.getByRole('menuitem', { name: 'ワールド情報' }));
    await waitFor(() =>
      expect(showVisitCard).toHaveBeenCalledWith('visit', tile()),
    );
    expect(document.activeElement).toBe(tile());
  });

  it('ほかの項目で閉じたときは、訪問のカードを開かない', async () => {
    renderTile();
    fireEvent.contextMenu(tile());
    fireEvent.click(screen.getByRole('menuitem', { name: 'コピー' }));
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(showVisitCard).not.toHaveBeenCalled();
  });

  it('ワールドが分からない写真では「ワールド情報」を選べない', () => {
    renderTile(false, null);
    fireEvent.contextMenu(tile());
    expect(
      screen
        .getByRole('menuitem', { name: 'ワールド情報' })
        .getAttribute('aria-disabled'),
    ).toBe('true');
  });
});
