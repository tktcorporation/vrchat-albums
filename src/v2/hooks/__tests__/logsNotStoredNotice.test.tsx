// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const trpc = vi.hoisted(() => ({
  openLogStore: vi.fn(),
  syncError: undefined as unknown,
  emitToast: undefined as ((content: unknown) => void) | undefined,
}));
vi.mock('@/trpc', () => ({
  trpcReact: {
    useUtils: () => ({}),
    openLogStoreOnExplorer: {
      useMutation: () => ({ mutate: trpc.openLogStore }),
    },
    subscribeToast: {
      useSubscription: (
        _input: undefined,
        { onData }: { onData: (content: unknown) => void },
      ) => {
        trpc.emitToast = onData;
      },
    },
    logSync: {
      syncLogs: {
        useMutation: ({ onError }: { onError: (error: unknown) => void }) => ({
          mutateAsync: async () => onError(trpc.syncError),
        }),
      },
    },
  },
}));

import { Toaster } from '@/components/ui/toaster';

import { ToasterWrapper } from '../../components/ToasterWrapper';
import { ERROR_CATEGORIES, ERROR_CODES } from '../../types/errors';
import { LOG_SYNC_MODE, useLogSync } from '../useLogSync';

const TITLE = 'ログを保存できません';

const structuredError = (code: string, userMessage: string) => ({
  code,
  category: ERROR_CATEGORIES.UNKNOWN_ERROR,
  userMessage,
});

const ManualSync = () => {
  const { sync } = useLogSync();
  return (
    <>
      <button
        type="button"
        onClick={() => void sync(LOG_SYNC_MODE.INCREMENTAL)}
      >
        sync
      </button>
      <Toaster />
    </>
  );
};

const failManualSync = async (code: string, userMessage: string) => {
  trpc.syncError = Object.assign(new Error(userMessage), {
    data: { structuredError: structuredError(code, userMessage) },
  });
  render(<ManualSync />);
  await act(async () => {
    fireEvent.click(screen.getByText('sync'));
  });
};

describe('新しいログを保存できなかった知らせ', () => {
  afterEach(() => {
    cleanup();
    trpc.openLogStore.mockClear();
  });

  it('起動時の失敗で出て、ボタンでログのフォルダを開く', () => {
    render(<ToasterWrapper phase="initializing" />);
    act(() =>
      trpc.emitToast?.({
        message: 'ENOSPC',
        errorInfo: structuredError(ERROR_CODES.LOG_STORE_WRITE_FAILED, 'x'),
      }),
    );

    expect(screen.getByText(TITLE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'フォルダで表示' }));
    expect(trpc.openLogStore).toHaveBeenCalledTimes(1);
  });

  it('手動の読み込みの失敗でも、同じ知らせが出る', async () => {
    await failManualSync(ERROR_CODES.LOG_STORE_WRITE_FAILED, 'x');

    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'フォルダで表示' })).toBeTruthy();
  });

  it('ほかの理由の失敗では、理由だけを出す', async () => {
    await failManualSync(
      ERROR_CODES.UNKNOWN,
      'ログ同期中にエラーが発生しました。',
    );

    expect(screen.queryByText(TITLE)).toBeNull();
    expect(screen.getByText('ログ同期中にエラーが発生しました。')).toBeTruthy();
  });
});
