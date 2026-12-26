import { type DragEvent, useCallback } from 'react';

import { trpcClient } from '@/trpc';

import { useI18n } from '../i18n/store';
import { drawDragImage } from '../lib/dragImage';
import { logger } from '../lib/logger';
import { parseErrorFromTRPC } from '../types/errors';
import { useToast } from './use-toast';

/**
 * OS のドラッグに替えるまでの間に、ボタンを離したかを見張る。
 * 離した後に渡し始めると、そのときのポインターの下に落ちる。
 * つかんだ写真の上で離すと click も届くので、写真を開いたり選択を外したりしないように止める。
 */
const watchRelease = () => {
  const watching = new AbortController();
  const options = { capture: true, signal: watching.signal };
  let isReleased = false;
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(
      type,
      () => {
        isReleased = true;
        window.addEventListener(
          'click',
          (event) => event.stopPropagation(),
          options,
        );
        // click は、離したのと同じタスクで届く
        setTimeout(() => watching.abort());
      },
      options,
    );
  }
  return { isReleased: () => isReleased, stop: () => watching.abort() };
};

/**
 * 写真を、元のファイルのままアプリの外へドラッグで渡す。
 *
 * ブラウザの標準のドラッグでは画面の中の絵しか渡せないので、止めて OS のドラッグに替える。
 *
 * @returns `dragstart` で呼ぶ関数。つかんだ要素の中の絵を、ポインターに付ける
 */
export const usePhotoDrag = () => {
  const { t } = useI18n();
  const { toast } = useToast();
  return useCallback(
    (event: DragEvent<HTMLElement>, ids: readonly string[]) => {
      event.preventDefault();
      const { currentTarget } = event;
      const image =
        currentTarget instanceof HTMLImageElement
          ? currentTarget
          : currentTarget.querySelector('img');
      if (!image || ids.length === 0) {
        return;
      }
      const release = watchRelease();
      const start = async () => {
        const drag = await trpcClient.vrchatPhoto.holdForDrag.mutate([...ids]);
        if (!drag) {
          toast({
            variant: 'destructive',
            description: t('viewer.unavailable'),
          });
          return;
        }
        const scale = window.devicePixelRatio;
        const picture = await drawDragImage(image, drag.count, scale);
        if (!release.isReleased()) {
          release.stop();
          window.Main?.startPhotoDrag(drag.dragId, picture, scale);
        }
      };
      start().catch((error: unknown) => {
        logger.error({
          message: 'Failed to drag photos out of the app',
          error,
        });
        toast({
          variant: 'destructive',
          description: parseErrorFromTRPC(error).userMessage,
        });
      });
    },
    [t, toast],
  );
};
