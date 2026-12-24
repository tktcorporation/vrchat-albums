import type { Rectangle } from 'electron';

interface Size {
  readonly width: number;
  readonly height: number;
}

/**
 * 保存していたウィンドウの位置と大きさを、いまの画面の作業領域に収まるように直す。
 *
 * 前回より小さい画面で開いたり、外したモニターに置いていたりすると、保存した値のままでは
 * ウィンドウの一部か全部が見えなくなるため、大きさを先に決めてから位置を領域の内側へ寄せる。
 */
export const fitToWorkArea = (
  saved: Rectangle,
  workArea: Rectangle,
  min: Size,
): Rectangle => {
  const width = Math.max(min.width, Math.min(saved.width, workArea.width));
  const height = Math.max(min.height, Math.min(saved.height, workArea.height));
  return {
    width,
    height,
    x: Math.max(
      workArea.x,
      Math.min(saved.x, workArea.x + workArea.width - width),
    ),
    y: Math.max(
      workArea.y,
      Math.min(saved.y, workArea.y + workArea.height - height),
    ),
  };
};
