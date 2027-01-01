import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  original: vi.fn(),
  trash: vi.fn(),
  copy: vi.fn(),
  drag: vi.fn(),
  openInPhotoApp: vi.fn(),
  /** いつも失敗する操作 */
  failing:
    (error: unknown) =>
    ({ onError }: { onError: (error: unknown) => void }) => ({
      mutate: () => onError(error),
    }),
  setViewerFullScreen: vi.fn(),
  maximize: vi.fn(),
  close: vi.fn(),
}));
/** main から届く知らせ */
const main = {
  session: (_json: string): void => {},
  fullScreen: (_enabled: boolean): void => {},
  removed: (_ids: string[]): void => {},
};

vi.mock('@/trpc', () => ({
  trpcReact: {
    useQueries: (build: (query: unknown) => unknown[]) =>
      build({
        vrchatPhoto: { getVRChatPhotoOriginal: mocks.original },
      }),
    electronUtil: {
      openUrlInDefaultBrowser: {
        useMutation: mocks.failing(
          new Error('開けません [詳細: x\nStack: at y]'),
        ),
      },
      copyTextToClipboard: {
        useMutation: mocks.failing({
          data: {
            structuredError: {
              code: 'UNKNOWN',
              category: 'UNKNOWN_ERROR',
              userMessage: '写せません',
            },
          },
        }),
      },
    },
    vrchatPhoto: {
      getVRChatPhotoFileSize: { useQuery: () => ({ data: 2_621_440 }) },
      trashVRChatPhoto: { useMutation: () => ({ mutate: mocks.trash }) },
    },
  },
}));
vi.mock('@/trpcWrapper', () => ({
  TrpcWrapper: ({ children }: { children: ReactNode }) => children,
}));
vi.mock('../hooks/usePhotoActions', () => ({
  usePhotoActions: () => ({
    copy: mocks.copy,
    showInFolder: vi.fn(),
    openInPhotoApp: mocks.openInPhotoApp,
  }),
}));
vi.mock('../hooks/usePhotoDrag', () => ({ usePhotoDrag: () => mocks.drag }));
vi.mock('../hooks/useThumbnailCache', () => ({
  useThumbnail: () => 'data:preview',
}));
vi.mock('../components/Visit/useVisit', () => ({
  useVisit: () => ({
    name: 'World',
    players: [{ id: '1', playerName: 'Alice' }],
    playerCount: 1,
  }),
}));
vi.mock('../components/Visit/WorldImage', () => ({ WorldImage: () => null }));

import { useViewerPanels } from '../stores/viewerPanels';
import type { ViewerSession } from './session';
import { ViewerApp } from './ViewerApp';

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

const open = (opened: ViewerSession = session) => {
  const view = render(<ViewerApp />);
  act(() => main.session(JSON.stringify(opened)));
  return view;
};
const sendFullScreen = (enabled: boolean) => main.fullScreen(enabled);
const confirmTrash = () => {
  press('Delete');
  fireEvent.click(
    screen
      .getAllByRole('button', { name: 'ゴミ箱に移す' })
      .find((button) => button.closest('[role="dialog"]')) as HTMLElement,
  );
};
const image = () => screen.getByRole('img', { name: shown() });

const press = (key: string, init: KeyboardEventInit = {}) =>
  fireEvent.keyDown(window, { key, ...init });
const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const shown = () => document.title;
const percent = () => screen.getByLabelText(/^等倍/).textContent;

describe('写真のウィンドウ', () => {
  beforeEach(() => {
    sessionStorage.clear();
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
      Maximize: mocks.maximize,
      viewerReady: vi.fn(),
      onViewerSession: (listener: typeof main.session) => {
        main.session = listener;
        return () => {};
      },
      onViewerFullScreen: (listener: typeof main.fullScreen) => {
        main.fullScreen = listener;
        return () => {};
      },
      onPhotosRemoved: (listener: typeof main.removed) => {
        main.removed = listener;
        return () => {};
      },
      setViewerFullScreen: mocks.setViewerFullScreen,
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
    open();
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
    open();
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
    open();
    press('r', { code: 'KeyR', ctrlKey: true });
    expect(image().style.transform).toContain('rotate(90deg)');
    press('ArrowRight');
    expect(image().style.transform).toContain('rotate(0deg)');
    press('ArrowLeft');
    expect(image().style.transform).toContain('rotate(90deg)');
    act(() => main.session(JSON.stringify(session)));
    expect(image().style.transform).toContain('rotate(90deg)');
  });

  it('スライドショーは全画面で進み、最後の次は最初に戻る', () => {
    open();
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
    open();
    act(() => sendFullScreen(true));
    press('Escape');
    expect(mocks.setViewerFullScreen).toHaveBeenLastCalledWith(false);
    expect(mocks.close).not.toHaveBeenCalled();
    act(() => sendFullScreen(false));
    press('Escape');
    expect(mocks.close).toHaveBeenCalled();
  });

  it('OS が全画面を終えたら、スライドショーも止める', () => {
    open();
    press('F5');
    act(() => sendFullScreen(true));
    act(() => sendFullScreen(false));
    wait(9000);
    expect(shown()).toBe('2.png');
  });

  it('一覧で別の写真を押しても、全画面のまま続ける', () => {
    open();
    act(() => sendFullScreen(true));
    act(() => main.session(JSON.stringify({ ...session, startId: '3' })));
    expect(shown()).toBe('3.png');
    press('Escape');
    expect(mocks.setViewerFullScreen).toHaveBeenLastCalledWith(false);
    expect(mocks.close).not.toHaveBeenCalled();
  });

  it('確認してからゴミ箱へ移し、消えたら次の写真を見せる', () => {
    open();
    press('Delete');
    expect(mocks.trash).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    confirmTrash();
    expect(mocks.trash).toHaveBeenCalledWith({
      id: '2',
      photoPath: '/path/2.png',
    });
    expect(shown()).toBe('2.png');
    act(() => main.removed(['2']));
    expect(shown()).toBe('3.png');
    expect(screen.getByText('2 / 2')).toBeTruthy();
  });

  it('消し終える前に次の写真へ移っていれば、その写真のままにする', () => {
    open();
    confirmTrash();
    press('ArrowRight');
    confirmTrash();
    act(() => main.removed(['2']));
    expect(shown()).toBe('3.png');
    act(() => main.removed(['3']));
    expect(shown()).toBe('1.png');
  });

  it('移している途中の写真は尋ね直さず、尋ねている間も対象を替えない', () => {
    open();
    confirmTrash();
    press('Delete');
    expect(screen.queryByRole('dialog')).toBeNull();
    press('ArrowRight');
    press('Delete');
    act(() => main.removed(['3']));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mocks.trash).toHaveBeenCalledTimes(1);
  });

  it('読み込み直しても、消した写真は出さない', () => {
    render(<ViewerApp />);
    act(() => {
      main.removed(['2']);
      main.session(JSON.stringify(session));
    });
    expect(shown()).toBe('1.png');
    expect(screen.getByText('1 / 2')).toBeTruthy();
  });

  it('読み込み直したら見ていた写真へ戻し、別の写真を開いたらその写真を見せる', () => {
    const { unmount } = open();
    press('ArrowRight');
    unmount();
    open();
    expect(shown()).toBe('3.png');
    act(() => main.session(JSON.stringify({ ...session, startId: '1' })));
    expect(shown()).toBe('1.png');
  });

  it('送るボタンの上でもホイールで拡大する', () => {
    open();
    fireEvent.wheel(screen.getByLabelText('次の写真'), { deltaY: -100 });
    expect(percent()).toBe('64%');
  });

  it('同じ写真を続けて押したときだけ等倍にし、送るボタンの続けて押しでは変えない', () => {
    open();
    const stage = screen.getByTestId('photo-stage');
    // 最後の写真へ送ると次のボタンは消え、2 回目は写真の面に届く。
    fireEvent.click(screen.getByLabelText('次の写真'), { detail: 1 });
    expect(screen.queryByLabelText('次の写真')).toBeNull();
    fireEvent.click(stage, { detail: 2 });
    fireEvent.doubleClick(stage);
    expect(percent()).toBe('50%');
    fireEvent.click(stage, { detail: 1 });
    fireEvent.click(stage, { detail: 2 });
    fireEvent.doubleClick(stage);
    expect(percent()).toBe('100%');
  });

  it('最後の 1 枚を消したら、ウィンドウを閉じる', () => {
    open({ ...session, photos: session.photos.slice(1, 2) });
    act(() => main.removed(['2']));
    expect(mocks.close).toHaveBeenCalled();
  });

  it('押し続けて繰り返すのは、送る操作と拡大だけにする', () => {
    open();
    press('ArrowRight', { repeat: true });
    expect(shown()).toBe('3.png');
    press('F5', { repeat: true });
    expect(mocks.setViewerFullScreen).not.toHaveBeenCalled();
  });

  it('ホイールで拡大し、Ctrl を押したホイールでも 1 目盛りの倍率を変えない', () => {
    open();
    const stage = screen.getByTestId('photo-stage');
    fireEvent.wheel(stage, { deltaY: -100 });
    expect(percent()).toBe('64%');
    fireEvent.wheel(stage, { deltaY: 1000 });
    expect(percent()).toBe('50%');
    fireEvent.wheel(stage, { deltaY: -100, ctrlKey: true });
    expect(percent()).toBe('64%');
  });

  it('拡大した写真を、つかんで動かす', () => {
    open();
    press('1');
    const stage = screen.getByTestId('photo-stage');
    stage.setPointerCapture = vi.fn();
    fireEvent.pointerDown(stage, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(stage, { clientX: 130, clientY: 80 });
    fireEvent.pointerUp(stage);
    fireEvent.pointerMove(stage, { clientX: 400, clientY: 400 });
    expect(image().style.transform).toContain('translate(30px, -20px)');
  });

  it('全体を見せている間だけ、写真をつかんで外へ渡す', () => {
    open();
    expect(image()).toHaveProperty('draggable', true);
    fireEvent.dragStart(image());
    expect(mocks.drag).toHaveBeenCalledWith(expect.anything(), ['2']);
    press('1');
    expect(image()).toHaveProperty('draggable', false);
  });

  it('上端の帯のダブルクリックで最大化し、ボタンの連打では動かさない', () => {
    open();
    fireEvent.doubleClick(screen.getByText('World'));
    expect(mocks.maximize).toHaveBeenCalledTimes(1);
    fireEvent.doubleClick(screen.getByLabelText('回転'));
    expect(mocks.maximize).toHaveBeenCalledTimes(1);
  });

  it('情報を開くと、いた人とファイルの大きさが分かる', () => {
    open();
    press('i', { code: 'KeyI' });
    expect(screen.getByText('Alice')).toBeTruthy();
    expect(screen.getByText('2.5 MB')).toBeTruthy();
  });

  it.each([
    ['World', '予期せぬエラーが発生しました'],
    ['ワールドのURLをコピー', '写せません'],
  ])(
    '情報の「%s」に失敗したら、内部の情報を出さずに、このウィンドウで知らせる',
    (name, message) => {
      open({
        ...session,
        visits: [
          {
            key: 'a',
            worldInfo: {
              worldId: 'wrld_1',
              worldName: 'World',
              worldInstanceId: '',
            },
            joinDateTime: takenAt,
          },
        ],
      });
      press('i', { code: 'KeyI' });
      const button = screen.getByRole('button', { name });
      // 押したボタンが Space を取らない
      expect(fireEvent.mouseDown(button)).toBe(false);
      fireEvent.click(button);
      expect(screen.getByText(message)).toBeTruthy();
      expect(screen.queryByText(/Stack/)).toBeNull();
    },
  );

  it('写真が読めないときは、そのことを知らせる', () => {
    mocks.original.mockReturnValue({
      data: { data: null, error: 'InputFileIsMissing' },
      isError: false,
    });
    open();
    expect(screen.getByRole('alert')).toBeTruthy();
  });
});
