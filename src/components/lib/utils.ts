import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/**
 * src/index.css の @theme が持つ名前。tailwind-merge は独自の名前を知らないと同じ種類の
 * クラスだと分からず、部品の既定値（rounded-control など）を上書きできずに両方残す。
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ['media', 'item', 'control', 'panel', 'dialog'],
      shadow: ['lift', 'float', 'dialog'],
      spacing: ['control', 'compact', 'tool', 'inset'],
    },
  },
});

/**
 * `clsx` と `tailwind-merge` を用いてクラス名を結合するユーティリティ。
 *
 * @param inputs - 結合するクラス値。
 * @returns 重複のないクラス文字列。
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
