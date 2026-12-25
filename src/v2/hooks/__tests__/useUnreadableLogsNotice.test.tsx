// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const openLogStore = vi.hoisted(() => vi.fn());
vi.mock('@/trpc', () => ({
  trpcReact: {
    openLogStoreOnExplorer: { useMutation: () => ({ mutate: openLogStore }) },
  },
}));

import { Toaster } from '@/components/ui/toaster';

import { useI18n } from '../../i18n/store';
import { useUnreadableLogsNotice } from '../useUnreadableLogsNotice';

const Notice = ({ unreadableLogs }: { unreadableLogs: string[] }) => {
  const notify = useUnreadableLogsNotice();
  return (
    <>
      <button type="button" onClick={() => notify(unreadableLogs)}>
        notify
      </button>
      <Toaster />
    </>
  );
};

const show = (unreadableLogs: string[]) => {
  render(<Notice unreadableLogs={unreadableLogs} />);
  fireEvent.click(screen.getByText('notify'));
};

describe('useUnreadableLogsNotice', () => {
  afterEach(() => {
    act(() => useI18n.getState().setLanguage('ja'));
    cleanup();
    openLogStore.mockClear();
  });

  it('月は表示言語の書き方で、月に分ける前のファイルは名前のまま出す', () => {
    show(['logStore.txt', '2024-05']);

    expect(screen.getByText('読めないログがあります')).toBeTruthy();
    expect(screen.getByText('logStore.txt、2024年5月')).toBeTruthy();
  });

  it('4 件目からは、数だけを出す', () => {
    show(['2024-01', '2024-02', '2024-03', '2024-04', '2024-05']);

    expect(
      screen.getByText('2024年1月、2024年2月、2024年3月、ほか2件'),
    ).toBeTruthy();
  });

  it('英語でも月を並べる', () => {
    act(() => useI18n.getState().setLanguage('en'));
    show(['2024-05', '2024-06']);

    expect(screen.getByText('May 2024 and Jun 2024')).toBeTruthy();
  });

  it('ボタンで、ログのフォルダを開く', () => {
    show(['2024-05']);
    fireEvent.click(screen.getByRole('button', { name: 'フォルダで表示' }));

    expect(openLogStore).toHaveBeenCalledTimes(1);
  });

  it('読めないログが無ければ、何も出さない', () => {
    show([]);

    expect(screen.queryByText('読めないログがあります')).toBeNull();
  });
});
