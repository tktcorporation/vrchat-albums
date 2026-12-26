import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listeners } = vi.hoisted(() => ({
  listeners: new Map<string, (event: unknown, ...args: unknown[]) => void>(),
}));
vi.mock('electron', () => ({
  ipcMain: {
    on: (channel: string, listener: (event: unknown) => void) =>
      listeners.set(channel, listener),
  },
  nativeImage: {
    createFromBuffer: (buffer: Buffer, options: unknown) => ({
      buffer: [...buffer],
      options,
    }),
  },
}));

import { holdDragFiles, registerPhotoDrag } from './photoDrag';

describe('外へのドラッグ', () => {
  const startDrag = vi.fn();
  const start = (...args: unknown[]) =>
    listeners.get('photo-drag:start')?.({ sender: { startDrag } }, ...args);
  const image = new Uint8Array([1, 2]);

  beforeEach(() => {
    startDrag.mockClear();
    registerPhotoDrag();
  });

  it('預けたファイルを、頼んだ画面から 1 度だけ渡し始める', () => {
    const dragId = holdDragFiles(['/photos/a.png', '/photos/b.png']);
    start(dragId, image, 1.25);
    start(dragId, image, 1.25);
    expect(startDrag).toHaveBeenCalledExactlyOnceWith({
      file: '/photos/a.png',
      files: ['/photos/a.png', '/photos/b.png'],
      icon: { buffer: [1, 2], options: { scaleFactor: 1.25 } },
    });
  });

  it('やめたドラッグの分が後から届いても、つかみ直した写真を渡す', () => {
    const current = holdDragFiles(['/photos/b.png']);
    const abandoned = holdDragFiles(['/photos/a.png']);
    start(current, image, 1);
    start(abandoned, image, 1);
    expect(startDrag).toHaveBeenCalledOnce();
    expect(startDrag.mock.calls[0][0].files).toEqual(['/photos/b.png']);
  });

  it('預かっていない番号や、形の違う知らせでは渡さない', () => {
    const dragId = holdDragFiles(['/photos/a.png']);
    start('/etc/passwd', image, 1);
    start(dragId, 'image', 1);
    start(dragId);
    expect(startDrag).not.toHaveBeenCalled();
  });
});
