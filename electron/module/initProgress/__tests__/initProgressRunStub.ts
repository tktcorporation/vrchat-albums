import { vi } from 'vitest';

import type { InitProgressRun } from '../emitter';

/** 進捗の実行の代わり。操作は呼び出しを記録するだけ */
export const createInitProgressRunStub = (
  kind: InitProgressRun['kind'] = 'sync',
): InitProgressRun => ({
  runId: 7,
  kind,
  stage: vi.fn(),
  setLaunch: vi.fn(),
  dbUpdated: vi.fn(),
  flushStats: vi.fn(() => Promise.resolve()),
  end: vi.fn(),
});
