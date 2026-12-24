# 日付ジャンプの仕組み

一覧の右端の目盛りから、選んだ日へ移動する機能。

## 日の並びをそのまま添字に使う

一覧は `groupVisitsByDay()` が作る日の配列（新しい順）を描く。この配列の添字が、仮想スクロールの添字と目盛りの位置を兼ねる。日付から添字への対応表は持たない。

| 役割                                    | 場所                                                       |
| --------------------------------------- | ---------------------------------------------------------- |
| 訪問を日にまとめる（1 日は朝 5 時から） | `src/v2/components/PhotoGallery/dayGroups.ts`              |
| 日ごとの配置と高さを決める              | `src/v2/components/PhotoGallery/dayLayout.ts`              |
| 一覧を描き、移動させる                  | `src/v2/components/PhotoGallery/GalleryContent.tsx`        |
| 目盛りを描き、日を選ぶ                  | `src/v2/components/PhotoGallery/DateJumpSidebar/index.tsx` |

## 移動先がずれない理由

`layoutDay()` は、写真を描く前に日の高さを決める。見積もりと描画が同じ結果を使うので、離れた日へ `scrollToIndex()` で移動しても、描画の後で位置が動かない。

窓の幅や並べ方が変わると、上にある日の高さも変わる。このときは、見ていた日とその中の割合を覚えておき、新しい配置での位置へ直す。
