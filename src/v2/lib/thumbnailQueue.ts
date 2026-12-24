/**
 * サムネイルを処理本体へ頼む順番を決める待ち行列。
 *
 * サムネイルが無い写真を頼むと、処理本体は元の写真（1 枚が数 MB）を丸ごと読んで縮小する。
 * 頼んだ分は取り消せないので、頼むのは処理できる分だけにして、残りはここで待たせる。
 * 待っている間に画面から外れた写真は頼まない。速くスクロールしたときに、
 * 通り過ぎた写真の縮小を後から全部こなすことが無いようにするため。
 */

/** 頼んだサムネイル 1 枚の結果 */
export type ThumbnailOutcome =
  | { status: 'loaded'; data: string }
  | { status: 'failed'; error: unknown };

/** 読めなかった写真 */
export interface ThumbnailFailure {
  path: string;
  error: unknown;
}

interface ThumbnailQueueOptions {
  /** 1 枚を頼む。reject は失敗として扱う */
  load: (path: string) => Promise<ThumbnailOutcome>;
  /** もう手元にある写真か。あれば頼まない */
  isCached: (path: string) => boolean;
  onOutcome: (path: string, outcome: ThumbnailOutcome) => void;
  /** 頼むものが無くなったときに、前回からの失敗をまとめて知らせる */
  onFailures: (failures: ThumbnailFailure[]) => void;
}

/**
 * 見えている写真のために、同時に頼む枚数。
 * 保存済みのサムネイルは縮小の順番を待たずに返るので、処理本体が同時に縮小する枚数より多くする。
 */
const MAX_REQUESTS = 6;
/** 先読みのために、同時に頼む枚数。先読みの間も PC の余力を残す */
const MAX_PREFETCH_REQUESTS = 2;

export const createThumbnailQueue = ({
  load,
  isCached,
  onOutcome,
  onFailures,
}: ThumbnailQueueOptions) => {
  /** 見えている写真のうち結果を待つもの → 待っている表示。頼まれた順に並ぶ */
  const visible = new Map<string, Set<symbol>>();
  let listPrefetch: () => readonly string[] = () => [];
  const requested = new Set<string>();
  /** 読めなかった写真。先読みでは読み直さず、見えたときにだけもう一度頼む */
  const unreadable = new Set<string>();
  /** まだ知らせていない失敗。同じ写真が何度失敗しても 1 枚と数える */
  const failures = new Map<string, unknown>();

  const takeNext = (): string | undefined => {
    if (requested.size >= MAX_REQUESTS) {
      return undefined;
    }
    for (const path of visible.keys()) {
      if (!requested.has(path)) {
        return path;
      }
    }
    if (requested.size >= MAX_PREFETCH_REQUESTS) {
      return undefined;
    }
    return listPrefetch().find(
      (path) =>
        !requested.has(path) && !unreadable.has(path) && !isCached(path),
    );
  };

  const request = async (path: string): Promise<void> => {
    requested.add(path);
    const outcome = await load(path).catch(
      (error: unknown): ThumbnailOutcome => ({ status: 'failed', error }),
    );
    requested.delete(path);
    visible.delete(path);
    if (outcome.status === 'failed') {
      failures.set(path, outcome.error);
      unreadable.add(path);
    } else {
      unreadable.delete(path);
    }
    onOutcome(path, outcome);
    pump();
  };

  const pump = (): void => {
    for (let path = takeNext(); path !== undefined; path = takeNext()) {
      void request(path);
    }
    if (requested.size === 0 && failures.size > 0) {
      const reported = [...failures].map(([path, error]) => ({ path, error }));
      failures.clear();
      onFailures(reported);
    }
  };

  return {
    /**
     * 見えている写真を頼む。先読みより先に扱う。
     * @returns 画面から外れたときに呼ぶ関数。まだ頼んでいなければ取り下げる
     */
    want: (path: string): (() => void) => {
      const waiter = Symbol(path);
      const waiters = visible.get(path) ?? new Set();
      visible.set(path, waiters.add(waiter));
      pump();
      return () => {
        waiters.delete(waiter);
        if (waiters.size === 0 && visible.get(path) === waiters) {
          visible.delete(path);
        }
      };
    },
    /**
     * 先読みする写真を近い順に返す関数を渡す。前に渡したものとは入れ替わる。
     * 1 枚頼むたびに呼ぶので、スクロール中もその時点の位置に近い写真を選べる。
     */
    setPrefetch: (list: () => readonly string[]): void => {
      listPrefetch = list;
      pump();
    },
  };
};
