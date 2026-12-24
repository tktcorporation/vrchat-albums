import type { RefObject } from 'react';
import { useEffect, useState } from 'react';

interface UseIntersectionObserverOptions {
  threshold?: number;
  rootMargin?: string;
}

/**
 * PhotoGallery の一覧で遅延読み込み判定に利用されるフック。
 * 指定要素がビューポートに入ったかどうかを返す。
 */
export function useIntersectionObserver(
  elementRef: RefObject<Element | null>,
  options: UseIntersectionObserverOptions = {},
): boolean {
  const [isIntersecting, setIsIntersecting] = useState(false);

  useEffect(() => {
    const element = elementRef.current;
    if (!element) {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        // まとめて届いたときは、最後のものが今の状態になる。
        setIsIntersecting(entries.at(-1)?.isIntersecting ?? false);
      },
      {
        threshold: options.threshold,
        rootMargin: options.rootMargin,
        // rootMargin は画面の縁にしか効かない。一覧のスクロール枠の外も近いとみなすために要る。
        scrollMargin: options.rootMargin,
      },
    );

    observer.observe(element);

    return () => {
      observer.disconnect();
    };
  }, [elementRef, options.threshold, options.rootMargin]);

  return isIntersecting;
}
