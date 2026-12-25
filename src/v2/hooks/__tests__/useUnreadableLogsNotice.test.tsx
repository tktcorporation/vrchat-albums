// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const openDir = vi.hoisted(() => vi.fn());
vi.mock('@/trpc', () => ({
  trpcClient: { openDirOnExplorer: { mutate: openDir } },
}));

import { Toaster } from '@/components/ui/toaster';

import { useI18n } from '../../i18n/store';
import {
  type UnreadableLogFile,
  useUnreadableLogsNotice,
} from '../useUnreadableLogsNotice';

const fileOf = (yearMonth: string | null): UnreadableLogFile => ({
  path: `/logStore/${yearMonth ?? 'before-monthly'}.txt`,
  yearMonth,
});

const Notice = ({ files }: { files: UnreadableLogFile[] }) => {
  const notify = useUnreadableLogsNotice();
  return (
    <>
      <button type="button" onClick={() => notify(files)}>
        notify
      </button>
      <Toaster />
    </>
  );
};

const show = (files: UnreadableLogFile[]) => {
  render(<Notice files={files} />);
  fireEvent.click(screen.getByText('notify'));
};

describe('useUnreadableLogsNotice', () => {
  afterEach(() => {
    act(() => useI18n.getState().setLanguage('ja'));
    cleanup();
    openDir.mockClear();
  });

  it('同じ月のファイルが 2 つ読めなくても、月は 1 度だけ出す', () => {
    show([fileOf('2024-05'), fileOf('2024-05')]);

    expect(screen.getByText('2024年5月')).toBeTruthy();
  });

  it('月に分ける前のファイルは、月の代わりに古い版と書く', () => {
    show([fileOf(null), fileOf('2024-05')]);

    expect(screen.getByText('古い版、2024年5月')).toBeTruthy();
  });

  it('4 か月目からは、数だけを出す', () => {
    show(['2024-01', '2024-02', '2024-03', '2024-04', '2024-05'].map(fileOf));

    expect(
      screen.getByText('2024年1月、2024年2月、2024年3月、ほか2か月'),
    ).toBeTruthy();
  });

  it('英語でも月を並べる', () => {
    act(() => useI18n.getState().setLanguage('en'));
    show([fileOf('2024-05'), fileOf('2024-06')]);

    expect(screen.getByText('May 2024 and Jun 2024')).toBeTruthy();
  });

  it('ボタンで、読めなかったファイルのフォルダを開く', () => {
    show([fileOf('2024-05')]);
    fireEvent.click(screen.getByRole('button', { name: 'フォルダで表示' }));

    expect(openDir).toHaveBeenCalledWith('/logStore/2024-05.txt');
  });

  it('読めないファイルが無ければ、何も出さない', () => {
    show([]);

    expect(screen.queryByText('読めないログがあります')).toBeNull();
  });
});
