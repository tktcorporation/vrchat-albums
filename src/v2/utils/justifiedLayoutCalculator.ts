import {
  LAYOUT_CONSTANTS,
  type LayoutConstants,
} from '../constants/layoutConstants';
import type { Photo } from '../types/photo';

/**
 * レイアウト計算用の中間的な写真データ型
 *
 * Photo（PhotoMetadataOnly | PhotoFullyLoaded）に表示用のサイズ情報を追加。
 * intersection type を使用して union 型を正しく拡張。
 */
export type LayoutPhoto = Photo & {
  displayWidth: number;
  displayHeight: number;
};

/** レイアウト計算結果の型 */
export interface LayoutResult {
  /** 行ごとに分けられた写真配列 */
  rows: LayoutPhoto[][];
  /** 総高さ（ヘッダー、スペース、グリッドを含む） */
  totalHeight: number;
  /** グリッド部分のみの高さ */
  gridHeight: number;
}

/**
 * Justified Layout アルゴリズムの統一実装クラス
 *
 * PhotoGrid と GalleryContent で同じレイアウト計算ロジックを共有し、
 * データ整合性を保証する。Google Photos 風の行ベースレイアウトを実装。
 *
 * ## 主要機能
 * - 写真を行に分配し、各行の幅を親要素にフィット
 * - アスペクト比を保持したスケーリング
 * - 最後の行の適切な処理（1枚の場合は制限、複数枚は適度にスケール）
 * - バーチャルスクロール用の高さ予測
 *
 * ## 使用例
 * ```typescript
 * const calculator = new JustifiedLayoutCalculator();
 * const result = calculator.calculateLayout(photos, containerWidth);
 * const height = calculator.calculateTotalHeight(photos, containerWidth);
 * ```
 *
 * @see docs/date-jump-architecture.md - 日付ジャンプ機能の設計
 * @see PhotoGrid
 * @see GalleryContent
 */
export class JustifiedLayoutCalculator {
  private readonly constants: LayoutConstants;

  constructor(constants: LayoutConstants = LAYOUT_CONSTANTS) {
    this.constants = constants;
  }

  /** 表示時だけ写真ごとのデータを生成する。 */
  calculateLayout(photos: Photo[], containerWidth: number): LayoutResult {
    const rows: LayoutPhoto[][] = [];
    const gridHeight = this.measureRows(
      photos,
      containerWidth,
      (start, end, displayHeight) => {
        rows.push(
          photos.slice(start, end).map((photo) => {
            const width = photo.width || 1920;
            const height = photo.height || 1080;
            return {
              ...photo,
              width,
              height,
              displayHeight,
              displayWidth: displayHeight * (width / height),
            };
          }),
        );
      },
    );
    return { rows, gridHeight, totalHeight: this.withHeading(gridHeight) };
  }

  /** 仮想スクロールでは行配列を作らず同じ高さを求める。 */
  calculateTotalHeight(photos: Photo[], containerWidth: number): number {
    return this.withHeading(this.measureRows(photos, containerWidth));
  }

  private withHeading(height: number) {
    return this.constants.HEADER_HEIGHT + this.constants.SPACING + height;
  }

  /** 隙間は写真間だけ。最終行の少数の写真は過度に引き伸ばさない。 */
  private measureRows(
    photos: Photo[],
    containerWidth: number,
    emit?: (start: number, end: number, height: number) => void,
  ) {
    const { TARGET_ROW_HEIGHT, GAP, MAX_LAST_ROW_SCALE } = this.constants;
    let start = 0;
    let aspectSum = 0;
    let height = 0;
    const finish = (end: number) => {
      const count = end - start;
      const available = containerWidth - (count - 1) * GAP;
      const fitted = available / aspectSum;
      const rowHeight =
        end === photos.length
          ? Math.min(
              fitted,
              TARGET_ROW_HEIGHT * (count === 1 ? 1 : MAX_LAST_ROW_SCALE),
            )
          : fitted;
      height += rowHeight + (start > 0 ? GAP : 0);
      emit?.(start, end, rowHeight);
      start = end;
      aspectSum = 0;
    };
    for (const [index, photo] of photos.entries()) {
      const aspect = (photo.width || 1920) / (photo.height || 1080);
      // 最後の1枚だけが次の行に残る場合は、目標の3分の2まで縮めて同じ行に収める。
      const minimumHeight =
        index === photos.length - 1
          ? (TARGET_ROW_HEIGHT * 2) / 3
          : TARGET_ROW_HEIGHT;
      if (
        index > start &&
        (aspectSum + aspect) * minimumHeight + (index - start) * GAP >
          containerWidth
      ) {
        finish(index);
      }
      aspectSum += aspect;
    }
    if (start < photos.length) finish(photos.length);
    return height;
  }
}
