import { randomUUID } from 'node:crypto';

import { ipcMain, nativeImage } from 'electron';
import { z } from 'zod';

/**
 * 写真のファイルを、ドラッグでアプリの外（ブラウザ・Discord・フォルダなど）へ渡す。
 *
 * 渡すファイルは処理本体が決めて `holdDragFiles` で預け、画面には番号だけを渡す。
 * 画面はつかんだままであることを確かめてから、番号を送って渡し始める。
 * 画面からパスを受け取らないので、取り込んだ写真でないファイルは渡せない。
 */

/**
 * 預かっているファイル。渡し始めると全部捨てる。
 * すぐ離してつかみ直すと、前の分が後から届くことがあるので、番号ごとに持つ。
 */
const held = new Map<string, string[]>();

export const holdDragFiles = (files: readonly string[]): string => {
  const dragId = randomUUID();
  held.set(dragId, [...files]);
  return dragId;
};

const StartDragArgsSchema = z.tuple([
  z.string(),
  z.instanceof(Uint8Array),
  z.number().positive(),
]);

/** 画面からの「渡し始める」の知らせを受け付ける。起動時に 1 度だけ呼ぶ */
export const registerPhotoDrag = (): void => {
  ipcMain.on('photo-drag:start', (event, ...args: unknown[]) => {
    const parsed = StartDragArgsSchema.safeParse(args);
    if (!parsed.success) {
      return;
    }
    const [dragId, image, scaleFactor] = parsed.data;
    const files = held.get(dragId);
    if (!files) {
      return;
    }
    held.clear();
    // Windows では、離すまで startDrag から戻らない
    event.sender.startDrag({
      file: files[0],
      files,
      icon: nativeImage.createFromBuffer(Buffer.from(image), { scaleFactor }),
    });
  });
};
