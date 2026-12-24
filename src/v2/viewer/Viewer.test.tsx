import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  original: vi.fn(),
  trash: vi.fn(),
  copy: vi.fn(),
  openInPhotoApp: vi.fn(),
  setViewerFullScreen: vi.fn(),
  notifyPhotoRemoved: vi.fn(),
  close: vi.fn(),
}));
let sendFullScreen: (enabled: boolean) => void = () => {};

vi.mock('@/trpc', () => ({
  trpcReact: {
    useUtils: () => ({
      vrchatPhoto: { getVRChatPhotoOriginal: { prefetch: vi.fn() } },
    }),
    electronUtil: {
      openUrlInDefaultBrowser: { useMutation: () => ({ mutate: vi.fn() }) },
    },
    vrchatPhoto: {
      getVRChatPhotoOriginal: { useQuery: mocks.original },
      getVRChatPhotoFileSize: { useQuery: () => ({ data: 2_621_440 }) },
      trashVRChatPhoto: { useMutation: () => ({ mutate: mocks.trash }) },
    },
  },
}));
vi.mock('../hooks/usePhotoActions', () => ({
  usePhotoActions: () => ({
    copy: mocks.copy,
    showInFolder: vi.fn(),
    openInPhotoApp: mocks.openInPhotoApp,
  }),
}));
vi.mock('../hooks/useThumbnailCache', () => ({
  useThumbnail: () => 'data:preview',
}));
vi.mock('../components/Visit/useVisit', () => ({
  useVisit: () => ({
    name: 'World',
    players: [{ id: '1', playerName: 'Alice' }],
    playerCount: 1,
    worldUrl: null,
  }),
}));
vi.mock('../components/Visit/WorldImage', () => ({ WorldImage: () => null }));

import { useViewerPanels } from '../stores/viewerPanels';
import type { ViewerSession } from './session';
import { Viewer } from './Viewer';

const takenAt = new Date(2026, 11, 20, 22, 0);
const session: ViewerSession = {
  startId: '2',
  visits: [{ key: 'a', worldInfo: null, joinDateTime: takenAt }],
  photos: ['1', '2', '3'].map((id) => ({
    id,
    path: `/path/${id}.png`,
    name: `${id}.png`,
    width: 1920,
    height: 1080,
    takenAt,
    visit: 0,
  })),
};

const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(window, { key, ...init });
const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const shown = () => document.title;
const percent = () => screen.getByLabelText('等倍').textContent;

describe('写真のウィンドウ', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(960);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal('Main', {
      Close: mocks.close,
      onViewerFullScreen: (listener: typeof sendFullScreen) => {
        sendFullScreen = listener;
        return () => {};
      },
      setViewerFullScreen: mocks.setViewerFullScreen,
      notifyPhotoRemoved: mocks.notifyPhotoRemoved,
    });
    mocks.original.mockReturnValue({
      data: { data: 'data:original', error: null },
      isError: false,
    });
    useViewerPanels.setState({ filmstrip: false, info: false });
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('押した写真から始め、キーで前後と両端へ移る', () => {
    render(<Viewer session={session} />);
    expect(shown()).toBe('2.png');
    press('ArrowRight');
    expect(shown()).toBe('3.png');
    press('ArrowRight');
    expect(shown()).toBe('3.png');
    press('Home');
    expect(shown()).toBe('1.png');
    expect(screen.queryByLabelText('前の写真')).toBeNull();
  });

  it('キーで拡大し、写真を替えると全体の表示に戻る', () => {
    render(<Viewer session={session} />);
    expect(percent()).toBe('50%');
    press('1');
    expect(percent()).toBe('100%');
    press('+');
    expect(percent()).toBe('125%');
    press('0');
    expect(percent()).toBe('50%');
    press('1');
    press('ArrowRight');
    expect(percent()).toBe('50%');
  });

  it('回転は写真ごとに覚える', () => {
    render(<Viewer session={session} />);
    press('r', { code: 'KeyR', ctrlKey: true });
    const image = () => screen.getByRole('img', { name: shown() });
    expect(image().style.transform).toContain('rotate(90deg)');
    press('ArrowRight');
    expect(image().style.transform).toContain('rotate(0deg)');
    press('ArrowLeft');
    expect(image().style.transform).toContain('rotate(90deg)');
  });

  it('スライドショーは全画面で進み、最後の次は最初に戻る', () => {
    render(<Viewer session={session} />);
    press('F5');
    act(() => sendFullScreen(true));
    expect(mocks.setViewerFullScreen).toHaveBeenLastCalledWith(true);
    wait(4000);
    expect(shown()).toBe('3.png');
    wait(4000);
    expect(shown()).toBe('1.png');
    press(' ');
    wait(9000);
    expect(shown()).toBe('1.png');
  });

  it('Esc は全画面を先に終え、次にウィンドウを閉じる', () => {
    render(<Viewer session={session} />);
    act(() => sendFullScreen(true));
    press('Escape');
    expect(mocks.setViewerFullScreen).toHaveBeenLastCalledWith(false);
    expect(mocks.close).not.toHaveBeenCalled();
    act(() => sendFullScreen(false));
    press('Escape');
    expect(mocks.close).toHaveBeenCalled();
  });

  it('OS が全画面を終えたら、スライドショーも止める', () => {
    render(<Viewer session={session} />);
    press('F5');
    act(() => sendFullScreen(true));
    act(() => sendFullScreen(false));
    wait(9000);
    expect(shown()).toBe('2.png');
  });

  it('確認してからゴミ箱へ移し、次の写真を見せて一覧に知らせる', () => {
    mocks.trash.mockImplementation((_path, { onSuccess }) => onSuccess());
    render(<Viewer session={session} />);
    press('Delete');
    expect(mocks.trash).not.toHaveBeenCalled();
    fireEvent.click(
      screen
        .getAllByRole('button', { name: 'ゴミ箱に移す' })
        .find((button) => button.closest('[role="dialog"]')) as HTMLElement,
    );
    expect(mocks.trash.mock.calls[0][0]).toBe('/path/2.png');
    expect(mocks.notifyPhotoRemoved).toHaveBeenCalledWith('2');
    expect(shown()).toBe('3.png');
    expect(screen.getByText('2 / 2')).toBeTruthy();
  });

  it('最後の 1 枚を消したら、ウィンドウを閉じる', () => {
    mocks.trash.mockImplementation((_path, { onSuccess }) => onSuccess());
    render(
      <Viewer session={{ ...session, photos: session.photos.slice(1, 2) }} />,
    );
    press('Delete');
    fireEvent.click(
      screen
        .getAllByRole('button', { name: 'ゴミ箱に移す' })
        .find((button) => button.closest('[role="dialog"]')) as HTMLElement,
    );
    expect(mocks.close).toHaveBeenCalled();
  });

  it('情報を開くと、いた人とファイルの大きさが分かる', () => {
    render(<Viewer session={session} />);
    press('i', { code: 'KeyI' });
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('2.5 MB')).toBeTruthy();
  });

  it('写真が読めないときは、そのことを知らせる', () => {
    mocks.original.mockReturnValue({
      data: { data: null, error: 'InputFileIsMissing' },
      isError: false,
    });
    render(<Viewer session={session} />);
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
