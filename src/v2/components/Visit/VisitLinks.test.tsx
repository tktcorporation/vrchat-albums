import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Callbacks {
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
}

const mocks = vi.hoisted(() => ({
  open: vi.fn<(url: string) => void>(),
  copy: vi.fn<(text: string) => void>(),
  toast: vi.fn(),
}));
vi.mock('@/trpc', () => {
  const mutation =
    (run: (input: string) => void) =>
    ({ onSuccess, onError }: Callbacks) => ({
      mutate: (input: string) => {
        try {
          run(input);
        } catch (error) {
          onError?.(error);
          return;
        }
        onSuccess?.();
      },
    });
  return {
    trpcReact: {
      electronUtil: {
        openUrlInDefaultBrowser: { useMutation: mutation(mocks.open) },
        copyTextToClipboard: { useMutation: mutation(mocks.copy) },
      },
    },
  };
});
vi.mock('../../hooks/use-toast', () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

import { useI18n } from '../../i18n/store';
import { VisitLinks } from './VisitLinks';

const world = 'https://vrchat.com/home/world/wrld_1/info';
const instance = 'https://vrchat.com/home/launch?worldId=wrld_1&instanceId=1';
const names = () =>
  screen
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);
const pressAll = () => {
  for (const button of screen.getAllByRole('button')) {
    fireEvent.click(button);
  }
};

describe('訪問の公式ページへの操作', () => {
  beforeEach(() => useI18n.setState({ language: 'ja' }));
  afterEach(() => vi.resetAllMocks());

  it('ワールドとインスタンスを、それぞれ開いてコピーできる', () => {
    render(<VisitLinks urls={{ world, instance }} />);
    pressAll();
    expect(names()).toEqual([
      'ワールド',
      'ワールドのURLをコピー',
      'インスタンス',
      'インスタンスのURLをコピー',
    ]);
    expect(mocks.open.mock.calls).toEqual([[world], [instance]]);
    expect(mocks.copy.mock.calls).toEqual([[world], [instance]]);
  });

  it('コピーしたことを知らせる', () => {
    render(<VisitLinks urls={{ world, instance: null }} />);
    pressAll();
    expect(mocks.toast.mock.calls).toEqual([[{ title: 'コピーしました' }]]);
  });

  it('開けないときとコピーできないときは、失敗を知らせる', () => {
    const failure = new Error('failed');
    const onError = vi.fn();
    for (const run of [mocks.open, mocks.copy]) {
      run.mockImplementation(() => {
        throw failure;
      });
    }
    render(<VisitLinks urls={{ world, instance: null }} onError={onError} />);
    pressAll();
    expect(onError.mock.calls).toEqual([[failure], [failure]]);
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('インスタンスが分からない訪問では、ワールドだけを出す', () => {
    render(<VisitLinks urls={{ world, instance: null }} />);
    expect(names()).toEqual(['ワールド', 'ワールドのURLをコピー']);
  });
});
