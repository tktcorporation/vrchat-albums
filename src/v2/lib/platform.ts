/** macOS か。キーの表記、ホイールの標準の動き、ウィンドウのボタンを描くかが変わる。 */
export const isMac = navigator.userAgent.includes('Mac');

/** ツールチップに出すキーの表記 */
export const shortcutLabel = (key: string): string =>
  isMac ? `⌘${key}` : `Ctrl+${key}`;
