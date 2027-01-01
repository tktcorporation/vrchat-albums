/**
 * VRChat 公式サイトの URL を組み立てる。
 *
 * インスタンス ID の `~`・`(`・`)` は `encodeURIComponent` でも変わらないので、公式サイトの共有リンクと同じ形になる。
 * `&` や `#` を含む ID だけが変換され、そこで URL が途切れることを防ぐ。
 */
export interface VisitUrls {
  world: string;
  /** インスタンス ID を記録していない訪問（写真だけから分かったワールド）では null */
  instance: string | null;
}

export const visitUrls = ({
  worldId,
  worldInstanceId,
}: {
  worldId: string;
  worldInstanceId: string | null;
}): VisitUrls => ({
  world: `https://vrchat.com/home/world/${encodeURIComponent(worldId)}/info`,
  instance: worldInstanceId
    ? `https://vrchat.com/home/launch?worldId=${encodeURIComponent(worldId)}&instanceId=${encodeURIComponent(worldInstanceId)}`
    : null,
});
