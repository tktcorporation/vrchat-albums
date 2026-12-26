// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const result = vi.hoisted(() => ({ unreadableLogs: ['2024-05'] }));
vi.mock('@/trpc', () => ({
  trpcReact: {
    useUtils: () => ({}),
    openLogStoreOnExplorer: { useMutation: () => ({ mutate: vi.fn() }) },
    logSync: {
      syncLogs: {
        useMutation: (options: {
          onSuccess: (data: typeof result) => void;
        }) => ({
          mutateAsync: async () => options.onSuccess(result),
        }),
      },
    },
  },
  trpcClient: {
    getTermsAccepted: {
      query: async () => ({ accepted: true, version: terms.version }),
    },
    settings: { initializeAppData: { mutate: async () => result } },
    updater: { checkForUpdates: { mutate: async () => undefined } },
  },
}));
vi.mock('@/queryClient', () => ({
  invalidatePhotoGalleryQueries: async () => undefined,
}));
vi.mock('../../lib/rendererSentry', () => ({ initRendererSentry: vi.fn() }));

import { Toaster } from '@/components/ui/toaster';

import { terms } from '../../constants/terms/ja';
import { useEntryFlow } from '../../entryFlow/useEntryFlow';
import { LOG_SYNC_MODE, useLogSync } from '../useLogSync';

const Startup = () => {
  useEntryFlow();
  return <Toaster />;
};

const ManualSync = () => {
  const { sync } = useLogSync();
  return (
    <>
      <button type="button" onClick={() => void sync(LOG_SYNC_MODE.FULL)}>
        sync
      </button>
      <Toaster />
    </>
  );
};

describe('読めないログの知らせ', () => {
  afterEach(cleanup);

  it('起動時の読み込みで読めないログがあれば、出る', async () => {
    render(<Startup />);

    expect(
      await screen.findByText('2024年5月', {}, { timeout: 3000 }),
    ).toBeTruthy();
  });

  it('手動の読み込みで読めないログがあれば、出る', async () => {
    render(<ManualSync />);
    await act(async () => {
      fireEvent.click(screen.getByText('sync'));
    });

    expect(screen.getByText('2024年5月')).toBeTruthy();
  });
});
