import { describe, expect, it } from 'vitest';

import {
  FIT_VIEW,
  fitScale,
  panBy,
  scaleOf,
  settle,
  toggleActualSize,
  zoomBy,
  zoomPercent,
  zoomTo,
} from './zoom';

const frame = {
  photo: { width: 1920, height: 1080 },
  stage: { width: 960, height: 600 },
  rotation: 0,
  pixelRatio: 1,
} as const;

describe('収める倍率', () => {
  it('横長の写真は横幅に合わせる', () => {
    expect(fitScale(frame)).toBe(0.5);
    expect(zoomPercent(FIT_VIEW, frame)).toBe(50);
  });

  it('回転すると、入れ替わった縦横で合わせる', () => {
    expect(fitScale({ ...frame, rotation: 90 })).toBeCloseTo(600 / 1920);
    expect(fitScale({ ...frame, rotation: -90 })).toBeCloseTo(600 / 1920);
    expect(fitScale({ ...frame, rotation: 540 })).toBe(0.5);
  });

  it('領域より小さい写真は引き伸ばさない', () => {
    expect(fitScale({ ...frame, photo: { width: 200, height: 100 } })).toBe(1);
  });

  it('高解像度の画面では、写真の 1 ピクセルを画面の 1 ピクセルで描いたときを 100% とする', () => {
    const retina = {
      ...frame,
      photo: { width: 3840, height: 2160 },
      pixelRatio: 2,
    };
    expect(zoomPercent(toggleActualSize(FIT_VIEW, retina), retina)).toBe(100);
    expect(scaleOf(toggleActualSize(FIT_VIEW, retina), retina)).toBe(0.5);
  });
});

describe('拡大と縮小', () => {
  it('指した場所にある写真の点は動かない', () => {
    const anchor = { x: 120, y: -60 };
    const before = zoomTo(FIT_VIEW, 1, frame);
    const after = zoomBy(before, 2, frame, anchor);
    const pointUnder = (view: typeof before) => ({
      x: (anchor.x - view.offset.x) / scaleOf(view, frame),
      y: (anchor.y - view.offset.y) / scaleOf(view, frame),
    });
    expect(pointUnder(after).x).toBeCloseTo(pointUnder(before).x);
    expect(pointUnder(after).y).toBeCloseTo(pointUnder(before).y);
  });

  it('収まる大きさより小さくはならず、収めた表示に戻る', () => {
    expect(zoomBy(zoomTo(FIT_VIEW, 0.6, frame), 0.5, frame)).toEqual(FIT_VIEW);
    const wide = { ...frame, stage: { width: 1360, height: 900 } };
    expect(zoomBy(zoomBy(FIT_VIEW, 1.25, wide), 1 / 1.25, wide)).toEqual(
      FIT_VIEW,
    );
  });

  it('等倍の 8 倍で止まる', () => {
    expect(scaleOf(zoomTo(FIT_VIEW, 100, frame), frame)).toBe(8);
  });

  it('等倍との切り替えは、もう一度行うと収めた表示に戻る', () => {
    const actual = toggleActualSize(FIT_VIEW, frame);
    expect(scaleOf(actual, frame)).toBe(1);
    expect(toggleActualSize(actual, frame)).toEqual(FIT_VIEW);
  });

  it('等倍と収めた表示がほぼ同じ写真では、等倍の代わりに 2 倍にする', () => {
    for (const photo of [
      { width: 200, height: 100 },
      { width: 965, height: 500 },
    ]) {
      const small = { ...frame, photo };
      expect(scaleOf(toggleActualSize(FIT_VIEW, small), small)).toBe(2);
    }
  });
});

describe('移動', () => {
  it('写真の端より先へは動かない', () => {
    const view = panBy(
      zoomTo(FIT_VIEW, 1, frame),
      { x: 9999, y: -9999 },
      frame,
    );
    expect(view.offset).toEqual({ x: 480, y: -240 });
  });

  it('収めた表示では動かない', () => {
    expect(panBy(FIT_VIEW, { x: 50, y: 50 }, frame)).toBe(FIT_VIEW);
  });

  it('領域が広がって写真が収まるようになったら、収めた表示に戻す', () => {
    expect(
      settle(zoomTo(FIT_VIEW, 1, frame), {
        ...frame,
        stage: { width: 2400, height: 1400 },
      }),
    ).toEqual(FIT_VIEW);
  });
});
