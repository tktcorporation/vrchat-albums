/** macOS か。キーの表記と、ホイールの標準の動きが変わる。 */
export const isMac = navigator.userAgent.includes('Mac');

/** ツールチップに出すキーの表記 */
export const shortcutLabel = (key: string): string =>
  isMac ? `⌘${key}` : `Ctrl+${key}`;
