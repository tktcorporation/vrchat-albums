/**
 * 見ている写真を、画面を読み込み直しても（処理本体の再起動や、エラー画面の再読み込み）覚えておく。
 * `sessionStorage` はウィンドウを閉じると消えるので、次に開いたときには残らない。
 */
const KEY = 'viewer-photo';

/** 開いた写真 `startId` から送って、いま `id` を見ていることを覚える。 */
export const rememberPhoto = (startId: string, id: string): void =>
  sessionStorage.setItem(KEY, `${startId} ${id}`);

/** `startId` の写真を開いた後に見ていた写真。別の写真を開いたときの記録なら null。 */
export const rememberedPhoto = (startId: string): string | null => {
  const [start, id] = sessionStorage.getItem(KEY)?.split(' ') ?? [];
  return start === startId && id ? id : null;
};
