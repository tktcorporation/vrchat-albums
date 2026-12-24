/**
 * 写真の拡大・移動・回転の計算。画面にも React にも依存しない。
 *
 * 位置は「写真の中心が、表示する領域の中心からどれだけずれているか」を CSS ピクセルで持つ。
 * 倍率は「写真の 1 ピクセルを CSS の何ピクセルで描くか」で、画面の解像度の倍率（devicePixelRatio）が 2 なら
 * 等倍は 0.5 になる。
 */

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface View {
  /** `fit` は領域に収める。領域の大きさが変わっても収めたままにする */
  readonly scale: 'fit' | number;
  readonly offset: Point;
}

export const FIT_VIEW: View = { scale: 'fit', offset: { x: 0, y: 0 } };

/** 等倍の何倍まで拡大できるか */
const MAX_ZOOM = 8;
/** 拡大・縮小のボタンとキー 1 回分の倍率 */
export const ZOOM_STEP = 1.25;

export interface Frame {
  /** 写真の元の大きさ（回転する前） */
  readonly photo: Size;
  /** 表示する領域の大きさ */
  readonly stage: Size;
  /** 時計回りの角度。90 の倍数で、回した分だけ増減する（360 を超えても戻さない） */
  readonly rotation: number;
  /** 画面の解像度の倍率（devicePixelRatio） */
  readonly pixelRatio: number;
}

/** 回転した後の縦横 */
export const rotatedSize = (photo: Size, rotation: number): Size =>
  rotation % 180 === 0 ? photo : { width: photo.height, height: photo.width };

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** 等倍（写真の 1 ピクセルを画面の 1 ピクセルで描く）の倍率 */
export const actualScale = ({ pixelRatio }: Frame): number => 1 / pixelRatio;

/** 領域に収まる倍率。領域より小さい写真は、ぼやけないように等倍で止める。 */
export const fitScale = (frame: Frame): number => {
  const { width, height } = rotatedSize(frame.photo, frame.rotation);
  return Math.min(
    frame.stage.width / width,
    frame.stage.height / height,
    actualScale(frame),
  );
};

export const scaleOf = (view: View, frame: Frame): number =>
  view.scale === 'fit' ? fitScale(frame) : view.scale;

/** 表示中の倍率を、等倍を 100 とした百分率で返す。 */
export const zoomPercent = (view: View, frame: Frame): number =>
  Math.round(scaleOf(view, frame) * frame.pixelRatio * 100);

/** 写真の端が領域の内側へ入り込まないところまでずれを戻す。領域より小さい向きは中央に置く。 */
const clampOffset = (offset: Point, scale: number, frame: Frame): Point => {
  const { width, height } = rotatedSize(frame.photo, frame.rotation);
  const limitX = Math.max(0, (width * scale - frame.stage.width) / 2);
  const limitY = Math.max(0, (height * scale - frame.stage.height) / 2);
  return {
    x: clamp(offset.x, -limitX, limitX),
    y: clamp(offset.y, -limitY, limitY),
  };
};

/**
 * 倍率を変える。`anchor`（領域の中心からの位置）の下にある写真の点は動かさない。
 * 収まる大きさより小さくはせず、そこまで縮めたら `fit` に戻す。
 */
export const zoomTo = (
  view: View,
  scale: number,
  frame: Frame,
  anchor: Point = { x: 0, y: 0 },
): View => {
  const fit = fitScale(frame);
  // 拡大して同じだけ縮めた倍率は、計算の誤差で `fit` をわずかに上回ることがある。
  if (scale <= fit * (1 + 1e-6)) {
    return FIT_VIEW;
  }
  const next = Math.min(scale, actualScale(frame) * MAX_ZOOM);
  const ratio = next / scaleOf(view, frame);
  const offset = {
    x: anchor.x - (anchor.x - view.offset.x) * ratio,
    y: anchor.y - (anchor.y - view.offset.y) * ratio,
  };
  return { scale: next, offset: clampOffset(offset, next, frame) };
};

export const zoomBy = (
  view: View,
  factor: number,
  frame: Frame,
  anchor?: Point,
): View => zoomTo(view, scaleOf(view, frame) * factor, frame, anchor);

/**
 * 収めた表示と等倍を行き来する。
 * 等倍にしても大きさがほとんど変わらない写真では、切り替えが見て分かるように 2 倍にする。
 */
export const toggleActualSize = (
  view: View,
  frame: Frame,
  anchor?: Point,
): View => {
  if (view.scale !== 'fit') {
    return FIT_VIEW;
  }
  const actual = actualScale(frame);
  return zoomTo(
    view,
    fitScale(frame) < actual * 0.9 ? actual : actual * 2,
    frame,
    anchor,
  );
};

export const panBy = (view: View, delta: Point, frame: Frame): View =>
  view.scale === 'fit'
    ? view
    : {
        scale: view.scale,
        offset: clampOffset(
          { x: view.offset.x + delta.x, y: view.offset.y + delta.y },
          view.scale,
          frame,
        ),
      };

/** 領域の大きさや向きが変わったときに、倍率と位置を範囲の中へ戻す。 */
export const settle = (view: View, frame: Frame): View =>
  view.scale === 'fit' ? view : zoomTo(view, view.scale, frame);
