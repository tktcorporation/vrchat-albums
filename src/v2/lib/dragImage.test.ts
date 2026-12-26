import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { drawDragImage } from './dragImage';

/** ブラウザと同じく、読めていない絵や、数でない大きさを受け付けない */
const sizes: [number, number][] = [];
const context = {
  scale: vi.fn(),
  drawImage: vi.fn(),
  fillRect: vi.fn(),
  measureText: () => ({ width: 8 }),
  beginPath: vi.fn(),
  roundRect: vi.fn(),
  fill: vi.fn(),
  fillText: vi.fn(),
};
class Canvas {
  constructor(width: number, height: number) {
    if (!Number.isFinite(width) || !Number.isFinite(height)) {
      throw new TypeError('大きさが数でない');
    }
    sizes.push([width, height]);
  }
  getContext = () => context;
  convertToBlob = async () => ({ arrayBuffer: async () => new ArrayBuffer(3) });
}
const photoOf = (naturalWidth: number, naturalHeight: number) =>
  ({ naturalWidth, naturalHeight }) as HTMLImageElement;

describe('ポインターに付ける絵', () => {
  beforeEach(() => {
    sizes.length = 0;
    vi.stubGlobal('OffscreenCanvas', Canvas);
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('写真を縦横比のまま縮めて描き、画面の倍率で大きくする', async () => {
    const photo = photoOf(1920, 1080);
    await drawDragImage(photo, 1, 1.25);
    expect(context.drawImage).toHaveBeenCalledWith(photo, 0, 0, 128, 72);
    expect(sizes).toEqual([[163, 90]]);
    expect(context.fillText).not.toHaveBeenCalled();
  });

  it('2 枚以上なら枚数を重ねる', async () => {
    await drawDragImage(photoOf(1920, 1080), 3, 1);
    expect(context.fillText.mock.calls[0][0]).toBe('3');
  });

  it('読めない写真では、代わりに無地の面を描く', async () => {
    const image = await drawDragImage(photoOf(0, 0), 1, 1);
    expect(context.drawImage).not.toHaveBeenCalled();
    expect(context.fillRect).toHaveBeenCalledWith(0, 0, 128, 72);
    expect(image).toHaveLength(3);
  });
});
