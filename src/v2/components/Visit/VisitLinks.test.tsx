import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  copy: vi.fn(),
  toast: vi.fn(),
}));
vi.mock('@/trpc', () => ({
  trpcReact: {
    electronUtil: {
      openUrlInDefaultBrowser: { useMutation: () => ({ mutate: mocks.open }) },
      copyTextToClipboard: {
        useMutation: ({ onSuccess }: { onSuccess: () => void }) => ({
          mutate: (text: string) => {
            mocks.copy(text);
            onSuccess();
          },
        }),
      },
    },
  },
}));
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

describe('訪問の公式ページへの操作', () => {
  beforeEach(() => useI18n.setState({ language: 'ja' }));
  afterEach(() => vi.clearAllMocks());

  it('ワールドとインスタンスを、それぞれ開いてコピーできる', () => {
    render(<VisitLinks urls={{ world, instance }} />);
    for (const button of screen.getAllByRole('button')) {
      fireEvent.click(button);
    }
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
    render(<VisitLinks urls={{ world, instance }} />);
    fireEvent.click(screen.getByRole('button', { name: /^ワールドのURL/ }));
    expect(mocks.toast.mock.calls).toEqual([[{ title: 'コピーしました' }]]);
  });

  it('インスタンスが分からない訪問では、ワールドだけを出す', () => {
    render(<VisitLinks urls={{ world, instance: null }} />);
    expect(names()).toEqual(['ワールド', 'ワールドのURLをコピー']);
  });
});
