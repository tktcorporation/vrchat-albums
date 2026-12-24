import { describe, expect, it } from 'vitest';

import { fitToWorkArea } from './windowPlacement';

const min = { width: 480, height: 360 };
const workArea = { x: 0, y: 25, width: 1440, height: 875 };

describe('fitToWorkArea', () => {
  it('画面に収まる位置と大きさは変えない', () => {
    const saved = { x: 100, y: 80, width: 900, height: 600 };
    expect(fitToWorkArea(saved, workArea, min)).toEqual(saved);
  });

  it('画面より大きいウィンドウは作業領域いっぱいにする', () => {
    expect(
      fitToWorkArea({ x: 40, y: 40, width: 3000, height: 2000 }, workArea, min),
    ).toEqual(workArea);
  });

  it('外したモニターに置いていたウィンドウを画面の中へ戻す', () => {
    expect(
      fitToWorkArea(
        { x: 2000, y: -900, width: 800, height: 600 },
        workArea,
        min,
      ),
    ).toEqual({ x: 640, y: 25, width: 800, height: 600 });
  });

  it('最小の大きさより小さくしない', () => {
    expect(
      fitToWorkArea({ x: 0, y: 25, width: 10, height: 10 }, workArea, min),
    ).toMatchObject(min);
  });
});
