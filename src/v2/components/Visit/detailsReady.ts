import { createContext, useContext, useEffect, useState } from 'react';

/** 問い合わせを始めるまで表示が続いた時間（ミリ秒） */
const SETTLE_DELAY_MS = 120;

/**
 * ワールドの絵や、いた人の問い合わせを始めてよいか。
 * 速いスクロールで通り過ぎるだけの日には問い合わせない。
 */
export const DetailsReadyContext = createContext(true);

export const useDetailsReady = (): boolean => useContext(DetailsReadyContext);

/** 表示されてから一定時間たったら true になる。 */
export const useSettled = (): boolean => {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(true), SETTLE_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);
  return settled;
};
