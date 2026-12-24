import { useEffect, useState } from 'react';

/** ポインターが止まってから操作を隠すまでの時間 */
const IDLE_MS = 2500;

/**
 * ポインターがしばらく止まっているか。全画面で操作とカーソルを隠すのに使う。
 * 操作（`data-viewer-bar`）の上で止まっている間と、キーで操作を選んでいる間は、隠さない。
 */
export const useIdle = (enabled: boolean): boolean => {
  const [isIdle, setIsIdle] = useState(false);
  useEffect(() => {
    if (!enabled) {
      setIsIdle(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(() => {
        if (
          document.querySelector(
            '[data-viewer-bar]:is(:hover, :focus-visible, :has(:focus-visible))',
          )
        ) {
          wait();
        } else {
          setIsIdle(true);
        }
      }, IDLE_MS);
    };
    const wake = () => {
      clearTimeout(timer);
      setIsIdle(false);
      wait();
    };
    wait();
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('focusin', wake);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('focusin', wake);
    };
  }, [enabled]);
  return isIdle;
};
