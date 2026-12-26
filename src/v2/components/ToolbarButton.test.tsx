// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ isMac: false }));
vi.mock('../lib/platform', () => platform);

import { WindowButtons } from './ToolbarButton';

afterEach(cleanup);

describe('WindowButtons', () => {
  it('最小化・最大化・閉じるのボタンを出す', () => {
    platform.isMac = false;
    render(<WindowButtons />);
    expect(screen.getAllByRole('button')).toHaveLength(3);
  });

  it('macOS では、OS の信号ボタンと重ねて出さない', () => {
    platform.isMac = true;
    render(<WindowButtons />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
  });
});
